import { zip } from 'fflate';
import { store } from '../state/store';
import { getPdfDocumentProxy } from './ingest';
import type { PageItem, SourceFile } from '../types';
import { triggerDownload } from '../utils/download';
import {
  formatSinglePngName,
  formatZipEntryName,
  normalizeRotation,
  resolveExportFilename,
  uniqueZipEntryName,
} from '../utils/format';

export function getDefaultPngFilename(items: PageItem[]): string {
  if (items.length === 1) {
    const item = items[0];
    const source = store.sources.get(item.sourceId);
    if (source) {
      return formatSinglePngName(source.name, item.pageIndex, source.kind === 'image');
    }
    return 'mellowbind-page.png';
  }
  return 'mellowbind-pages.zip';
}

const MAX_CANVAS_DIM = 4096;
const MAX_CANVAS_AREA = 16_000_000; // Safari/iOS safe ceiling (~16 MP)

export interface ExportPngResult {
  pageCount: number;
  filename: string;
  isZip: boolean;
}

function computeSafeCanvasFactor(width: number, height: number): number {
  const maxSide = Math.max(width, height);
  const area = width * height;
  if (maxSide <= 0 || area <= 0) return 1;
  const dimFactor = maxSide > MAX_CANVAS_DIM ? MAX_CANVAS_DIM / maxSide : 1;
  const areaFactor = area > MAX_CANVAS_AREA ? Math.sqrt(MAX_CANVAS_AREA / area) : 1;
  return Math.min(1, dimFactor, areaFactor);
}

async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob((result) => {
      if (result) resolve(result);
      else reject(new Error('Canvas failed to encode PNG.'));
    }, 'image/png');
  });
  // Read directly from Blob to avoid fetch(blobUrl), which connect-src 'none' blocks.
  const buffer = await blob.arrayBuffer();
  return new Uint8Array(buffer);
}

async function renderPdfPageToPng(source: SourceFile, item: PageItem): Promise<Uint8Array> {
  const doc = await getPdfDocumentProxy(source);
  const page = await doc.getPage(item.pageIndex + 1);
  const canvas = document.createElement('canvas');

  try {
    const totalRotation = normalizeRotation(page.rotate + item.rotation);
    const targetScale = 2;
    const rawViewport = page.getViewport({ scale: targetScale, rotation: totalRotation });
    const safeFactor = computeSafeCanvasFactor(rawViewport.width, rawViewport.height);
    const viewport =
      safeFactor < 1
        ? page.getViewport({ scale: targetScale * safeFactor, rotation: totalRotation })
        : rawViewport;

    canvas.width = Math.max(1, Math.floor(viewport.width));
    canvas.height = Math.max(1, Math.floor(viewport.height));

    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not acquire 2D canvas context for PNG export.');
    }

    context.fillStyle = '#FFFFFF';
    context.fillRect(0, 0, canvas.width, canvas.height);

    await page.render({ canvasContext: context, viewport }).promise;
    return await canvasToPngBytes(canvas);
  } finally {
    canvas.width = 0;
    canvas.height = 0;
    page.cleanup();
  }
}

async function renderImageToPng(source: SourceFile, item: PageItem): Promise<Uint8Array> {
  let tempUrl: string | null = null;
  let imgUrl = source.imageUrl;
  if (!imgUrl) {
    tempUrl = URL.createObjectURL(
      new Blob([new Uint8Array(source.bytes)], { type: source.mimeType }),
    );
    imgUrl = tempUrl;
  }

  const img = new Image();
  img.decoding = 'async';
  const canvas = document.createElement('canvas');

  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error(`Failed to decode "${source.name}" for PNG export.`));
      img.src = imgUrl;
    });

    const natWidth = img.naturalWidth;
    const natHeight = img.naturalHeight;
    if (natWidth < 1 || natHeight < 1) {
      throw new Error(`Image "${source.name}" has invalid dimensions.`);
    }

    const safeFactor = computeSafeCanvasFactor(natWidth, natHeight);
    const drawWidth = Math.max(1, Math.floor(natWidth * safeFactor));
    const drawHeight = Math.max(1, Math.floor(natHeight * safeFactor));

    const rotation = normalizeRotation(item.rotation);
    const swapAxes = rotation === 90 || rotation === 270;

    canvas.width = swapAxes ? drawHeight : drawWidth;
    canvas.height = swapAxes ? drawWidth : drawHeight;

    const context = canvas.getContext('2d');
    if (!context) {
      throw new Error('Could not acquire 2D canvas context for image export.');
    }

    context.translate(canvas.width / 2, canvas.height / 2);
    context.rotate((rotation * Math.PI) / 180);
    context.drawImage(img, -drawWidth / 2, -drawHeight / 2, drawWidth, drawHeight);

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
    // PNGs are already compressed; level 0 (store) is instant and avoids wasted CPU.
    zip(entries, { level: 0 }, (err, data) => {
      if (err) reject(err);
      else resolve(new Blob([new Uint8Array(data)], { type: 'application/zip' }));
    });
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

  if (items.length === 1) {
    const item = items[0];
    const source = store.sources.get(item.sourceId);
    if (!source) throw new Error('Source file is no longer available.');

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
  let exportedCount = 0;
  for (let i = 0; i < items.length; i += 1) {
    const item = items[i];
    const source = store.sources.get(item.sourceId);
    if (!source) continue;

    onProgress?.(i + 1, items.length);
    const bytes =
      source.kind === 'pdf'
        ? await renderPdfPageToPng(source, item)
        : await renderImageToPng(source, item);
    const rawName = formatZipEntryName(
      i,
      items.length,
      source.name,
      item.pageIndex,
      source.kind === 'image',
    );
    const entryName = uniqueZipEntryName(usedNames, rawName);
    entries[entryName] = bytes;
    exportedCount += 1;
  }

  if (exportedCount === 0) {
    throw new Error('None of the selected pages are available to export.');
  }

  const filename = resolveExportFilename(customName, 'mellowbind-pages.zip', '.zip');
  const zipBlob = await createZipBlob(entries);
  triggerDownload(zipBlob, filename);

  return {
    pageCount: exportedCount,
    filename,
    isZip: true,
  };
}
