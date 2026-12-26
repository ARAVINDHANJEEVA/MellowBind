import type { PDFPageProxy } from 'pdfjs-dist';
import { store } from '../state/store';

let ingestModulePromise: Promise<typeof import('../pdf/ingest')> | null = null;
function loadIngest() {
  if (!ingestModulePromise) {
    ingestModulePromise = import('../pdf/ingest');
  }
  return ingestModulePromise;
}

export const GRID_THUMBNAIL_SCALE = 0.35;
export const SINGLE_VIEW_SCALE = 1.35;
const MAX_CONCURRENT_RENDERS = 3;
const MAX_CANVAS_DIM = 2400;

interface RenderJob {
  canvas: HTMLCanvasElement;
  sourceId: string;
  pageIndex: number;
  scale: number;
  onComplete: (failed?: boolean) => void;
}

export class ThumbnailRenderer {
  private observer: IntersectionObserver;
  private queue: RenderJob[] = [];
  private activeCount = 0;
  private activeCanvases = new WeakSet<HTMLCanvasElement>();
  private pendingUpgrade = new WeakMap<HTMLCanvasElement, RenderJob>();
  private renderedScale = new WeakMap<HTMLCanvasElement, number>();
  private queuedScale = new WeakMap<HTMLCanvasElement, number>();
  private jobMeta = new WeakMap<HTMLCanvasElement, RenderJob>();

  constructor() {
    this.observer = new IntersectionObserver(
      (entries) => {
        for (const entry of entries) {
          if (!entry.isIntersecting) continue;
          const canvas = entry.target as HTMLCanvasElement;
          this.observer.unobserve(canvas);
          const job = this.jobMeta.get(canvas);
          if (!job || !canvas.isConnected) continue;

          const doneScale = this.renderedScale.get(canvas) ?? 0;
          const pendingScale = this.queuedScale.get(canvas) ?? 0;
          if (doneScale >= job.scale || pendingScale >= job.scale) continue;

          if (this.activeCanvases.has(canvas)) {
            const existingUpgrade = this.pendingUpgrade.get(canvas);
            if (!existingUpgrade || job.scale > existingUpgrade.scale) {
              this.pendingUpgrade.set(canvas, job);
            }
            continue;
          }

          this.enqueue(job);
        }
      },
      {
        rootMargin: '240px 0px',
        threshold: 0.01,
      },
    );
  }

  private enqueue(job: RenderJob): void {
    // Replace any lower-resolution queued entry for the same canvas instead of rendering twice.
    this.queue = this.queue.filter(
      (queued) => queued.canvas !== job.canvas || queued.scale > job.scale,
    );
    this.queuedScale.set(job.canvas, job.scale);
    this.queue.push(job);
    this.drain();
  }

  observe(
    canvas: HTMLCanvasElement,
    sourceId: string,
    pageIndex: number,
    onComplete: (failed?: boolean) => void,
    scale: number = GRID_THUMBNAIL_SCALE,
  ): void {
    if (!canvas.isConnected && scale > GRID_THUMBNAIL_SCALE) return;
    const doneScale = this.renderedScale.get(canvas) ?? 0;
    const pendingScale = this.queuedScale.get(canvas) ?? 0;
    const upgradeScale = this.pendingUpgrade.get(canvas)?.scale ?? 0;
    if (doneScale >= scale || pendingScale >= scale || upgradeScale >= scale) return;

    this.jobMeta.set(canvas, { canvas, sourceId, pageIndex, scale, onComplete });
    this.observer.observe(canvas);
  }

  unobserve(canvas: HTMLCanvasElement): void {
    this.observer.unobserve(canvas);
    this.queue = this.queue.filter((job) => job.canvas !== canvas);
    this.queuedScale.delete(canvas);
    this.pendingUpgrade.delete(canvas);
    this.jobMeta.delete(canvas);
  }

  private drain(): void {
    while (this.activeCount < MAX_CONCURRENT_RENDERS && this.queue.length > 0) {
      const job = this.queue.shift();
      if (!job) break;
      if (!job.canvas.isConnected) {
        if (this.queuedScale.get(job.canvas) === job.scale) {
          this.queuedScale.delete(job.canvas);
        }
        continue;
      }
      if (this.activeCanvases.has(job.canvas)) {
        const existingUpgrade = this.pendingUpgrade.get(job.canvas);
        if (!existingUpgrade || job.scale > existingUpgrade.scale) {
          this.pendingUpgrade.set(job.canvas, job);
        }
        continue;
      }

      this.activeCount += 1;
      this.activeCanvases.add(job.canvas);
      void this.render(job).finally(() => {
        this.activeCount -= 1;
        this.activeCanvases.delete(job.canvas);
        if (this.queuedScale.get(job.canvas) === job.scale) {
          this.queuedScale.delete(job.canvas);
        }

        const upgrade = this.pendingUpgrade.get(job.canvas);
        if (upgrade) {
          this.pendingUpgrade.delete(job.canvas);
          if (
            upgrade.canvas.isConnected &&
            (this.renderedScale.get(upgrade.canvas) ?? 0) < upgrade.scale
          ) {
            this.queue.push(upgrade);
            this.queuedScale.set(upgrade.canvas, upgrade.scale);
          }
        }
        this.drain();
      });
    }
  }

  private async render(job: RenderJob): Promise<void> {
    const doneScale = this.renderedScale.get(job.canvas) ?? 0;
    const source = store.sources.get(job.sourceId);
    if (!source || source.kind !== 'pdf') {
      if (job.canvas.isConnected && doneScale === 0) job.onComplete(true);
      return;
    }

    // Skip if a higher-res render already finished while queued.
    if (doneScale >= job.scale) return;

    let page: PDFPageProxy | null = null;
    try {
      const { getPdfDocumentProxy } = await loadIngest();
      const doc = await getPdfDocumentProxy(source);
      page = await doc.getPage(job.pageIndex + 1);
      if (!job.canvas.isConnected) return;

      const baseViewport = page.getViewport({ scale: job.scale });
      const maxSide = Math.max(baseViewport.width, baseViewport.height);
      const effectiveScale =
        maxSide > MAX_CANVAS_DIM ? (job.scale * MAX_CANVAS_DIM) / maxSide : job.scale;
      const viewport = page.getViewport({ scale: effectiveScale });

      job.canvas.width = Math.max(1, Math.floor(viewport.width));
      job.canvas.height = Math.max(1, Math.floor(viewport.height));

      const ctx = job.canvas.getContext('2d');
      if (!ctx) {
        if (job.canvas.isConnected && (this.renderedScale.get(job.canvas) ?? 0) === 0) {
          job.onComplete(true);
        }
        return;
      }

      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, job.canvas.width, job.canvas.height);

      await page.render({ canvasContext: ctx, viewport }).promise;
      if (!job.canvas.isConnected) return;

      this.renderedScale.set(job.canvas, job.scale);
      job.onComplete(false);
    } catch {
      if (job.canvas.isConnected && (this.renderedScale.get(job.canvas) ?? 0) === 0) {
        job.onComplete(true);
      }
    } finally {
      page?.cleanup();
    }
  }
}
