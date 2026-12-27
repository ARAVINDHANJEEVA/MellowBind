import type { PDFPageProxy } from 'pdfjs-dist';
import { store } from '../state/store';

let ingestModulePromise: Promise<typeof import('../pdf/ingest')> | null = null;
function loadIngest() {
  if (!ingestModulePromise) {
    ingestModulePromise = import('../pdf/ingest').catch((err) => {
      ingestModulePromise = null;
      throw err;
    });
  }
  return ingestModulePromise;
}

export const GRID_THUMBNAIL_SCALE = 0.35;
export const SINGLE_VIEW_SCALE = 1.35;
const MAX_CONCURRENT_RENDERS = 3;
const MAX_QUEUED_JOBS = 120;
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
  private activeTasks = new WeakMap<HTMLCanvasElement, { cancel: () => void }>();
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
    // Drop disconnected jobs and replace any lower-resolution queued entry for the same canvas.
    this.queue = this.queue.filter(
      (queued) =>
        queued.canvas.isConnected &&
        (queued.canvas !== job.canvas || queued.scale > job.scale),
    );
    if (this.queue.some((queued) => queued.canvas === job.canvas && queued.scale > job.scale)) {
      return;
    }
    while (this.queue.length >= MAX_QUEUED_JOBS) {
      const evicted = this.queue.shift();
      if (!evicted) break;
      if (this.queuedScale.get(evicted.canvas) === evicted.scale) {
        this.queuedScale.delete(evicted.canvas);
      }
      if (evicted.canvas.isConnected && this.jobMeta.has(evicted.canvas)) {
        this.observer.observe(evicted.canvas);
      }
    }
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
    const task = this.activeTasks.get(canvas);
    if (task) {
      this.activeTasks.delete(canvas);
      try {
        task.cancel();
      } catch {
        // Ignore cancellation races.
      }
    }
  }

  private releaseCanvas(canvas: HTMLCanvasElement): void {
    canvas.width = 0;
    canvas.height = 0;
    this.renderedScale.delete(canvas);
  }

  private drain(): void {
    while (this.activeCount < MAX_CONCURRENT_RENDERS && this.queue.length > 0) {
      const job = this.queue.shift();
      if (!job) break;
      if (!job.canvas.isConnected || !this.jobMeta.has(job.canvas)) {
        if (this.queuedScale.get(job.canvas) === job.scale) {
          this.queuedScale.delete(job.canvas);
        }
        continue;
      }
      // Defer canvases inside hidden views (e.g. layout switched to merge) so visible work runs first.
      if (job.canvas.getClientRects().length === 0) {
        if (this.queuedScale.get(job.canvas) === job.scale) {
          this.queuedScale.delete(job.canvas);
        }
        this.observer.observe(job.canvas);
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
            this.jobMeta.has(upgrade.canvas) &&
            (this.renderedScale.get(upgrade.canvas) ?? 0) < upgrade.scale
          ) {
            this.enqueue(upgrade);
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
      if (doneScale === 0) this.releaseCanvas(job.canvas);
      if (job.canvas.isConnected && doneScale === 0) job.onComplete(true);
      return;
    }

    // Skip if a higher-res render already finished while queued.
    if (doneScale >= job.scale) return;

    let page: PDFPageProxy | null = null;
    let task: { cancel: () => void; promise: Promise<void> } | null = null;
    try {
      const { getPdfDocumentProxy } = await loadIngest();
      if (!job.canvas.isConnected || !this.jobMeta.has(job.canvas)) {
        if (!job.canvas.isConnected) this.releaseCanvas(job.canvas);
        return;
      }
      const doc = await getPdfDocumentProxy(source);
      if (!job.canvas.isConnected || !this.jobMeta.has(job.canvas)) {
        if (!job.canvas.isConnected) this.releaseCanvas(job.canvas);
        return;
      }
      page = await doc.getPage(job.pageIndex + 1);
      if (!job.canvas.isConnected || !this.jobMeta.has(job.canvas)) {
        if (!job.canvas.isConnected) this.releaseCanvas(job.canvas);
        return;
      }

      const baseViewport = page.getViewport({ scale: job.scale });
      const maxSide = Math.max(baseViewport.width, baseViewport.height);
      const effectiveScale =
        maxSide > MAX_CANVAS_DIM ? (job.scale * MAX_CANVAS_DIM) / maxSide : job.scale;
      const viewport = page.getViewport({ scale: effectiveScale });

      job.canvas.width = Math.max(1, Math.round(viewport.width));
      job.canvas.height = Math.max(1, Math.round(viewport.height));

      const ctx = job.canvas.getContext('2d');
      if (!ctx) {
        this.releaseCanvas(job.canvas);
        if (job.canvas.isConnected) {
          job.onComplete(true);
        }
        return;
      }

      ctx.imageSmoothingEnabled = true;
      ctx.imageSmoothingQuality = 'high';
      ctx.fillStyle = '#FFFFFF';
      ctx.fillRect(0, 0, job.canvas.width, job.canvas.height);

      task = page.render({ canvasContext: ctx, viewport });
      this.activeTasks.set(job.canvas, task);
      await task.promise;
      if (!job.canvas.isConnected) {
        this.releaseCanvas(job.canvas);
        return;
      }
      if (!this.jobMeta.has(job.canvas)) return;

      this.renderedScale.set(job.canvas, job.scale);
      job.onComplete(false);
    } catch (err) {
      const errName = err && typeof err === 'object' && 'name' in err ? String(err.name) : '';
      if (!job.canvas.isConnected) {
        this.releaseCanvas(job.canvas);
        return;
      }
      if (errName === 'RenderingCancelledException' || !this.jobMeta.has(job.canvas)) {
        if ((this.renderedScale.get(job.canvas) ?? 0) === 0) {
          this.releaseCanvas(job.canvas);
        }
        return;
      }
      // Backing store was already resized before render failed, so release it and show fallback UI.
      this.releaseCanvas(job.canvas);
      job.onComplete(true);
    } finally {
      if (task && this.activeTasks.get(job.canvas) === task) {
        this.activeTasks.delete(job.canvas);
      }
      page?.cleanup();
    }
  }
}
