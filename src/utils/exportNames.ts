import { store } from '../state/store';
import type { PageItem } from '../types';
import { formatSinglePngName, formatSplitPdfName, sanitizeBaseName } from './format';

export interface ExportSplitInput {
  label: string;
  items: PageItem[];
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
