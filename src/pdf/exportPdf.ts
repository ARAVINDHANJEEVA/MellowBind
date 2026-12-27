import { zip } from 'fflate';
import {
  PDFDocument,
  PDFName,
  PDFRef,
  PDFStream,
  type PDFContext,
  type PDFDict,
  type PDFImage,
  type PDFPage,
  degrees,
} from 'pdf-lib';
import { store } from '../state/store';
import { detectImageMime, isPasswordError } from './ingest';
import type { ExportOptions, PageItem } from '../types';
import { triggerDownload } from '../utils/download';
import { getDefaultPdfFilename, type ExportSplitInput } from '../utils/exportNames';
import {
  formatSplitPdfName,
  normalizeRotation,
  resolveExportFilename,
  uniqueZipEntryName,
} from '../utils/format';

export {
  getDefaultPdfFilename,
  getDefaultSplitFilename,
  type ExportSplitInput,
} from '../utils/exportNames';

export interface ExportPdfResult {
  pageCount: number;
  filename: string;
}

export interface ExportSplitResult {
  partCount: number;
  totalPages: number;
  filename: string;
  isZip: boolean;
}

interface BuildCache {
  loadedPdfs: Map<string, PDFDocument>;
}

const MAX_PDF_PAGE_DIM = 14_400; // PDF 1.7 practical MediaBox limit (200 in at 72 pt/in)
const MAX_ERROR_NAME_LENGTH = 120;
const UNSAFE_NAME_RE = /[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g;

const METADATA_KEY = PDFName.of('Metadata');
const PIECE_INFO_KEY = PDFName.of('PieceInfo');
const LAST_MODIFIED_KEY = PDFName.of('LastModified');
const TYPE_KEY = PDFName.of('Type');
const SUBTYPE_KEY = PDFName.of('Subtype');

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

function isXmpMetadataStream(obj: unknown): boolean {
  if (!(obj instanceof PDFStream)) return false;
  try {
    const typeName = obj.dict.lookupMaybe(TYPE_KEY, PDFName)?.toString();
    const subtypeName = obj.dict.lookupMaybe(SUBTYPE_KEY, PDFName)?.toString();
    return typeName === '/Metadata' || subtypeName === '/XML';
  } catch {
    return false;
  }
}

/**
 * Removes XMP XML /Metadata streams, /PieceInfo application-private data, and
 * optionally /LastModified timestamps from a catalog or copied page dictionary.
 * When /Metadata is an indirect XMP stream created during copyPages, also drop
 * it from outDoc.context so raw XML authoring info cannot linger in the output.
 */
function stripDictPrivacyEntries(
  dict: PDFDict,
  context: PDFContext,
  includeLastModified: boolean,
): void {
  try {
    const metadataEntry = dict.get(METADATA_KEY);
    dict.delete(METADATA_KEY);
    if (metadataEntry instanceof PDFRef && isXmpMetadataStream(context.lookup(metadataEntry))) {
      context.delete(metadataEntry);
    }
  } catch {
    // Ignore malformed or absent /Metadata entries safely.
  }

  try {
    dict.delete(PIECE_INFO_KEY);
  } catch {
    // Ignore malformed or absent /PieceInfo entries safely.
  }

  if (includeLastModified) {
    try {
      dict.delete(LAST_MODIFIED_KEY);
    } catch {
      // Ignore malformed or absent /LastModified entries safely.
    }
  }
}

function setMetadataSafe(apply: () => void): void {
  try {
    apply();
  } catch {
    // Skip invalid or unsupported metadata field values safely.
  }
}

async function savePdfCompact(outDoc: PDFDocument): Promise<Uint8Array> {
  try {
    return await outDoc.save({
      useObjectStreams: true,
      addDefaultPage: false,
      updateFieldAppearances: false,
    });
  } catch {
    // Fallback to classic xref table serialization for maximum compatibility on quirky objects.
    return outDoc.save({
      useObjectStreams: false,
      addDefaultPage: false,
      updateFieldAppearances: false,
    });
  }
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

  try {
    for (const item of items) {
      const source = store.sources.get(item.sourceId);
      if (!source) continue;
      const safeName = safeErrorLabel(source.name);

      if (source.kind === 'pdf') {
        let srcDoc = loadedPdfs.get(source.id);
        if (!srcDoc) {
          if (source.bytes.byteLength === 0) {
            throw new Error(`"${safeName}" has no readable data and cannot be exported.`);
          }

          try {
            srcDoc = await PDFDocument.load(source.bytes, {
              ignoreEncryption: false,
              updateMetadata: false,
            });
          } catch (err) {
            if (isPasswordError(err)) {
              throw new Error(`"${safeName}" is encrypted and cannot be exported.`);
            }
            throw new Error(`Failed to read "${safeName}" during PDF export.`);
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
            `Page ${item.pageIndex + 1} of "${safeName}" is out of range and cannot be exported.`,
          );
        }

        let copiedPage: PDFPage | undefined;
        try {
          [copiedPage] = await outDoc.copyPages(srcDoc, [item.pageIndex]);
        } catch {
          throw new Error(`Failed to copy page ${item.pageIndex + 1} from "${safeName}".`);
        }

        if (!copiedPage) {
          throw new Error(`Failed to copy page ${item.pageIndex + 1} from "${safeName}".`);
        }

        if (options.scrubMetadata) {
          stripDictPrivacyEntries(copiedPage.node, outDoc.context, true);
        }

        // AGENTS.md invariant: rotation is additive modulo 360.
        const baseAngle = Number.isFinite(copiedPage.getRotation().angle)
          ? copiedPage.getRotation().angle
          : 0;
        const totalRotation = normalizeRotation(baseAngle + item.rotation);
        copiedPage.setRotation(degrees(totalRotation));
        outDoc.addPage(copiedPage);
        usedSourceIds.add(source.id);
      } else {
        let pdfImage = embeddedImages.get(source.id);
        if (!pdfImage) {
          // Always trust image magic bytes instead of file extensions.
          const mime = detectImageMime(source.bytes);
          if (!mime) {
            throw new Error(`"${safeName}" is not a valid JPG or PNG image.`);
          }
          try {
            pdfImage =
              mime === 'image/png'
                ? await outDoc.embedPng(source.bytes)
                : await outDoc.embedJpg(source.bytes);
          } catch {
            throw new Error(`Failed to embed image "${safeName}" into PDF.`);
          }
          if (
            !Number.isFinite(pdfImage.width) ||
            !Number.isFinite(pdfImage.height) ||
            pdfImage.width < 1 ||
            pdfImage.height < 1
          ) {
            throw new Error(`Image "${safeName}" has invalid dimensions.`);
          }
          embeddedImages.set(source.id, pdfImage);
        }

        const maxSide = Math.max(pdfImage.width, pdfImage.height);
        const boxScale = maxSide > MAX_PDF_PAGE_DIM ? MAX_PDF_PAGE_DIM / maxSide : 1;
        const pageWidth = pdfImage.width * boxScale;
        const pageHeight = pdfImage.height * boxScale;

        const page = outDoc.addPage([pageWidth, pageHeight]);
        page.drawImage(pdfImage, {
          x: 0,
          y: 0,
          width: pageWidth,
          height: pageHeight,
        });
        const rotation = normalizeRotation(item.rotation);
        if (rotation !== 0) {
          page.setRotation(degrees(rotation));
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
      stripDictPrivacyEntries(outDoc.catalog, outDoc.context, false);
    } else if (usedSourceIds.size === 1) {
      const [onlySourceId] = usedSourceIds;
      const onlySource = store.sources.get(onlySourceId);
      const meta = onlySource?.metadata;
      if (meta && !meta.unreadableReason) {
        const {
          title,
          author,
          subject,
          keywords,
          creator,
          producer,
          creationDate,
          modificationDate,
        } = meta;
        if (title) setMetadataSafe(() => outDoc.setTitle(title));
        if (author) setMetadataSafe(() => outDoc.setAuthor(author));
        if (subject) setMetadataSafe(() => outDoc.setSubject(subject));
        const cleanKeywords = keywords?.map((k) => k.trim()).filter(Boolean);
        if (cleanKeywords && cleanKeywords.length > 0) {
          setMetadataSafe(() => outDoc.setKeywords(cleanKeywords));
        }
        if (creator) setMetadataSafe(() => outDoc.setCreator(creator));
        if (producer) setMetadataSafe(() => outDoc.setProducer(producer));
        if (creationDate) {
          const d = new Date(creationDate);
          if (!Number.isNaN(d.getTime())) {
            setMetadataSafe(() => outDoc.setCreationDate(d));
          }
        }
        if (modificationDate) {
          const d = new Date(modificationDate);
          if (!Number.isNaN(d.getTime())) {
            setMetadataSafe(() => outDoc.setModificationDate(d));
          }
        }
      }
    }

    const bytes = await savePdfCompact(outDoc);
    return { bytes, pageCount };
  } finally {
    embeddedImages.clear();
    if (!cache) {
      loadedPdfs.clear();
    }
  }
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
    try {
      zip(entries, { level: 0 }, (err, data) => {
        if (err) reject(err);
        else resolve(new Blob([new Uint8Array(data)], { type: 'application/zip' }));
      });
    } catch (err) {
      reject(err);
    }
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

  // Share parsed pdf-lib source documents across all output PDFs, then release cleanly.
  const cache: BuildCache = { loadedPdfs: new Map() };
  let totalPages = 0;

  try {
    if (validParts.length === 1) {
      const part = validParts[0];
      onProgress?.(1, 1);
      const built = await buildSinglePdfBytes(part.items, options, cache);
      const filename = resolveExportFilename(
        customName,
        formatSplitPdfName(0, 1, part.label),
        '.pdf',
      );
      triggerDownload(
        new Blob([new Uint8Array(built.bytes)], { type: 'application/pdf' }),
        filename,
      );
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
      entries[entryName] = built.bytes;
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
  } finally {
    cache.loadedPdfs.clear();
  }
}
