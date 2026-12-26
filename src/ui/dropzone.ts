export interface DropzoneCallbacks {
  onFiles: (files: FileList | File[]) => void;
  onPickClick: () => void;
  onDragFilesIntent?: () => void;
}

function hasDraggedFiles(event: DragEvent): boolean {
  const types = event.dataTransfer?.types;
  if (!types) return false;
  return Array.from(types).includes('Files');
}

export function bindEmptyDropzone(
  wrapper: HTMLElement,
  callbacks: DropzoneCallbacks,
): HTMLElement {
  const dropBar = wrapper.querySelector<HTMLElement>('#landing-dropzone');

  if (dropBar) {
    dropBar.addEventListener('click', () => callbacks.onPickClick());
    dropBar.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' || e.key === ' ') {
        e.preventDefault();
        callbacks.onPickClick();
      }
    });
  }

  const setDragActive = (active: boolean) => {
    wrapper.classList.toggle('is-landing-drag', active);
    if (dropBar) {
      dropBar.classList.toggle('border-forest', active);
      dropBar.classList.toggle('bg-sage-wash/75', active);
      dropBar.classList.toggle('scale-[1.01]', active);
    }
  };

  wrapper.addEventListener('dragenter', (e) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    callbacks.onDragFilesIntent?.();
    setDragActive(true);
  });
  wrapper.addEventListener('dragover', (e) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    setDragActive(true);
  });
  wrapper.addEventListener('dragleave', (e) => {
    if (!wrapper.contains(e.relatedTarget as Node | null)) {
      setDragActive(false);
    }
  });
  wrapper.addEventListener('drop', (e) => {
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (e.dataTransfer?.files && e.dataTransfer.files.length > 0) {
      callbacks.onFiles(e.dataTransfer.files);
    }
  });
  window.addEventListener('dragend', () => setDragActive(false));
  window.addEventListener('blur', () => setDragActive(false));
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') setDragActive(false);
  });
  document.addEventListener('mouseleave', () => setDragActive(false));

  return wrapper;
}

export function createEmptyDropzone(callbacks: DropzoneCallbacks): HTMLElement {
  const wrapper = document.createElement('section');
  wrapper.id = 'empty-dropzone';
  wrapper.className =
    'relative overflow-hidden flex-1 flex flex-col w-full transition-colors duration-200';

  // Full-bleed atmospheric studio backdrop (pure CSS + inline SVG grain + delicate arcs).
  const backdrop = document.createElement('div');
  backdrop.className = 'landing-backdrop';
  backdrop.setAttribute('aria-hidden', 'true');
  backdrop.innerHTML = `
    <div class="ambient-orb ambient-orb-sage"></div>
    <div class="ambient-orb ambient-orb-clay"></div>
    <div class="ambient-orb ambient-orb-ochre"></div>
    <div class="sunbeam-wash"></div>
    <div class="studio-grid-lines"></div>
    <svg class="absolute inset-0 h-full w-full opacity-[0.18]" viewBox="0 0 1440 860" preserveAspectRatio="xMidYMid slice" fill="none">
      <circle cx="1090" cy="400" r="310" stroke="#1F564A" stroke-width="1" stroke-dasharray="4 8" />
      <circle cx="1090" cy="400" r="445" stroke="#C46042" stroke-width="0.9" opacity="0.7" />
      <path d="M-40 690 C 260 560, 620 790, 980 650 C 1220 556, 1360 610, 1500 540" stroke="#595048" stroke-width="1" opacity="0.55" />
      <g stroke="#595048" stroke-width="1" opacity="0.5">
        <path d="M126 112v18M117 121h18" />
        <path d="M1320 690v18M1311 699h18" />
        <path d="M720 96v14M713 103h14" />
      </g>
    </svg>
    <div class="paper-grain"></div>
  `;

  const container = document.createElement('div');
  container.className =
    'relative z-10 flex-1 flex flex-col justify-between w-full max-w-[1200px] mx-auto px-5 sm:px-10 py-6 sm:py-12';

  // Two-column editorial hero: crisp copy + live drop card left, tactile folio composition right.
  const hero = document.createElement('div');
  hero.className =
    'flex-1 grid grid-cols-1 lg:grid-cols-12 gap-10 lg:gap-12 items-center my-auto py-4';

  const left = document.createElement('div');
  left.className = 'lg:col-span-6 xl:col-span-6 flex flex-col items-start text-left';

  left.innerHTML = `
    <h1 class="font-display text-4xl sm:text-[52px] xl:text-[58px] font-medium tracking-[-0.025em] text-ink leading-[1.06]">
      A calm desk for<br />your PDFs.
    </h1>

    <p class="mt-5 text-[15px] sm:text-base text-ink-soft max-w-[29rem] leading-[1.65]">
      Merge, split, reorder, inspect metadata, and export sharp PNGs directly in your browser. Nothing is uploaded, tracked, or stored outside your device.
    </p>
  `;

  // Clean integrated drop bar right under the headline.
  const dropBar = document.createElement('div');
  dropBar.id = 'landing-dropzone';
  dropBar.setAttribute('role', 'button');
  dropBar.setAttribute('tabindex', '0');
  dropBar.setAttribute('aria-label', 'Drop PDF, JPG, or PNG files here, or press Enter to choose files');
  dropBar.className = [
    'mt-8 w-full max-w-[30rem] rounded-2xl border border-dashed border-[#C7B9A5] bg-surface',
    'p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4',
    'shadow-[0_10px_30px_rgba(37,33,29,0.055),0_1px_3px_rgba(37,33,29,0.04)]',
    'transition-all duration-200 cursor-pointer',
    'hover:border-forest hover:shadow-[0_14px_34px_rgba(53,94,82,0.11)]',
    'focus-visible:outline-2 focus-visible:outline-forest focus-visible:outline-offset-2',
  ].join(' ');

  dropBar.innerHTML = `
    <div class="flex items-center gap-3.5 min-w-0">
      <span class="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sage-wash text-forest border border-forest/15">
        <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 16V4"/>
          <path d="m7 9 5-5 5 5"/>
          <path d="M5 20h14"/>
        </svg>
      </span>
      <div class="min-w-0">
        <div class="text-sm font-semibold text-ink">Drop PDF, JPG, or PNG</div>
        <div class="text-xs text-ink-soft mt-0.5">Multiple files supported</div>
      </div>
    </div>
    <span class="btn-press inline-flex h-10 shrink-0 items-center justify-center rounded-xl bg-forest px-5 text-[13px] font-semibold text-[#FCFBF7] shadow-[0_6px_16px_rgba(53,94,82,0.22)] hover:bg-forest-hover">
      Choose files
    </span>
  `;

  const formatsLine = document.createElement('div');
  formatsLine.className = 'mt-4 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-ink-soft font-mono';
  formatsLine.innerHTML = `
    <span>No account</span>
    <span class="text-rule" aria-hidden="true">/</span>
    <span>No file limits</span>
    <span class="text-rule" aria-hidden="true">/</span>
    <span>Airplane-mode ready</span>
  `;

  left.append(dropBar, formatsLine);

  // Right: Calm layered folio preview sculpture (pure HTML/CSS, zero fake buttons or external assets).
  const right = document.createElement('div');
  right.className = 'hero-stage lg:col-span-6 xl:col-span-6 flex items-center justify-center';
  right.setAttribute('aria-hidden', 'true');

  right.innerHTML = `
    <div class="relative w-full max-w-[440px] aspect-[10/9] flex items-center justify-center rounded-[28px] border border-rule/75 bg-[#F7F2E8]/55 backdrop-blur-sm shadow-[inset_0_1px_0_rgba(255,255,255,0.72),0_22px_54px_rgba(37,33,29,0.07)] p-4 sm:p-6">
      <!-- Subtle background sheet (left, eucalyptus tint) -->
      <div class="hero-sheet hero-sheet-left absolute w-[52%] h-[70%] rounded-2xl border border-[#CBD9D3] bg-[#E8F0EC] shadow-[0_12px_28px_rgba(37,33,29,0.08)] -translate-x-8 sm:-translate-x-12 translate-y-2 -rotate-[5deg] p-4 sm:p-5 flex flex-col justify-between">
        <div class="flex items-center justify-between">
          <span class="font-mono text-[10px] font-semibold text-forest/70">#01</span>
          <span class="h-2 w-2 rounded-full bg-forest/55"></span>
        </div>
        <div class="space-y-2 opacity-60">
          <div class="h-2 w-3/4 rounded-full bg-forest/20"></div>
          <div class="h-1.5 w-full rounded-full bg-forest/15"></div>
          <div class="h-1.5 w-5/6 rounded-full bg-forest/15"></div>
          <div class="h-1.5 w-2/3 rounded-full bg-forest/15"></div>
        </div>
        <div class="h-16 rounded-xl bg-forest/10 border border-forest/10"></div>
      </div>

      <!-- Subtle background sheet (right, muted clay tint) -->
      <div class="hero-sheet hero-sheet-right absolute w-[52%] h-[70%] rounded-2xl border border-[#E4D1C7] bg-[#F6ECE6] shadow-[0_12px_28px_rgba(37,33,29,0.08)] translate-x-8 sm:translate-x-12 translate-y-3 rotate-[5deg] p-4 sm:p-5 flex flex-col justify-between">
        <div class="flex items-center justify-between">
          <span class="font-mono text-[10px] font-semibold text-copper/80">#03</span>
          <span class="h-2 w-2 rounded-full bg-copper/65"></span>
        </div>
        <div class="grid grid-cols-2 gap-2 opacity-75">
          <div class="h-14 rounded-lg bg-copper/15"></div>
          <div class="h-14 rounded-lg bg-copper/10"></div>
        </div>
        <div class="space-y-2 opacity-65">
          <div class="h-1.5 w-full rounded-full bg-copper/20"></div>
          <div class="h-1.5 w-4/5 rounded-full bg-copper/15"></div>
        </div>
      </div>

      <!-- Main foreground cotton folio -->
      <div class="hero-sheet hero-sheet-main relative z-10 w-[58%] h-[78%] rounded-2xl border border-rule bg-surface shadow-[0_22px_48px_rgba(37,33,29,0.12),0_2px_6px_rgba(37,33,29,0.05)] p-5 flex flex-col justify-between">
        <div class="flex items-center justify-between">
          <span class="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold text-ink-soft">
            <span class="h-2 w-2 rounded-full bg-forest"></span>
            folio.pdf
          </span>
          <span class="rounded-md bg-desk px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink-soft">p.02</span>
        </div>

        <div class="space-y-3 my-auto">
          <div class="h-3 w-3/4 rounded-md bg-ink/12"></div>
          <div class="space-y-2">
            <div class="h-1.5 w-full rounded-full bg-rule/80"></div>
            <div class="h-1.5 w-[92%] rounded-full bg-rule/75"></div>
            <div class="h-1.5 w-[80%] rounded-full bg-rule/70"></div>
          </div>
          <div class="rounded-xl border border-rule/80 bg-[#F7F3EC] p-3 flex items-center gap-2.5">
            <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sage-wash text-forest">
              <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
            </span>
            <div class="min-w-0">
              <div class="text-[10px] font-semibold text-ink leading-tight">Metadata scrubbed</div>
              <div class="font-mono text-[9px] text-ink-soft mt-0.5">1970-01-01 UTC</div>
            </div>
          </div>
        </div>

        <div class="flex items-center justify-between pt-2 border-t border-rule/70">
          <span class="font-mono text-[10px] text-ink-soft">Ready to bind</span>
          <span class="inline-flex h-5 w-5 items-center justify-center rounded-full bg-terracotta-wash text-copper">
            <svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.12 15.88M14.47 14.48 20 20M8.12 8.12 12 12"/></svg>
          </span>
        </div>
      </div>
    </div>
  `;

  hero.append(left, right);

  // Clean hairline capabilities strip at the bottom of the landing viewport.
  const features = document.createElement('div');
  features.className =
    'mt-8 pt-6 border-t border-rule/90 grid grid-cols-2 lg:grid-cols-4 gap-x-4 sm:gap-x-6 gap-y-4';
  features.innerHTML = `
    <div class="flex items-start gap-2.5">
      <span class="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sage-wash text-forest">
        <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M4 7h16M4 12h16M4 17h10"/></svg>
      </span>
      <div>
        <h2 class="text-[13px] font-semibold text-ink">Organize &amp; Merge</h2>
        <p class="text-xs text-ink-soft mt-0.5 leading-snug">Drag pages or whole files and rotate cleanly.</p>
      </div>
    </div>
    <div class="flex items-start gap-2.5">
      <span class="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-terracotta-wash text-copper">
        <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.12 15.88M14.47 14.48 20 20M8.12 8.12 12 12"/></svg>
      </span>
      <div>
        <h2 class="text-[13px] font-semibold text-ink">Visual Split</h2>
        <p class="text-xs text-ink-soft mt-0.5 leading-snug">Place scissor cuts between pages or enter exact ranges.</p>
      </div>
    </div>
    <div class="flex items-start gap-2.5">
      <span class="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#F5ECDF] text-[#9B6B2E]">
        <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7-10-7-10-7Z"/><circle cx="12" cy="12" r="3"/></svg>
      </span>
      <div>
        <h2 class="text-[13px] font-semibold text-ink">Metadata Scrubber</h2>
        <p class="text-xs text-ink-soft mt-0.5 leading-snug">Inspect hidden PDF info and clear it before export.</p>
      </div>
    </div>
    <div class="flex items-start gap-2.5">
      <span class="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-[#E6ECEF] text-[#3B5C6E]">
        <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="18" height="18" x="3" y="3" rx="3"/><circle cx="9" cy="9" r="2"/><path d="m21 15-3.5-3.5a2 2 0 0 0-2.8 0L6 21"/></svg>
      </span>
      <div>
        <h2 class="text-[13px] font-semibold text-ink">Crisp 2× PNG ZIP</h2>
        <p class="text-xs text-ink-soft mt-0.5 leading-snug">Save single pages or bundle batches cleanly offline.</p>
      </div>
    </div>
  `;

  container.append(hero, features);
  wrapper.append(backdrop, container);
  return bindEmptyDropzone(wrapper, callbacks);
}

export function mountGlobalDropOverlay(
  isWorkspaceActive: () => boolean,
  onFiles: (files: FileList) => void,
): HTMLElement {
  const overlay = document.createElement('div');
  overlay.id = 'drop-overlay';
  overlay.setAttribute('aria-hidden', 'true');
  overlay.className =
    'fixed inset-0 z-50 hidden items-center justify-center bg-[#25211D]/55 backdrop-blur-md p-6 pointer-events-none';
  overlay.innerHTML = `
    <div class="modal-spring w-full max-w-lg rounded-3xl border-2 border-dashed border-forest bg-surface/95 px-10 py-14 text-center shadow-[0_24px_64px_rgba(37,33,29,0.28)]">
      <div class="mx-auto mb-5 flex h-14 w-14 items-center justify-center rounded-2xl bg-sage-wash text-forest border border-forest/20">
        <svg class="h-7 w-7" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 16V4"/>
          <path d="m7 9 5-5 5 5"/>
          <path d="M5 20h14"/>
        </svg>
      </div>
      <p class="font-display text-3xl font-medium text-ink">Drop to add pages</p>
      <p class="mt-2 text-sm text-ink-soft">PDF, JPG, and PNG files will be added right onto your desk</p>
    </div>
  `;
  document.body.append(overlay);

  let dragDepth = 0;

  const hide = () => {
    dragDepth = 0;
    overlay.classList.add('hidden');
    overlay.classList.remove('flex');
    overlay.setAttribute('aria-hidden', 'true');
  };

  window.addEventListener('dragenter', (e) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    if (!isWorkspaceActive()) return;
    dragDepth += 1;
    overlay.classList.remove('hidden');
    overlay.classList.add('flex');
    overlay.setAttribute('aria-hidden', 'false');
  });

  window.addEventListener('dragover', (e) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
  });

  window.addEventListener('dragleave', (e) => {
    if (!hasDraggedFiles(e)) return;
    dragDepth = Math.max(0, dragDepth - 1);
    if (dragDepth === 0 || e.relatedTarget === null) {
      hide();
    }
  });

  window.addEventListener('drop', (e) => {
    if (!hasDraggedFiles(e)) return;
    e.preventDefault();
    const files = e.dataTransfer?.files;
    hide();
    if (files && files.length > 0) {
      onFiles(files);
    }
  });

  window.addEventListener('dragend', hide);
  window.addEventListener('blur', hide);
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hide();
  });
  document.addEventListener('mouseleave', hide);

  return overlay;
}
