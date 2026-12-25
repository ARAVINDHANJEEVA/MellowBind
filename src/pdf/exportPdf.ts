import { zip } from 'fflate';
import { PDFDocument, type PDFImage, degrees } from 'pdf-lib';
import { store } from '../state/store';
import { detectImageMime, isPasswordError } from './ingest';
import type { ExportOptions, PageItem } from '../types';
import { triggerDownload } from '../utils/download';
import {
  formatSplitPdfName,
  normalizeRotation,
  resolveExportFilename,
  sanitizeBaseName,
  uniqueZipEntryName,
} from '../utils/format';

export interface ExportPdfResult {
  pageCount: number;
  filename: string;
}

export interface ExportSplitInput {
  label: string;
  items: PageItem[];
}

export interface ExportSplitResult {
  partCount: number;
  totalPages: number;
  filename: string;
  isZip: boolean;
}

export function getDefaultPdfFilename(items: PageItem[], mode: 'all' | 'selected'): string {
  const uniqueSources = new Set(items.map((item) => item.sourceId));
  if (uniqueSources.size === 1) {
    const onlySourceId = items[0]?.sourceId;
    const source = onlySourceId ? store.sources.get(onlySourceId) : undefined;
    if (source) {
      const base = sanitizeBaseName(source.name);
      return mode === 'selected' ? `${base}-selected.pdf` : `${base}-mellowbind.pdf`;
    }
  }
  return mode === 'selected' ? 'mellowbind-selected.pdf' : 'mellowbind-merged.pdf';
}

export function getDefaultSplitFilename(parts: ExportSplitInput[]): string {
  const validParts = parts.filter((part) => part.items.length > 0);
  if (validParts.length === 1) {
    return formatSplitPdfName(0, 1, validParts[0].label);
  }
  return 'mellowbind-split.zip';
}

interface BuildCache {
  loadedPdfs: Map<string, PDFDocument>;
}

async function buildSinglePdfBytes(
  items: PageItem[],
  options: ExportOptions,
  cache?: BuildCache,
): Promise<{ bytes: Uint8Array; pageCount: number }> {
  const usedSourceIds = new Set<string>();
  const outDoc = await PDFDocument.create({
    updateMetadata: !options.scrubMetadata,
  });
  const loadedPdfs = cache?.loadedPdfs ?? new Map<string, PDFDocument>();
  const embeddedImages = new Map<string, PDFImage>();

  for (const item of items) {
    const source = store.sources.get(item.sourceId);
    if (!source) continue;

    if (source.kind === 'pdf') {
      let srcDoc = loadedPdfs.get(source.id);
      if (!srcDoc) {
        try {
          srcDoc = await PDFDocument.load(source.bytes, {
            ignoreEncryption: false,
          });
        } catch (err) {
          if (isPasswordError(err)) {
            throw new Error(`"${source.name}" is encrypted and cannot be exported.`);
          }
          throw new Error(`Failed to read "${source.name}" during PDF export.`);
        }

        if (options.flattenForms) {
          // AGENTS.md invariant: flatten AcroForms inside try/catch BEFORE copyPages().
          try {
            srcDoc.getForm().flatten();
          } catch {
            // Document has no AcroForm or contains non-flattenable fields; continue safely.
          }
        }

        loadedPdfs.set(source.id, srcDoc);
      }

      if (item.pageIndex < 0 || item.pageIndex >= srcDoc.getPageCount()) {
        throw new Error(
          `Page ${item.pageIndex + 1} of "${source.name}" is out of range and cannot be exported.`,
        );
      }

      let copiedPage;
      try {
        [copiedPage] = await outDoc.copyPages(srcDoc, [item.pageIndex]);
      } catch {
        throw new Error(`Failed to copy page ${item.pageIndex + 1} from "${source.name}".`);
      }

      // AGENTS.md invariant: rotation is additive modulo 360.
      const totalRotation = normalizeRotation(copiedPage.getRotation().angle + item.rotation);
      copiedPage.setRotation(degrees(totalRotation));
      outDoc.addPage(copiedPage);
      usedSourceIds.add(source.id);
    } else {
      let pdfImage = embeddedImages.get(source.id);
      if (!pdfImage) {
        const mime = detectImageMime(source.bytes) ?? source.mimeType;
        try {
          pdfImage =
            mime === 'image/png'
              ? await outDoc.embedPng(source.bytes)
              : await outDoc.embedJpg(source.bytes);
        } catch {
          throw new Error(`Failed to embed image "${source.name}" into PDF.`);
        }
        if (pdfImage.width < 1 || pdfImage.height < 1) {
          throw new Error(`Image "${source.name}" has invalid dimensions.`);
        }
        embeddedImages.set(source.id, pdfImage);
      }

      const page = outDoc.addPage([pdfImage.width, pdfImage.height]);
      page.drawImage(pdfImage, {
        x: 0,
        y: 0,
        width: pdfImage.width,
        height: pdfImage.height,
      });
      if (item.rotation !== 0) {
        page.setRotation(degrees(normalizeRotation(item.rotation)));
      }
      usedSourceIds.add(source.id);
    }
  }

  const pageCount = outDoc.getPageCount();
  if (pageCount === 0) {
    throw new Error('None of the selected pages are available to export.');
  }

  if (options.scrubMetadata) {
    outDoc.setTitle('');
    outDoc.setAuthor('');
    outDoc.setSubject('');
    outDoc.setKeywords([]);
    outDoc.setProducer('');
    outDoc.setCreator('');
    outDoc.setCreationDate(new Date(0));
    outDoc.setModificationDate(new Date(0));
  } else if (usedSourceIds.size === 1) {
    const [onlySourceId] = usedSourceIds;
    const onlySource = store.sources.get(onlySourceId);
    const meta = onlySource?.metadata;
    if (meta && !meta.unreadableReason) {
      if (meta.title) outDoc.setTitle(meta.title);
      if (meta.author) outDoc.setAuthor(meta.author);
      if (meta.subject) outDoc.setSubject(meta.subject);
      const cleanKeywords = meta.keywords?.map((k) => k.trim()).filter(Boolean);
      if (cleanKeywords && cleanKeywords.length > 0) outDoc.setKeywords(cleanKeywords);
      if (meta.creator) outDoc.setCreator(meta.creator);
      if (meta.producer) outDoc.setProducer(meta.producer);
      if (meta.creationDate) {
        const d = new Date(meta.creationDate);
        if (!Number.isNaN(d.getTime())) {
          try {
            outDoc.setCreationDate(d);
          } catch {
            // Skip invalid creation date values safely.
          }
        }
      }
      if (meta.modificationDate) {
        const d = new Date(meta.modificationDate);
        if (!Number.isNaN(d.getTime())) {
          try {
            outDoc.setModificationDate(d);
          } catch {
            // Skip invalid modification date values safely.
          }
        }
      }
    }
  }

  const bytes = await outDoc.save();
  return { bytes, pageCount };
}

export async function exportPdf(
  items: PageItem[],
  options: ExportOptions,
  mode: 'all' | 'selected',
  customName?: string,
): Promise<ExportPdfResult> {
  if (items.length === 0) {
    throw new Error('No pages to export.');
  }

  const built = await buildSinglePdfBytes(items, options);
  const filename = resolveExportFilename(customName, getDefaultPdfFilename(items, mode), '.pdf');
  const blob = new Blob([new Uint8Array(built.bytes)], { type: 'application/pdf' });
  triggerDownload(blob, filename);

  return {
    pageCount: built.pageCount,
    filename,
  };
}

function createZipBlob(entries: Record<string, Uint8Array>): Promise<Blob> {
  if (Object.keys(entries).length === 0) {
    return Promise.reject(new Error('No files were generated for the ZIP archive.'));
  }
  return new Promise((resolve, reject) => {
    zip(entries, { level: 0 }, (err, data) => {
      if (err) reject(err);
      else resolve(new Blob([new Uint8Array(data)], { type: 'application/zip' }));
    });
  });
}

export async function exportSplitPdfs(
  parts: ExportSplitInput[],
  options: ExportOptions,
  onProgress?: (current: number, total: number) => void,
  customName?: string,
): Promise<ExportSplitResult> {
  const validParts = parts.filter((part) => part.items.length > 0);
  if (validParts.length === 0) {
    throw new Error('No split parts to export.');
  }

  // Share parsed pdf-lib source documents across all output PDFs.
  const cache: BuildCache = { loadedPdfs: new Map() };
  let totalPages = 0;

  if (validParts.length === 1) {
    const part = validParts[0];
    onProgress?.(1, 1);
    const built = await buildSinglePdfBytes(part.items, options, cache);
    const filename = resolveExportFilename(
      customName,
      formatSplitPdfName(0, 1, part.label),
      '.pdf',
    );
    triggerDownload(new Blob([new Uint8Array(built.bytes)], { type: 'application/pdf' }), filename);
    return {
      partCount: 1,
      totalPages: built.pageCount,
      filename,
      isZip: false,
    };
  }

  const entries: Record<string, Uint8Array> = {};
  const usedNames = new Set<string>();
  for (let i = 0; i < validParts.length; i += 1) {
    const part = validParts[i];
    onProgress?.(i + 1, validParts.length);
    const built = await buildSinglePdfBytes(part.items, options, cache);
    const rawName = formatSplitPdfName(i, validParts.length, part.label);
    const entryName = uniqueZipEntryName(usedNames, rawName);
    entries[entryName] = new Uint8Array(built.bytes);
    totalPages += built.pageCount;
  }

  const filename = resolveExportFilename(customName, 'mellowbind-split.zip', '.zip');
  const zipBlob = await createZipBlob(entries);
  triggerDownload(zipBlob, filename);

  return {
    partCount: validParts.length,
    totalPages,
    filename,
    isZip: true,
  };
}
