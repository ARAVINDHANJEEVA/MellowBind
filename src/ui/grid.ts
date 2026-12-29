import Sortable from 'sortablejs';
import { store } from '../state/store';
import { SOURCE_ACCENTS, type PageItem, type SourceFile, type WorkspaceMode } from '../types';
import { MergeView } from './mergeView';
import { GRID_THUMBNAIL_SCALE, SINGLE_VIEW_SCALE, ThumbnailRenderer } from './thumbnails';
import { showToast } from './toast';

export interface GridCallbacks {
  onAddFilesClick: () => void;
  onUndo: () => void;
  onRotateSelected: () => void;
  onDeleteSelected: () => void;
  onPreview: (uid: string) => void;
  onExportSplit: () => void;
}

const ROTATE_ICON =
  '<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg>';

const DELETE_ICON =
  '<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/><path d="M10 11v6M14 11v6"/></svg>';

const ZOOM_ICON =
  '<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="11" cy="11" r="7"/><path d="m20 20-3.5-3.5"/><path d="M11 8v6M8 11h6"/></svg>';

const SCISSORS_ICON =
  '<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.12 15.88M14.47 14.48 20 20M8.12 8.12 12 12"/></svg>';

const GRIP_ICON =
  '<svg class="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.6"/><circle cx="15" cy="6" r="1.6"/><circle cx="9" cy="12" r="1.6"/><circle cx="15" cy="12" r="1.6"/><circle cx="9" cy="18" r="1.6"/><circle cx="15" cy="18" r="1.6"/></svg>';

const PREV_ICON =
  '<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';

const NEXT_ICON =
  '<svg class="h-4 w-4" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';

const GRID_ICON =
  '<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="3" y="3" width="7" height="7" rx="1.5"/><rect x="14" y="3" width="7" height="7" rx="1.5"/><rect x="3" y="14" width="7" height="7" rx="1.5"/><rect x="14" y="14" width="7" height="7" rx="1.5"/></svg>';

const SINGLE_COL_ICON =
  '<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><rect x="5" y="3" width="14" height="7" rx="1.5"/><rect x="5" y="14" width="14" height="7" rx="1.5"/></svg>';

const MODE_LABELS: Array<{ id: WorkspaceMode; label: string; title: string }> = [
  { id: 'organize', label: 'Organize', title: 'Reorder, rotate, select, or delete individual pages' },
  { id: 'merge', label: 'Merge', title: 'Reorder or trim whole files effortlessly' },
  { id: 'split', label: 'Split', title: 'Place scissor cuts or ranges to split into multiple PDFs' },
];

export class PageGrid {
  readonly element: HTMLElement;
  private gridEl: HTMLDivElement;
  private splitBarEl: HTMLDivElement;
  private splitRangeInput: HTMLInputElement;
  private splitApplyBtn: HTMLButtonElement;
  private splitEveryOneBtn: HTMLButtonElement;
  private splitEveryTwoBtn: HTMLButtonElement;
  private splitByFileBtn: HTMLButtonElement;
  private splitClearBtn: HTMLButtonElement;
  private splitChipsEl: HTMLDivElement;
  private splitExportBtn: HTMLButtonElement;
  private hintRowEl: HTMLParagraphElement;
  private summaryEl: HTMLSpanElement;
  private selectionChipEl: HTMLSpanElement;
  private batchGroupEl: HTMLDivElement;
  private batchRotateBtn: HTMLButtonElement;
  private batchDeleteBtn: HTMLButtonElement;
  private mobileSelectionBar: HTMLDivElement;
  private mobileSelectionChipEl: HTMLSpanElement;
  private mobileMovePrevBtn: HTMLButtonElement;
  private mobileMoveNextBtn: HTMLButtonElement;
  private mobileRotateBtn: HTMLButtonElement;
  private mobileDeleteBtn: HTMLButtonElement;
  private mobileClearBtn: HTMLButtonElement;
  private modeBtns = new Map<WorkspaceMode, HTMLButtonElement>();
  private layoutSwitchEl: HTMLDivElement;
  private gridLayoutBtn: HTMLButtonElement;
  private singleLayoutBtn: HTMLButtonElement;
  private undoBtn: HTMLButtonElement;
  private selectAllBtn: HTMLButtonElement;
  private clearSelBtn: HTMLButtonElement;
  private addBtn: HTMLButtonElement;
  private mergeView: MergeView;
  private cardMap = new Map<string, HTMLElement>();
  private canvasMap = new Map<string, HTMLCanvasElement>();
  private lastRotationMap = new Map<string, number>();
  private thumbnails = new ThumbnailRenderer();
  private sortable: Sortable;
  private sortableHandleMode: boolean;
  private coarsePointerQuery: MediaQueryList;
  private narrowViewportQuery: MediaQueryList;
  private onPreview: (uid: string) => void;
  private resizeRaf = 0;
  private edgeScrollRaf = 0;
  private edgeScrollLastTs = 0;
  private edgeScrollActive = false;
  private edgeScrollSens = 96;
  private edgeScrollSpeed = 16;
  private lastDragClientY = 0;
  private suppressViewportClickUntil = 0;
  private handleDragPointerMove = (e: PointerEvent | MouseEvent | TouchEvent): void => {
    const point = 'touches' in e ? e.touches[0] : e;
    if (point) this.lastDragClientY = point.clientY;
  };
  private stopEdgeScroll = (): void => {
    if (this.edgeScrollRaf) {
      window.cancelAnimationFrame(this.edgeScrollRaf);
      this.edgeScrollRaf = 0;
    }
    this.edgeScrollLastTs = 0;
    if (!this.edgeScrollActive) return;
    this.edgeScrollActive = false;
    window.removeEventListener('pointermove', this.handleDragPointerMove);
    window.removeEventListener('mousemove', this.handleDragPointerMove);
    window.removeEventListener('touchmove', this.handleDragPointerMove);
    window.removeEventListener('blur', this.stopEdgeScroll);
  };
  private edgeScrollTick = (ts: number): void => {
    if (!this.edgeScrollActive) return;
    const dt = this.edgeScrollLastTs ? Math.min(40, Math.max(8, ts - this.edgeScrollLastTs)) : 16;
    this.edgeScrollLastTs = ts;
    const step = Math.round(this.edgeScrollSpeed * (dt / 24));
    const outerBand = this.edgeScrollSens;
    if (this.lastDragClientY < -outerBand) {
      window.scrollBy(0, -step);
    } else if (this.lastDragClientY > window.innerHeight + outerBand) {
      window.scrollBy(0, step);
    }
    this.edgeScrollRaf = window.requestAnimationFrame(this.edgeScrollTick);
  };
  private startEdgeScroll(sens: number, speed: number): void {
    this.stopEdgeScroll();
    this.edgeScrollSens = sens;
    this.edgeScrollSpeed = speed;
    this.lastDragClientY = window.innerHeight / 2;
    this.edgeScrollActive = true;
    window.addEventListener('pointermove', this.handleDragPointerMove, { passive: true });
    window.addEventListener('mousemove', this.handleDragPointerMove, { passive: true });
    window.addEventListener('touchmove', this.handleDragPointerMove, { passive: true });
    window.addEventListener('blur', this.stopEdgeScroll);
    this.edgeScrollRaf = window.requestAnimationFrame(this.edgeScrollTick);
  }
  private handleModeChange = (): void => this.applySortableMode();
  private handleWindowResize = (): void => {
    if (store.layout !== 'single' || store.mode === 'merge') return;
    if (this.resizeRaf) return;
    this.resizeRaf = window.requestAnimationFrame(() => {
      this.resizeRaf = 0;
      for (const item of store.items) {
        const card = this.cardMap.get(item.uid);
        if (card) this.applySingleCardFit(card, item);
      }
    });
  };

  constructor(callbacks: GridCallbacks) {
    this.onPreview = callbacks.onPreview;
    this.coarsePointerQuery = window.matchMedia('(pointer: coarse)');
    this.narrowViewportQuery = window.matchMedia('(max-width: 639px)');
    const isTouch = this.coarsePointerQuery.matches;

    this.element = document.createElement('section');
    this.element.id = 'workspace';
    this.element.className = 'hidden flex-1 w-full max-w-[1440px] mx-auto px-3 sm:px-10 pt-3.5 sm:pt-6 pb-10 sm:pb-14';

    // Elevated cream command bar with Organize / Merge / Split mode tabs.
    const toolbar = document.createElement('div');
    toolbar.className =
      'mb-3.5 sm:mb-4 flex flex-col gap-2.5 sm:gap-3 xl:flex-row xl:items-center xl:justify-between rounded-2xl border border-rule bg-surface px-2.5 sm:px-4 py-2.5 sm:py-3 shadow-[0_6px_20px_rgba(27,23,20,0.06)]';

    const left = document.createElement('div');
    left.className = 'flex flex-wrap items-center gap-2 sm:gap-3';

    // Segmented mode switcher.
    const modeSwitch = document.createElement('div');
    modeSwitch.role = 'tablist';
    modeSwitch.ariaLabel = 'Workbench mode';
    modeSwitch.className =
      'grid grid-cols-3 w-full sm:inline-flex sm:w-auto items-center rounded-xl border border-rule bg-[#F2ECE0] p-1 gap-0.5';

    for (const m of MODE_LABELS) {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'tab';
      btn.textContent = m.label;
      btn.title = m.title;
      btn.dataset.mode = m.id;
      btn.addEventListener('click', () => store.setMode(m.id));
      btn.addEventListener('keydown', (e) => {
        if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
        e.preventDefault();
        const idx = MODE_LABELS.findIndex((entry) => entry.id === m.id);
        const step = e.key === 'ArrowRight' ? 1 : -1;
        const next = MODE_LABELS[(idx + step + MODE_LABELS.length) % MODE_LABELS.length];
        store.setMode(next.id);
        this.modeBtns.get(next.id)?.focus();
      });
      this.modeBtns.set(m.id, btn);
      modeSwitch.append(btn);
    }

    this.summaryEl = document.createElement('span');
    this.summaryEl.className = 'text-xs sm:text-sm font-bold text-ink tracking-tight whitespace-nowrap px-0.5 sm:px-0';

    this.selectionChipEl = document.createElement('span');
    this.selectionChipEl.className =
      'hidden items-center rounded-full bg-forest px-2.5 py-0.5 font-mono text-[11px] font-semibold text-[#FCFBF7] whitespace-nowrap';

    this.batchGroupEl = document.createElement('div');
    this.batchGroupEl.className = 'hidden items-center gap-1.5';

    this.batchRotateBtn = this.makeToolbarButton(
      'Rotate',
      isTouch ? 'Rotate selected 90° clockwise' : 'Rotate selected 90° clockwise (R)',
    );
    this.batchRotateBtn.classList.add(
      'border-forest-mid/35',
      'bg-sage-wash',
      'text-forest',
      'hover:bg-forest',
      'hover:text-white',
    );
    this.batchRotateBtn.innerHTML = `${ROTATE_ICON}<span>Rotate</span>`;
    this.batchRotateBtn.addEventListener('click', () => callbacks.onRotateSelected());

    this.batchDeleteBtn = this.makeToolbarButton(
      'Remove',
      isTouch ? 'Remove selected pages' : 'Remove selected pages (Delete)',
    );
    this.batchDeleteBtn.classList.add(
      'border-terracotta/35',
      'bg-terracotta-wash',
      'text-terracotta',
      'hover:bg-terracotta',
      'hover:text-white',
    );
    this.batchDeleteBtn.innerHTML = `${DELETE_ICON}<span>Remove</span>`;
    this.batchDeleteBtn.addEventListener('click', () => callbacks.onDeleteSelected());

    this.batchGroupEl.append(this.batchRotateBtn, this.batchDeleteBtn);
    left.append(modeSwitch, this.summaryEl, this.selectionChipEl, this.batchGroupEl);

    const right = document.createElement('div');
    right.className = 'flex flex-wrap items-center gap-1.5 sm:gap-2';

    // Multi-column / Single-column view switcher.
    this.layoutSwitchEl = document.createElement('div');
    this.layoutSwitchEl.role = 'group';
    this.layoutSwitchEl.ariaLabel = 'Page view layout';
    this.layoutSwitchEl.className =
      'inline-flex h-9 sm:h-8 items-center rounded-lg border border-rule bg-[#F2ECE0] p-0.5 gap-0.5 shrink-0';

    this.gridLayoutBtn = document.createElement('button');
    this.gridLayoutBtn.type = 'button';
    this.gridLayoutBtn.title = 'Multi-column grid view';
    this.gridLayoutBtn.ariaLabel = 'Multi-column grid view';
    this.gridLayoutBtn.innerHTML = GRID_ICON;
    this.gridLayoutBtn.addEventListener('click', () => store.setLayout('grid'));

    this.singleLayoutBtn = document.createElement('button');
    this.singleLayoutBtn.type = 'button';
    this.singleLayoutBtn.title = 'Single-column large view';
    this.singleLayoutBtn.ariaLabel = 'Single-column large view';
    this.singleLayoutBtn.innerHTML = SINGLE_COL_ICON;
    this.singleLayoutBtn.addEventListener('click', () => store.setLayout('single'));

    this.layoutSwitchEl.append(this.gridLayoutBtn, this.singleLayoutBtn);

    this.undoBtn = this.makeToolbarButton(
      'Undo',
      isTouch ? 'Undo last action' : 'Undo last action (Ctrl/Cmd+Z)',
    );
    this.undoBtn.classList.remove('h-8', 'px-3');
    this.undoBtn.classList.add('h-9', 'sm:h-8', 'px-2.5', 'sm:px-3');
    this.undoBtn.innerHTML = `
      <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M9 14 4 9l5-5"/>
        <path d="M4 9h10.5a5.5 5.5 0 0 1 0 11H11"/>
      </svg>
      <span>Undo</span>
    `;
    this.undoBtn.addEventListener('click', () => callbacks.onUndo());

    this.selectAllBtn = this.makeToolbarButton('Select All', 'Select all pages');
    this.selectAllBtn.classList.remove('h-8', 'px-3');
    this.selectAllBtn.classList.add('h-9', 'sm:h-8', 'px-2.5', 'sm:px-3');
    this.selectAllBtn.addEventListener('click', () => store.selectAll());

    this.clearSelBtn = this.makeToolbarButton(
      'Clear Selection',
      isTouch ? 'Clear selection' : 'Clear selection (Esc)',
    );
    this.clearSelBtn.classList.remove('inline-flex', 'h-8', 'px-3');
    this.clearSelBtn.classList.add('hidden', 'md:inline-flex', 'h-9', 'md:h-8', 'px-2.5', 'md:px-3');
    this.clearSelBtn.addEventListener('click', () => store.clearSelection());

    this.addBtn = this.makeToolbarButton('Add files', 'Add more PDFs, JPGs, or PNGs');
    this.addBtn.ariaLabel = 'Add files';
    this.addBtn.className = [
      'btn-press whitespace-nowrap inline-flex h-9 sm:h-8 items-center gap-1.5 rounded-lg bg-forest px-2.5 sm:px-3.5 ml-auto sm:ml-0',
      'text-xs font-semibold text-[#FCFBF7] shadow-[0_4px_12px_rgba(53,94,82,0.18)] cursor-pointer shrink-0',
      'hover:bg-forest-hover disabled:opacity-45 disabled:pointer-events-none',
    ].join(' ');
    this.addBtn.innerHTML = `
      <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M12 5v14M5 12h14"/>
      </svg>
      <span>Add<span class="hidden sm:inline"> files</span></span>
    `;
    this.addBtn.addEventListener('click', () => callbacks.onAddFilesClick());

    right.append(this.layoutSwitchEl, this.undoBtn, this.selectAllBtn, this.clearSelBtn, this.addBtn);
    toolbar.append(left, right);

    // Visual Split Controls Bar (only shown in Split mode).
    this.splitBarEl = document.createElement('div');
    this.splitBarEl.id = 'split-toolbar';
    this.splitBarEl.className =
      'hidden mb-4 sm:mb-5 rounded-2xl border border-copper/28 bg-[#FAF1EC]/92 backdrop-blur-xs p-3 sm:p-4 shadow-[0_4px_14px_rgba(196,96,66,0.06)] space-y-3';

    const splitTop = document.createElement('div');
    splitTop.className = 'flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2.5 sm:gap-3';

    const splitLeft = document.createElement('div');
    splitLeft.className = 'flex flex-col sm:flex-row sm:flex-wrap items-stretch sm:items-center gap-2 w-full lg:w-auto';

    const rangeForm = document.createElement('form');
    rangeForm.className = 'flex items-center gap-2 w-full sm:w-auto';

    this.splitRangeInput = document.createElement('input');
    this.splitRangeInput.type = 'text';
    this.splitRangeInput.placeholder = '1-2, 3-4';
    this.splitRangeInput.ariaLabel = 'Split ranges';
    this.splitRangeInput.title = 'Contiguous page ranges (e.g. 1-2, 3-4)';
    this.splitRangeInput.className =
      'h-10 sm:h-8 flex-1 min-w-0 sm:flex-none sm:w-36 rounded-lg border border-rule bg-surface px-3 font-mono text-base sm:text-xs font-medium text-ink focus-visible:outline-2 focus-visible:outline-copper focus-visible:outline-offset-1 disabled:opacity-45';

    this.splitApplyBtn = this.makeToolbarButton('Apply ranges', 'Place visual cuts from range');
    this.splitApplyBtn.type = 'submit';
    this.splitApplyBtn.classList.remove('h-8', 'px-3');
    this.splitApplyBtn.classList.add(
      'h-10',
      'sm:h-8',
      'px-3.5',
      'sm:px-3',
      'justify-center',
      'shrink-0',
      'border-copper/40',
      'text-copper',
      'hover:bg-terracotta-wash',
    );

    rangeForm.addEventListener('submit', (e) => {
      e.preventDefault();
      if (store.exportBusy) return;
      const res = store.applySplitCutRanges(this.splitRangeInput.value);
      if (!res.ok) {
        showToast(res.error ?? 'Could not apply split ranges.', 'warning', 5200);
      } else {
        showToast(`Ready to split into ${res.count} PDFs.`, 'success', 2400);
      }
    });
    rangeForm.append(this.splitRangeInput, this.splitApplyBtn);

    this.splitEveryOneBtn = this.makeToolbarButton('Every page', 'Cut between every single page');
    this.splitEveryOneBtn.classList.remove('inline-flex');
    this.splitEveryOneBtn.classList.add('hidden', 'sm:inline-flex');
    this.splitEveryOneBtn.addEventListener('click', () => {
      if (store.exportBusy) return;
      const count = store.applySplitEveryN(1);
      showToast(`Placed cuts for ${count} single-page PDFs.`, 'info', 2200);
    });

    this.splitEveryTwoBtn = this.makeToolbarButton('Every 2', 'Split into 2-page PDFs');
    this.splitEveryTwoBtn.classList.remove('inline-flex');
    this.splitEveryTwoBtn.classList.add('hidden', 'sm:inline-flex');
    this.splitEveryTwoBtn.addEventListener('click', () => {
      if (store.exportBusy) return;
      const count = store.applySplitEveryN(2);
      showToast(`Placed cuts for ${count} PDFs (2 pages each).`, 'info', 2200);
    });

    this.splitByFileBtn = this.makeToolbarButton('By file', 'Cut wherever one source file ends');
    this.splitByFileBtn.classList.remove('inline-flex');
    this.splitByFileBtn.classList.add('hidden', 'sm:inline-flex');
    this.splitByFileBtn.addEventListener('click', () => {
      if (store.exportBusy) return;
      const count = store.applySplitBySource();
      showToast(`Placed cuts to un-merge into ${count} PDFs.`, 'info', 2200);
    });

    this.splitClearBtn = this.makeToolbarButton('Clear cuts', 'Remove all split markers');
    this.splitClearBtn.classList.remove('inline-flex', 'h-8');
    this.splitClearBtn.classList.add('hidden', 'sm:inline-flex', 'h-10', 'sm:h-8', 'w-full', 'sm:w-auto', 'justify-center');
    this.splitClearBtn.addEventListener('click', () => {
      if (store.exportBusy) return;
      store.clearSplits();
      showToast('Cleared all split markers.', 'info', 1800);
    });

    splitLeft.append(
      rangeForm,
      this.splitEveryOneBtn,
      this.splitEveryTwoBtn,
      this.splitByFileBtn,
      this.splitClearBtn,
    );

    this.splitExportBtn = document.createElement('button');
    this.splitExportBtn.type = 'button';
    this.splitExportBtn.className =
      'btn-press w-full sm:w-auto self-stretch sm:self-start lg:self-auto inline-flex h-10 sm:h-8 items-center justify-center gap-1.5 rounded-xl bg-copper px-4 text-xs font-semibold text-white shadow-[0_4px_12px_rgba(196,96,66,0.26)] hover:bg-copper-hover disabled:opacity-45 disabled:pointer-events-none cursor-pointer shrink-0';
    this.splitExportBtn.innerHTML = `${SCISSORS_ICON}<span>Export Split ZIP</span>`;
    this.splitExportBtn.addEventListener('click', () => callbacks.onExportSplit());

    splitTop.append(splitLeft, this.splitExportBtn);

    const splitHint = document.createElement('div');
    splitHint.className = 'flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-copper/15';

    const splitNote = document.createElement('span');
    splitNote.className = 'text-xs font-medium text-[#7E4731]';
    splitNote.innerHTML =
      '<span class="hidden sm:inline">Click</span><span class="sm:hidden">Tap</span> the scissor marker between any two pages to cut there:';

    this.splitChipsEl = document.createElement('div');
    this.splitChipsEl.className = 'flex flex-wrap items-center gap-1.5';

    splitHint.append(splitNote, this.splitChipsEl);
    this.splitBarEl.append(splitTop, splitHint);

    this.hintRowEl = document.createElement('p');
    this.hintRowEl.className =
      'keyboard-hints-row mb-5 hidden md:flex flex-wrap items-center gap-3 text-[11px] font-medium text-ink-soft';
    this.hintRowEl.innerHTML = `
      <span>Drag cards to reorder</span>
      <span class="text-rule">•</span>
      <span><kbd class="kbd-hint">Shift+Click</kbd> Range select</span>
      <span class="text-rule">•</span>
      <span><kbd class="kbd-hint">R</kbd> Rotate</span>
      <span class="text-rule">•</span>
      <span><kbd class="kbd-hint">Del</kbd> Remove</span>
      <span class="text-rule">•</span>
      <span><kbd class="kbd-hint">Ctrl/⌘Z</kbd> Undo</span>
      <span class="text-rule">•</span>
      <span><kbd class="kbd-hint">Esc</kbd> Deselect</span>
    `;

    this.gridEl = document.createElement('div');
    this.gridEl.id = 'page-grid';
    this.gridEl.className =
      'relative isolate grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5 sm:gap-5';

    this.mergeView = new MergeView();

    // Sticky mobile selection bar (shown on < md whenever pages are selected outside Merge mode).
    this.mobileSelectionBar = document.createElement('div');
    this.mobileSelectionBar.role = 'region';
    this.mobileSelectionBar.ariaLabel = 'Selected page actions';
    this.mobileSelectionBar.className =
      'mobile-selection-bar hidden md:hidden sticky z-30 mt-4 items-center gap-1.5 rounded-2xl border border-rule bg-surface/95 backdrop-blur-md p-2 shadow-[0_12px_32px_rgba(27,23,20,0.16)]';

    this.mobileSelectionChipEl = document.createElement('span');
    this.mobileSelectionChipEl.className =
      'inline-flex h-10 items-center rounded-xl bg-forest px-2.5 font-mono text-[11px] font-bold tabular-nums text-[#FCFBF7] whitespace-nowrap shrink-0';

    const mobileBtnBase =
      'btn-press inline-flex h-10 min-w-[36px] flex-1 items-center justify-center rounded-xl border cursor-pointer disabled:opacity-35 disabled:pointer-events-none';

    this.mobileMovePrevBtn = document.createElement('button');
    this.mobileMovePrevBtn.type = 'button';
    this.mobileMovePrevBtn.ariaLabel = 'Move selected pages earlier';
    this.mobileMovePrevBtn.title = 'Move earlier';
    this.mobileMovePrevBtn.className = `${mobileBtnBase} border-rule bg-surface text-ink hover:bg-desk/60`;
    this.mobileMovePrevBtn.innerHTML = PREV_ICON;
    this.mobileMovePrevBtn.addEventListener('click', () => this.moveSelectedBy(-1));

    this.mobileMoveNextBtn = document.createElement('button');
    this.mobileMoveNextBtn.type = 'button';
    this.mobileMoveNextBtn.ariaLabel = 'Move selected pages later';
    this.mobileMoveNextBtn.title = 'Move later';
    this.mobileMoveNextBtn.className = `${mobileBtnBase} border-rule bg-surface text-ink hover:bg-desk/60`;
    this.mobileMoveNextBtn.innerHTML = NEXT_ICON;
    this.mobileMoveNextBtn.addEventListener('click', () => this.moveSelectedBy(1));

    this.mobileRotateBtn = document.createElement('button');
    this.mobileRotateBtn.type = 'button';
    this.mobileRotateBtn.ariaLabel = 'Rotate selected pages 90 degrees clockwise';
    this.mobileRotateBtn.title = 'Rotate';
    this.mobileRotateBtn.className = `${mobileBtnBase} border-forest-mid/35 bg-sage-wash text-forest hover:bg-forest hover:text-white`;
    this.mobileRotateBtn.innerHTML = ROTATE_ICON;
    this.mobileRotateBtn.addEventListener('click', () => callbacks.onRotateSelected());

    this.mobileDeleteBtn = document.createElement('button');
    this.mobileDeleteBtn.type = 'button';
    this.mobileDeleteBtn.ariaLabel = 'Remove selected pages';
    this.mobileDeleteBtn.title = 'Remove';
    this.mobileDeleteBtn.className = `${mobileBtnBase} border-terracotta/35 bg-terracotta-wash text-terracotta hover:bg-terracotta hover:text-white`;
    this.mobileDeleteBtn.innerHTML = DELETE_ICON;
    this.mobileDeleteBtn.addEventListener('click', () => callbacks.onDeleteSelected());

    this.mobileClearBtn = document.createElement('button');
    this.mobileClearBtn.type = 'button';
    this.mobileClearBtn.textContent = 'Clear';
    this.mobileClearBtn.ariaLabel = 'Clear selection';
    this.mobileClearBtn.className =
      'btn-press inline-flex h-10 shrink-0 items-center justify-center rounded-xl border border-rule bg-surface px-2.5 text-xs font-semibold text-ink hover:bg-desk/60 disabled:opacity-40 disabled:pointer-events-none cursor-pointer';
    this.mobileClearBtn.addEventListener('click', () => store.clearSelection());

    this.mobileSelectionBar.append(
      this.mobileSelectionChipEl,
      this.mobileMovePrevBtn,
      this.mobileMoveNextBtn,
      this.mobileRotateBtn,
      this.mobileDeleteBtn,
      this.mobileClearBtn,
    );

    this.element.append(
      toolbar,
      this.splitBarEl,
      this.hintRowEl,
      this.gridEl,
      this.mergeView.element,
      this.mobileSelectionBar,
    );

    this.sortableHandleMode = this.isHandleDragMode();
    this.sortable = this.createSortable(this.sortableHandleMode);

    this.coarsePointerQuery.addEventListener('change', this.handleModeChange);
    this.narrowViewportQuery.addEventListener('change', this.handleModeChange);
    window.addEventListener('resize', this.handleWindowResize);
  }

  destroy(): void {
    this.coarsePointerQuery.removeEventListener('change', this.handleModeChange);
    this.narrowViewportQuery.removeEventListener('change', this.handleModeChange);
    window.removeEventListener('resize', this.handleWindowResize);
    if (this.resizeRaf) {
      window.cancelAnimationFrame(this.resizeRaf);
      this.resizeRaf = 0;
    }
    this.stopEdgeScroll();
    document.documentElement.classList.remove('is-sorting', 'has-mobile-selection-bar');
    this.sortable.destroy();
    this.cleanupAllCards();
  }

  private isHandleDragMode(): boolean {
    return this.coarsePointerQuery.matches || this.narrowViewportQuery.matches;
  }

  private haptic(durationMs: number): void {
    try {
      if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
        navigator.vibrate(durationMs);
      }
    } catch {
      // Ignore vibration failures in restricted browsers/contexts.
    }
  }

  private syncFallbackCanvas(sourceCard: HTMLElement): void {
    const ghost = Sortable.ghost;
    if (!ghost || ghost === sourceCard) return;
    const srcCanvases = sourceCard.querySelectorAll('canvas');
    const dstCanvases = ghost.querySelectorAll('canvas');
    srcCanvases.forEach((src, i) => {
      const dst = dstCanvases[i];
      if (!dst || src.width === 0 || src.height === 0) return;
      dst.width = src.width;
      dst.height = src.height;
      const ctx = dst.getContext('2d');
      if (!ctx) return;
      try {
        ctx.drawImage(src, 0, 0);
      } catch {
        // Ignore detached or unavailable canvas contexts.
      }
    });
  }

  private flashMovedCard(card: HTMLElement): void {
    card.classList.remove('card-moved');
    void card.offsetWidth;
    card.classList.add('card-moved');
    card.addEventListener(
      'animationend',
      () => {
        card.classList.remove('card-moved');
      },
      { once: true },
    );
  }

  private createSortable(handleMode: boolean): Sortable {
    const scrollSensitivity = handleMode ? 96 : 140;
    const scrollSpeed = handleMode ? 16 : 24;

    return Sortable.create(this.gridEl, {
      animation: 220,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      ghostClass: 'card-ghost',
      chosenClass: 'card-chosen',
      dragClass: 'card-drag',
      fallbackClass: 'card-fallback',
      // Use fallback drag on desktop too so SortableJS autoScroll runs reliably
      // (native HTML5 DnD skips autoScroll in Chrome/Firefox and fights sticky headers).
      forceFallback: true,
      fallbackOnBody: true,
      forceAutoScrollFallback: true,
      fallbackTolerance: handleMode ? 3 : 4,
      removeCloneOnHide: true,
      filter: 'button, input, label, .no-drag, .split-cut-btn',
      preventOnFilter: false,
      handle: handleMode ? '.drag-handle' : undefined,
      delay: 0,
      touchStartThreshold: handleMode ? 3 : 0,
      scroll: true,
      scrollSensitivity,
      scrollSpeed,
      bubbleScroll: true,
      disabled: store.exportBusy || store.mode === 'split',
      onStart: (evt) => {
        document.documentElement.classList.add('is-sorting');
        this.suppressViewportClickUntil = Date.now() + 250;
        this.syncFallbackCanvas(evt.item);
        this.startEdgeScroll(scrollSensitivity, scrollSpeed);
        this.haptic(10);
      },
      onUnchoose: () => {
        this.stopEdgeScroll();
        document.documentElement.classList.remove('is-sorting');
      },
      onEnd: (evt) => {
        this.stopEdgeScroll();
        document.documentElement.classList.remove('is-sorting');
        this.suppressViewportClickUntil = Date.now() + 250;
        if (store.exportBusy || store.mode === 'split') {
          this.syncDomOrder();
          return;
        }
        const orderedUids = Array.from(this.gridEl.children)
          .map((child) => (child as HTMLElement).dataset.uid)
          .filter((uid): uid is string => Boolean(uid));
        const changed = store.reorderItems(orderedUids);
        if (changed) {
          this.haptic(6);
          if (evt.oldIndex !== evt.newIndex) {
            this.flashMovedCard(evt.item);
          }
        } else {
          this.syncDomOrder();
        }
      },
    });
  }

  private applyCardDragCursor(card: HTMLElement, handleMode = this.isHandleDragMode()): void {
    const canDragAnywhere = store.mode !== 'split' && !handleMode;
    card.classList.toggle('cursor-grab', canDragAnywhere);
    card.classList.toggle('active:cursor-grabbing', canDragAnywhere);
    card.classList.toggle('cursor-default', !canDragAnywhere);
  }

  private applySortableMode(): void {
    const handleMode = this.isHandleDragMode();
    if (handleMode !== this.sortableHandleMode) {
      // Recreate SortableJS so nativeDraggable/scrollSensitivity update cleanly.
      this.stopEdgeScroll();
      document.documentElement.classList.remove('is-sorting');
      this.sortable.destroy();
      this.sortableHandleMode = handleMode;
      this.sortable = this.createSortable(handleMode);
    }
    for (const card of this.cardMap.values()) {
      this.applyCardDragCursor(card, handleMode);
    }
    this.updateToolbar();
  }

  private canMoveSelected(delta: -1 | 1): boolean {
    const items = store.items;
    if (items.length < 2) return false;
    if (delta === -1) {
      for (let i = 1; i < items.length; i += 1) {
        if (items[i].selected && !items[i - 1].selected) return true;
      }
      return false;
    }
    for (let i = items.length - 2; i >= 0; i -= 1) {
      if (items[i].selected && !items[i + 1].selected) return true;
    }
    return false;
  }

  private moveSelectedBy(delta: -1 | 1): void {
    if (store.exportBusy || store.mode === 'split') return;
    const items = store.items;
    if (items.length < 2) return;
    const next = items.map((it) => it.uid);
    const selected = items.map((it) => it.selected);
    if (!selected.some(Boolean)) return;

    if (delta === -1) {
      for (let i = 1; i < next.length; i += 1) {
        if (selected[i] && !selected[i - 1]) {
          [next[i - 1], next[i]] = [next[i], next[i - 1]];
          [selected[i - 1], selected[i]] = [selected[i], selected[i - 1]];
        }
      }
    } else {
      for (let i = next.length - 2; i >= 0; i -= 1) {
        if (selected[i] && !selected[i + 1]) {
          [next[i], next[i + 1]] = [next[i + 1], next[i]];
          [selected[i], selected[i + 1]] = [selected[i + 1], selected[i]];
        }
      }
    }
    const movedUids: string[] = [];
    for (let i = 0; i < next.length; i += 1) {
      if (selected[i]) movedUids.push(next[i]);
    }
    if (!store.reorderItems(next)) return;

    this.haptic(6);
    const focusUid = delta === -1 ? movedUids[0] : movedUids[movedUids.length - 1];
    for (const uid of movedUids) {
      const card = this.cardMap.get(uid);
      if (card) this.flashMovedCard(card);
    }
    if (focusUid) {
      const targetCard = this.cardMap.get(focusUid);
      if (targetCard) {
        const reducedMotion = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
        window.requestAnimationFrame(() => {
          targetCard.scrollIntoView({
            behavior: reducedMotion ? 'auto' : 'smooth',
            block: 'nearest',
          });
        });
      }
    }
  }

  private makeToolbarButton(label: string, title: string): HTMLButtonElement {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.textContent = label;
    btn.title = title;
    btn.className = [
      'btn-press whitespace-nowrap inline-flex h-8 items-center gap-1.5 rounded-lg border border-rule bg-surface px-3',
      'text-xs font-semibold text-ink cursor-pointer',
      'hover:bg-desk/50 hover:border-[#B5A58B]',
      'disabled:opacity-40 disabled:pointer-events-none',
    ].join(' ');
    return btn;
  }

  sync(reason: string): void {
    const hasItems = store.items.length > 0;
    this.element.classList.toggle('hidden', !hasItems);

    if (!hasItems) {
      document.documentElement.classList.remove('has-mobile-selection-bar');
      this.cleanupAllCards();
      this.updateToolbar();
      this.mergeView.sync(reason);
      return;
    }

    const isMerge = store.mode === 'merge';
    const isSplit = store.mode === 'split';
    const isSingle = store.layout === 'single';
    this.sortable.option('disabled', store.exportBusy || isSplit);

    this.gridEl.className = isMerge
      ? 'hidden'
      : isSingle
        ? `relative isolate flex flex-col max-w-3xl mx-auto ${isSplit ? 'gap-12' : 'gap-6 sm:gap-7'}`
        : `relative isolate grid ${
            isSplit
              ? 'grid-cols-1 justify-items-center sm:justify-items-stretch sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-y-12 sm:gap-x-7 sm:gap-y-7'
              : 'grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 xl:grid-cols-6 gap-2.5 sm:gap-5'
          }`;

    this.hintRowEl.classList.add('hidden');
    this.hintRowEl.classList.toggle('md:flex', !isMerge && !isSplit);
    this.splitBarEl.classList.toggle('hidden', !isSplit);
    this.mergeView.sync(reason);

    if (!isMerge) {
      if (reason === 'init' || reason === 'items' || reason === 'undo' || reason === 'mode') {
        this.syncCardStructure(reason === 'items');
      } else if (reason === 'layout') {
        this.applyLayoutToAllCards();
        this.updateSplitDecorations();
      } else if (reason === 'reorder') {
        this.syncDomOrder();
        this.updateOrderBadges();
        this.updateSplitDecorations();
      } else if (reason === 'splits') {
        this.updateSplitDecorations();
      } else if (reason === 'selection') {
        for (const item of store.items) {
          const card = this.cardMap.get(item.uid);
          if (card) this.applySelectionState(card, item);
        }
      } else if (reason === 'rotation') {
        for (const item of store.items) {
          const card = this.cardMap.get(item.uid);
          if (card) {
            this.applyRotationState(card, item, true);
            this.applySingleCardFit(card, item);
          }
        }
      } else if (reason === 'export') {
        this.setCardControlsBusy(store.exportBusy);
      }
    } else if (reason === 'items' || reason === 'undo') {
      // Keep cardMap synced cleanly so switching back to Organize/Split is instant.
      this.syncCardStructure(false);
    }

    if (isSplit) {
      this.updateSplitBar();
    }
    this.updateToolbar();
  }

  private setCardControlsBusy(busy: boolean): void {
    for (const card of this.cardMap.values()) {
      const controls = card.querySelectorAll<HTMLButtonElement | HTMLInputElement>(
        '[data-role="select"], [data-role="rotate"], [data-role="delete"], [data-role="cut-btn"]',
      );
      for (const el of controls) {
        el.disabled = busy;
      }
      const handle = card.querySelector<HTMLElement>('[data-role="drag-handle"]');
      if (handle) {
        handle.classList.toggle('opacity-40', busy);
        handle.classList.toggle('pointer-events-none', busy);
      }
    }
  }

  private cleanupAllCards(): void {
    for (const canvas of this.canvasMap.values()) {
      this.thumbnails.unobserve(canvas);
    }
    this.canvasMap.clear();
    this.cardMap.clear();
    this.lastRotationMap.clear();
    this.gridEl.replaceChildren();
  }

  private syncCardStructure(animateNew: boolean): void {
    const validUids = new Set(store.items.map((item) => item.uid));

    for (const [uid, card] of this.cardMap) {
      if (validUids.has(uid)) continue;
      const canvas = this.canvasMap.get(uid);
      if (canvas) {
        this.thumbnails.unobserve(canvas);
        this.canvasMap.delete(uid);
      }
      card.remove();
      this.cardMap.delete(uid);
      this.lastRotationMap.delete(uid);
    }

    let staggerIdx = 0;
    store.items.forEach((item, index) => {
      let card = this.cardMap.get(item.uid);
      if (!card) {
        const source = store.sources.get(item.sourceId);
        if (!source) return;
        card = this.createCard(item, source);
        if (animateNew) {
          card.classList.add('card-enter');
          const delayMs = Math.min(staggerIdx * 38, 420);
          card.style.animationDelay = `${delayMs}ms`;
          staggerIdx += 1;
          card.addEventListener(
            'animationend',
            () => {
              card?.classList.remove('card-enter');
              if (card) card.style.animationDelay = '';
            },
            { once: true },
          );
        }
        this.cardMap.set(item.uid, card);
        this.lastRotationMap.set(item.uid, item.rotation);
      }

      if (this.gridEl.children[index] !== card) {
        const refNode = this.gridEl.children[index] ?? null;
        this.gridEl.insertBefore(card, refNode);
      }

      this.applyOrderBadge(card, index);
      this.applySelectionState(card, item);
      this.applyRotationState(card, item, false);
    });

    this.applyLayoutToAllCards();
    this.updateSplitDecorations();
  }

  private syncDomOrder(): void {
    store.items.forEach((item, index) => {
      const card = this.cardMap.get(item.uid);
      if (!card) return;
      if (this.gridEl.children[index] !== card) {
        const refNode = this.gridEl.children[index] ?? null;
        this.gridEl.insertBefore(card, refNode);
      }
    });
  }

  private applyLayoutToAllCards(): void {
    const isSingle = store.layout === 'single';
    const isSplitGrid = store.mode === 'split' && !isSingle;

    for (const item of store.items) {
      const card = this.cardMap.get(item.uid);
      if (!card) continue;
      card.classList.toggle('max-w-[290px]', isSplitGrid);
      card.classList.toggle('sm:max-w-none', isSplitGrid);

      const viewport = card.querySelector<HTMLElement>('[data-role="viewport"]');
      if (viewport) {
        viewport.className = isSingle
          ? 'relative w-full min-h-[260px] overflow-hidden rounded-xl bg-[#E7DED0] border border-rule/70 shadow-[inset_0_2px_6px_rgba(27,23,20,0.08)] flex items-center justify-center p-4 sm:p-6 cursor-pointer'
          : 'relative aspect-square w-full overflow-hidden rounded-xl bg-[#E7DED0] border border-rule/70 shadow-[inset_0_2px_6px_rgba(27,23,20,0.08)] flex items-center justify-center p-2.5 cursor-pointer';
      }

      const canvas = this.canvasMap.get(item.uid);
      if (canvas) {
        canvas.classList.toggle('max-h-[75vh]', isSingle);
        canvas.classList.toggle('max-h-full', !isSingle);

        if (isSingle && canvas.isConnected) {
          const skeleton = card.querySelector<HTMLElement>('[data-role="skeleton"]');
          const rotStage = card.querySelector<HTMLElement>('[data-role="rot-stage"]');
          this.thumbnails.observe(
            canvas,
            item.sourceId,
            item.pageIndex,
            (failed) => {
              if (!canvas.isConnected) return;
              skeleton?.remove();
              if (failed && rotStage) {
                const fallback = document.createElement('span');
                fallback.className =
                  'text-[11px] font-mono font-semibold text-ink-soft text-center px-2';
                fallback.textContent = 'Preview unavailable';
                rotStage.replaceChildren(fallback);
              } else {
                canvas.classList.remove('opacity-0');
                const latest = store.items.find((entry) => entry.uid === item.uid);
                if (latest) this.applySingleCardFit(card, latest);
              }
            },
            SINGLE_VIEW_SCALE,
          );
        }
      }

      const img = card.querySelector<HTMLImageElement>('[data-role="rot-stage"] img');
      if (img) {
        img.classList.toggle('max-h-[75vh]', isSingle);
        img.classList.toggle('max-h-full', !isSingle);
      }

      this.applySingleCardFit(card, item);
    }
    this.setCardControlsBusy(store.exportBusy);
  }

  private applySingleCardFit(card: HTMLElement, item: PageItem): void {
    const rotStage = card.querySelector<HTMLElement>('[data-role="rot-stage"]');
    const viewport = card.querySelector<HTMLElement>('[data-role="viewport"]');
    if (!rotStage || !viewport) return;

    const media = rotStage.querySelector<HTMLCanvasElement | HTMLImageElement>('canvas, img');
    if (!media) {
      rotStage.style.height = '';
      return;
    }

    const isSingle = store.layout === 'single';
    const isRotatedQuarter = item.rotation === 90 || item.rotation === 270;

    if (!isSingle || !isRotatedQuarter) {
      media.style.width = '';
      media.style.height = '';
      media.style.maxWidth = '';
      media.style.maxHeight = '';
      rotStage.style.height = '';
      return;
    }

    const source = store.sources.get(item.sourceId);
    const natW =
      media instanceof HTMLCanvasElement
        ? media.width
        : media.naturalWidth || source?.naturalWidth || 0;
    const natH =
      media instanceof HTMLCanvasElement
        ? media.height
        : media.naturalHeight || source?.naturalHeight || 0;

    if (natW <= 0 || natH <= 0 || viewport.clientWidth <= 0) return;

    const style = window.getComputedStyle(viewport);
    const padX =
      (Number.parseFloat(style.paddingLeft) || 0) + (Number.parseFloat(style.paddingRight) || 0);
    const availW = Math.max(120, viewport.clientWidth - padX);
    const maxH = Math.max(240, window.innerHeight * 0.72);

    // Rotated 90°/270° swaps visual width and height, so fit (natH, natW) into (availW, maxH).
    const scale = Math.min(1, availW / natH, maxH / natW);
    const targetW = Math.max(1, Math.floor(natW * scale));
    const targetH = Math.max(1, Math.floor(natH * scale));

    media.style.width = `${targetW}px`;
    media.style.height = `${targetH}px`;
    media.style.maxWidth = 'none';
    media.style.maxHeight = 'none';
    rotStage.style.height = `${targetW}px`;
  }

  private updateSplitDecorations(): void {
    const isSplit = store.mode === 'split';
    const groups = store.getSplitGroups();
    const partByUid = new Map<string, number>();
    for (const g of groups) {
      for (const item of g.items) partByUid.set(item.uid, g.index);
    }

    store.items.forEach((item, index) => {
      const card = this.cardMap.get(item.uid);
      if (!card) return;

      const isLast = index === store.items.length - 1;
      const cutAfter = isSplit && !isLast && store.splitAfterUids.has(item.uid);
      const partIdx = partByUid.get(item.uid) ?? 0;
      const partAccent = SOURCE_ACCENTS[partIdx % SOURCE_ACCENTS.length];

      const partBadge = card.querySelector<HTMLElement>('[data-role="part-badge"]');
      if (partBadge) {
        if (isSplit) {
          partBadge.textContent = `Part ${partIdx + 1}`;
          partBadge.style.backgroundColor = partAccent.dot;
          partBadge.classList.remove('hidden');
        } else {
          partBadge.classList.add('hidden');
        }
      }

      const cutBtn = card.querySelector<HTMLButtonElement>('[data-role="cut-btn"]');
      const cutLine = card.querySelector<HTMLElement>('[data-role="cut-line"]');
      if (cutBtn && cutLine) {
        const isSingle = store.layout === 'single';
        const showControls = isSplit && !isLast;
        cutBtn.classList.toggle('hidden', !showControls);
        cutBtn.classList.toggle('flex', showControls);
        cutBtn.classList.toggle('is-active', cutAfter);
        cutBtn.classList.toggle('is-horizontal', isSingle);
        cutBtn.setAttribute('aria-pressed', String(cutAfter));
        const cutLabel = cutAfter
          ? `Remove split after page ${index + 1}`
          : `Split PDF after page ${index + 1}`;
        cutBtn.title = cutLabel;
        cutBtn.setAttribute('aria-label', cutLabel);

        cutLine.className = !cutAfter
          ? 'hidden'
          : isSingle
            ? 'split-cut-line is-horizontal pointer-events-none absolute left-2 right-2 -bottom-[25px] z-10 h-[2px] border-b-2 border-dashed border-copper'
            : 'split-cut-line pointer-events-none absolute -right-[15px] -top-2 -bottom-2 z-10 w-[2px] border-r-2 border-dashed border-copper';
      }

      const dragHandle = card.querySelector<HTMLElement>('[data-role="drag-handle"]');
      if (dragHandle) {
        dragHandle.classList.toggle('hidden', isSplit);
        dragHandle.classList.toggle('inline-flex', !isSplit);
      }

      this.applyCardDragCursor(card);
    });
  }

  private updateSplitBar(): void {
    const groups = store.getSplitGroups();
    const busy = store.exportBusy;
    const hasCuts = store.splitAfterUids.size > 0;
    this.splitRangeInput.disabled = busy;
    this.splitApplyBtn.disabled = busy;
    this.splitEveryOneBtn.disabled = busy || store.items.length < 2;
    this.splitEveryTwoBtn.disabled = busy || store.items.length < 3;
    this.splitByFileBtn.disabled = busy || store.activeSourceCount < 2;
    this.splitClearBtn.disabled = busy || !hasCuts;
    this.splitClearBtn.classList.toggle('hidden', !hasCuts);
    this.splitClearBtn.classList.toggle('inline-flex', hasCuts);
    this.splitClearBtn.classList.toggle('sm:inline-flex', !hasCuts);
    this.splitExportBtn.disabled = busy || groups.length < 2;
    const exportLabel = document.createElement('span');
    exportLabel.textContent =
      groups.length >= 2 ? `Export Split ZIP (${groups.length} PDFs)` : 'Add a cut to split';
    this.splitExportBtn.innerHTML = SCISSORS_ICON;
    this.splitExportBtn.append(exportLabel);

    const frag = document.createDocumentFragment();
    for (const group of groups) {
      const accent = SOURCE_ACCENTS[group.index % SOURCE_ACCENTS.length];
      const chip = document.createElement('span');
      chip.className =
        'inline-flex items-center gap-1.5 rounded-full border border-rule bg-surface px-2.5 py-0.5 font-mono text-[11px] font-bold text-ink';

      const dot = document.createElement('span');
      dot.className = 'h-2 w-2 rounded-full';
      dot.style.backgroundColor = accent.dot;

      const label = document.createTextNode(`Part ${group.index + 1}: ${group.label} `);

      const count = document.createElement('span');
      count.className = 'text-ink-soft font-medium';
      count.textContent = `(${group.items.length})`;

      chip.append(dot, label, count);
      frag.append(chip);
    }
    this.splitChipsEl.replaceChildren(frag);
  }

  private updateOrderBadges(): void {
    store.items.forEach((item, index) => {
      const card = this.cardMap.get(item.uid);
      if (card) this.applyOrderBadge(card, index);
    });
  }

  private updateToolbar(): void {
    const total = store.items.length;
    const files = store.activeSourceCount;
    const selected = store.selectedCount;
    const isMerge = store.mode === 'merge';
    const isSplit = store.mode === 'split';
    const isTouch = this.coarsePointerQuery.matches;

    for (const [id, btn] of this.modeBtns) {
      const active = store.mode === id;
      btn.setAttribute('aria-selected', String(active));
      btn.className = active
        ? 'btn-press inline-flex h-9 sm:h-7 items-center justify-center rounded-lg bg-forest px-2.5 sm:px-3 text-xs font-semibold text-[#FCFBF7] shadow-sm cursor-pointer'
        : 'btn-press inline-flex h-9 sm:h-7 items-center justify-center rounded-lg px-2.5 sm:px-3 text-xs font-semibold text-ink-soft hover:text-ink hover:bg-surface/70 cursor-pointer';
    }

    this.summaryEl.textContent = `${total} ${total === 1 ? 'page' : 'pages'} · ${files} ${files === 1 ? 'file' : 'files'}`;

    const showBatch = selected > 0 && !isMerge;
    if (showBatch) {
      this.selectionChipEl.textContent = `${selected} selected`;
      this.mobileSelectionChipEl.textContent = `${selected} sel`;
    }
    this.selectionChipEl.classList.toggle('hidden', true);
    this.selectionChipEl.classList.toggle('md:inline-flex', showBatch);
    this.batchGroupEl.classList.toggle('hidden', true);
    this.batchGroupEl.classList.toggle('md:flex', showBatch);
    this.mobileSelectionBar.classList.toggle('hidden', !showBatch);
    this.mobileSelectionBar.classList.toggle('flex', showBatch);
    document.documentElement.classList.toggle('has-mobile-selection-bar', showBatch);

    const undoLabel = store.nextUndoLabel;
    this.undoBtn.disabled = !store.canUndo || store.exportBusy;
    this.undoBtn.title = isTouch
      ? undoLabel
        ? `Undo ${undoLabel}`
        : 'Nothing to undo'
      : undoLabel
        ? `Undo ${undoLabel} (Ctrl/Cmd+Z)`
        : 'Nothing to undo (Ctrl/Cmd+Z)';

    const isSingle = store.layout === 'single';
    this.layoutSwitchEl.classList.toggle('hidden', isMerge);
    this.layoutSwitchEl.classList.toggle('inline-flex', !isMerge);
    this.gridLayoutBtn.setAttribute('aria-pressed', String(!isSingle));
    this.singleLayoutBtn.setAttribute('aria-pressed', String(isSingle));
    this.gridLayoutBtn.className = !isSingle
      ? 'btn-press flex h-full w-9 sm:w-7 items-center justify-center rounded-md bg-forest text-[#FCFBF7] shadow-xs cursor-pointer'
      : 'btn-press flex h-full w-9 sm:w-7 items-center justify-center rounded-md text-ink-soft hover:text-ink hover:bg-surface/70 cursor-pointer';
    this.singleLayoutBtn.className = isSingle
      ? 'btn-press flex h-full w-9 sm:w-7 items-center justify-center rounded-md bg-forest text-[#FCFBF7] shadow-xs cursor-pointer'
      : 'btn-press flex h-full w-9 sm:w-7 items-center justify-center rounded-md text-ink-soft hover:text-ink hover:bg-surface/70 cursor-pointer';

    this.selectAllBtn.classList.toggle('hidden', isMerge);
    this.selectAllBtn.classList.toggle('inline-flex', !isMerge);
    this.clearSelBtn.classList.toggle('hidden', true);
    this.clearSelBtn.classList.toggle('md:inline-flex', !isMerge);
    this.selectAllBtn.disabled = store.exportBusy || total === 0 || selected === total;
    this.clearSelBtn.disabled = store.exportBusy || selected === 0;
    this.batchRotateBtn.disabled = store.exportBusy || selected === 0;
    this.batchDeleteBtn.disabled = store.exportBusy || selected === 0;
    this.mobileMovePrevBtn.disabled = store.exportBusy || isSplit || !this.canMoveSelected(-1);
    this.mobileMoveNextBtn.disabled = store.exportBusy || isSplit || !this.canMoveSelected(1);
    this.mobileRotateBtn.disabled = store.exportBusy || selected === 0;
    this.mobileDeleteBtn.disabled = store.exportBusy || selected === 0;
    this.mobileClearBtn.disabled = store.exportBusy || selected === 0;
    this.addBtn.classList.toggle('hidden', !isMerge);
    this.addBtn.classList.toggle('inline-flex', isMerge);
    this.addBtn.disabled = store.exportBusy;
    this.batchRotateBtn.title = isTouch
      ? 'Rotate selected 90° clockwise'
      : 'Rotate selected 90° clockwise (R)';
    this.batchDeleteBtn.title = isTouch
      ? 'Remove selected pages'
      : 'Remove selected pages (Delete)';
    this.clearSelBtn.title = isTouch ? 'Clear selection' : 'Clear selection (Esc)';
  }

  private createCard(item: PageItem, source: SourceFile): HTMLElement {
    const accent = SOURCE_ACCENTS[(source.accentIndex ?? 0) % SOURCE_ACCENTS.length];
    const isTouch = this.coarsePointerQuery.matches;
    const pageDescriptor = `${source.name}${source.kind === 'pdf' ? ` page ${item.pageIndex + 1}` : ''}`;

    const card = document.createElement('article');
    card.dataset.uid = item.uid;
    card.className =
      'page-card group relative flex w-full flex-col gap-2 sm:gap-2.5 rounded-2xl border border-rule bg-surface p-2 sm:p-2.5 select-none';
    this.applyCardDragCursor(card);

    // Visual Split mode part pill (sits neatly above top-left corner).
    const partBadge = document.createElement('span');
    partBadge.dataset.role = 'part-badge';
    partBadge.className =
      'hidden pointer-events-none absolute -top-2.5 left-3 z-10 rounded-full px-2 py-0.5 font-mono text-[10px] font-bold text-white shadow-sm';

    // Visual Split mode gutter divider line + clickable scissors button.
    const cutLine = document.createElement('span');
    cutLine.dataset.role = 'cut-line';
    cutLine.className =
      'split-cut-line hidden pointer-events-none absolute -right-[15px] -top-2 -bottom-2 z-10 w-[2px] border-r-2 border-dashed border-copper';

    const cutBtn = document.createElement('button');
    cutBtn.type = 'button';
    cutBtn.dataset.role = 'cut-btn';
    cutBtn.className = 'split-cut-btn hidden no-drag';
    cutBtn.innerHTML = SCISSORS_ICON;
    cutBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      if (store.exportBusy) return;
      store.toggleSplitAfter(item.uid);
    });

    const header = document.createElement('div');
    header.className = 'flex items-center justify-between gap-1 min-w-0';

    const selectWrap = document.createElement('label');
    selectWrap.className =
      'no-drag inline-flex items-center gap-1 cursor-pointer shrink-0 min-h-[36px] sm:min-h-0 px-0.5 -ml-0.5';
    selectWrap.title = isTouch ? 'Select page' : 'Select page (Shift+Click for range)';

    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.checked = item.selected;
    checkbox.dataset.role = 'select';
    checkbox.ariaLabel = `Select ${pageDescriptor}`;
    checkbox.className = 'page-checkbox shrink-0';
    checkbox.addEventListener('click', (e) => {
      if (store.exportBusy) {
        e.preventDefault();
        return;
      }
      if (e.shiftKey) {
        e.preventDefault();
        store.toggleSelect(item.uid, true);
        // Chromium reverts a checkbox's visual checked state after click dispatch when preventDefault() is called.
        queueMicrotask(() => {
          const latest = store.items.find((entry) => entry.uid === item.uid);
          if (latest) checkbox.checked = latest.selected;
        });
      }
    });
    checkbox.addEventListener('change', () => {
      if (store.exportBusy) {
        checkbox.checked = !checkbox.checked;
        return;
      }
      store.setSelect(item.uid, checkbox.checked);
    });

    const orderBadge = document.createElement('span');
    orderBadge.dataset.role = 'order';
    orderBadge.className =
      'font-mono text-[10px] sm:text-[11px] font-semibold tabular-nums text-ink-soft bg-desk/75 border border-rule/80 rounded-md px-1 sm:px-1.5 py-0.5 leading-none';

    selectWrap.append(checkbox, orderBadge);

    const headerRight = document.createElement('div');
    headerRight.className = 'flex items-center gap-0.5 shrink-0';

    const makeCardAction = (
      role: 'zoom' | 'rotate' | 'delete',
      title: string,
      ariaLabel: string,
      iconHtml: string,
      variant: 'neutral' | 'danger',
      onClick: () => void,
      mobileMode: boolean,
    ): HTMLButtonElement => {
      const btn = document.createElement('button');
      btn.type = 'button';
      if (role !== 'zoom') btn.dataset.role = role;
      btn.title = title;
      btn.ariaLabel = ariaLabel;
      const colorCls =
        variant === 'danger'
          ? 'text-ink-soft hover:text-white hover:bg-terracotta focus-visible:outline-terracotta'
          : 'text-ink-soft hover:text-forest hover:bg-sage-wash focus-visible:outline-forest-mid';
      btn.className = mobileMode
        ? `btn-press flex h-9 w-full items-center justify-center rounded-lg border border-rule/75 bg-desk/35 ${colorCls} focus-visible:outline-2 focus-visible:outline-offset-1 disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer`
        : `btn-press flex h-[22px] w-[22px] lg:h-6 lg:w-6 xl:h-7 xl:w-7 items-center justify-center rounded-lg ${colorCls} focus-visible:outline-2 focus-visible:outline-offset-1 disabled:opacity-40 disabled:pointer-events-none transition-colors cursor-pointer`;
      btn.innerHTML = iconHtml;
      btn.addEventListener('click', (e) => {
        e.stopPropagation();
        onClick();
      });
      return btn;
    };

    const actions = document.createElement('div');
    actions.className = 'card-desktop-actions no-drag items-center gap-0 shrink-0';

    const rotateTitle = isTouch ? 'Rotate 90° clockwise' : 'Rotate 90° clockwise (R)';
    const deleteTitle = isTouch ? 'Remove page' : 'Remove page (Delete)';

    actions.append(
      makeCardAction(
        'zoom',
        'Quick preview page',
        `Preview ${pageDescriptor}`,
        ZOOM_ICON,
        'neutral',
        () => this.onPreview(item.uid),
        false,
      ),
      makeCardAction(
        'rotate',
        rotateTitle,
        `Rotate ${pageDescriptor} 90 degrees clockwise`,
        ROTATE_ICON,
        'neutral',
        () => {
          if (store.exportBusy) return;
          store.rotateItem(item.uid);
        },
        false,
      ),
      makeCardAction(
        'delete',
        deleteTitle,
        `Delete ${pageDescriptor}`,
        DELETE_ICON,
        'danger',
        () => {
          if (store.exportBusy) return;
          store.deleteItem(item.uid);
        },
        false,
      ),
    );

    const dragHandle = document.createElement('div');
    dragHandle.dataset.role = 'drag-handle';
    dragHandle.setAttribute('role', 'img');
    dragHandle.setAttribute('aria-label', 'Drag to reorder page');
    dragHandle.title = 'Drag to reorder page';
    dragHandle.className =
      'drag-handle inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-lg border border-rule/80 bg-desk/65 text-ink-soft transition-colors';
    dragHandle.innerHTML = GRIP_ICON;
    dragHandle.addEventListener('click', (e) => e.stopPropagation());

    headerRight.append(actions, dragHandle);
    header.append(selectWrap, headerRight);

    const viewport = document.createElement('div');
    viewport.dataset.role = 'viewport';
    viewport.className =
      'relative aspect-square w-full overflow-hidden rounded-xl bg-[#E7DED0] border border-rule/70 shadow-[inset_0_2px_6px_rgba(27,23,20,0.08)] flex items-center justify-center p-2.5 cursor-pointer';

    const rotStage = document.createElement('div');
    rotStage.dataset.role = 'rot-stage';
    rotStage.className = 'rot-stage w-full h-full flex items-center justify-center';

    if (source.kind === 'pdf') {
      const skeleton = document.createElement('div');
      skeleton.dataset.role = 'skeleton';
      skeleton.className =
        'absolute inset-4 rounded-md bg-surface/85 border border-rule/60 animate-pulse';

      const canvas = document.createElement('canvas');
      canvas.className =
        'relative max-w-full max-h-full w-auto h-auto rounded-[4px] shadow-[0_6px_16px_rgba(27,23,20,0.2)] ring-1 ring-ink/10 bg-white opacity-0 transition-opacity duration-200';
      rotStage.append(canvas);
      viewport.append(skeleton, rotStage);

      this.canvasMap.set(item.uid, canvas);
      const initialScale = store.layout === 'single' ? SINGLE_VIEW_SCALE : GRID_THUMBNAIL_SCALE;
      this.thumbnails.observe(
        canvas,
        source.id,
        item.pageIndex,
        (failed) => {
          if (!canvas.isConnected) return;
          skeleton.remove();
          if (failed) {
            const fallback = document.createElement('span');
            fallback.className = 'text-[10px] font-mono font-semibold text-ink-soft text-center px-2';
            fallback.textContent = 'Preview unavailable';
            rotStage.replaceChildren(fallback);
          } else {
            canvas.classList.remove('opacity-0');
            const latest = store.items.find((entry) => entry.uid === item.uid);
            if (latest) this.applySingleCardFit(card, latest);
          }
        },
        initialScale,
      );
    } else {
      const img = document.createElement('img');
      img.src = source.imageUrl ?? '';
      img.alt = source.name;
      img.draggable = false;
      img.className =
        'max-w-full max-h-full w-auto h-auto rounded-[4px] shadow-[0_6px_16px_rgba(27,23,20,0.2)] ring-1 ring-ink/10 object-contain';
      rotStage.append(img);
      viewport.append(rotStage);
    }

    const rotBadge = document.createElement('span');
    rotBadge.dataset.role = 'rot-badge';
    rotBadge.className =
      'hidden absolute bottom-2 right-2 rounded-md bg-forest px-1.5 py-0.5 font-mono text-[10px] font-bold tabular-nums text-[#FCFBF7] shadow-sm';
    viewport.append(rotBadge);

    viewport.addEventListener('click', (e) => {
      if (store.exportBusy || Date.now() < this.suppressViewportClickUntil) return;
      store.toggleSelect(item.uid, e.shiftKey);
    });
    viewport.addEventListener('dblclick', (e) => {
      e.stopPropagation();
      this.onPreview(item.uid);
    });

    const footer = document.createElement('div');
    footer.className = 'flex items-center justify-between gap-2 min-w-0 pt-0.5';

    const nameGroup = document.createElement('div');
    nameGroup.className = 'flex items-center gap-1.5 min-w-0';

    const dot = document.createElement('span');
    dot.className = 'h-2 w-2 shrink-0 rounded-full';
    dot.style.backgroundColor = accent.dot;
    dot.setAttribute('aria-hidden', 'true');

    const nameEl = document.createElement('span');
    nameEl.className = 'truncate text-xs font-semibold text-ink';
    nameEl.title = source.name;
    nameEl.textContent = source.name;

    nameGroup.append(dot, nameEl);

    const tagText =
      source.kind === 'pdf'
        ? `p.${item.pageIndex + 1}`
        : source.mimeType === 'image/png'
          ? 'PNG'
          : 'JPG';

    const tagEl = document.createElement('span');
    tagEl.className =
      'shrink-0 rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none';
    tagEl.style.backgroundColor = accent.bg;
    tagEl.style.color = accent.text;
    tagEl.textContent = tagText;

    footer.append(nameGroup, tagEl);

    const mobileActions = document.createElement('div');
    mobileActions.className = 'card-mobile-actions no-drag grid-cols-3 gap-1 pt-0.5';
    mobileActions.append(
      makeCardAction(
        'zoom',
        'Quick preview page',
        `Preview ${pageDescriptor}`,
        ZOOM_ICON,
        'neutral',
        () => this.onPreview(item.uid),
        true,
      ),
      makeCardAction(
        'rotate',
        rotateTitle,
        `Rotate ${pageDescriptor} 90 degrees clockwise`,
        ROTATE_ICON,
        'neutral',
        () => {
          if (store.exportBusy) return;
          store.rotateItem(item.uid);
        },
        true,
      ),
      makeCardAction(
        'delete',
        deleteTitle,
        `Delete ${pageDescriptor}`,
        DELETE_ICON,
        'danger',
        () => {
          if (store.exportBusy) return;
          store.deleteItem(item.uid);
        },
        true,
      ),
    );

    card.append(partBadge, cutLine, cutBtn, header, viewport, footer, mobileActions);
    return card;
  }

  private applyOrderBadge(card: HTMLElement, index: number): void {
    const badge = card.querySelector('[data-role="order"]');
    if (badge) badge.textContent = `#${String(index + 1).padStart(2, '0')}`;
  }

  private applySelectionState(card: HTMLElement, item: PageItem): void {
    const checkbox = card.querySelector<HTMLInputElement>('[data-role="select"]');
    if (checkbox && checkbox.checked !== item.selected) {
      checkbox.checked = item.selected;
    }
    card.classList.toggle('is-selected', item.selected);
  }

  private applyRotationState(card: HTMLElement, item: PageItem, pop: boolean): void {
    const prev = this.lastRotationMap.get(item.uid);
    this.lastRotationMap.set(item.uid, item.rotation);

    const rotStage = card.querySelector<HTMLElement>('[data-role="rot-stage"]');
    if (rotStage) {
      rotStage.style.transform = `rotate(${item.rotation}deg)`;
      if (pop && prev !== item.rotation) {
        rotStage.classList.remove('rot-pop');
        void rotStage.offsetWidth;
        rotStage.classList.add('rot-pop');
      }
    }
    const rotBadge = card.querySelector<HTMLElement>('[data-role="rot-badge"]');
    if (rotBadge) {
      if (item.rotation === 0) {
        rotBadge.classList.add('hidden');
      } else {
        rotBadge.textContent = `${item.rotation}°`;
        rotBadge.classList.remove('hidden');
      }
    }
  }
}
