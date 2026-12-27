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
const MAX_ZIP_STEM_LENGTH = 120;
const MAX_RANGE_SPEC_LENGTH = 4000;
const MAX_RANGE_TOKENS = 200;
const MAX_RANGE_DIGITS = 9;
const MAX_EXPANDED_RANGE_PAGES = 20_000;
const WINDOWS_RESERVED_RE = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i;
const UNSAFE_TEXT_RE =
  /[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f\u200e\u200f\u202a-\u202e\u2066-\u2069]/g;

/**
 * Strips ASCII control characters and Unicode bidi directionality/override
 * characters to prevent deceptive filename and PDF metadata spoofing.
 */
export function stripUnsafeText(value: string): string {
  return value.replace(UNSAFE_TEXT_RE, '');
}

function cleanDisplayText(value: string): string {
  return stripUnsafeText(value).replace(/[\r\n\t]+/g, ' ').trim();
}

function getBaseSegment(value: string): string {
  const parts = value.split(/[\\/]/);
  for (let i = parts.length - 1; i >= 0; i -= 1) {
    if (parts[i].trim().length > 0) return parts[i];
  }
  return '';
}

function sanitizeStem(raw: string, maxLength: number): string {
  const folded = stripUnsafeText(raw).normalize('NFKD').replace(/[\u0300-\u036f]/g, '');
  let cleaned = folded
    .trim()
    .replace(/[^a-zA-Z0-9._-]+/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/-+/g, '-')
    .replace(/^[-_.]+|[-_.]+$/g, '');

  if (cleaned.length > maxLength) {
    cleaned = cleaned.slice(0, maxLength).replace(/^[-_.]+|[-_.]+$/g, '');
  }

  if (!cleaned) return '';
  if (WINDOWS_RESERVED_RE.test(cleaned)) {
    const dotIdx = cleaned.indexOf('.');
    const stem = dotIdx === -1 ? cleaned : cleaned.slice(0, dotIdx);
    const rest = dotIdx === -1 ? '' : cleaned.slice(dotIdx);
    cleaned = `${stem}-file${rest}`;
    if (cleaned.length > maxLength) {
      cleaned = cleaned.slice(0, maxLength).replace(/^[-_.]+|[-_.]+$/g, '');
    }
  }
  return cleaned;
}

function stripTrailingExportExtensions(value: string): string {
  let result = value.replace(/[. ]+$/, '');
  while (/\.(pdf|png|zip)$/i.test(result)) {
    result = result.replace(/\.(pdf|png|zip)$/i, '').replace(/[. ]+$/, '');
  }
  return result;
}

export function sanitizeBaseName(filename: string): string {
  const baseSegment = getBaseSegment(stripUnsafeText(filename)).replace(/[. ]+$/, '');
  const withoutExt = baseSegment.replace(/\.[^.]+$/, '');
  return sanitizeStem(withoutExt, MAX_BASE_NAME_LENGTH) || 'page';
}

/**
 * Ensures every filename inserted into a ZIP archive is sanitized and unique
 * (case-insensitively for Windows/macOS safety), appending -2, -3, ... before
 * the extension on collision.
 */
export function uniqueZipEntryName(usedNames: Set<string>, candidate: string): string {
  const baseSegment = getBaseSegment(stripUnsafeText(candidate)).replace(/[. ]+$/, '');
  const extMatch = baseSegment.match(/(\.[a-zA-Z0-9]{1,16})$/);
  const ext = extMatch ? extMatch[1] : '';
  const rawStem = ext ? baseSegment.slice(0, -ext.length) : baseSegment;
  const stem = sanitizeStem(rawStem, MAX_ZIP_STEM_LENGTH) || 'page';
  const safeCandidate = `${stem}${ext}`;

  const lower = safeCandidate.toLowerCase();
  if (!usedNames.has(lower)) {
    usedNames.add(lower);
    return safeCandidate;
  }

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
  const sanitizedLabel = label ? sanitizeStem(label, MAX_BASE_NAME_LENGTH) : '';
  const cleanLabel = sanitizedLabel ? `-${sanitizedLabel}` : '';
  return `mellowbind-part-${seq}${cleanLabel}.pdf`;
}

/**
 * Resolves an optional user-supplied export filename against a default name and target extension.
 * Strips repeated trailing .pdf/.png/.zip suffixes before sanitizing while preserving dotted names like v2.1.
 */
export function resolveExportFilename(
  customName: string | undefined,
  defaultFilename: string,
  ext: '.pdf' | '.png' | '.zip',
): string {
  if (!customName) return defaultFilename;
  const baseSegment = getBaseSegment(stripUnsafeText(customName));
  if (!baseSegment) return defaultFilename;
  const stripped = stripTrailingExportExtensions(baseSegment);
  if (!stripped) return defaultFilename;
  const stem = sanitizeStem(stripped, MAX_BASE_NAME_LENGTH);
  if (!stem) return defaultFilename;
  return `${stem}${ext}`;
}

export interface ParsedPageRange {
  label: string;
  /** Zero-based page indices. */
  indices: number[];
}

interface ParsedRangeBounds {
  label: string;
  start: number;
  end: number;
}

function parseRangeTokens(
  spec: string,
  maxPages: number,
): { pageLimit: number; ranges: ParsedRangeBounds[]; error?: string } {
  const cleaned = cleanDisplayText(spec);
  if (!cleaned) {
    return {
      pageLimit: 0,
      ranges: [],
      error: 'Enter at least one range (for example: 1-2, 3-4).',
    };
  }
  if (cleaned.length > MAX_RANGE_SPEC_LENGTH) {
    return {
      pageLimit: 0,
      ranges: [],
      error: `Range list is too long (maximum ${MAX_RANGE_SPEC_LENGTH} characters).`,
    };
  }
  const pageLimit = Number.isFinite(maxPages) ? Math.floor(maxPages) : 0;
  if (pageLimit < 1) {
    return { pageLimit: 0, ranges: [], error: 'No pages are available.' };
  }

  const tokens = cleaned
    .split(',')
    .map((part) => part.trim())
    .filter(Boolean);

  if (tokens.length === 0) {
    return {
      pageLimit,
      ranges: [],
      error: 'Enter at least one range (for example: 1-2, 3-4).',
    };
  }
  if (tokens.length > MAX_RANGE_TOKENS) {
    return {
      pageLimit,
      ranges: [],
      error: `Too many ranges (maximum ${MAX_RANGE_TOKENS}).`,
    };
  }

  const ranges: ParsedRangeBounds[] = [];
  for (const token of tokens) {
    const safeToken = token.length > 32 ? `${token.slice(0, 32)}…` : token;
    const match = token.match(/^(\d+)(?:\s*[-\u2013]\s*(\d+))?$/);
    if (!match) {
      return {
        pageLimit,
        ranges: [],
        error: `Invalid range "${safeToken}". Use formats like 1-3 or 5.`,
      };
    }
    if (
      match[1].length > MAX_RANGE_DIGITS ||
      (match[2] && match[2].length > MAX_RANGE_DIGITS)
    ) {
      return {
        pageLimit,
        ranges: [],
        error: `Range "${safeToken}" is out of bounds (available pages: 1–${pageLimit}).`,
      };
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
        pageLimit,
        ranges: [],
        error: `Range "${safeToken}" is out of bounds (available pages: 1–${pageLimit}).`,
      };
    }

    const label = start === end ? `p${start}` : `p${start}-${end}`;
    ranges.push({ label, start, end });
  }

  return { pageLimit, ranges };
}

/**
 * Parses comma-separated 1-based page ranges like "1-3, 4-5, 7" into groups.
 * Returns either groups or a concise user-facing error message.
 */
export function parseRangeGroups(
  spec: string,
  maxPages: number,
): { groups: ParsedPageRange[]; error?: string } {
  const { pageLimit, ranges, error } = parseRangeTokens(spec, maxPages);
  if (error) return { groups: [], error };

  const maxExpanded = Math.min(Math.max(pageLimit * 2, 2000), MAX_EXPANDED_RANGE_PAGES);
  let totalExpanded = 0;

  const groups: ParsedPageRange[] = [];
  for (const range of ranges) {
    const span = Math.abs(range.end - range.start) + 1;
    if (totalExpanded + span > maxExpanded) {
      return {
        groups: [],
        error: `Selected ranges exceed the maximum limit (${maxExpanded} pages).`,
      };
    }
    totalExpanded += span;

    const indices: number[] = [];
    if (range.start <= range.end) {
      for (let p = range.start; p <= range.end; p += 1) indices.push(p - 1);
    } else {
      for (let p = range.start; p >= range.end; p -= 1) indices.push(p - 1);
    }

    groups.push({ label: range.label, indices });
  }

  return { groups };
}

/**
 * Parses a flat unique set of 1-based page indices like "1-3, 5" for filtering a single file.
 * Deduplicates directly during iteration so memory stays strictly O(maxPages).
 */
export function parsePageSelection(
  spec: string,
  maxPages: number,
): { indices: number[]; error?: string } {
  const { pageLimit, ranges, error } = parseRangeTokens(spec, maxPages);
  if (error) return { indices: [], error };

  const maxVisited = Math.min(Math.max(pageLimit * 4, 4000), MAX_EXPANDED_RANGE_PAGES * 2);
  let visited = 0;

  const unique: number[] = [];
  const seen = new Set<number>();
  for (const range of ranges) {
    if (seen.size >= pageLimit) break;
    const step = range.start <= range.end ? 1 : -1;
    for (let p = range.start; step > 0 ? p <= range.end : p >= range.end; p += step) {
      if (seen.size >= pageLimit) break;
      visited += 1;
      if (visited > maxVisited) {
        return {
          indices: [],
          error: 'Selection contains too many overlapping pages. Simplify the range list.',
        };
      }
      const idx = p - 1;
      if (seen.has(idx)) continue;
      seen.add(idx);
      unique.push(idx);
    }
  }
  return { indices: unique };
}

export function formatMetadataDate(iso?: string): string {
  if (!iso) return '';
  const cleaned = cleanDisplayText(iso);
  if (!cleaned) return '';
  const date = new Date(cleaned);
  if (Number.isNaN(date.getTime())) return cleaned;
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
    const cleaned = value ? cleanDisplayText(value) : '';
    if (cleaned) entries.push({ key, label, value: cleaned });
  };

  push('title', 'Title', meta.title);
  push('author', 'Author', meta.author);
  push('subject', 'Subject', meta.subject);
  if (meta.keywords && meta.keywords.length > 0) {
    push(
      'keywords',
      'Keywords',
      meta.keywords
        .map((entry) => cleanDisplayText(entry))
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
