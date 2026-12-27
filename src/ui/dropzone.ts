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
    const dropped = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
    if (!hasDraggedFiles(e) && dropped.length === 0) return;
    e.preventDefault();
    e.stopPropagation();
    setDragActive(false);
    if (dropped.length > 0) {
      callbacks.onFiles(dropped);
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
  wrapper.className = 'relative flex-1 flex flex-col w-full transition-colors duration-200';

  const heroBand = document.createElement('div');
  heroBand.className = 'relative overflow-hidden flex-1 flex flex-col';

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
    <svg class="absolute inset-0 h-full w-full opacity-[0.14] hidden sm:block" viewBox="0 0 1440 860" preserveAspectRatio="xMidYMid slice" fill="none">
      <circle cx="1090" cy="390" r="300" stroke="#1F564A" stroke-width="1" stroke-dasharray="4 8" />
      <circle cx="1090" cy="390" r="430" stroke="#C46042" stroke-width="0.9" opacity="0.7" />
      <g stroke="#595048" stroke-width="1" opacity="0.45">
        <path d="M118 98v16M110 106h16" />
        <path d="M1326 660v16M1318 668h16" />
        <path d="M720 82v14M713 89h14" />
      </g>
    </svg>
    <div class="paper-grain"></div>
  `;

  const container = document.createElement('div');
  container.className =
    'relative z-10 flex-1 flex flex-col justify-between w-full max-w-[1200px] mx-auto px-4 sm:px-8 lg:px-10 pt-7 pb-8 sm:pt-10 sm:pb-10 lg:min-h-[calc(100svh-4rem)]';

  const hero = document.createElement('div');
  hero.className =
    'flex-1 grid grid-cols-1 lg:grid-cols-12 gap-8 lg:gap-10 items-center my-auto lg:py-2';

  const left = document.createElement('div');
  left.className = 'lg:col-span-6 flex flex-col items-start text-left';

  left.innerHTML = `
    <p class="inline-flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-[0.11em] text-forest">
      <svg class="h-3.5 w-3.5 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.1" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
        <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/>
        <path d="m9 12 2 2 4-4"/>
      </svg>
      <span>Private · Local · Offline</span>
    </p>

    <h1 class="mt-3 sm:mt-4 font-display text-[36px] sm:text-[50px] xl:text-[58px] font-medium tracking-[-0.03em] text-ink leading-[1.05]">
      A calm, private desk<br />
      for your <span class="text-forest">PDFs.</span>
    </h1>

    <p class="mt-3.5 sm:mt-5 text-[15px] sm:text-[16px] text-ink-soft max-w-[29rem] leading-[1.6]">
      Merge, split, reorder, scrub metadata, and export sharp 2× PNGs directly in your browser. Nothing ever leaves your device.
    </p>
  `;

  const dropBar = document.createElement('div');
  dropBar.id = 'landing-dropzone';
  dropBar.setAttribute('role', 'button');
  dropBar.setAttribute('tabindex', '0');
  dropBar.setAttribute('aria-label', 'Drop PDF, JPG, or PNG files here, or press Enter to choose files');
  dropBar.className = [
    'landing-drop-card mt-6 sm:mt-7 w-full max-w-[30rem] rounded-2xl border border-dashed border-[#C2B39E] bg-surface/95',
    'p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3.5 sm:gap-4',
    'shadow-[0_12px_32px_rgba(31,27,24,0.065),0_1px_3px_rgba(31,27,24,0.04)]',
    'cursor-pointer focus-visible:outline-2 focus-visible:outline-forest focus-visible:outline-offset-2',
  ].join(' ');

  dropBar.innerHTML = `
    <div class="flex items-center gap-3.5 min-w-0">
      <span class="drop-icon-wrap flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-sage-wash text-forest border border-forest/15">
        <svg class="h-5 w-5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
          <path d="M12 16V4"/>
          <path d="m7 9 5-5 5 5"/>
          <path d="M5 20h14"/>
        </svg>
      </span>
      <div class="min-w-0">
        <div class="text-sm font-semibold text-ink">Drop PDF, JPG, or PNG</div>
        <div class="text-xs text-ink-soft mt-0.5">Multiple files · Instant preview</div>
      </div>
    </div>
    <span class="btn-press inline-flex h-11 sm:h-10 w-full sm:w-auto shrink-0 items-center justify-center rounded-xl bg-forest px-5 text-[13px] font-semibold text-[#FCFBF7] shadow-[0_6px_16px_rgba(31,86,74,0.22)] hover:bg-forest-hover">
      Choose files
    </span>
  `;

  const formatsLine = document.createElement('div');
  formatsLine.className = 'mt-4 flex flex-wrap items-center gap-x-4 gap-y-1.5 text-[12px] font-medium text-ink-soft';
  formatsLine.innerHTML = `
    <span class="inline-flex items-center gap-1.5 whitespace-nowrap">
      <svg class="h-3.5 w-3.5 text-forest" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>
      No account
    </span>
    <span class="inline-flex items-center gap-1.5 whitespace-nowrap">
      <svg class="h-3.5 w-3.5 text-forest" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>
      No watermarks
    </span>
    <span class="inline-flex items-center gap-1.5 whitespace-nowrap">
      <svg class="h-3.5 w-3.5 text-forest" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20 6 9 17l-5-5"/></svg>
      Airplane-mode ready
    </span>
  `;

  left.append(dropBar, formatsLine);

  const right = document.createElement('div');
  right.className = 'hero-stage hidden sm:flex lg:col-span-6 items-center justify-center';
  right.setAttribute('aria-hidden', 'true');

  right.innerHTML = `
    <div class="hero-stage-float relative w-full max-w-[430px] aspect-[10/9] flex items-center justify-center rounded-[28px] border border-rule/75 bg-[#F8F3EA]/60 backdrop-blur-sm shadow-[inset_0_1px_0_rgba(255,255,255,0.8),0_26px_60px_rgba(31,27,24,0.075)] p-6">
      <div class="hero-sheet hero-sheet-left absolute w-[52%] h-[70%] rounded-2xl border border-[#CBD9D3] bg-[#E8F0EC] shadow-[0_12px_28px_rgba(31,27,24,0.08)] -translate-x-12 translate-y-2 -rotate-[5deg] p-5 flex flex-col justify-between">
        <div class="flex items-center justify-between">
          <span class="font-mono text-[10px] font-semibold text-forest/80">#01</span>
          <span class="h-2 w-2 rounded-full bg-forest/60"></span>
        </div>
        <div class="space-y-2 opacity-65">
          <div class="h-2 w-3/4 rounded-full bg-forest/20"></div>
          <div class="h-1.5 w-full rounded-full bg-forest/15"></div>
          <div class="h-1.5 w-5/6 rounded-full bg-forest/15"></div>
          <div class="h-1.5 w-2/3 rounded-full bg-forest/15"></div>
        </div>
        <div class="h-16 rounded-xl bg-forest/10 border border-forest/10"></div>
      </div>

      <div class="hero-sheet hero-sheet-right absolute w-[52%] h-[70%] rounded-2xl border border-[#E4D1C7] bg-[#F6ECE6] shadow-[0_12px_28px_rgba(31,27,24,0.08)] translate-x-12 translate-y-3 rotate-[5deg] p-5 flex flex-col justify-between">
        <div class="flex items-center justify-between">
          <span class="font-mono text-[10px] font-semibold text-copper/85">#03</span>
          <span class="h-2 w-2 rounded-full bg-copper/70"></span>
        </div>
        <div class="grid grid-cols-2 gap-2 opacity-80">
          <div class="h-14 rounded-lg bg-copper/15"></div>
          <div class="h-14 rounded-lg bg-copper/10"></div>
        </div>
        <div class="space-y-2 opacity-65">
          <div class="h-1.5 w-full rounded-full bg-copper/20"></div>
          <div class="h-1.5 w-4/5 rounded-full bg-copper/15"></div>
        </div>
      </div>

      <div class="hero-sheet hero-sheet-main relative z-10 w-[58%] h-[78%] rounded-2xl border border-rule bg-surface shadow-[0_24px_52px_rgba(31,27,24,0.12),0_2px_6px_rgba(31,27,24,0.05)] p-5 flex flex-col justify-between">
        <div class="flex items-center justify-between gap-2">
          <span class="inline-flex items-center gap-1.5 font-mono text-[10px] font-semibold text-ink-soft whitespace-nowrap">
            <span class="h-2 w-2 rounded-full bg-forest shrink-0"></span>
            folio.pdf
          </span>
          <span class="rounded-md bg-desk px-1.5 py-0.5 font-mono text-[10px] font-semibold text-ink-soft shrink-0">p.02</span>
        </div>

        <div class="space-y-3 my-auto py-2">
          <div class="h-3 w-3/4 rounded-md bg-ink/12"></div>
          <div class="space-y-2">
            <div class="h-1.5 w-full rounded-full bg-rule/80"></div>
            <div class="h-1.5 w-[92%] rounded-full bg-rule/75"></div>
            <div class="h-1.5 w-[80%] rounded-full bg-rule/70"></div>
          </div>
          <div class="rounded-xl border border-rule/80 bg-[#F7F3EC] p-2.5 flex items-center gap-2.5">
            <span class="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg bg-sage-wash text-forest">
              <svg class="h-3.5 w-3.5" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>
            </span>
            <div class="min-w-0">
              <div class="text-[10px] font-semibold text-ink leading-tight whitespace-nowrap">Metadata scrubbed</div>
              <div class="font-mono text-[9px] text-ink-soft mt-0.5 whitespace-nowrap">1970-01-01 UTC</div>
            </div>
          </div>
        </div>

        <div class="flex items-center justify-between pt-2.5 border-t border-rule/70">
          <span class="font-mono text-[10px] text-ink-soft whitespace-nowrap">Ready to bind</span>
          <span class="inline-flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-terracotta-wash text-copper">
            <svg class="h-3 w-3" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><circle cx="6" cy="6" r="3"/><circle cx="6" cy="18" r="3"/><path d="M20 4 8.12 15.88M14.47 14.48 20 20M8.12 8.12 12 12"/></svg>
          </span>
        </div>
      </div>
    </div>
  `;

  hero.append(left, right);
  container.append(hero);
  heroBand.append(backdrop, container);
  wrapper.append(heroBand);
  return bindEmptyDropzone(wrapper, callbacks);
}

export function mountGlobalDropOverlay(
  isWorkspaceActive: () => boolean,
  onFiles: (files: FileList | File[]) => void,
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
    const dropped = e.dataTransfer?.files ? Array.from(e.dataTransfer.files) : [];
    hide();
    if (dropped.length > 0) {
      onFiles(dropped);
    }
  });

  window.addEventListener('dragend', hide);
  window.addEventListener('blur', hide);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) hide();
  });
  window.addEventListener('keydown', (e) => {
    if (e.key === 'Escape') hide();
  });
  document.addEventListener('mouseleave', hide);

  return overlay;
}
