import { zip } from 'fflate';
import type { PDFPageProxy } from 'pdfjs-dist';
import { store } from '../state/store';
import { detectImageMime, getPdfDocumentProxy, isPasswordError } from './ingest';
import type { PageItem, SourceFile } from '../types';
import { triggerDownload } from '../utils/download';
import {
  formatSinglePngName,
  formatZipEntryName,
  normalizeRotation,
  resolveExportFilename,
  uniqueZipEntryName,
} from '../utils/format';

export { getDefaultPngFilename } from '../utils/exportNames';

const TARGET_RENDER_SCALE = 2; // 144 DPI crisp default for PDF exports
const MAX_CANVAS_DIM = 4096;
const MAX_CANVAS_AREA = 16_000_000; // Safari/iOS safe ceiling (~16 MP)
const MAX_ERROR_NAME_LENGTH = 120;
const UNSAFE_NAME_RE = /[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g;

export interface ExportPngResult {
  pageCount: number;
  filename: string;
  isZip: boolean;
}

function safeErrorLabel(name: string): string {
  const cleaned = name
    .replace(/[\r\n\t]+/g, ' ')
    .replace(UNSAFE_NAME_RE, '')
    .trim();
  if (!cleaned) return 'file';
  return cleaned.length > MAX_ERROR_NAME_LENGTH
    ? `${cleaned.slice(0, MAX_ERROR_NAME_LENGTH - 1)}…`
    : cleaned;
}

function computeSafeCanvasFactor(width: number, height: number): number {
  if (!Number.isFinite(width) || !Number.isFinite(height) || width <= 0 || height <= 0) {
    return 1;
  }
  const maxSide = Math.max(width, height);
  const area = width * height;
  const dimFactor = maxSide > MAX_CANVAS_DIM ? MAX_CANVAS_DIM / maxSide : 1;
  const areaFactor = area > MAX_CANVAS_AREA ? Math.sqrt(MAX_CANVAS_AREA / area) : 1;
  return Math.min(1, dimFactor, areaFactor);
}

function computeSafeIntegerSize(width: number, height: number): { width: number; height: number } {
  let w = Math.min(MAX_CANVAS_DIM, Math.max(1, Math.round(width)));
  let h = Math.min(MAX_CANVAS_DIM, Math.max(1, Math.round(height)));
  if (w * h > MAX_CANVAS_AREA) {
    const shrink = Math.sqrt(MAX_CANVAS_AREA / (w * h));
    w = Math.max(1, Math.floor(w * shrink));
    h = Math.max(1, Math.floor(h * shrink));
  }
  return { width: w, height: h };
}

function configureCrispContext(context: CanvasRenderingContext2D): void {
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
}

async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result && result.size > 0) resolve(result);
      else reject(new Error('Canvas failed to encode PNG.'));
    }, 'image/png');
  });
  // Read directly from Blob to avoid fetch(blobUrl), which connect-src 'none' blocks.
  const buffer = await blob.arrayBuffer();
  const bytes = new Uint8Array(buffer);
  if (bytes.byteLength === 0) {
    throw new Error('Encoded PNG output is empty.');
  }
  return bytes;
}

async function renderPdfPageToPng(source: SourceFile, item: PageItem): Promise<Uint8Array> {
  const safeName = safeErrorLabel(source.name);
  const canvas = document.createElement('canvas');
  let page: PDFPageProxy | null = null;

  try {
    const doc = await getPdfDocumentProxy(source);
    if (item.pageIndex < 0 || item.pageIndex >= doc.numPages) {
      throw new Error(`Page ${item.pageIndex + 1} of "${safeName}" is out of range.`);
    }

    page = await doc.getPage(item.pageIndex + 1);
    const baseRotate = Number.isFinite(page.rotate) ? page.rotate : 0;
    const totalRotation = normalizeRotation(baseRotate + item.rotation);
    const rawViewport = page.getViewport({ scale: TARGET_RENDER_SCALE, rotation: totalRotation });
    const safeFactor = computeSafeCanvasFactor(rawViewport.width, rawViewport.height);
    const viewport =
      safeFactor < 1
        ? page.getViewport({ scale: TARGET_RENDER_SCALE * safeFactor, rotation: totalRotation })
        : rawViewport;

    const size = computeSafeIntegerSize(viewport.width, viewport.height);
    canvas.width = size.width;
    canvas.height = size.height;

    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not acquire 2D canvas context for PNG export.');
    }

    configureCrispContext(context);
    context.fillStyle = '#FFFFFF';
    context.fillRect(0, 0, canvas.width, canvas.height);

    const scaleX = viewport.width > 0 ? canvas.width / viewport.width : 1;
    const scaleY = viewport.height > 0 ? canvas.height / viewport.height : 1;
    const renderViewport =
      Math.abs(scaleX - 1) > 0.001 || Math.abs(scaleY - 1) > 0.001
        ? page.getViewport({
            scale: TARGET_RENDER_SCALE * safeFactor * Math.min(scaleX, scaleY),
            rotation: totalRotation,
          })
        : viewport;

    await page.render({ canvasContext: context, viewport: renderViewport }).promise;
    return await canvasToPngBytes(canvas);
  } catch (err) {
    if (isPasswordError(err)) {
      throw new Error(`"${safeName}" is encrypted and cannot be exported.`);
    }
    if (err instanceof Error && err.message.includes(`"${safeName}"`)) {
      throw err;
    }
    throw new Error(`Failed to render page ${item.pageIndex + 1} of "${safeName}" as PNG.`);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    try {
      page?.cleanup();
    } catch {
      // Page cleanup may fail if the PDF worker was torn down early.
    }
  }
}

async function renderImageToPng(source: SourceFile, item: PageItem): Promise<Uint8Array> {
  const safeName = safeErrorLabel(source.name);
  let tempUrl: string | null = null;
  let imgUrl = source.imageUrl;
  if (!imgUrl) {
    const mime = detectImageMime(source.bytes);
    if (!mime) {
      throw new Error(`"${safeName}" is not a valid JPG or PNG image.`);
    }
    tempUrl = URL.createObjectURL(new Blob([new Uint8Array(source.bytes)], { type: mime }));
    imgUrl = tempUrl;
  }

  const img = new Image();
  img.decoding = 'async';
  const canvas = document.createElement('canvas');

  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error(`Failed to decode "${safeName}" for PNG export.`));
      img.src = imgUrl;
    });

    const natWidth = img.naturalWidth;
    const natHeight = img.naturalHeight;
    if (!Number.isFinite(natWidth) || !Number.isFinite(natHeight) || natWidth < 1 || natHeight < 1) {
      throw new Error(`Image "${safeName}" has invalid dimensions.`);
    }

    const safeFactor = computeSafeCanvasFactor(natWidth, natHeight);
    const drawSize = computeSafeIntegerSize(natWidth * safeFactor, natHeight * safeFactor);

    const rotation = normalizeRotation(item.rotation);
    const swapAxes = rotation === 90 || rotation === 270;

    canvas.width = swapAxes ? drawSize.height : drawSize.width;
    canvas.height = swapAxes ? drawSize.width : drawSize.height;

    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not acquire 2D canvas context for image export.');
    }

    configureCrispContext(context);
    context.fillStyle = '#FFFFFF';
    context.fillRect(0, 0, canvas.width, canvas.height);

    context.translate(canvas.width / 2, canvas.height / 2);
    context.rotate((rotation * Math.PI) / 180);
    context.drawImage(img, -drawSize.width / 2, -drawSize.height / 2, drawSize.width, drawSize.height);

    return await canvasToPngBytes(canvas);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    img.onload = null;
    img.onerror = null;
    img.src = '';
    if (tempUrl) URL.revokeObjectURL(tempUrl);
  }
}

function createZipBlob(entries: Record<string, Uint8Array>): Promise<Blob> {
  if (Object.keys(entries).length === 0) {
    return Promise.reject(new Error('No images were generated for the ZIP archive.'));
  }
  return new Promise((resolve, reject) => {
    try {
      // PNGs are already compressed; level 0 (store) is instant and avoids wasted CPU.
      zip(entries, { level: 0 }, (err, data) => {
        if (err) reject(err);
        else resolve(new Blob([new Uint8Array(data)], { type: 'application/zip' }));
      });
    } catch (err) {
      reject(err);
    }
  });
}

export async function exportPngs(
  items: PageItem[],
  onProgress?: (current: number, total: number) => void,
  customName?: string,
): Promise<ExportPngResult> {
  if (items.length === 0) {
    throw new Error('No pages to export as PNG.');
  }

  const resolved = items
    .map((item) => {
      const source = store.sources.get(item.sourceId);
      return source ? { item, source } : null;
    })
    .filter((entry): entry is { item: PageItem; source: SourceFile } => entry !== null);

  if (resolved.length === 0) {
    throw new Error('None of the selected pages are available to export.');
  }

  if (resolved.length === 1) {
    const { item, source } = resolved[0];
    onProgress?.(1, 1);
    const bytes =
      source.kind === 'pdf'
        ? await renderPdfPageToPng(source, item)
        : await renderImageToPng(source, item);
    const defaultName = formatSinglePngName(source.name, item.pageIndex, source.kind === 'image');
    const filename = resolveExportFilename(customName, defaultName, '.png');
    triggerDownload(new Blob([new Uint8Array(bytes)], { type: 'image/png' }), filename);
    return { pageCount: 1, filename, isZip: false };
  }

  const entries: Record<string, Uint8Array> = {};
  const usedNames = new Set<string>();
  for (let i = 0; i < resolved.length; i += 1) {
    const { item, source } = resolved[i];
    onProgress?.(i + 1, resolved.length);
    const bytes =
      source.kind === 'pdf'
        ? await renderPdfPageToPng(source, item)
        : await renderImageToPng(source, item);
    const rawName = formatZipEntryName(
      i,
      resolved.length,
      source.name,
      item.pageIndex,
      source.kind === 'image',
    );
    const entryName = uniqueZipEntryName(usedNames, rawName);
    entries[entryName] = bytes;
  }

  const filename = resolveExportFilename(customName, 'mellowbind-pages.zip', '.zip');
  const zipBlob = await createZipBlob(entries);
  triggerDownload(zipBlob, filename);

  return {
    pageCount: resolved.length,
    filename,
    isZip: true,
  };
}
