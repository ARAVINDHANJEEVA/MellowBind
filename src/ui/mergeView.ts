import Sortable from 'sortablejs';
import { store } from '../state/store';
import { SOURCE_ACCENTS } from '../types';
import { showToast } from './toast';
import { ThumbnailRenderer } from './thumbnails';

const UP_ICON =
  '<svg class="h-4 w-4 sm:h-3.5 sm:w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m18 15-6-6-6 6"/></svg>';
const DOWN_ICON =
  '<svg class="h-4 w-4 sm:h-3.5 sm:w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="m6 9 6 6 6-6"/></svg>';
const DELETE_ICON =
  '<svg class="h-4 w-4 sm:h-3.5 sm:w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="M19 6l-1 14H6L5 6"/></svg>';
const GRIP_ICON =
  '<svg class="h-4 w-4" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><circle cx="9" cy="6" r="1.5"/><circle cx="15" cy="6" r="1.5"/><circle cx="9" cy="12" r="1.5"/><circle cx="15" cy="12" r="1.5"/><circle cx="9" cy="18" r="1.5"/><circle cx="15" cy="18" r="1.5"/></svg>';

function isTouchOrCompact(): boolean {
  return (
    window.matchMedia('(pointer: coarse)').matches ||
    window.matchMedia('(max-width: 767px)').matches
  );
}

const ROW_GRAB_CLASSES = ['cursor-grab', 'active:cursor-grabbing'] as const;
const GRIP_HANDLE_CLASSES = [
  'h-10',
  'w-9',
  'border-rule/80',
  'bg-desk/70',
  'text-ink-soft',
  "after:content-['']",
  'after:absolute',
  'after:-inset-1.5',
] as const;
const GRIP_DESKTOP_CLASSES = [
  'h-auto',
  'w-auto',
  'p-1',
  'border-transparent',
  'bg-transparent',
  'text-ink-soft/60',
] as const;

function triggerHaptic(durationMs = 10): void {
  try {
    navigator.vibrate?.(durationMs);
  } catch {
    // Ignore browsers that block or do not support vibration.
  }
}

function applyRowDragClasses(row: HTMLElement, grip: HTMLElement | null, handleMode: boolean): void {
  row.classList.toggle(ROW_GRAB_CLASSES[0], !handleMode);
  row.classList.toggle(ROW_GRAB_CLASSES[1], !handleMode);
  if (!grip) return;
  for (const cls of GRIP_HANDLE_CLASSES) {
    grip.classList.toggle(cls, handleMode);
  }
  for (const cls of GRIP_DESKTOP_CLASSES) {
    grip.classList.toggle(cls, !handleMode);
  }
}

export class MergeView {
  readonly element: HTMLDivElement;
  private listEl: HTMLDivElement;
  private sortable: Sortable;
  private sortableHandleMode: boolean;
  private thumbnails = new ThumbnailRenderer();
  private canvasList: HTMLCanvasElement[] = [];
  private coarseQuery: MediaQueryList;
  private compactQuery: MediaQueryList;

  constructor() {
    this.element = document.createElement('div');
    this.element.id = 'merge-view';
    this.element.className = 'hidden max-w-4xl mx-auto';

    this.listEl = document.createElement('div');
    this.listEl.id = 'merge-file-list';
    this.listEl.className = 'flex flex-col gap-2.5 sm:gap-3';
    this.listEl.style.touchAction = 'pan-y';

    this.element.append(this.listEl);

    this.coarseQuery = window.matchMedia('(pointer: coarse)');
    this.compactQuery = window.matchMedia('(max-width: 639px)');

    this.sortableHandleMode = this.getHandleDragMode();
    this.sortable = this.createSortable(this.sortableHandleMode);

    const syncDragMode = () => this.applySortableOptions();
    this.coarseQuery.addEventListener('change', syncDragMode);
    this.compactQuery.addEventListener('change', syncDragMode);
  }

  private getHandleDragMode(): boolean {
    return this.coarseQuery.matches || this.compactQuery.matches;
  }

  private createSortable(handleMode: boolean): Sortable {
    return Sortable.create(this.listEl, {
      animation: 220,
      easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
      ghostClass: 'card-ghost',
      chosenClass: 'card-chosen',
      dragClass: 'card-drag',
      fallbackClass: 'card-fallback',
      forceFallback: true,
      fallbackOnBody: true,
      forceAutoScrollFallback: true,
      disabled: store.exportBusy,
      handle: handleMode ? '.merge-drag-handle' : undefined,
      delay: 0,
      touchStartThreshold: handleMode ? 3 : 0,
      fallbackTolerance: handleMode ? 3 : 4,
      scroll: true,
      scrollSensitivity: handleMode ? 96 : 140,
      scrollSpeed: handleMode ? 16 : 24,
      bubbleScroll: true,
      removeCloneOnHide: true,
      filter: 'button, input, label, .no-drag',
      preventOnFilter: false,
      onStart: (evt) => {
        if (store.exportBusy) return;
        document.documentElement.classList.add('is-sorting');
        triggerHaptic(10);
        // cloneNode(true) leaves <canvas> blank inside Sortable's fallback clone; copy pixels across.
        const ghost = Sortable.ghost;
        if (!ghost || ghost === evt.item) return;
        const srcCanvas = evt.item.querySelector('canvas');
        const ghostCanvas = ghost.querySelector('canvas');
        if (
          srcCanvas &&
          ghostCanvas &&
          srcCanvas.width > 0 &&
          srcCanvas.height > 0
        ) {
          try {
            ghostCanvas.width = srcCanvas.width;
            ghostCanvas.height = srcCanvas.height;
            const gCtx = ghostCanvas.getContext('2d');
            if (gCtx) {
              gCtx.imageSmoothingEnabled = true;
              gCtx.imageSmoothingQuality = 'high';
              gCtx.drawImage(srcCanvas, 0, 0);
            }
          } catch {
            // Ignore canvas copy errors on constrained/tainted contexts.
          }
        }
      },
      onUnchoose: () => {
        document.documentElement.classList.remove('is-sorting');
      },
      onEnd: () => {
        document.documentElement.classList.remove('is-sorting');
        const orderedSourceIds = Array.from(this.listEl.children)
          .map((child) => (child as HTMLElement).dataset.sourceId)
          .filter((id): id is string => Boolean(id));
        if (store.exportBusy) {
          const currentIds = store.getSourceGroups().map((g) => g.source.id);
          const diverged =
            orderedSourceIds.length !== currentIds.length ||
            orderedSourceIds.some((id, i) => id !== currentIds[i]);
          if (diverged) this.sync('items');
          return;
        }
        if (store.reorderSources(orderedSourceIds)) {
          triggerHaptic(10);
          showToast('Updated file order.', 'info', 2000);
        } else {
          const currentIds = store.getSourceGroups().map((g) => g.source.id);
          const diverged =
            orderedSourceIds.length !== currentIds.length ||
            orderedSourceIds.some((id, i) => id !== currentIds[i]);
          if (diverged) this.sync('items');
        }
      },
    });
  }

  private applySortableOptions(): void {
    const handleMode = this.getHandleDragMode();
    if (handleMode !== this.sortableHandleMode) {
      // Sortable computes nativeDraggable only in its constructor, so recreate on mode switch.
      document.documentElement.classList.remove('is-sorting');
      this.sortable.destroy();
      this.sortableHandleMode = handleMode;
      this.sortable = this.createSortable(handleMode);
    }

    for (const child of Array.from(this.listEl.children)) {
      if (!(child instanceof HTMLElement)) continue;
      applyRowDragClasses(child, child.querySelector<HTMLElement>('.merge-drag-handle'), handleMode);
    }
  }

  private releaseCanvases(): void {
    for (const canvas of this.canvasList) {
      this.thumbnails.unobserve(canvas);
      canvas.width = 0;
      canvas.height = 0;
    }
    this.canvasList = [];
  }

  private revealMovedRow(sourceId: string, preferredControl: 'up' | 'down'): void {
    window.requestAnimationFrame(() => {
      const movedRow = Array.from(this.listEl.children).find(
        (child): child is HTMLElement =>
          child instanceof HTMLElement && child.dataset.sourceId === sourceId,
      );
      if (!movedRow) return;
      movedRow.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      const primary = movedRow.querySelector<HTMLButtonElement>(
        `[data-role="move-${preferredControl}"]`,
      );
      const fallback = movedRow.querySelector<HTMLButtonElement>(
        `[data-role="move-${preferredControl === 'up' ? 'down' : 'up'}"]`,
      );
      const target = primary && !primary.disabled ? primary : fallback && !fallback.disabled ? fallback : null;
      target?.focus({ preventScroll: true });
    });
  }

  private setControlsBusy(busy: boolean): void {
    const controls = this.listEl.querySelectorAll<HTMLButtonElement | HTMLInputElement>(
      'button, input',
    );
    for (const el of controls) {
      if (busy) {
        if (!el.disabled) {
          el.dataset.busyLocked = '1';
          el.disabled = true;
        }
      } else if (el.dataset.busyLocked === '1') {
        delete el.dataset.busyLocked;
        el.disabled = false;
      }
    }
  }

  sync(reason = 'items'): void {
    const visible = store.mode === 'merge' && store.items.length > 0;
    this.element.classList.toggle('hidden', !visible);
    this.applySortableOptions();
    this.sortable.option('disabled', store.exportBusy);
    if (!visible) {
      if (store.items.length === 0 && this.canvasList.length > 0) {
        this.releaseCanvases();
        this.listEl.replaceChildren();
      }
      return;
    }

    // Avoid tearing down DOM (and wiping typed range inputs) on unrelated store updates.
    if (
      reason === 'metadata' ||
      reason === 'options' ||
      reason === 'selection' ||
      reason === 'layout' ||
      reason === 'splits'
    ) {
      return;
    }
    if (reason === 'export') {
      this.setControlsBusy(store.exportBusy);
      return;
    }

    this.releaseCanvases();
    this.listEl.replaceChildren();

    const handleMode = this.getHandleDragMode();
    const groups = store.getSourceGroups();
    groups.forEach((group, idx) => {
      const { source, items } = group;
      const accent = SOURCE_ACCENTS[(source.accentIndex ?? 0) % SOURCE_ACCENTS.length];

      const row = document.createElement('div');
      row.dataset.sourceId = source.id;
      row.className = [
        'relative flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-3',
        'rounded-2xl border border-rule bg-surface p-3 sm:p-3.5',
        'shadow-[0_2px_10px_rgba(27,23,20,0.05)] transition-[border-color,box-shadow,background-color] hover:border-[#B9AA91] hover:shadow-[0_8px_22px_rgba(27,23,20,0.1)]',
      ].join(' ');
      row.style.touchAction = 'pan-y';

      const left = document.createElement('div');
      left.className = 'flex items-center gap-2.5 sm:gap-3 flex-1 min-w-0';
      left.style.touchAction = 'pan-y';

      const grip = document.createElement('span');
      grip.setAttribute('role', 'button');
      grip.tabIndex = -1;
      grip.setAttribute('aria-label', 'Drag to reorder file');
      grip.title = 'Drag to reorder file';
      grip.className = [
        'merge-drag-handle relative inline-flex shrink-0 items-center justify-center rounded-lg border',
        'cursor-grab active:cursor-grabbing active:bg-sage-wash active:text-forest transition-colors',
      ].join(' ');
      grip.style.touchAction = 'none';
      grip.style.userSelect = 'none';
      grip.style.setProperty('-webkit-user-select', 'none');
      grip.style.setProperty('-webkit-touch-callout', 'none');
      grip.style.setProperty('-webkit-tap-highlight-color', 'transparent');
      grip.innerHTML = GRIP_ICON;
      applyRowDragClasses(row, grip, handleMode);

      const orderText = String(idx + 1).padStart(2, '0');
      const orderBadge = document.createElement('span');
      orderBadge.className =
        'hidden sm:inline-flex shrink-0 font-mono text-xs font-bold tabular-nums rounded-lg bg-desk/80 border border-rule px-2 py-1 text-ink';
      orderBadge.textContent = orderText;

      const thumbBox = document.createElement('div');
      thumbBox.className =
        'relative h-12 w-12 sm:h-14 sm:w-14 p-1 shrink-0 overflow-hidden rounded-lg bg-[#E7DED0] border border-rule/80 flex items-center justify-center';

      if (source.kind === 'pdf') {
        const canvas = document.createElement('canvas');
        canvas.className =
          'max-w-full max-h-full w-auto h-auto bg-white shadow-xs opacity-0 transition-opacity duration-200';
        if (items[0].rotation !== 0) {
          canvas.style.transform = `rotate(${items[0].rotation}deg)`;
        }
        thumbBox.append(canvas);
        this.canvasList.push(canvas);
        this.thumbnails.observe(canvas, source.id, items[0].pageIndex, (failed) => {
          if (!canvas.isConnected) return;
          if (failed) {
            const fallback = document.createElement('span');
            fallback.className = 'text-[9px] font-mono font-semibold text-ink-soft';
            fallback.textContent = 'PDF';
            thumbBox.replaceChildren(fallback);
          } else {
            canvas.classList.remove('opacity-0');
          }
        });
      } else if (source.imageUrl) {
        const img = document.createElement('img');
        img.src = source.imageUrl;
        img.alt = '';
        img.draggable = false;
        img.className = 'max-w-full max-h-full w-auto h-auto object-contain';
        if (items[0].rotation !== 0) {
          img.style.transform = `rotate(${items[0].rotation}deg)`;
        }
        img.onerror = () => {
          if (!img.isConnected) return;
          const fallback = document.createElement('span');
          fallback.className = 'text-[9px] font-mono font-semibold text-ink-soft';
          fallback.textContent = 'IMG';
          thumbBox.replaceChildren(fallback);
        };
        thumbBox.append(img);
      } else {
        const fallback = document.createElement('span');
        fallback.className = 'text-[9px] font-mono font-semibold text-ink-soft';
        fallback.textContent = 'IMG';
        thumbBox.append(fallback);
      }

      const info = document.createElement('div');
      info.className = 'min-w-0 flex-1';

      const nameEl = document.createElement('div');
      nameEl.className = 'flex items-center gap-1.5 text-sm font-bold text-ink min-w-0';
      const dotEl = document.createElement('span');
      dotEl.className = 'h-2.5 w-2.5 shrink-0 rounded-full';
      dotEl.style.backgroundColor = accent.dot;
      const nameText = document.createElement('span');
      nameText.className = 'truncate';
      nameText.title = source.name;
      nameText.textContent = source.name;
      nameEl.append(dotEl, nameText);

      const metaRow = document.createElement('div');
      metaRow.className = 'mt-1 flex flex-wrap items-center gap-1.5 sm:gap-2 text-xs';

      const mobileOrderBadge = document.createElement('span');
      mobileOrderBadge.className =
        'inline-flex sm:hidden shrink-0 font-mono text-[10px] font-bold tabular-nums rounded-md bg-desk/80 border border-rule px-1.5 py-0.5 text-ink';
      mobileOrderBadge.textContent = `#${orderText}`;

      const countBadge = document.createElement('span');
      countBadge.className = 'rounded-md px-1.5 py-0.5 font-mono text-[10px] font-bold';
      countBadge.style.backgroundColor = accent.bg;
      countBadge.style.color = accent.text;
      countBadge.textContent =
        source.kind === 'pdf'
          ? items.length === source.pageCount
            ? `${source.pageCount} ${source.pageCount === 1 ? 'page' : 'pages'}`
            : `${items.length} of ${source.pageCount} pages`
          : source.mimeType === 'image/png'
            ? 'PNG image'
            : 'JPG image';

      metaRow.append(mobileOrderBadge, countBadge);
      info.append(nameEl, metaRow);
      left.append(grip, orderBadge, thumbBox, info);

      const controls = document.createElement('div');
      controls.className =
        'no-drag flex flex-col sm:flex-row sm:flex-nowrap items-stretch sm:items-center gap-2 pt-2.5 border-t border-rule/65 sm:pt-0 sm:border-t-0 sm:justify-end';

      if (source.kind === 'pdf' && source.pageCount > 1) {
        const trimForm = document.createElement('form');
        trimForm.className = 'flex w-full sm:w-auto items-center gap-1.5';

        const input = document.createElement('input');
        input.type = 'text';
        input.autocomplete = 'off';
        input.enterKeyHint = 'done';
        input.maxLength = 200;
        input.placeholder = `1-${source.pageCount}`;
        input.title = `Keep specific pages from ${source.name} (e.g. 1-3, 5)`;
        input.ariaLabel = `Page range to keep from ${source.name}`;
        input.className =
          'h-9 flex-1 min-w-0 sm:flex-none sm:h-8 sm:w-24 rounded-lg border border-rule bg-[#FAF6EE] px-2.5 font-mono text-base sm:text-xs text-ink focus-visible:outline-2 focus-visible:outline-forest focus-visible:outline-offset-1';

        const applyBtn = document.createElement('button');
        applyBtn.type = 'submit';
        applyBtn.textContent = 'Keep';
        applyBtn.className =
          'btn-press shrink-0 whitespace-nowrap inline-flex h-9 sm:h-8 items-center rounded-lg border border-rule bg-surface px-3.5 sm:px-2.5 text-xs font-semibold text-ink hover:border-forest hover:bg-sage-wash disabled:opacity-40 disabled:pointer-events-none cursor-pointer';

        trimForm.addEventListener('submit', (e) => {
          e.preventDefault();
          if (store.exportBusy) return;
          const res = store.applySourceRange(source.id, input.value);
          if (!res.ok) {
            showToast(res.error ?? 'Invalid page range.', 'warning', 4500);
          } else {
            showToast(
              `Kept ${res.kept} ${res.kept === 1 ? 'page' : 'pages'} from "${source.name}".`,
              'success',
              2500,
            );
          }
        });

        trimForm.append(input, applyBtn);

        if (items.length < source.pageCount) {
          const resetBtn = document.createElement('button');
          resetBtn.type = 'button';
          resetBtn.textContent = 'All';
          resetBtn.title = `Restore all ${source.pageCount} pages from ${source.name}`;
          resetBtn.ariaLabel = `Restore all ${source.pageCount} pages from ${source.name}`;
          resetBtn.className =
            'btn-press shrink-0 whitespace-nowrap inline-flex h-9 sm:h-8 items-center rounded-lg border border-forest/30 bg-sage-wash px-3 sm:px-2.5 text-xs font-semibold text-forest hover:bg-forest hover:text-white disabled:opacity-40 disabled:pointer-events-none cursor-pointer';
          resetBtn.addEventListener('click', () => {
            if (store.exportBusy) return;
            const res = store.applySourceRange(source.id, `1-${source.pageCount}`);
            if (res.ok) {
              showToast(`Restored all ${source.pageCount} pages from "${source.name}".`, 'info', 2200);
            }
          });
          trimForm.append(resetBtn);
        }

        controls.append(trimForm);
      }

      const actionBtns = document.createElement('div');
      actionBtns.className = 'flex items-center gap-2 w-full sm:w-auto';

      const upBtn = document.createElement('button');
      upBtn.type = 'button';
      upBtn.dataset.role = 'move-up';
      upBtn.title = 'Move file up';
      upBtn.ariaLabel = `Move ${source.name} up`;
      upBtn.disabled = idx === 0;
      upBtn.className =
        'btn-press flex h-9 w-10 sm:h-8 sm:w-8 items-center justify-center rounded-lg border border-rule bg-surface text-ink hover:bg-sage-wash hover:border-forest disabled:opacity-35 disabled:pointer-events-none cursor-pointer';
      upBtn.innerHTML = UP_ICON;
      upBtn.addEventListener('click', () => {
        if (store.exportBusy || idx === 0) return;
        const ids = groups.map((g) => g.source.id);
        [ids[idx - 1], ids[idx]] = [ids[idx], ids[idx - 1]];
        if (store.reorderSources(ids)) {
          triggerHaptic(8);
          this.revealMovedRow(source.id, 'up');
        }
      });

      const downBtn = document.createElement('button');
      downBtn.type = 'button';
      downBtn.dataset.role = 'move-down';
      downBtn.title = 'Move file down';
      downBtn.ariaLabel = `Move ${source.name} down`;
      downBtn.disabled = idx === groups.length - 1;
      downBtn.className =
        'btn-press flex h-9 w-10 sm:h-8 sm:w-8 items-center justify-center rounded-lg border border-rule bg-surface text-ink hover:bg-sage-wash hover:border-forest disabled:opacity-35 disabled:pointer-events-none cursor-pointer';
      downBtn.innerHTML = DOWN_ICON;
      downBtn.addEventListener('click', () => {
        if (store.exportBusy || idx === groups.length - 1) return;
        const ids = groups.map((g) => g.source.id);
        [ids[idx], ids[idx + 1]] = [ids[idx + 1], ids[idx]];
        if (store.reorderSources(ids)) {
          triggerHaptic(8);
          this.revealMovedRow(source.id, 'down');
        }
      });

      const removeBtn = document.createElement('button');
      removeBtn.type = 'button';
      removeBtn.title = `Remove all pages from ${source.name}`;
      removeBtn.ariaLabel = `Remove ${source.name}`;
      removeBtn.className =
        'btn-press ml-auto sm:ml-0 flex h-9 w-10 sm:h-8 sm:w-8 items-center justify-center rounded-lg border border-terracotta/30 bg-terracotta-wash text-terracotta hover:bg-terracotta hover:text-white disabled:opacity-40 disabled:pointer-events-none cursor-pointer';
      removeBtn.innerHTML = DELETE_ICON;
      removeBtn.addEventListener('click', () => {
        if (store.exportBusy) return;
        const removed = store.removeSource(source.id);
        if (removed > 0) {
          const hint = isTouchOrCompact()
            ? 'Tap Undo to restore.'
            : 'Press Ctrl/Cmd+Z to undo.';
          showToast(
            `Removed "${source.name}" (${removed} ${removed === 1 ? 'page' : 'pages'}). ${hint}`,
            'info',
            3000,
          );
        }
      });

      actionBtns.append(upBtn, downBtn, removeBtn);
      controls.append(actionBtns);
      row.append(left, controls);
      this.listEl.append(row);
    });

    if (store.exportBusy) {
      this.setControlsBusy(true);
    }
  }
}
