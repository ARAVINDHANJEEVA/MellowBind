import { store } from '../state/store';
import {
  getDefaultPdfFilename,
  getDefaultPngFilename,
  getDefaultSplitFilename,
  type ExportSplitInput,
} from '../utils/exportNames';
import { escapeHtml } from '../utils/format';

export type ExportChoice = 'all' | 'selected' | 'png';

export interface ExportModalCallbacks {
  onExportAll: (customName?: string) => void;
  onExportSelected: (customName?: string) => void;
  onExportSplit: (parts: ExportSplitInput[], customName?: string) => void;
  onExportPng: (customName?: string) => void;
}

export class ExportModal {
  private backdrop: HTMLDivElement;
  private choiceGrid: HTMLDivElement;
  private filenameInput: HTMLInputElement;
  private filenameHintEl: HTMLSpanElement;
  private filenameExtEl: HTMLSpanElement;
  private scrubInput: HTMLInputElement;
  private flattenInput: HTMLInputElement;
  private primaryBtn: HTMLButtonElement;
  private subtitleEl: HTMLParagraphElement;

  private openState = false;
  private choice: ExportChoice = 'all';
  private lastFocused: HTMLElement | null = null;
  private panel: HTMLDivElement;

  constructor(callbacks: ExportModalCallbacks) {
    this.backdrop = document.createElement('div');
    this.backdrop.id = 'export-modal';
    this.backdrop.role = 'dialog';
    this.backdrop.ariaModal = 'true';
    this.backdrop.setAttribute('aria-labelledby', 'export-modal-title');
    this.backdrop.className = [
      'hidden fixed inset-0 z-50 flex-col items-center justify-center bg-[#25211D]/55 backdrop-blur-md',
      'p-2.5 pt-[max(0.625rem,env(safe-area-inset-top))] pb-[max(0.625rem,env(safe-area-inset-bottom))] pl-[max(0.625rem,env(safe-area-inset-left))] pr-[max(0.625rem,env(safe-area-inset-right))] sm:p-6',
    ].join(' ');

    this.panel = document.createElement('div');
    this.panel.className =
      'modal-spring relative flex w-full max-w-2xl max-h-[min(92dvh,100%)] flex-col overflow-hidden rounded-2xl sm:rounded-3xl border border-rule bg-surface text-ink shadow-[0_28px_72px_rgba(37,33,29,0.24)]';

    const header = document.createElement('div');
    header.className =
      'shrink-0 flex items-start justify-between gap-3 sm:gap-4 border-b border-rule bg-[#F7F3EC] px-4 sm:px-6 py-3.5 sm:py-5 text-ink';

    const titleWrap = document.createElement('div');
    titleWrap.className = 'min-w-0';
    titleWrap.innerHTML = `
      <h2 id="export-modal-title" class="font-display text-xl sm:text-2xl font-medium leading-tight tracking-tight text-ink">Export Workspace</h2>
    `;
    this.subtitleEl = document.createElement('p');
    this.subtitleEl.className = 'mt-1 text-xs font-mono text-ink-soft break-words';
    titleWrap.append(this.subtitleEl);

    const closeBtn = document.createElement('button');
    closeBtn.type = 'button';
    closeBtn.ariaLabel = 'Close export modal';
    closeBtn.className =
      'btn-press shrink-0 flex h-9 w-9 sm:h-8 sm:w-8 items-center justify-center rounded-xl text-ink-soft hover:text-ink hover:bg-ink/8 cursor-pointer';
    closeBtn.innerHTML =
      '<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>';
    closeBtn.addEventListener('click', () => this.close());
    header.append(titleWrap, closeBtn);

    const body = document.createElement('div');
    body.className = 'flex-1 min-h-0 overflow-y-auto overscroll-contain px-4 sm:px-6 py-4 sm:py-5 space-y-4 sm:space-y-5';

    this.choiceGrid = document.createElement('div');
    this.choiceGrid.setAttribute('role', 'radiogroup');
    this.choiceGrid.setAttribute('aria-label', 'Export format');
    this.choiceGrid.className = 'grid grid-cols-1 sm:grid-cols-3 gap-2.5 sm:gap-3';

    // Optional custom output filename with live default placeholder and extension suffix.
    const filenameWrap = document.createElement('div');
    filenameWrap.className = 'space-y-1.5';

    const filenameHeader = document.createElement('div');
    filenameHeader.className = 'flex flex-wrap items-center justify-between gap-2';

    const filenameLabel = document.createElement('label');
    filenameLabel.htmlFor = 'export-custom-filename';
    filenameLabel.className = 'text-xs font-semibold text-ink';
    filenameLabel.textContent = 'File name';

    this.filenameHintEl = document.createElement('span');
    this.filenameHintEl.className = 'font-mono text-[10px] font-medium text-ink-soft';
    this.filenameHintEl.textContent = 'Optional · blank uses default';

    filenameHeader.append(filenameLabel, this.filenameHintEl);

    const inputShell = document.createElement('div');
    inputShell.className =
      'flex items-center overflow-hidden rounded-xl border border-rule bg-[#FAF6EE] transition-colors focus-within:border-forest focus-within:ring-2 focus-within:ring-forest/20';

    this.filenameInput = document.createElement('input');
    this.filenameInput.type = 'text';
    this.filenameInput.id = 'export-custom-filename';
    this.filenameInput.autocomplete = 'off';
    this.filenameInput.spellcheck = false;
    this.filenameInput.maxLength = 120;
    this.filenameInput.className =
      'min-w-0 min-h-[40px] sm:min-h-0 flex-1 bg-transparent px-3.5 py-2.5 font-mono text-base sm:text-[13px] text-ink placeholder:text-ink-soft/70 focus-visible:outline-none disabled:opacity-50';
    this.filenameInput.addEventListener('input', () => this.updateFilenameHint());
    this.filenameInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !this.primaryBtn.disabled) {
        e.preventDefault();
        this.primaryBtn.click();
      }
    });

    this.filenameExtEl = document.createElement('span');
    this.filenameExtEl.className =
      'shrink-0 self-stretch flex items-center border-l border-rule/80 bg-desk/70 px-3 py-2.5 font-mono text-xs font-bold text-ink-soft select-none';
    this.filenameExtEl.textContent = '.pdf';

    inputShell.append(this.filenameInput, this.filenameExtEl);
    filenameWrap.append(filenameHeader, inputShell);

    // Synced privacy/form options.
    const optsRow = document.createElement('div');
    optsRow.className =
      'flex flex-wrap items-center gap-x-5 sm:gap-x-6 gap-y-1 sm:gap-y-2.5 rounded-2xl border border-rule/80 bg-[#FAF6EE] px-3.5 sm:px-4 py-2 sm:py-3';

    const scrub = this.makeCheckboxOption(
      'modal-scrub-metadata',
      'Scrub Metadata',
      'Clear Title, Author, Subject, Keywords, Producer, Creator & reset dates to epoch 0.',
    );
    this.scrubInput = scrub.input;
    this.scrubInput.addEventListener('change', () => {
      if (store.exportBusy) {
        this.scrubInput.checked = store.options.scrubMetadata;
        return;
      }
      store.setOptions({ scrubMetadata: this.scrubInput.checked });
    });

    const flatten = this.makeCheckboxOption(
      'modal-flatten-forms',
      'Flatten Forms',
      'Flatten fillable AcroForm fields before copying pages.',
    );
    this.flattenInput = flatten.input;
    this.flattenInput.addEventListener('change', () => {
      if (store.exportBusy) {
        this.flattenInput.checked = store.options.flattenForms;
        return;
      }
      store.setOptions({ flattenForms: this.flattenInput.checked });
    });

    optsRow.append(scrub.label, flatten.label);
    body.append(this.choiceGrid, filenameWrap, optsRow);

    const footer = document.createElement('div');
    footer.className =
      'shrink-0 flex flex-col-reverse sm:flex-row sm:items-center sm:justify-between gap-2.5 sm:gap-3 border-t border-rule/80 bg-[#F6F0E6] px-4 sm:px-6 py-3.5 sm:py-4';

    const cancelBtn = document.createElement('button');
    cancelBtn.type = 'button';
    cancelBtn.textContent = 'Cancel';
    cancelBtn.className =
      'btn-press min-h-[40px] sm:min-h-0 w-full sm:w-auto rounded-xl border border-rule bg-surface px-4 py-2.5 text-sm font-semibold text-ink hover:bg-desk/60 cursor-pointer';
    cancelBtn.addEventListener('click', () => this.close());

    this.primaryBtn = document.createElement('button');
    this.primaryBtn.type = 'button';
    this.primaryBtn.className =
      'btn-press min-h-[44px] sm:min-h-0 inline-flex items-center justify-center gap-2 rounded-xl bg-forest px-5 py-2.5 text-sm font-semibold text-[#FCFBF7] shadow-[0_6px_18px_rgba(53,94,82,0.24)] hover:bg-forest-hover disabled:opacity-45 disabled:pointer-events-none cursor-pointer w-full sm:w-auto';
    this.primaryBtn.addEventListener('click', () => {
      if (store.exportBusy) return;
      const customName = this.filenameInput.value.trim() || undefined;
      if (this.choice === 'all') {
        const groups = store.getSplitGroups();
        const useCuts = store.mode === 'split' && groups.length >= 2;
        this.close();
        if (useCuts) {
          callbacks.onExportSplit(
            groups.map((g) => ({ label: g.label, items: g.items })),
            customName,
          );
        } else {
          callbacks.onExportAll(customName);
        }
      } else if (this.choice === 'selected') {
        if (store.selectedCount === 0) return;
        this.close();
        callbacks.onExportSelected(customName);
      } else {
        this.close();
        callbacks.onExportPng(customName);
      }
    });

    footer.append(cancelBtn, this.primaryBtn);
    this.panel.append(header, body, footer);
    this.backdrop.append(this.panel);

    this.backdrop.addEventListener('click', (e) => {
      if (e.target === this.backdrop) this.close();
    });
    this.backdrop.addEventListener('keydown', (e) => this.trapFocus(e));

    document.body.append(this.backdrop);
  }

  private trapFocus(e: KeyboardEvent): void {
    if (e.key !== 'Tab' || !this.openState) return;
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

  private updateFilenameHint(): void {
    const raw = this.filenameInput.value.trim();
    const hasUnsafeChars = /[\\/:"*?<>|]|\.{2,}/.test(raw);
    if (hasUnsafeChars) {
      this.filenameHintEl.textContent = 'Unsafe characters will be cleaned';
      this.filenameHintEl.className = 'font-mono text-[10px] font-semibold text-copper';
    } else {
      this.filenameHintEl.textContent = 'Optional · blank uses default';
      this.filenameHintEl.className = 'font-mono text-[10px] font-medium text-ink-soft';
    }
  }

  private makeCheckboxOption(
    id: string,
    labelText: string,
    title: string,
  ): { label: HTMLLabelElement; input: HTMLInputElement } {
    const label = document.createElement('label');
    label.htmlFor = id;
    label.title = title;
    label.className = 'inline-flex min-h-[36px] sm:min-h-0 items-center gap-2 cursor-pointer select-none';

    const input = document.createElement('input');
    input.type = 'checkbox';
    input.id = id;
    input.className = 'page-checkbox';

    const text = document.createElement('span');
    text.className = 'text-xs font-semibold text-ink';
    text.textContent = labelText;

    label.append(input, text);
    return { label, input };
  }

  get isOpen(): boolean {
    return this.openState;
  }

  open(initialChoice?: ExportChoice): void {
    if (store.items.length === 0 || store.exportBusy) return;

    this.lastFocused =
      document.activeElement instanceof HTMLElement ? document.activeElement : null;

    if (initialChoice) {
      this.choice = initialChoice;
    } else if (store.selectedCount > 0) {
      this.choice = 'selected';
    } else {
      this.choice = 'all';
    }

    this.filenameInput.value = '';
    this.updateFilenameHint();
    this.openState = true;
    this.backdrop.classList.remove('hidden');
    this.backdrop.classList.add('flex');
    document.body.classList.add('overflow-hidden');
    this.render();
    const activeCard = this.choiceGrid.querySelector<HTMLButtonElement>(
      'button[aria-checked="true"]:not([disabled])',
    );
    (activeCard ?? this.primaryBtn).focus();
  }

  close(): void {
    if (!this.openState) return;
    this.openState = false;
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

  syncIfOpen(): void {
    if (!this.openState) return;
    if (store.items.length === 0) {
      this.close();
      return;
    }
    this.render();
  }

  private render(): void {
    const total = store.items.length;
    const files = store.activeSourceCount;
    const selected = store.selectedCount;
    const splitGroups = store.getSplitGroups();
    const useCuts = store.mode === 'split' && splitGroups.length >= 2;
    const splitGroupCount = useCuts ? splitGroups.length : 1;

    this.subtitleEl.textContent = `${total} ${total === 1 ? 'page' : 'pages'} · ${files} ${files === 1 ? 'file' : 'files'}${selected > 0 ? ` · ${selected} selected` : ''}`;
    this.scrubInput.checked = store.options.scrubMetadata;
    this.flattenInput.checked = store.options.flattenForms;
    this.scrubInput.disabled = store.exportBusy;
    this.flattenInput.disabled = store.exportBusy;

    if (this.choice === 'selected' && selected === 0) {
      this.choice = 'all';
    }

    const pngCount = selected > 0 ? selected : total;
    const cards: Array<{
      id: ExportChoice;
      title: string;
      desc: string;
      badge: string;
      disabled?: boolean;
      icon: string;
    }> = [
      {
        id: 'all',
        title: useCuts ? 'Current Output (ZIP)' : 'All Pages (PDF)',
        desc: useCuts
          ? `Save your ${splitGroupCount} split parts as a ZIP archive.`
          : `Save all ${total} ${total === 1 ? 'page' : 'pages'} in current order as one PDF.`,
        badge: useCuts ? `${splitGroupCount} PDFs` : '1 PDF',
        icon: '<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8Z"/><path d="M14 2v6h6"/><path d="M9 13h6M9 17h4"/></svg>',
      },
      {
        id: 'selected',
        title: 'Selected Pages (PDF)',
        desc:
          selected > 0
            ? `Save only the ${selected} selected ${selected === 1 ? 'page' : 'pages'}.`
            : 'Select pages in the grid first.',
        badge: selected > 0 ? `${selected} pgs` : 'None',
        disabled: selected === 0,
        icon: '<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="3"/><path d="m9 12 2 2 4-4"/></svg>',
      },
      {
        id: 'png',
        title: 'Images (2× PNG)',
        desc:
          selected > 0
            ? `Save ${selected} selected ${selected === 1 ? 'page' : 'pages'} as PNG.`
            : `Save all ${total} ${total === 1 ? 'page' : 'pages'} as PNG.`,
        badge: pngCount === 1 ? '.PNG' : '.ZIP',
        icon: '<svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.5-3.5a2 2 0 0 0-2.8 0L6 21"/></svg>',
      },
    ];

    this.choiceGrid.replaceChildren();
    for (const card of cards) {
      const active = this.choice === card.id;
      const cardDisabled = Boolean(card.disabled) || store.exportBusy;
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.role = 'radio';
      btn.setAttribute('aria-checked', String(active));
      btn.disabled = cardDisabled;
      btn.className = [
        'btn-press flex min-w-0 flex-col gap-2 sm:gap-2.5 rounded-2xl border p-3.5 sm:p-4 text-left transition-all',
        cardDisabled
          ? 'border-rule/60 bg-desk/35 opacity-55 cursor-not-allowed'
          : active
            ? 'border-forest bg-sage-wash ring-2 ring-forest shadow-[0_8px_22px_rgba(53,94,82,0.12)] cursor-pointer'
            : 'border-rule bg-surface hover:border-forest/55 hover:bg-[#FAF6EE] cursor-pointer',
      ].join(' ');
      btn.innerHTML = `
        <div class="flex items-center justify-between gap-2 w-full">
          <span class="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl ${active ? 'bg-forest text-[#D5EAE1]' : 'bg-desk/75 text-ink'}">
            ${card.icon}
          </span>
          <span class="rounded-full px-2 py-0.5 font-mono text-[10px] font-bold shrink-0 ${active ? 'bg-forest text-[#FCFBF7]' : 'bg-desk text-ink-soft'}">
            ${escapeHtml(card.badge)}
          </span>
        </div>
        <div class="min-w-0 w-full">
          <div class="text-sm font-bold text-ink break-words">${escapeHtml(card.title)}</div>
          <p class="mt-0.5 text-xs text-ink-soft leading-snug break-words">${escapeHtml(card.desc)}</p>
        </div>
      `;
      btn.addEventListener('click', () => {
        if (card.disabled || store.exportBusy) return;
        this.choice = card.id;
        this.render();
        this.choiceGrid
          .querySelector<HTMLButtonElement>('button[aria-checked="true"]')
          ?.focus();
      });
      this.choiceGrid.append(btn);
    }

    if (this.choice === 'all') {
      this.primaryBtn.disabled = store.exportBusy || total === 0;
      this.primaryBtn.textContent = useCuts
        ? `Download Split ZIP (${splitGroupCount} PDFs)`
        : `Download PDF (${total} ${total === 1 ? 'page' : 'pages'})`;
    } else if (this.choice === 'selected') {
      this.primaryBtn.disabled = store.exportBusy || selected === 0;
      this.primaryBtn.textContent = `Download Selected (${selected} ${selected === 1 ? 'page' : 'pages'})`;
    } else {
      this.primaryBtn.disabled = store.exportBusy || pngCount === 0;
      this.primaryBtn.textContent =
        pngCount === 1 ? 'Download PNG (1 page)' : `Download PNG ZIP (${pngCount} pages)`;
    }

    const defaultFilename =
      this.choice === 'all'
        ? useCuts
          ? getDefaultSplitFilename(splitGroups.map((g) => ({ label: g.label, items: g.items })))
          : getDefaultPdfFilename(store.items, 'all')
        : this.choice === 'selected'
          ? getDefaultPdfFilename(store.getSelectedItems(), 'selected')
          : getDefaultPngFilename(selected > 0 ? store.getSelectedItems() : store.items);
    const extMatch = defaultFilename.match(/\.(pdf|png|zip)$/i);
    const ext = extMatch ? extMatch[0].toLowerCase() : '.pdf';
    const placeholderStem = extMatch
      ? defaultFilename.slice(0, -extMatch[0].length)
      : defaultFilename;
    this.filenameInput.placeholder = placeholderStem;
    this.filenameInput.disabled = store.exportBusy;
    this.filenameExtEl.textContent = ext;
  }
}
