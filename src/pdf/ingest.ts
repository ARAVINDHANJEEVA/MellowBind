import type { PDFDocumentProxy } from 'pdfjs-dist';
import { EncryptedPDFError, PDFDocument } from 'pdf-lib';
import { initPdfWorker, pdfjsLib } from './worker';
import { store } from '../state/store';
import type { PageItem, PdfMetadata, SourceFile } from '../types';
import { createId } from '../utils/format';

export interface IngestResult {
  addedFiles: number;
  addedPages: number;
  warnings: string[];
  errors: string[];
}

const MAX_FILE_BYTES = 500 * 1024 * 1024; // 500 MB safety ceiling against tab OOM
const MAX_PAGES_PER_FILE = 5000;
const MAX_PDF_IMAGE_PIXELS = 100_000_000; // 100 MP ceiling against decompression-bomb PDFs
const MAX_DISPLAY_NAME_LENGTH = 240;
const MAX_METADATA_FIELD_LENGTH = 1024;
const MIN_VALID_DATE_MS = Date.UTC(1, 0, 1);
const MAX_VALID_DATE_MS = Date.UTC(9999, 11, 31, 23, 59, 59);
const UNSAFE_CONTROL_BIDI_RE = /[\u0000-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]+/g;
const PDF_MAGIC = [0x25, 0x50, 0x44, 0x46, 0x2d]; // %PDF-
const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
const JPEG_MAGIC = [0xff, 0xd8, 0xff];

function sanitizeDisplayName(rawName: string, fallback: string): string {
  const cleaned = rawName
    .replace(/[\r\n\t]+/g, ' ')
    .replace(UNSAFE_CONTROL_BIDI_RE, '')
    .trim();
  if (!cleaned) return fallback;
  return cleaned.length > MAX_DISPLAY_NAME_LENGTH
    ? `${cleaned.slice(0, MAX_DISPLAY_NAME_LENGTH - 1)}…`
    : cleaned;
}

function sanitizeMetadataText(raw: string | undefined): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const cleaned = raw
    .replace(/[\r\n\t]+/g, ' ')
    .replace(UNSAFE_CONTROL_BIDI_RE, '')
    .replace(/\s{2,}/g, ' ')
    .trim();
  if (!cleaned) return undefined;
  return cleaned.length > MAX_METADATA_FIELD_LENGTH
    ? `${cleaned.slice(0, MAX_METADATA_FIELD_LENGTH - 1)}…`
    : cleaned;
}

function sanitizeMetadataDate(date: Date | undefined): string | undefined {
  if (!(date instanceof Date)) return undefined;
  const ms = date.getTime();
  if (!Number.isFinite(ms) || ms < MIN_VALID_DATE_MS || ms > MAX_VALID_DATE_MS) {
    return undefined;
  }
  return readSafe(() => date.toISOString());
}

export function hasPdfHeader(bytes: Uint8Array): boolean {
  const searchEnd = Math.min(bytes.byteLength, 1024) - PDF_MAGIC.length;
  for (let i = 0; i <= searchEnd; i += 1) {
    let matched = true;
    for (let j = 0; j < PDF_MAGIC.length; j += 1) {
      if (bytes[i + j] !== PDF_MAGIC[j]) {
        matched = false;
        break;
      }
    }
    if (matched) return true;
  }
  return false;
}

export function detectImageMime(bytes: Uint8Array): 'image/png' | 'image/jpeg' | null {
  if (bytes.byteLength >= PNG_MAGIC.length) {
    let isPng = true;
    for (let i = 0; i < PNG_MAGIC.length; i += 1) {
      if (bytes[i] !== PNG_MAGIC[i]) {
        isPng = false;
        break;
      }
    }
    if (isPng) return 'image/png';
  }

  if (bytes.byteLength >= JPEG_MAGIC.length) {
    let isJpeg = true;
    for (let i = 0; i < JPEG_MAGIC.length; i += 1) {
      if (bytes[i] !== JPEG_MAGIC[i]) {
        isJpeg = false;
        break;
      }
    }
    if (isJpeg) return 'image/jpeg';
  }

  return null;
}

function classifyFile(file: File): { kind: 'pdf' | 'image'; mimeType: string } | null {
  const lower = file.name.toLowerCase();
  if (file.type === 'application/pdf' || lower.endsWith('.pdf')) {
    return { kind: 'pdf', mimeType: 'application/pdf' };
  }
  if (file.type === 'image/jpeg' || lower.endsWith('.jpg') || lower.endsWith('.jpeg')) {
    return { kind: 'image', mimeType: 'image/jpeg' };
  }
  if (file.type === 'image/png' || lower.endsWith('.png')) {
    return { kind: 'image', mimeType: 'image/png' };
  }
  return null;
}

export function isPasswordError(err: unknown): boolean {
  if (!err || typeof err !== 'object') return false;
  if (err instanceof EncryptedPDFError) return true;
  const name = 'name' in err ? String(err.name) : '';
  const message = 'message' in err ? String(err.message).toLowerCase() : '';
  return (
    name === 'PasswordException' ||
    name === 'EncryptedPDFError' ||
    message.includes('password') ||
    message.includes('encrypted')
  );
}

/**
 * Always slice the canonical Uint8Array before handing it to PDF.js because
 * PDF.js transfers/detaches the underlying ArrayBuffer into its Web Worker.
 */
export function getPdfDocumentProxy(source: SourceFile): Promise<PDFDocumentProxy> {
  if (!source.pdfDocPromise) {
    initPdfWorker();
    const dataCopy = source.bytes.slice();
    const loadingTask = pdfjsLib.getDocument({
      data: dataCopy,
      // Strict local-only hardening under connect-src 'none'.
      isEvalSupported: false,
      enableXfa: false,
      useWorkerFetch: false,
      disableFontFace: false,
      maxImageSize: MAX_PDF_IMAGE_PIXELS,
      verbosity: 0,
    });
    source.pdfDocPromise = loadingTask.promise.catch((err) => {
      source.pdfDocPromise = undefined;
      void loadingTask.destroy().catch(() => {
        // Task may already be torn down on early failure.
      });
      throw err;
    });
  }
  return source.pdfDocPromise;
}

function readSafe<T>(fn: () => T): T | undefined {
  try {
    return fn();
  } catch {
    return undefined;
  }
}

async function inspectPdfMetadata(source: SourceFile): Promise<void> {
  if (store.sources.get(source.id) !== source) return;
  try {
    const doc = await PDFDocument.load(source.bytes, {
      updateMetadata: false,
      ignoreEncryption: false,
    });

    if (store.sources.get(source.id) !== source) return;

    const rawKeywords = sanitizeMetadataText(readSafe(() => doc.getKeywords()));

    const metadata: PdfMetadata = {
      title: sanitizeMetadataText(readSafe(() => doc.getTitle())),
      author: sanitizeMetadataText(readSafe(() => doc.getAuthor())),
      subject: sanitizeMetadataText(readSafe(() => doc.getSubject())),
      keywords: rawKeywords ? [rawKeywords] : undefined,
      creator: sanitizeMetadataText(readSafe(() => doc.getCreator())),
      producer: sanitizeMetadataText(readSafe(() => doc.getProducer())),
      creationDate: sanitizeMetadataDate(readSafe(() => doc.getCreationDate())),
      modificationDate: sanitizeMetadataDate(readSafe(() => doc.getModificationDate())),
    };

    readSafe(() => store.updateSourceMetadata(source.id, metadata));
  } catch (err) {
    if (store.sources.get(source.id) !== source) return;
    const metadata: PdfMetadata = {
      unreadableReason: isPasswordError(err)
        ? 'Encrypted metadata — cannot be inspected or edited with pdf-lib.'
        : 'Could not read document metadata.',
    };
    readSafe(() => store.updateSourceMetadata(source.id, metadata));
  }
}

async function loadImageDimensions(url: string): Promise<{ width: number; height: number }> {
  const img = new Image();
  img.decoding = 'async';
  try {
    await new Promise<void>((resolve, reject) => {
      img.onload = () => resolve();
      img.onerror = () => reject(new Error('Image decode failed'));
      img.src = url;
    });
    const width = img.naturalWidth;
    const height = img.naturalHeight;
    if (!Number.isFinite(width) || !Number.isFinite(height) || width < 1 || height < 1) {
      throw new Error('Image has invalid dimensions');
    }
    return { width, height };
  } finally {
    img.onload = null;
    img.onerror = null;
    img.src = '';
  }
}

export async function ingestFiles(fileList: FileList | File[]): Promise<IngestResult> {
  const files = Array.from(fileList);
  const newSources: SourceFile[] = [];
  const newItems: PageItem[] = [];
  const warnings: string[] = [];
  const errors: string[] = [];
  const pendingMetadata: SourceFile[] = [];

  for (const file of files) {
    const classified = classifyFile(file);
    const fallbackName =
      classified?.kind === 'pdf'
        ? 'document.pdf'
        : classified?.kind === 'image'
          ? 'image'
          : 'file';
    const displayName = sanitizeDisplayName(file.name, fallbackName);

    if (!classified) {
      warnings.push(`Skipped "${displayName}" — only PDF, JPG, and PNG files are supported.`);
      continue;
    }

    if (file.size === 0) {
      errors.push(`"${displayName}" is empty and was skipped.`);
      continue;
    }

    if (file.size > MAX_FILE_BYTES) {
      errors.push(`"${displayName}" exceeds the 500 MB local safety limit and was skipped.`);
      continue;
    }

    try {
      const arrayBuffer = await file.arrayBuffer();
      const bytes = new Uint8Array(arrayBuffer);

      if (bytes.byteLength === 0) {
        errors.push(`"${displayName}" is empty and was skipped.`);
        continue;
      }

      if (classified.kind === 'pdf') {
        if (!hasPdfHeader(bytes)) {
          errors.push(`"${displayName}" is not a valid PDF file and was skipped.`);
          continue;
        }

        const source: SourceFile = {
          id: createId('src'),
          name: displayName,
          kind: 'pdf',
          mimeType: 'application/pdf',
          bytes,
          pageCount: 0,
        };

        try {
          const proxy = await getPdfDocumentProxy(source);
          source.pageCount = proxy.numPages;

          if (!Number.isInteger(source.pageCount) || source.pageCount < 1) {
            source.pdfDocPromise = undefined;
            void proxy.destroy().catch(() => {});
            errors.push(`"${displayName}" has no pages and was skipped.`);
            continue;
          }

          if (source.pageCount > MAX_PAGES_PER_FILE) {
            source.pdfDocPromise = undefined;
            void proxy.destroy().catch(() => {});
            errors.push(
              `"${displayName}" has ${source.pageCount} pages (safety limit: ${MAX_PAGES_PER_FILE}) and was skipped.`,
            );
            continue;
          }

          newSources.push(source);
          pendingMetadata.push(source);

          for (let pageIndex = 0; pageIndex < source.pageCount; pageIndex += 1) {
            newItems.push({
              uid: createId('pg'),
              sourceId: source.id,
              pageIndex,
              rotation: 0,
              selected: false,
            });
          }
        } catch (err) {
          source.pdfDocPromise = undefined;
          if (isPasswordError(err)) {
            errors.push(`"${displayName}" is password-protected and was skipped.`);
          } else {
            errors.push(`Could not open "${displayName}". It may be corrupted or unsupported.`);
          }
        }
      } else {
        const detectedMime = detectImageMime(bytes);
        if (!detectedMime) {
          errors.push(`"${displayName}" is not a valid JPG or PNG image and was skipped.`);
          continue;
        }

        const blob = new Blob([bytes], { type: detectedMime });
        const imageUrl = URL.createObjectURL(blob);
        try {
          const { width, height } = await loadImageDimensions(imageUrl);
          const source: SourceFile = {
            id: createId('src'),
            name: displayName,
            kind: 'image',
            mimeType: detectedMime,
            bytes,
            pageCount: 1,
            naturalWidth: width,
            naturalHeight: height,
            imageUrl,
          };
          newSources.push(source);
          newItems.push({
            uid: createId('pg'),
            sourceId: source.id,
            pageIndex: 0,
            rotation: 0,
            selected: false,
          });
        } catch {
          URL.revokeObjectURL(imageUrl);
          errors.push(`Could not decode image "${displayName}".`);
        }
      }
    } catch {
      errors.push(`Could not read "${displayName}".`);
    }
  }

  if (newSources.length > 0 && newItems.length > 0) {
    store.addSourcesAndItems(newSources, newItems);
    // Inspect metadata asynchronously so large drops render immediately.
    for (const pdfSource of pendingMetadata) {
      void inspectPdfMetadata(pdfSource).catch(() => {
        // Metadata inspection is strictly best-effort and must never surface unhandled rejections.
      });
    }
  }

  return {
    addedFiles: newSources.length,
    addedPages: newItems.length,
    warnings,
    errors,
  };
}
