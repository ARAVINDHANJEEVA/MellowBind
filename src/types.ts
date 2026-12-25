import type { PDFDocumentProxy } from 'pdfjs-dist';

export type SourceKind = 'pdf' | 'image';
export type RotationAngle = 0 | 90 | 180 | 270;
export type WorkspaceMode = 'organize' | 'merge' | 'split';
export type ViewLayout = 'grid' | 'single';

export interface PdfMetadata {
  title?: string;
  author?: string;
  subject?: string;
  keywords?: string[];
  creator?: string;
  producer?: string;
  creationDate?: string;
  modificationDate?: string;
  unreadableReason?: string;
}

export interface SourceFile {
  id: string;
  name: string;
  kind: SourceKind;
  mimeType: string;
  /** Raw bytes stored once. Always pass bytes.slice() into PDF.js so this buffer is never detached. */
  bytes: Uint8Array;
  pageCount: number;
  naturalWidth?: number;
  naturalHeight?: number;
  /** Single tracked Blob URL for image previews; revoked on source eviction. */
  imageUrl?: string;
  /** Cached PDF.js document proxy so large PDFs are parsed once. */
  pdfDocPromise?: Promise<PDFDocumentProxy>;
  metadata?: PdfMetadata;
  metadataLoaded?: boolean;
  /** Assigned artisanal ribbon color index (0..5) for visual grouping across merged files. */
  accentIndex?: number;
}

export interface PageItem {
  uid: string;
  sourceId: string;
  pageIndex: number;
  rotation: RotationAngle;
  selected: boolean;
}

export interface ExportOptions {
  scrubMetadata: boolean;
  flattenForms: boolean;
}

export interface UndoEntry {
  label: string;
  items: PageItem[];
  splitAfterUids: string[];
}

export type ToastTone = 'info' | 'success' | 'warning' | 'error';

export type StoreEvent =
  | 'init'
  | 'items'
  | 'reorder'
  | 'selection'
  | 'rotation'
  | 'options'
  | 'metadata'
  | 'export'
  | 'undo'
  | 'mode'
  | 'layout'
  | 'splits';

export const SOURCE_ACCENTS = [
  { dot: '#1F564A', bg: '#DCECE6', text: '#164037', label: 'Emerald' },
  { dot: '#C46042', bg: '#F9EAE4', text: '#914129', label: 'Terracotta' },
  { dot: '#C2822A', bg: '#F7EFE0', text: '#875714', label: 'Honey' },
  { dot: '#3E657A', bg: '#E3EEF3', text: '#2B4959', label: 'Slate' },
  { dot: '#7A4F6B', bg: '#F3E9F0', text: '#57354B', label: 'Plum' },
  { dot: '#5E723C', bg: '#ECF1E3', text: '#425128', label: 'Moss' },
] as const;
