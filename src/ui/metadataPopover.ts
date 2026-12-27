import { store } from '../state/store';
import { escapeHtml, getPopulatedMetadataFields } from '../utils/format';

const MAX_DISPLAY_TEXT_LEN = 600;
const MAX_TITLE_ATTR_LEN = 200;

function truncateForDisplay(value: string, maxLen = MAX_DISPLAY_TEXT_LEN): string {
  return value.length > maxLen ? `${value.slice(0, maxLen)}…` : value;
}

export class MetadataPopover {
  readonly element: HTMLDivElement;
  private triggerBtn: HTMLButtonElement;
  private badgeEl: HTMLSpanElement;
  private popoverEl: HTMLDivElement;
  private scrubInput: HTMLInputElement;
  private noteEl: HTMLParagraphElement;
  private bodyEl: HTMLDivElement;
  private openState = false;

  constructor() {
    this.element = document.createElement('div');
    this.element.className = 'relative hidden';

    this.triggerBtn = document.createElement('button');
    this.triggerBtn.type = 'button';
    this.triggerBtn.id = 'header-metadata-btn';
    this.triggerBtn.setAttribute('aria-expanded', 'false');
    this.triggerBtn.setAttribute('aria-haspopup', 'dialog');
    this.triggerBtn.setAttribute('aria-controls', 'metadata-popover');
    this.triggerBtn.title = 'Inspect & scrub PDF metadata';
    this.triggerBtn.className = [
      'btn-press inline-flex h-9 items-center gap-1 sm:gap-1.5 rounded-xl border border-rule bg-surface px-2 sm:px-3',
      'text-xs sm:text-[13px] font-semibold text-ink shadow-[0_1px_2px_rgba(37,33,29,0.04)] cursor-pointer shrink-0',
      'hover:bg-sage-wash hover:border-forest/40',
    ].join(' ');

    this.triggerBtn.innerHTML = `
      <svg class="h-3.5 w-3.5 shrink-0 text-forest" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/>
        <circle cx="12" cy="12" r="3"/>
      </svg>
      <span>Metadata</span>
    `;

    this.badgeEl = document.createElement('span');
    this.badgeEl.className = 'hidden';
    this.triggerBtn.append(this.badgeEl);

    this.triggerBtn.addEventListener('click', (e) => {
      e.stopPropagation();
      this.setOpen(!this.openState);
    });

    // Opens downward cleanly from the top header (z-50 inside z-40 header).
    this.popoverEl = document.createElement('div');
    this.popoverEl.id = 'metadata-popover';
    this.popoverEl.role = 'dialog';
    this.popoverEl.ariaLabel = 'Loaded PDF metadata';
    this.popoverEl.className = [
      'hidden popover-spring-down fixed sm:absolute left-[max(0.75rem,env(safe-area-inset-left))] right-[max(0.75rem,env(safe-area-inset-right))] sm:left-auto sm:right-0 top-[72px] sm:top-full sm:mt-5 z-50',
      'sm:w-[min(27rem,calc(100vw-2rem))] sm:max-w-[calc(100vw-2rem)] max-h-[min(28rem,calc(100dvh-5.5rem-env(safe-area-inset-bottom)))] flex-col rounded-2xl border border-rule bg-surface text-ink',
      'shadow-[0_22px_56px_rgba(37,33,29,0.18)] overflow-hidden',
    ].join(' ');

    const header = document.createElement('div');
    header.className =
      'flex flex-wrap items-center justify-between gap-2 sm:gap-2.5 border-b border-rule bg-[#F7F3EC] px-3.5 sm:px-4 py-2.5 sm:py-3 shrink-0';

    const titleGroup = document.createElement('div');
    titleGroup.className = 'min-w-0 flex items-center gap-2';
    titleGroup.innerHTML = `
      <span class="flex h-6 w-6 shrink-0 items-center justify-center rounded-md bg-forest text-[#D5EAE1]">
        <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
      </span>
      <h2 class="font-display text-base font-semibold text-ink leading-tight">Metadata</h2>
    `;

    const rightControls = document.createElement('div');
    rightControls.className = 'flex items-center gap-2 sm:gap-2.5 shrink-0';

    const scrubLabel = document.createElement('label');
    scrubLabel.htmlFor = 'popover-scrub-metadata';
    scrubLabel.title = 'Clear Title, Author, Subject, Keywords, Producer, Creator & reset dates to epoch 0';
    scrubLabel.className = 'inline-flex min-h-[36px] sm:min-h-0 items-center gap-1.5 cursor-pointer select-none whitespace-nowrap';

    this.scrubInput = document.createElement('input');
    this.scrubInput.type = 'checkbox';
    this.scrubInput.id = 'popover-scrub-metadata';
    this.scrubInput.checked = store.options.scrubMetadata;
    this.scrubInput.className = 'page-checkbox';
    this.scrubInput.addEventListener('change', () => {
      if (store.exportBusy) {
        this.scrubInput.checked = store.options.scrubMetadata;
        return;
      }
      store.setOptions({ scrubMetadata: this.scrubInput.checked });
    });

    const scrubText = document.createElement('span');
    scrubText.className = 'text-xs font-semibold text-ink';
    scrubText.textContent = 'Scrub on export';
    scrubLabel.append(this.scrubInput, scrubText);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.ariaLabel = 'Close metadata panel';
    closeBtn.className =
      'btn-press flex h-9 w-9 sm:h-7 sm:w-7 items-center justify-center rounded-lg text-ink-soft hover:text-ink hover:bg-ink/10 transition-colors cursor-pointer';
    closeBtn.innerHTML =
      '<svg class="h-4 w-4" viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M4 4l8 8M12 4l-8 8"/></svg>';
    closeBtn.addEventListener('click', () => this.close(true));

    rightControls.append(scrubLabel, closeBtn);
    header.append(titleGroup, rightControls);

    this.noteEl = document.createElement('p');
    this.noteEl.className = 'shrink-0 border-b border-rule/80 px-3.5 sm:px-4 py-2 text-[11px] font-medium leading-snug break-words';

    this.bodyEl = document.createElement('div');
    this.bodyEl.className = 'min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 sm:px-4 py-3 space-y-3 text-xs';

    this.popoverEl.append(header, this.noteEl, this.bodyEl);
    this.element.append(this.triggerBtn, this.popoverEl);

    const repositionIfOpen = () => {
      if (this.openState) this.positionPopover();
    };
    window.addEventListener('resize', repositionIfOpen);
    window.addEventListener('orientationchange', repositionIfOpen);
    window.visualViewport?.addEventListener('resize', repositionIfOpen);

    document.addEventListener('click', (e) => {
      if (!this.openState) return;
      const target = e.target as Node | null;
      if (target && !this.element.contains(target)) {
        this.setOpen(false);
      }
    });
  }

  private positionPopover(): void {
    if (window.innerWidth >= 640) {
      this.popoverEl.style.top = '';
      this.popoverEl.style.maxHeight = '';
      return;
    }

    // <header> uses backdrop-filter, so fixed children are positioned relative to the header box.
    const headerEl = this.element.closest('header');
    const headerRect = headerEl?.getBoundingClientRect();
    const topPx = Math.max(8, headerRect ? Math.ceil(headerRect.height) + 8 : 72);
    const viewportH = window.visualViewport?.height ?? window.innerHeight;
    const bottomEdge = headerRect ? Math.max(0, headerRect.bottom) : topPx;
    const available = Math.max(180, Math.floor(viewportH - bottomEdge - 16));

    const capped = Math.min(448, available);
    this.popoverEl.style.top = `${topPx}px`;
    this.popoverEl.style.maxHeight = `calc(${capped}px - env(safe-area-inset-bottom))`;
  }

  get isOpen(): boolean {
    return this.openState;
  }

  close(restoreFocus = false): void {
    const shouldReturn = restoreFocus || this.popoverEl.contains(document.activeElement);
    this.setOpen(false);
    if (shouldReturn && this.triggerBtn.isConnected && !this.element.classList.contains('hidden')) {
      this.triggerBtn.focus();
    }
  }

  private setOpen(open: boolean): void {
    this.openState = open;
    this.triggerBtn.setAttribute('aria-expanded', String(open));
    this.popoverEl.classList.toggle('hidden', !open);
    this.popoverEl.classList.toggle('flex', open);
    if (open) {
      this.positionPopover();
      this.renderBody();
    }
  }

  sync(): void {
    const hasItems = store.items.length > 0;
    this.element.classList.toggle('hidden', !hasItems);
    this.element.classList.toggle('block', hasItems);

    if (!hasItems && this.openState) {
      this.setOpen(false);
    }

    this.scrubInput.checked = store.options.scrubMetadata;
    this.scrubInput.disabled = store.exportBusy;
    this.updateBadge();
    if (this.openState) {
      this.renderBody();
    }
  }

  private updateBadge(): void {
    let totalFields = 0;
    for (const pdf of store.activePdfSources) {
      totalFields += getPopulatedMetadataFields(pdf.metadata).length;
    }

    if (totalFields > 0) {
      this.badgeEl.textContent = String(totalFields);
      this.badgeEl.className = store.options.scrubMetadata
        ? 'inline-flex items-center justify-center rounded-full bg-[#F2D294] px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums text-[#452C09]'
        : 'inline-flex items-center justify-center rounded-full bg-copper px-1.5 py-0.5 font-mono text-[10px] font-bold leading-none tabular-nums text-white';
      this.triggerBtn.setAttribute(
        'aria-label',
        `Metadata (${totalFields} ${totalFields === 1 ? 'field' : 'fields'} detected)`,
      );
    } else {
      this.badgeEl.className = 'hidden';
      this.triggerBtn.removeAttribute('aria-label');
    }
  }

  private renderBody(): void {
    const scrubOn = store.options.scrubMetadata;
    if (scrubOn) {
      this.noteEl.className =
        'shrink-0 border-b border-rule/80 bg-sage-wash px-3.5 sm:px-4 py-2 text-[11px] font-semibold leading-snug text-forest break-words';
      this.noteEl.textContent =
        'Scrubbing is ON — these properties will be stripped and dates reset to 1970-01-01 UTC on PDF export.';
    } else {
      this.noteEl.className =
        'shrink-0 border-b border-rule/80 bg-terracotta-wash px-3.5 sm:px-4 py-2 text-[11px] font-semibold leading-snug text-[#8D2F1A] break-words';
      this.noteEl.textContent =
        'Scrubbing is OFF — original metadata may remain in exported PDFs.';
    }

    const pdfs = store.activePdfSources;
    if (pdfs.length === 0) {
      this.bodyEl.innerHTML =
        '<p class="text-ink-soft py-2">No PDF files loaded. Dropped JPG/PNG files do not carry PDF Info metadata.</p>';
      return;
    }

    const sections = pdfs.map((pdf) => {
      const safeName = escapeHtml(truncateForDisplay(pdf.name, MAX_TITLE_ATTR_LEN));
      if (!pdf.metadataLoaded) {
        return `
          <div class="rounded-xl border border-rule bg-[#F7F3EC] p-3 min-w-0">
            <div class="font-bold text-ink truncate" title="${safeName}">${safeName}</div>
            <p class="mt-1 text-ink-soft">Inspecting metadata…</p>
          </div>
        `;
      }

      if (pdf.metadata?.unreadableReason) {
        const safeReason = escapeHtml(truncateForDisplay(pdf.metadata.unreadableReason));
        return `
          <div class="rounded-xl border border-terracotta/40 bg-terracotta-wash p-3 min-w-0">
            <div class="font-bold text-ink truncate" title="${safeName}">${safeName}</div>
            <p class="mt-1 font-medium text-terracotta break-words [overflow-wrap:anywhere]">${safeReason}</p>
          </div>
        `;
      }

      const fields = getPopulatedMetadataFields(pdf.metadata);
      if (fields.length === 0) {
        return `
          <div class="rounded-xl border border-rule bg-[#F7F3EC] p-3 min-w-0">
            <div class="font-bold text-ink truncate" title="${safeName}">${safeName}</div>
            <p class="mt-1 text-ink-soft">No populated metadata fields detected.</p>
          </div>
        `;
      }

      const rows = fields
        .map((field) => {
          const safeLabel = escapeHtml(truncateForDisplay(field.label, 80));
          const safeValue = escapeHtml(truncateForDisplay(field.value));
          return `
            <div class="grid min-w-0 grid-cols-[5.5rem_1fr] sm:grid-cols-[6.75rem_1fr] gap-2 py-1.5 border-t border-rule/60 first:border-t-0">
              <dt class="min-w-0 text-ink-soft font-semibold break-words [overflow-wrap:anywhere]">${safeLabel}</dt>
              <dd class="min-w-0 text-ink font-mono text-[11px] break-words [overflow-wrap:anywhere] ${scrubOn ? 'line-through decoration-copper decoration-2' : ''}">${safeValue}</dd>
            </div>
          `;
        })
        .join('');

      return `
        <div class="rounded-xl border border-rule bg-[#F7F3EC] p-3 min-w-0">
          <div class="flex min-w-0 items-center justify-between gap-2 mb-1.5">
            <span class="min-w-0 font-bold text-ink truncate" title="${safeName}">${safeName}</span>
            <span class="shrink-0 rounded-full bg-forest px-2 py-0.5 font-mono text-[10px] font-bold text-[#FCFBF7]">${fields.length} ${fields.length === 1 ? 'field' : 'fields'}</span>
          </div>
          <dl>${rows}</dl>
        </div>
      `;
    });

    this.bodyEl.innerHTML = sections.join('');
  }
}
