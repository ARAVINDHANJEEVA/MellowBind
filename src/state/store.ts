import type {
  ExportOptions,
  PageItem,
  PdfMetadata,
  SourceFile,
  StoreEvent,
  UndoEntry,
  ViewLayout,
  WorkspaceMode,
} from '../types';
import { SOURCE_ACCENTS } from '../types';
import { createId, normalizeRotation, parsePageSelection, parseRangeGroups } from '../utils/format';

const MAX_UNDO_HISTORY = 30;

type Listener = (event: StoreEvent) => void;

function cloneItems(items: PageItem[]): PageItem[] {
  return items.map((item) => ({ ...item }));
}

export interface SplitGroup {
  index: number;
  startPage: number; // 1-based inclusive
  endPage: number; // 1-based inclusive
  label: string;
  items: PageItem[];
}

export interface SourceGroup {
  source: SourceFile;
  items: PageItem[];
}

class WorkbenchStore {
  readonly sources = new Map<string, SourceFile>();
  items: PageItem[] = [];
  mode: WorkspaceMode = 'organize';
  layout: ViewLayout = 'grid';
  splitAfterUids = new Set<string>();
  options: ExportOptions = {
    scrubMetadata: true,
    flattenForms: false,
  };
  exportBusy = false;
  exportStatus: string | null = null;

  private undoStack: UndoEntry[] = [];
  private listeners = new Set<Listener>();
  private lastSelectedUid: string | null = null;
  private nextAccent = 0;

  subscribe(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  private emit(event: StoreEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  private pushUndo(label: string): void {
    this.undoStack.push({
      label,
      items: cloneItems(this.items),
      splitAfterUids: Array.from(this.splitAfterUids),
    });
    if (this.undoStack.length > MAX_UNDO_HISTORY) {
      this.undoStack.shift();
      this.gcUnusedSources();
    }
  }

  private pruneSplitCuts(): void {
    const validUids = new Set(this.items.map((item) => item.uid));
    for (const uid of this.splitAfterUids) {
      if (!validUids.has(uid)) this.splitAfterUids.delete(uid);
    }
    const lastUid = this.items.at(-1)?.uid;
    if (lastUid) this.splitAfterUids.delete(lastUid);
  }

  private pruneSelectionAnchor(): void {
    if (!this.lastSelectedUid) return;
    if (!this.items.some((item) => item.uid === this.lastSelectedUid)) {
      this.lastSelectedUid = null;
    }
  }

  /**
   * Release PDF.js proxies and Blob URLs only once a source is referenced by
   * neither the current grid nor any snapshot in the Undo stack.
   */
  private gcUnusedSources(): void {
    const referenced = new Set<string>();
    for (const item of this.items) referenced.add(item.sourceId);
    for (const entry of this.undoStack) {
      for (const item of entry.items) referenced.add(item.sourceId);
    }

    for (const [id, source] of this.sources) {
      if (referenced.has(id)) continue;
      this.sources.delete(id);
      if (source.imageUrl) {
        const url = source.imageUrl;
        source.imageUrl = undefined;
        try {
          URL.revokeObjectURL(url);
        } catch {
          // URL may already have been revoked.
        }
      }
      if (source.pdfDocPromise) {
        const docPromise = source.pdfDocPromise;
        source.pdfDocPromise = undefined;
        void docPromise
          .then((doc) => doc.destroy())
          .catch(() => {
            // Proxy failed to open; nothing to destroy.
          });
      }
    }
  }

  get canUndo(): boolean {
    return this.undoStack.length > 0;
  }

  get nextUndoLabel(): string | null {
    return this.undoStack.at(-1)?.label ?? null;
  }

  get selectedCount(): number {
    let count = 0;
    for (const item of this.items) {
      if (item.selected) count += 1;
    }
    return count;
  }

  get activePdfSources(): SourceFile[] {
    const seen = new Set<string>();
    const list: SourceFile[] = [];
    for (const item of this.items) {
      if (seen.has(item.sourceId)) continue;
      seen.add(item.sourceId);
      const source = this.sources.get(item.sourceId);
      if (source && source.kind === 'pdf') list.push(source);
    }
    return list;
  }

  get activeSourceCount(): number {
    const seen = new Set<string>();
    for (const item of this.items) seen.add(item.sourceId);
    return seen.size;
  }

  getSelectedItems(): PageItem[] {
    return this.items.filter((item) => item.selected);
  }

  /** Returns active source files ordered by their first appearance in the grid. */
  getSourceGroups(): SourceGroup[] {
    const groups = new Map<string, PageItem[]>();
    const order: string[] = [];
    for (const item of this.items) {
      let bucket = groups.get(item.sourceId);
      if (!bucket) {
        bucket = [];
        groups.set(item.sourceId, bucket);
        order.push(item.sourceId);
      }
      bucket.push(item);
    }
    const result: SourceGroup[] = [];
    for (const id of order) {
      const source = this.sources.get(id);
      const items = groups.get(id);
      if (source && items) result.push({ source, items });
    }
    return result;
  }

  /** Returns contiguous PDF groups created by active scissor cut markers. */
  getSplitGroups(): SplitGroup[] {
    if (this.items.length === 0) return [];
    const groups: SplitGroup[] = [];
    let currentItems: PageItem[] = [];
    let startIdx = 0;

    for (let i = 0; i < this.items.length; i += 1) {
      const item = this.items[i];
      currentItems.push(item);
      const isLast = i === this.items.length - 1;
      if (isLast || this.splitAfterUids.has(item.uid)) {
        const startPage = startIdx + 1;
        const endPage = i + 1;
        groups.push({
          index: groups.length,
          startPage,
          endPage,
          label: startPage === endPage ? `p${startPage}` : `p${startPage}-${endPage}`,
          items: currentItems,
        });
        currentItems = [];
        startIdx = i + 1;
      }
    }
    return groups;
  }

  setMode(mode: WorkspaceMode): void {
    if (this.mode === mode) return;
    this.mode = mode;
    this.emit('mode');
  }

  setLayout(layout: ViewLayout): void {
    if (this.layout === layout) return;
    this.layout = layout;
    this.emit('layout');
  }

  toggleSplitAfter(uid: string): void {
    if (this.exportBusy) return;
    const idx = this.items.findIndex((item) => item.uid === uid);
    if (idx === -1 || idx === this.items.length - 1) return;
    if (this.splitAfterUids.has(uid)) {
      this.splitAfterUids.delete(uid);
    } else {
      this.splitAfterUids.add(uid);
    }
    this.emit('splits');
  }

  applySplitEveryN(n: number): number {
    if (this.exportBusy || !Number.isFinite(n) || n < 1) {
      return this.getSplitGroups().length;
    }
    const step = Math.floor(n);
    this.splitAfterUids.clear();
    for (let i = step - 1; i < this.items.length - 1; i += step) {
      this.splitAfterUids.add(this.items[i].uid);
    }
    this.emit('splits');
    return this.getSplitGroups().length;
  }

  applySplitBySource(): number {
    if (this.exportBusy) return this.getSplitGroups().length;
    this.splitAfterUids.clear();
    for (let i = 0; i < this.items.length - 1; i += 1) {
      if (this.items[i].sourceId !== this.items[i + 1].sourceId) {
        this.splitAfterUids.add(this.items[i].uid);
      }
    }
    this.emit('splits');
    return this.getSplitGroups().length;
  }

  /**
   * Applies contiguous cut markers from a range expression like "1-3, 4-5, 6".
   * Non-contiguous or overlapping ranges still work directly inside the Export modal.
   */
  applySplitCutRanges(spec: string): { ok: boolean; count?: number; error?: string } {
    if (this.exportBusy) {
      return { ok: false, error: 'Wait for the current export to finish.' };
    }
    const { groups, error } = parseRangeGroups(spec, this.items.length);
    if (error) return { ok: false, error };

    // Verify ranges form sequential contiguous partitions for visual cuts.
    let cursor = 0;
    const cuts: string[] = [];
    for (let g = 0; g < groups.length; g += 1) {
      const group = groups[g];
      for (const idx of group.indices) {
        if (idx !== cursor) {
          return {
            ok: false,
            error:
              'Visual cuts require contiguous order (e.g. 1-2, 3-4). For custom/reordered ranges, use Export → Split PDF → Custom ranges.',
          };
        }
        cursor += 1;
      }
      if (g < groups.length - 1 && cursor > 0) {
        cuts.push(this.items[cursor - 1].uid);
      }
    }
    if (cursor > 0 && cursor < this.items.length) {
      cuts.push(this.items[cursor - 1].uid);
    }

    this.splitAfterUids = new Set(cuts);
    this.pruneSplitCuts();
    this.emit('splits');
    return { ok: true, count: this.getSplitGroups().length };
  }

  clearSplits(): void {
    if (this.exportBusy || this.splitAfterUids.size === 0) return;
    this.splitAfterUids.clear();
    this.emit('splits');
  }

  addSourcesAndItems(newSources: SourceFile[], newItems: PageItem[]): void {
    if (this.exportBusy || newItems.length === 0) return;
    const sourceCandidates = new Map<string, SourceFile>();
    for (const source of newSources) {
      if (source.id && source.pageCount > 0) {
        sourceCandidates.set(source.id, source);
      }
    }

    const existingUids = new Set(this.items.map((item) => item.uid));
    const validItems: PageItem[] = [];
    const referenced = new Set<string>();
    for (const item of newItems) {
      if (!item.uid || existingUids.has(item.uid)) continue;
      const source = this.sources.get(item.sourceId) ?? sourceCandidates.get(item.sourceId);
      if (!source) continue;
      if (!Number.isInteger(item.pageIndex) || item.pageIndex < 0 || item.pageIndex >= source.pageCount) {
        continue;
      }
      existingUids.add(item.uid);
      referenced.add(item.sourceId);
      validItems.push({
        ...item,
        rotation: normalizeRotation(item.rotation),
        selected: Boolean(item.selected),
      });
    }
    if (validItems.length === 0) return;

    for (const [id, source] of sourceCandidates) {
      if (!referenced.has(id) || this.sources.has(id)) continue;
      if (source.accentIndex === undefined) {
        source.accentIndex = this.nextAccent % SOURCE_ACCENTS.length;
        this.nextAccent += 1;
      }
      this.sources.set(id, source);
    }
    this.items.push(...validItems);
    this.pruneSplitCuts();
    this.emit('items');
  }

  updateSourceMetadata(sourceId: string, metadata: PdfMetadata): void {
    const source = this.sources.get(sourceId);
    if (!source) return;
    source.metadata = metadata;
    source.metadataLoaded = true;
    this.emit('metadata');
  }

  toggleSelect(uid: string, shiftKey = false): void {
    if (this.exportBusy) return;
    const targetIdx = this.items.findIndex((entry) => entry.uid === uid);
    if (targetIdx === -1) return;

    if (shiftKey && this.lastSelectedUid) {
      const anchorIdx = this.items.findIndex((entry) => entry.uid === this.lastSelectedUid);
      if (anchorIdx !== -1) {
        const start = Math.min(anchorIdx, targetIdx);
        const end = Math.max(anchorIdx, targetIdx);
        for (let i = start; i <= end; i += 1) {
          this.items[i].selected = true;
        }
        this.lastSelectedUid = uid;
        this.emit('selection');
        return;
      }
    }

    const item = this.items[targetIdx];
    item.selected = !item.selected;
    this.lastSelectedUid = uid;
    this.emit('selection');
  }

  setSelect(uid: string, selected: boolean): void {
    if (this.exportBusy) return;
    const item = this.items.find((entry) => entry.uid === uid);
    if (!item || item.selected === selected) return;
    item.selected = selected;
    this.lastSelectedUid = uid;
    this.emit('selection');
  }

  selectAll(): void {
    if (this.exportBusy) return;
    let changed = false;
    for (const item of this.items) {
      if (!item.selected) {
        item.selected = true;
        changed = true;
      }
    }
    if (changed) this.emit('selection');
  }

  clearSelection(): boolean {
    if (this.exportBusy) return false;
    let changed = false;
    for (const item of this.items) {
      if (item.selected) {
        item.selected = false;
        changed = true;
      }
    }
    this.lastSelectedUid = null;
    if (changed) this.emit('selection');
    return changed;
  }

  rotateItem(uid: string): boolean {
    if (this.exportBusy) return false;
    const item = this.items.find((entry) => entry.uid === uid);
    if (!item) return false;
    this.pushUndo('rotate page');
    item.rotation = normalizeRotation(item.rotation + 90);
    this.emit('rotation');
    return true;
  }

  rotateSelected(): number {
    if (this.exportBusy) return 0;
    const selected = this.items.filter((item) => item.selected);
    if (selected.length === 0) return 0;
    this.pushUndo(selected.length === 1 ? 'rotate page' : `rotate ${selected.length} pages`);
    for (const item of selected) {
      item.rotation = normalizeRotation(item.rotation + 90);
    }
    this.emit('rotation');
    return selected.length;
  }

  deleteItem(uid: string): boolean {
    if (this.exportBusy) return false;
    const idx = this.items.findIndex((entry) => entry.uid === uid);
    if (idx === -1) return false;
    this.pushUndo('delete page');
    this.items.splice(idx, 1);
    this.splitAfterUids.delete(uid);
    this.pruneSplitCuts();
    if (this.lastSelectedUid === uid) this.lastSelectedUid = null;
    this.gcUnusedSources();
    this.emit('items');
    return true;
  }

  deleteSelected(): number {
    if (this.exportBusy) return 0;
    const count = this.selectedCount;
    if (count === 0) return 0;
    this.pushUndo(count === 1 ? 'delete page' : `delete ${count} pages`);
    this.items = this.items.filter((item) => !item.selected);
    this.pruneSplitCuts();
    this.lastSelectedUid = null;
    this.gcUnusedSources();
    this.emit('items');
    return count;
  }

  removeSource(sourceId: string): number {
    if (this.exportBusy) return 0;
    const matching = this.items.filter((item) => item.sourceId === sourceId);
    if (matching.length === 0) return 0;
    const sourceName = this.sources.get(sourceId)?.name ?? 'file';
    this.pushUndo(`remove ${sourceName}`);
    this.items = this.items.filter((item) => item.sourceId !== sourceId);
    this.pruneSplitCuts();
    this.pruneSelectionAnchor();
    this.gcUnusedSources();
    this.emit('items');
    return matching.length;
  }

  applySourceRange(sourceId: string, spec: string): { ok: boolean; kept?: number; error?: string } {
    if (this.exportBusy) {
      return { ok: false, error: 'Wait for the current export to finish.' };
    }
    const source = this.sources.get(sourceId);
    if (!source) return { ok: false, error: 'File not found.' };

    const { indices, error } = parsePageSelection(spec, source.pageCount);
    if (error) return { ok: false, error };
    if (indices.length === 0) return { ok: false, error: 'Keep at least one page.' };

    const existingByPage = new Map<number, PageItem>();
    for (const item of this.items) {
      if (item.sourceId === sourceId && !existingByPage.has(item.pageIndex)) {
        existingByPage.set(item.pageIndex, item);
      }
    }

    const firstIndex = this.items.findIndex((item) => item.sourceId === sourceId);
    if (firstIndex === -1) return { ok: false, error: 'File has no pages on the desk.' };

    const replacement: PageItem[] = indices.map((pageIndex) => {
      const prev = existingByPage.get(pageIndex);
      if (prev) return { ...prev };
      return {
        uid: createId('pg'),
        sourceId,
        pageIndex,
        rotation: 0,
        selected: false,
      };
    });

    const next: PageItem[] = [];
    let inserted = false;
    for (const item of this.items) {
      if (item.sourceId === sourceId) {
        if (!inserted) {
          next.push(...replacement);
          inserted = true;
        }
        continue;
      }
      next.push(item);
    }

    const unchanged =
      next.length === this.items.length &&
      next.every((item, i) => item.uid === this.items[i].uid);
    if (unchanged) {
      return { ok: true, kept: replacement.length };
    }

    this.pushUndo(`trim ${source.name}`);
    this.items = next;
    this.pruneSplitCuts();
    this.pruneSelectionAnchor();
    this.gcUnusedSources();
    this.emit('items');
    return { ok: true, kept: replacement.length };
  }

  reorderSources(orderedSourceIds: string[]): boolean {
    if (this.exportBusy) return false;
    const currentGroups = this.getSourceGroups();
    if (orderedSourceIds.length !== currentGroups.length) return false;
    if (new Set(orderedSourceIds).size !== currentGroups.length) return false;

    let changed = false;
    for (let i = 0; i < orderedSourceIds.length; i += 1) {
      if (orderedSourceIds[i] !== currentGroups[i].source.id) {
        changed = true;
        break;
      }
    }
    if (!changed) return false;

    const bucketMap = new Map(currentGroups.map((group) => [group.source.id, group.items]));
    const next: PageItem[] = [];
    for (const id of orderedSourceIds) {
      const bucket = bucketMap.get(id);
      if (!bucket) return false;
      next.push(...bucket);
    }

    this.pushUndo('reorder files');
    this.items = next;
    this.pruneSplitCuts();
    this.emit('items');
    return true;
  }

  clearAll(): number {
    if (this.exportBusy || this.items.length === 0) return 0;
    const count = this.items.length;
    this.pushUndo('clear workspace');
    this.items = [];
    this.splitAfterUids.clear();
    this.lastSelectedUid = null;
    this.gcUnusedSources();
    this.emit('items');
    return count;
  }

  reorderItems(orderedUids: string[]): boolean {
    if (this.exportBusy) return false;
    if (orderedUids.length !== this.items.length) return false;
    if (new Set(orderedUids).size !== this.items.length) return false;
    let changed = false;
    for (let i = 0; i < orderedUids.length; i += 1) {
      if (orderedUids[i] !== this.items[i].uid) {
        changed = true;
        break;
      }
    }
    if (!changed) return false;

    const byUid = new Map(this.items.map((item) => [item.uid, item]));
    const next: PageItem[] = [];
    for (const uid of orderedUids) {
      const found = byUid.get(uid);
      if (!found) return false;
      next.push(found);
    }

    this.pushUndo('reorder pages');
    this.items = next;
    this.pruneSplitCuts();
    this.emit('reorder');
    return true;
  }

  undo(): string | null {
    if (this.exportBusy) return null;
    const entry = this.undoStack.pop();
    if (!entry) return null;
    this.items = cloneItems(entry.items).filter((item) => this.sources.has(item.sourceId));
    this.splitAfterUids = new Set(entry.splitAfterUids);
    this.pruneSplitCuts();
    this.pruneSelectionAnchor();
    this.gcUnusedSources();
    this.emit('undo');
    return entry.label;
  }

  setOptions(patch: Partial<ExportOptions>): void {
    if (this.exportBusy) return;
    const next: ExportOptions = {
      scrubMetadata:
        typeof patch.scrubMetadata === 'boolean'
          ? patch.scrubMetadata
          : this.options.scrubMetadata,
      flattenForms:
        typeof patch.flattenForms === 'boolean'
          ? patch.flattenForms
          : this.options.flattenForms,
    };
    if (
      next.scrubMetadata === this.options.scrubMetadata &&
      next.flattenForms === this.options.flattenForms
    ) {
      return;
    }
    this.options = next;
    this.emit('options');
  }

  setExportState(busy: boolean, status: string | null = null): void {
    this.exportBusy = busy;
    this.exportStatus = status;
    this.emit('export');
  }
}

export const store = new WorkbenchStore();
