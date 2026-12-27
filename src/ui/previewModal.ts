import type { PDFPageProxy } from 'pdfjs-dist';
import { store } from '../state/store';

let ingestModulePromise: Promise<typeof import('../pdf/ingest')> | null = null;
function loadIngest() {
  if (!ingestModulePromise) {
    ingestModulePromise = import('../pdf/ingest').catch((err) => {
      ingestModulePromise = null;
      throw err;
    });
  }
  return ingestModulePromise;
}
import { SOURCE_ACCENTS } from '../types';
import { normalizeRotation } from '../utils/format';

const ZOOM_STEPS = [50, 75, 100, 125, 150, 200, 250, 300] as const;
const BASE_PDF_SCALE = 1.5;
const MAX_CANVAS_DIM = 4096;
const MAX_CANVAS_AREA = 12_000_000;

function isTouchOrCompact(): boolean {
  return (
    window.matchMedia('(pointer: coarse)').matches ||
    window.matchMedia('(max-width: 767px)').matches
  );
}

export class PreviewModal {
  private backdrop: HTMLDivElement;
  private panel: HTMLDivElement;
  private titleEl: HTMLHeadingElement;
  private metaEl: HTMLSpanElement;
  private bodyEl: HTMLDivElement;
  private stageEl: HTMLDivElement;
  private zoomOutBtn: HTMLButtonElement;
  private zoomResetBtn: HTMLButtonElement;
  private zoomInBtn: HTMLButtonElement;
  private selectBtn: HTMLButtonElement;
  private rotateBtn: HTMLButtonElement;
  private deleteBtn: HTMLButtonElement;
  private closeBtn: HTMLButtonElement;
  private prevBtn: HTMLButtonElement;
  private nextBtn: HTMLButtonElement;
  private currentUid: string | null = null;
  private zoomPercent = 100;
  private renderToken = 0;
  private activeRenderTask: { cancel: () => void } | null = null;
  private lastFocused: HTMLElement | null = null;
  private lastRenderedRotation: number | null = null;
  private lastRenderedUid: string | null = null;

  constructor() {
    this.backdrop = document.createElement('div');
    this.backdrop.id = 'preview-modal';
    this.backdrop.role = 'dialog';
    this.backdrop.ariaModal = 'true';
    this.backdrop.setAttribute('aria-labelledby', 'preview-modal-title');
    this.backdrop.className = [
      'hidden fixed inset-0 z-50 flex-col items-center justify-center bg-[#25211D]/60 backdrop-blur-md',
      'p-2 pt-[max(0.5rem,env(safe-area-inset-top))] pb-[max(0.5rem,env(safe-area-inset-bottom))] pl-[max(0.5rem,env(safe-area-inset-left))] pr-[max(0.5rem,env(safe-area-inset-right))] sm:p-6',
    ].join(' ');

    this.panel = document.createElement('div');
    this.panel.className =
      'modal-spring relative flex w-full max-w-5xl h-full max-h-[94dvh] sm:h-[90vh] sm:max-h-none flex-col overflow-hidden rounded-2xl border border-rule bg-surface shadow-[0_28px_80px_rgba(18,29,25,0.48)]';

    const header = document.createElement('div');
    header.className =
      'shrink-0 flex flex-col lg:flex-row lg:items-center lg:justify-between gap-2 lg:gap-3 border-b border-rule/80 bg-[#F7F2E8] px-3 sm:px-5 py-2.5 sm:py-3';

    const titleRow = document.createElement('div');
    titleRow.className = 'flex items-start justify-between gap-2 min-w-0 lg:flex-1';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'min-w-0 flex-1';

    this.titleEl = document.createElement('h2');
    this.titleEl.id = 'preview-modal-title';
    this.titleEl.className = 'font-display text-base sm:text-lg font-medium text-ink truncate';

    this.metaEl = document.createElement('span');
    this.metaEl.className = 'block font-mono text-[11px] font-medium text-ink-soft mt-0.5 truncate';

    titleWrap.append(this.titleEl, this.metaEl);

    this.closeBtn = document.createElement('button');
    this.closeBtn.type = 'button';
    this.closeBtn.ariaLabel = 'Close preview';
    this.closeBtn.className =
      'btn-press shrink-0 flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-lg text-ink-soft hover:bg-ink/10 hover:text-ink transition-colors cursor-pointer';
    this.closeBtn.innerHTML =
      '<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    this.closeBtn.addEventListener('click', () => this.close());

    const controls = document.createElement('div');
    controls.className = 'flex flex-wrap items-center justify-between lg:justify-end gap-1.5 sm:gap-2 shrink-0';

    // Crisp zoom stepper pill inside the preview modal.
    const zoomGroup = document.createElement('div');
    zoomGroup.setAttribute('role', 'group');
    zoomGroup.setAttribute('aria-label', 'Zoom controls');
    zoomGroup.className =
      'inline-flex h-9 sm:h-8 items-center rounded-lg border border-rule bg-surface overflow-hidden';

    this.zoomOutBtn = document.createElement('button');
    this.zoomOutBtn.type = 'button';
    this.zoomOutBtn.ariaLabel = 'Zoom out';
    this.zoomOutBtn.className =
      'btn-press flex h-full w-9 sm:w-8 items-center justify-center text-ink hover:bg-sage-wash hover:text-forest disabled:opacity-35 disabled:pointer-events-none cursor-pointer';
    this.zoomOutBtn.innerHTML =
      '<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M5 12h14"/></svg>';
    this.zoomOutBtn.addEventListener('click', () => this.zoomOut());

    this.zoomResetBtn = document.createElement('button');
    this.zoomResetBtn.type = 'button';
    this.zoomResetBtn.className =
      'btn-press flex h-full min-w-[3rem] sm:min-w-[3.4rem] items-center justify-center border-x border-rule/80 px-1.5 sm:px-2 font-mono text-[11px] font-bold tabular-nums text-ink hover:bg-sage-wash hover:text-forest cursor-pointer';
    this.zoomResetBtn.addEventListener('click', () => this.resetZoom());

    this.zoomInBtn = document.createElement('button');
    this.zoomInBtn.type = 'button';
    this.zoomInBtn.ariaLabel = 'Zoom in';
    this.zoomInBtn.className =
      'btn-press flex h-full w-9 sm:w-8 items-center justify-center text-ink hover:bg-sage-wash hover:text-forest disabled:opacity-35 disabled:pointer-events-none cursor-pointer';
    this.zoomInBtn.innerHTML =
      '<svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>';
    this.zoomInBtn.addEventListener('click', () => this.zoomIn());

    zoomGroup.append(this.zoomOutBtn, this.zoomResetBtn, this.zoomInBtn);

    this.selectBtn = document.createElement('button');
    this.selectBtn.type = 'button';
    this.selectBtn.addEventListener('click', () => {
      if (!this.currentUid || store.exportBusy) return;
      store.toggleSelect(this.currentUid);
      this.syncControls();
    });

    this.rotateBtn = document.createElement('button');
    this.rotateBtn.type = 'button';
    this.rotateBtn.ariaLabel = 'Rotate page 90 degrees clockwise';
    this.rotateBtn.className =
      'btn-press inline-flex h-9 w-9 sm:h-8 sm:w-auto items-center justify-center gap-1.5 rounded-lg border border-rule bg-surface sm:px-3 text-xs font-semibold text-ink hover:border-forest hover:bg-sage-wash hover:text-forest disabled:opacity-40 disabled:pointer-events-none cursor-pointer';
    this.rotateBtn.innerHTML =
      '<svg class="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12a9 9 0 1 1-2.64-6.36"/><path d="M21 3v6h-6"/></svg><span class="hidden sm:inline">Rotate</span>';
    this.rotateBtn.addEventListener('click', () => this.rotateCurrent());

    this.deleteBtn = document.createElement('button');
    this.deleteBtn.type = 'button';
    this.deleteBtn.ariaLabel = 'Remove page';
    this.deleteBtn.className =
      'btn-press inline-flex h-9 w-9 sm:h-8 sm:w-auto items-center justify-center gap-1.5 rounded-lg border border-terracotta/30 bg-terracotta-wash sm:px-3 text-xs font-semibold text-terracotta hover:bg-terracotta hover:text-white disabled:opacity-40 disabled:pointer-events-none cursor-pointer';
    this.deleteBtn.innerHTML =
      '<svg class="h-4 w-4 sm:h-3.5 sm:w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg><span class="hidden sm:inline">Remove</span>';
    this.deleteBtn.addEventListener('click', () => this.deleteCurrent());

    this.syncControlTitles();

    // Keep close button pinned top-right on mobile while sitting at the far right on desktop.
    const mobileCloseWrap = document.createElement('div');
    mobileCloseWrap.className = 'lg:hidden shrink-0';
    titleRow.append(titleWrap, mobileCloseWrap);

    const desktopCloseSlot = this.closeBtn;
    const syncClosePlacement = () => {
      if (window.innerWidth < 1024) {
        if (desktopCloseSlot.parentElement !== mobileCloseWrap) {
          mobileCloseWrap.append(desktopCloseSlot);
        }
      } else if (desktopCloseSlot.parentElement !== controls) {
        controls.append(desktopCloseSlot);
      }
    };

    controls.append(zoomGroup, this.selectBtn, this.rotateBtn, this.deleteBtn);
    syncClosePlacement();
    window.addEventListener('resize', syncClosePlacement);
    header.append(titleRow, controls);

    const viewerFrame = document.createElement('div');
    viewerFrame.className = 'relative flex-1 min-h-0 bg-desk';

    // m-auto child inside flex overflow-auto keeps zoomed pages fully scrollable on all edges.
    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'flex h-full w-full overflow-auto overscroll-contain p-3 sm:p-10';

    this.stageEl = document.createElement('div');
    this.stageEl.className = 'm-auto flex items-center justify-center shrink-0';

    this.bodyEl.append(this.stageEl);

    // Ctrl/Cmd + mouse wheel zooms smoothly inside preview.
    this.bodyEl.addEventListener(
      'wheel',
      (e) => {
        if (!e.ctrlKey && !e.metaKey) return;
        e.preventDefault();
        if (e.deltaY < 0) this.zoomIn();
        else if (e.deltaY > 0) this.zoomOut();
      },
      { passive: false },
    );

    this.prevBtn = document.createElement('button');
    this.prevBtn.type = 'button';
    this.prevBtn.ariaLabel = 'Previous page';
    this.prevBtn.className =
      'btn-press absolute left-2 sm:left-3 top-1/2 -translate-y-1/2 z-10 flex h-10 w-10 items-center justify-center rounded-full border border-rule bg-surface/92 backdrop-blur-xs text-ink shadow-md hover:bg-forest hover:text-white hover:border-forest disabled:opacity-30 disabled:pointer-events-none cursor-pointer';
    this.prevBtn.innerHTML =
      '<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m15 18-6-6 6-6"/></svg>';
    this.prevBtn.addEventListener('click', () => this.step(-1));

    this.nextBtn = document.createElement('button');
    this.nextBtn.type = 'button';
    this.nextBtn.ariaLabel = 'Next page';
    this.nextBtn.className =
      'btn-press absolute right-2 sm:right-3 top-1/2 -translate-y-1/2 z-10 flex h-10 w-10 items-center justify-center rounded-full border border-rule bg-surface/92 backdrop-blur-xs text-ink shadow-md hover:bg-forest hover:text-white hover:border-forest disabled:opacity-30 disabled:pointer-events-none cursor-pointer';
    this.nextBtn.innerHTML =
      '<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m9 18 6-6-6-6"/></svg>';
    this.nextBtn.addEventListener('click', () => this.step(1));

    viewerFrame.append(this.bodyEl, this.prevBtn, this.nextBtn);
    this.panel.append(header, viewerFrame);
    this.backdrop.append(this.panel);

    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) this.close();
    });
    this.backdrop.addEventListener('keydown', (e) => this.trapFocus(e));

    document.body.append(this.backdrop);
  }

  private syncControlTitles(): void {
    const touch = isTouchOrCompact();
    this.zoomOutBtn.title = touch ? 'Zoom out' : 'Zoom out (-)';
    this.zoomResetBtn.title = touch ? 'Reset zoom to 100%' : 'Reset zoom to 100% (0)';
    this.zoomInBtn.title = touch ? 'Zoom in' : 'Zoom in (+)';
    this.rotateBtn.title = touch ? 'Rotate 90° clockwise' : 'Rotate 90° clockwise (R)';
    this.deleteBtn.title = touch ? 'Remove page' : 'Remove page (Delete)';
  }

  private trapFocus(e: KeyboardEvent): void {
    if (e.key !== 'Tab' || !this.currentUid) return;
    const focusables = Array.from(
      this.panel.querySelectorAll<HTMLElement>(
        'button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex="-1"])',
      ),
    ).filter((el) => el.offsetParent !== null);
    if (focusables.length === 0) return;
    const first = focusables[0];
    const last = focusables[focusables.length - 1];
    const active = document.activeElement;
    if (!this.panel.contains(active)) {
      e.preventDefault();
      (e.shiftKey ? last : first).focus();
    } else if (e.shiftKey && active === first) {
      e.preventDefault();
      last.focus();
    } else if (!e.shiftKey && active === last) {
      e.preventDefault();
      first.focus();
    }
  }

  private clearStageMedia(): void {
    const oldCanvases = this.stageEl.querySelectorAll('canvas');
    for (const oldCanvas of oldCanvases) {
      oldCanvas.width = 0;
      oldCanvas.height = 0;
    }
    const oldImages = this.stageEl.querySelectorAll('img');
    for (const oldImg of oldImages) {
      oldImg.onerror = null;
      oldImg.removeAttribute('src');
    }
  }

  private showErrorState(message: string, allowRetry: boolean): void {
    this.clearStageMedia();
    const card = document.createElement('div');
    card.role = 'alert';
    card.className =
      'flex max-w-xs flex-col items-center gap-3 rounded-2xl border border-terracotta/35 bg-surface px-5 py-5 text-center shadow-sm';

    const icon = document.createElement('span');
    icon.className =
      'flex h-10 w-10 items-center justify-center rounded-xl bg-terracotta-wash text-terracotta';
    icon.innerHTML =
      '<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3Z"/><path d="M12 9v4M12 17h.01"/></svg>';

    const text = document.createElement('p');
    text.className = 'text-xs font-semibold text-ink leading-relaxed break-words';
    text.textContent = message;

    card.append(icon, text);
    if (allowRetry) {
      const retryBtn = document.createElement('button');
      retryBtn.type = 'button';
      retryBtn.textContent = 'Retry preview';
      retryBtn.className =
        'btn-press inline-flex h-9 items-center justify-center rounded-lg border border-rule bg-[#FAF6EE] px-3.5 text-xs font-semibold text-ink hover:border-forest hover:bg-sage-wash hover:text-forest cursor-pointer';
      retryBtn.addEventListener('click', () => {
        void this.renderCurrent();
      });
      card.append(retryBtn);
    }

    this.stageEl.replaceChildren(card);
  }

  private cancelPendingRender(): void {
    this.renderToken += 1;
    if (this.activeRenderTask) {
      try {
        this.activeRenderTask.cancel();
      } catch {
        // Ignore cancellation races.
      }
      this.activeRenderTask = null;
    }
  }

  get isOpen(): boolean {
    return this.currentUid !== null;
  }

  open(uid: string): void {
    const wasClosed = this.currentUid === null;
    const switchedPage = this.currentUid !== uid;
    if (wasClosed) {
      this.lastFocused =
        document.activeElement instanceof HTMLElement ? document.activeElement : null;
      this.zoomPercent = 100;
    }
    this.currentUid = uid;
    if (switchedPage) {
      this.bodyEl.scrollTop = 0;
      this.bodyEl.scrollLeft = 0;
    }
    this.backdrop.classList.remove('hidden');
    this.backdrop.classList.add('flex');
    document.body.classList.add('overflow-hidden');
    void this.renderCurrent();
    if (wasClosed) {
      this.closeBtn.focus();
    }
  }

  close(): void {
    if (!this.currentUid) return;
    this.currentUid = null;
    this.lastRenderedRotation = null;
    this.lastRenderedUid = null;
    this.cancelPendingRender();
    this.clearStageMedia();
    this.stageEl.replaceChildren();
    this.backdrop.classList.add('hidden');
    this.backdrop.classList.remove('flex');
    document.body.classList.remove('overflow-hidden');
    const prev = this.lastFocused;
    this.lastFocused = null;
    if (prev && prev.isConnected && !(prev instanceof HTMLButtonElement && prev.disabled)) {
      try {
        prev.focus();
      } catch {
        // Ignore non-focusable restoration targets.
      }
    }
  }

  step(delta: -1 | 1): void {
    if (!this.currentUid) return;
    const idx = store.items.findIndex((entry) => entry.uid === this.currentUid);
    if (idx === -1) return;
    const next = store.items[idx + delta];
    if (next) this.open(next.uid);
  }

  zoomIn(): void {
    const next = ZOOM_STEPS.find((step) => step > this.zoomPercent);
    if (!next) return;
    this.zoomPercent = next;
    void this.renderCurrent();
  }

  zoomOut(): void {
    const prev = [...ZOOM_STEPS].reverse().find((step) => step < this.zoomPercent);
    if (!prev) return;
    this.zoomPercent = prev;
    void this.renderCurrent();
  }

  resetZoom(): void {
    if (this.zoomPercent === 100) return;
    this.zoomPercent = 100;
    void this.renderCurrent();
  }

  rotateCurrent(): void {
    if (!this.currentUid || store.exportBusy) return;
    store.rotateItem(this.currentUid);
    void this.renderCurrent();
  }

  deleteCurrent(): void {
    if (!this.currentUid || store.exportBusy) return;
    const idx = store.items.findIndex((entry) => entry.uid === this.currentUid);
    const nextFallback = store.items[idx + 1]?.uid ?? store.items[idx - 1]?.uid ?? null;
    store.deleteItem(this.currentUid);
    if (nextFallback) {
      this.open(nextFallback);
    } else {
      this.close();
    }
  }

  syncIfOpen(): void {
    if (!this.currentUid) return;
    const item = store.items.find((entry) => entry.uid === this.currentUid);
    if (!item) {
      this.close();
      return;
    }
    if (this.lastRenderedRotation !== null && item.rotation !== this.lastRenderedRotation) {
      void this.renderCurrent();
      return;
    }
    this.syncControls();
  }

  private syncControls(): void {
    if (!this.currentUid) return;
    const idx = store.items.findIndex((entry) => entry.uid === this.currentUid);
    const item = store.items[idx];
    if (!item) return;
    const source = store.sources.get(item.sourceId);
    if (!source) return;

    const accent = SOURCE_ACCENTS[(source.accentIndex ?? 0) % SOURCE_ACCENTS.length];
    this.syncControlTitles();
    this.titleEl.textContent = source.name;
    this.titleEl.title = source.name;
    const pageLabel =
      source.kind === 'pdf' ? `Page ${item.pageIndex + 1} of ${source.pageCount}` : 'Image';
    const rotLabel = item.rotation > 0 ? ` · Rotated ${item.rotation}°` : '';
    this.metaEl.textContent = `#${String(idx + 1).padStart(2, '0')} of ${String(store.items.length).padStart(2, '0')} · ${pageLabel}${rotLabel}`;
    this.metaEl.style.color = accent.text;

    this.zoomResetBtn.textContent = `${this.zoomPercent}%`;
    this.zoomResetBtn.setAttribute('aria-label', `Zoom ${this.zoomPercent}%, reset to 100%`);
    this.zoomOutBtn.disabled = this.zoomPercent <= ZOOM_STEPS[0];
    this.zoomInBtn.disabled = this.zoomPercent >= ZOOM_STEPS[ZOOM_STEPS.length - 1];

    this.selectBtn.textContent = item.selected ? 'Selected' : 'Select';
    this.selectBtn.disabled = store.exportBusy;
    this.selectBtn.setAttribute('aria-pressed', String(item.selected));
    this.selectBtn.className = item.selected
      ? 'btn-press inline-flex h-9 sm:h-8 items-center gap-1.5 rounded-lg border border-forest bg-forest px-2.5 sm:px-3 text-xs font-semibold text-white disabled:opacity-45 disabled:pointer-events-none cursor-pointer'
      : 'btn-press inline-flex h-9 sm:h-8 items-center gap-1.5 rounded-lg border border-rule bg-surface px-2.5 sm:px-3 text-xs font-semibold text-ink hover:border-forest disabled:opacity-45 disabled:pointer-events-none cursor-pointer';

    this.rotateBtn.disabled = store.exportBusy;
    this.deleteBtn.disabled = store.exportBusy;
    this.prevBtn.disabled = idx <= 0;
    this.nextBtn.disabled = idx >= store.items.length - 1;
  }

  private async renderCurrent(): Promise<void> {
    if (!this.currentUid) return;
    this.cancelPendingRender();
    const token = this.renderToken;
    const item = store.items.find((entry) => entry.uid === this.currentUid);
    if (!item) {
      this.close();
      return;
    }
    const source = store.sources.get(item.sourceId);
    if (!source) {
      this.close();
      return;
    }

    const switchedPage = this.lastRenderedUid !== item.uid;
    this.lastRenderedUid = item.uid;
    this.lastRenderedRotation = item.rotation;
    this.syncControls();

    const loading = document.createElement('div');
    loading.className =
      'flex items-center gap-2 rounded-xl border border-rule bg-surface px-4 py-3 text-xs font-semibold text-ink-soft shadow-sm';
    loading.textContent = 'Rendering preview…';
    if (switchedPage || this.stageEl.children.length === 0) {
      this.clearStageMedia();
      this.stageEl.replaceChildren(loading);
    }

    if (source.kind === 'pdf') {
      let page: PDFPageProxy | null = null;
      let canvas: HTMLCanvasElement | null = null;
      let task: { cancel: () => void; promise: Promise<void> } | null = null;
      try {
        const { getPdfDocumentProxy } = await loadIngest();
        if (token !== this.renderToken) return;
        const doc = await getPdfDocumentProxy(source);
        if (token !== this.renderToken) return;
        page = await doc.getPage(item.pageIndex + 1);
        if (token !== this.renderToken) return;

        const totalRotation = normalizeRotation(page.rotate + item.rotation);
        const baseViewport = page.getViewport({ scale: 1, rotation: totalRotation });
        const targetScale = BASE_PDF_SCALE * (this.zoomPercent / 100);
        const displayWidth = Math.max(1, Math.round(baseViewport.width * targetScale));
        const displayHeight = Math.max(1, Math.round(baseViewport.height * targetScale));

        // Clamp backing canvas dimensions & pixel area safely while keeping crisp high-res detail.
        const maxSide = Math.max(displayWidth, displayHeight);
        const area = displayWidth * displayHeight;
        let scaleLimit = 1;
        if (maxSide > MAX_CANVAS_DIM) {
          scaleLimit = Math.min(scaleLimit, MAX_CANVAS_DIM / maxSide);
        }
        if (area > MAX_CANVAS_AREA) {
          scaleLimit = Math.min(scaleLimit, Math.sqrt(MAX_CANVAS_AREA / area));
        }
        const renderScale = targetScale * scaleLimit;
        const viewport = page.getViewport({ scale: renderScale, rotation: totalRotation });

        canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(viewport.width));
        canvas.height = Math.max(1, Math.round(viewport.height));
        canvas.style.width = `${displayWidth}px`;
        canvas.style.height = `${displayHeight}px`;
        canvas.className =
          'block rounded-lg bg-white shadow-[0_14px_38px_rgba(27,23,20,0.22)] ring-1 ring-ink/10';

        const ctx = canvas.getContext('2d');
        if (!ctx) {
          canvas.width = 0;
          canvas.height = 0;
          canvas = null;
          if (token === this.renderToken) {
            this.showErrorState('Could not render preview for this page.', true);
          }
          return;
        }
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.fillStyle = '#FFFFFF';
        ctx.fillRect(0, 0, canvas.width, canvas.height);

        task = page.render({ canvasContext: ctx, viewport });
        this.activeRenderTask = task;
        await task.promise;
        if (token !== this.renderToken) {
          canvas.width = 0;
          canvas.height = 0;
          canvas = null;
          return;
        }

        const readyCanvas = canvas;
        canvas = null;
        this.clearStageMedia();
        this.stageEl.replaceChildren(readyCanvas);
      } catch (err) {
        if (canvas) {
          canvas.width = 0;
          canvas.height = 0;
          canvas = null;
        }
        const errName = err && typeof err === 'object' && 'name' in err ? String(err.name) : '';
        if (errName === 'RenderingCancelledException' || token !== this.renderToken) {
          return;
        }
        const isPasswordError =
          errName === 'PasswordException' ||
          (err instanceof Error && /password|encrypt/i.test(err.message));
        this.showErrorState(
          isPasswordError
            ? 'This PDF is password-protected and cannot be previewed.'
            : 'Could not render preview for this page.',
          !isPasswordError,
        );
      } finally {
        if (task && this.activeRenderTask === task) {
          this.activeRenderTask = null;
        }
        page?.cleanup();
      }
    } else {
      if (!source.imageUrl) {
        this.showErrorState('Preview is unavailable for this image.', false);
        return;
      }
      const natW = source.naturalWidth ?? 600;
      const natH = source.naturalHeight ?? 600;
      const factor = this.zoomPercent / 100;
      const rotation = normalizeRotation(item.rotation);
      const swap = rotation === 90 || rotation === 270;

      const targetW = Math.round(natW * factor);
      const targetH = Math.round(natH * factor);

      const box = document.createElement('div');
      box.className = 'flex items-center justify-center shrink-0';
      box.style.width = `${swap ? targetH : targetW}px`;
      box.style.height = `${swap ? targetW : targetH}px`;

      const img = document.createElement('img');
      img.src = source.imageUrl;
      img.alt = source.name;
      img.draggable = false;
      img.style.width = `${targetW}px`;
      img.style.height = `${targetH}px`;
      img.style.maxWidth = 'none';
      img.style.transform = `rotate(${rotation}deg)`;
      img.className =
        'block shrink-0 rounded-lg bg-white shadow-[0_14px_38px_rgba(27,23,20,0.22)] ring-1 ring-ink/10';
      img.onerror = () => {
        if (token !== this.renderToken) return;
        this.showErrorState('Could not render preview for this image.', true);
      };

      box.append(img);
      this.clearStageMedia();
      this.stageEl.replaceChildren(box);
    }
  }
}
