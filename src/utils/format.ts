import type { PdfMetadata } from '../types';

let fallbackCounter = 0;

export function createId(prefix: string): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}-${crypto.randomUUID()}`;
  }
  fallbackCounter += 1;
  return `${prefix}-${Date.now().toString(36)}-${fallbackCounter}`;
}

const MAX_BASE_NAME_LENGTH = 80;
const WINDOWS_RESERVED_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;

export function sanitizeBaseName(filename: string): string {
  const withoutExt = filename.replace(/\.[^.]+$/, '');
  const folded = withoutExt.normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  let cleaned = folded
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/-+/g, '-')
    .replace(/^[-_.]+|[-_.]+$/g, '');

  if (cleaned.length > MAX_BASE_NAME_LENGTH) {
    cleaned = cleaned.slice(0, MAX_BASE_NAME_LENGTH).replace(/^[-_.]+|[-_.]+$/g, '');
  }

  if (!cleaned) return 'page';
  if (WINDOWS_RESERVED_RE.test(cleaned)) {
    const dotIdx = cleaned.indexOf('.');
    const stem = dotIdx === -1 ? cleaned : cleaned.slice(0, dotIdx);
    const rest = dotIdx === -1 ? '' : cleaned.slice(dotIdx);
    cleaned = `${stem}-file${rest}`;
    if (cleaned.length > MAX_BASE_NAME_LENGTH) {
      cleaned = cleaned.slice(0, MAX_BASE_NAME_LENGTH).replace(/^[-_.]+|[-_.]+$/g, '');
    }
  }
  return cleaned;
}

/**
 * Ensures every filename inserted into a ZIP archive is unique (case-insensitively
 * for Windows/macOS safety), appending -2, -3, ... before the extension on collision.
 */
export function uniqueZipEntryName(usedNames: Set<string>, candidate: string): string {
  const lower = candidate.toLowerCase();
  if (!usedNames.has(lower)) {
    usedNames.add(lower);
    return candidate;
  }

  const extMatch = candidate.match(/(\.[^.]+)$/);
  const ext = extMatch ? extMatch[1] : '';
  const stem = ext ? candidate.slice(0, -ext.length) : candidate;

  let suffix = 2;
  let unique = `${stem}-${suffix}${ext}`;
  while (usedNames.has(unique.toLowerCase())) {
    suffix += 1;
    unique = `${stem}-${suffix}${ext}`;
  }
  usedNames.add(unique.toLowerCase());
  return unique;
}

export function formatZipEntryName(
  orderIndex: number,
  total: number,
  sourceName: string,
  pageIndex: number,
  isImage: boolean,
): string {
  const padWidth = Math.max(2, String(total).length);
  const seq = String(orderIndex + 1).padStart(padWidth, '0');
  const base = sanitizeBaseName(sourceName);
  return isImage ? `${seq}-${base}.png` : `${seq}-${base}-p${pageIndex + 1}.png`;
}

export function formatSinglePngName(
  sourceName: string,
  pageIndex: number,
  isImage: boolean,
): string {
  const base = sanitizeBaseName(sourceName);
  return isImage ? `${base}.png` : `${base}-page-${pageIndex + 1}.png`;
}

export function formatSplitPdfName(
  groupIndex: number,
  totalGroups: number,
  label?: string,
): string {
  const padWidth = Math.max(2, String(totalGroups).length);
  const seq = String(groupIndex + 1).padStart(padWidth, '0');
  const cleanLabel = label ? `-${sanitizeBaseName(label)}` : '';
  return `mellowbind-part-${seq}${cleanLabel}.pdf`;
}

/**
 * Resolves an optional user-supplied export filename against a default name and target extension.
 * Strips at most one trailing .pdf/.png/.zip before sanitizing while preserving dotted names like v2.1.
 */
export function resolveExportFilename(
  customName: string | undefined,
  defaultFilename: string,
  ext: '.pdf' | '.png' | '.zip',
): string {
  const trimmed = customName?.trim() ?? '';
  if (!trimmed) return defaultFilename;
  const stripped = trimmed.replace(/\.(pdf|png|zip)$/i, '').trim();
  if (!stripped) return defaultFilename;
  const base = sanitizeBaseName(`${stripped}._`);
  return `${base}${ext}`;
}

export interface ParsedPageRange {
  label: string;
  /** Zero-based page indices. */
  indices: number[];
}

/**
 * Parses comma-separated 1-based page ranges like "1-3, 4-5, 7" into groups.
 * Returns either groups or a concise user-facing error message.
 */
export function parseRangeGroups(
  spec: string,
  maxPages: number,
): { groups: ParsedPageRange[]; error?: string } {
  const trimmed = spec.trim();
  if (!trimmed) {
    return { groups: [], error: 'Enter at least one range (for example: 1-2, 3-4).' };
  }
  const pageLimit = Number.isFinite(maxPages) ? Math.floor(maxPages) : 0;
  if (pageLimit < 1) {
    return { groups: [], error: 'No pages are available.' };
  }

  const tokens = trimmed
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

  if (tokens.length === 0) {
    return { groups: [], error: 'Enter at least one range (for example: 1-2, 3-4).' };
  }

  const groups: ParsedPageRange[] = [];
  for (const token of tokens) {
    const match = token.match(/^(\d+)(?:\s*[-\u2013]\s*(\d+))?$/);
    if (!match) {
      return { groups: [], error: `Invalid range "${token}". Use formats like 1-3 or 5.` };
    }
    const start = Number.parseInt(match[1], 10);
    const end = match[2] ? Number.parseInt(match[2], 10) : start;

    if (
      !Number.isSafeInteger(start) ||
      !Number.isSafeInteger(end) ||
      start < 1 ||
      end < 1 ||
      start > pageLimit ||
      end > pageLimit
    ) {
      return {
        groups: [],
        error: `Range "${token}" is out of bounds (available pages: 1–${pageLimit}).`,
      };
    }

    const indices: number[] = [];
    if (start <= end) {
      for (let p = start; p <= end; p += 1) indices.push(p - 1);
    } else {
      for (let p = start; p >= end; p -= 1) indices.push(p - 1);
    }

    const label = start === end ? `p${start}` : `p${start}-${end}`;
    groups.push({ label, indices });
  }

  return { groups };
}

/**
 * Parses a flat unique set of 1-based page indices like "1-3, 5" for filtering a single file.
 */
export function parsePageSelection(
  spec: string,
  maxPages: number,
): { indices: number[]; error?: string } {
  const { groups, error } = parseRangeGroups(spec, maxPages);
  if (error) return { indices: [], error };

  const unique: number[] = [];
  const seen = new Set<number>();
  for (const group of groups) {
    for (const idx of group.indices) {
      if (seen.has(idx)) continue;
      seen.add(idx);
      unique.push(idx);
    }
  }
  return { indices: unique };
}

export function formatMetadataDate(iso?: string): string {
  if (!iso) return '';
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return date.toISOString().replace('T', ' ').slice(0, 19) + ' UTC';
}

export interface MetadataFieldEntry {
  key: string;
  label: string;
  value: string;
}

export function getPopulatedMetadataFields(meta?: PdfMetadata): MetadataFieldEntry[] {
  if (!meta) return [];
  const entries: MetadataFieldEntry[] = [];
  const push = (key: string, label: string, value?: string) => {
    const trimmed = value?.trim();
    if (trimmed) entries.push({ key, label, value: trimmed });
  };

  push('title', 'Title', meta.title);
  push('author', 'Author', meta.author);
  push('subject', 'Subject', meta.subject);
  if (meta.keywords && meta.keywords.length > 0) {
    push(
      'keywords',
      'Keywords',
      meta.keywords
        .map((entry) => entry.trim())
        .filter(Boolean)
        .join(', '),
    );
  }
  push('creator', 'Creator', meta.creator);
  push('producer', 'Producer', meta.producer);
  push('creationDate', 'Creation Date', formatMetadataDate(meta.creationDate));
  push('modificationDate', 'Modified Date', formatMetadataDate(meta.modificationDate));

  return entries;
}

export function normalizeRotation(angle: number): 0 | 90 | 180 | 270 {
  const norm = ((Math.round(angle) % 360) + 360) % 360;
  if (norm === 90 || norm === 180 || norm === 270) return norm;
  return 0;
}

export function escapeHtml(value: string): string {
  return value
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}
