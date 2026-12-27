import './style.css';
import { store } from './state/store';
import {
  bindEmptyDropzone,
  createEmptyDropzone,
  mountGlobalDropOverlay,
} from './ui/dropzone';
import { ExportModal } from './ui/exportModal';
import { PageGrid } from './ui/grid';
import { MetadataPopover } from './ui/metadataPopover';
import { PreviewModal } from './ui/previewModal';
import { showToast } from './ui/toast';
import type { ExportSplitInput } from './utils/exportNames';

const assetBase = document.documentElement.dataset.assetBase ?? './';
const defaultMode = document.documentElement.dataset.defaultMode;
if (defaultMode === 'merge' || defaultMode === 'split') {
  store.setMode(defaultMode);
}

function isTouchOrCompact(): boolean {
  return (
    window.matchMedia('(pointer: coarse)').matches ||
    window.matchMedia('(max-width: 767px)').matches
  );
}

function getUndoToastHint(): string {
  return isTouchOrCompact() ? 'Tap Undo to restore.' : 'Press Ctrl/Cmd+Z to undo.';
}

function toUserErrorMessage(err: unknown, fallback: string): string {
  if (!(err instanceof Error)) return fallback;
  const firstLine = err.message.split(/\r?\n/, 1)[0]?.replace(/\s+/g, ' ').trim() ?? '';
  if (!firstLine) return fallback;
  return firstLine.length > 220 ? `${firstLine.slice(0, 220)}…` : firstLine;
}

// Warn only when closing/reloading would interrupt an in-progress local export.
window.addEventListener('beforeunload', (e) => {
  if (!store.exportBusy) return;
  e.preventDefault();
  e.returnValue = '';
});

// Register the service worker relative to the app root so nested tool pages share one SW scope.
if (import.meta.env.PROD && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => {
    navigator.serviceWorker
      .register(`${assetBase}sw.js`, { scope: assetBase })
      .catch(() => {});
  });
}

// Lazy-load heavy PDF engines (pdf-lib, pdfjs-dist, fflate) only when needed.
let pdfEnginePromise: Promise<{
  initPdfWorker: () => void;
  ingestFiles: typeof import('./pdf/ingest').ingestFiles;
}> | null = null;

function loadPdfEngine() {
  if (!pdfEnginePromise) {
    pdfEnginePromise = Promise.all([
      import('./pdf/worker'),
      import('./pdf/ingest'),
    ])
      .then(([workerMod, ingestMod]) => {
        workerMod.initPdfWorker();
        return {
          initPdfWorker: workerMod.initPdfWorker,
          ingestFiles: ingestMod.ingestFiles,
        };
      })
      .catch((err) => {
        pdfEnginePromise = null;
        throw err;
      });
  }
  return pdfEnginePromise;
}

let exportPdfModPromise: Promise<typeof import('./pdf/exportPdf')> | null = null;
function loadExportPdfModule() {
  if (!exportPdfModPromise) {
    exportPdfModPromise = import('./pdf/exportPdf').catch((err) => {
      exportPdfModPromise = null;
      throw err;
    });
  }
  return exportPdfModPromise;
}

let exportPngModPromise: Promise<typeof import('./pdf/exportPng')> | null = null;
function loadExportPngModule() {
  if (!exportPngModPromise) {
    exportPngModPromise = import('./pdf/exportPng').catch((err) => {
      exportPngModPromise = null;
      throw err;
    });
  }
  return exportPngModPromise;
}

function warmPdfEngine(): void {
  void loadPdfEngine().catch(() => {
    pdfEnginePromise = null;
  });
}

const app = document.getElementById('app');
if (!app) {
  throw new Error('Missing #app root element.');
}

const fileInput = document.createElement('input');
fileInput.type = 'file';
fileInput.accept = '.pdf,.jpg,.jpeg,.png,application/pdf,image/jpeg,image/png';
fileInput.multiple = true;
fileInput.tabIndex = -1;
fileInput.setAttribute('aria-hidden', 'true');
fileInput.className = 'hidden';
document.body.append(fileInput);

let activeIngests = 0;
let ingestToastTimer = 0;
let ingestLoadingToastShown = false;

async function handleFiles(fileList: FileList | File[]): Promise<void> {
  // Snapshot live FileList inputs (fileInput.files / dataTransfer.files) synchronously before any await.
  const files = Array.from(fileList);

  if (store.exportBusy) {
    showToast('Please wait for the current export to finish.', 'warning');
    return;
  }

  const incomingCount = files.length;
  if (incomingCount === 0) return;

  activeIngests += 1;
  if (activeIngests === 1 && !ingestToastTimer) {
    ingestToastTimer = window.setTimeout(() => {
      ingestToastTimer = 0;
      if (activeIngests > 0 && !store.exportBusy) {
        ingestLoadingToastShown = true;
        showToast(
          incomingCount === 1 ? 'Loading file…' : `Loading ${incomingCount} files…`,
          'info',
          0,
        );
      }
    }, 180);
  }

  let result: Awaited<ReturnType<typeof import('./pdf/ingest').ingestFiles>>;
  let shouldClearLoadingToast = false;
  try {
    const { ingestFiles } = await loadPdfEngine();
    result = await ingestFiles(files);
  } catch (err) {
    pdfEnginePromise = null;
    ingestLoadingToastShown = false;
    showToast(toUserErrorMessage(err, 'Could not load PDF engine.'), 'error', 6000);
    return;
  } finally {
    activeIngests = Math.max(0, activeIngests - 1);
    if (activeIngests === 0) {
      if (ingestToastTimer) {
        window.clearTimeout(ingestToastTimer);
        ingestToastTimer = 0;
      }
      shouldClearLoadingToast = ingestLoadingToastShown;
      ingestLoadingToastShown = false;
    }
  }
  const issues = [...result.errors, ...result.warnings];
  if (issues.length > 0 || result.addedPages > 0) {
    ingestLoadingToastShown = false;
  }

  // Emit one combined alert since MellowBind shows strictly one toast at a time.
  if (result.errors.length > 0 && result.addedPages > 0) {
    showToast(
      `Added ${result.addedPages} ${result.addedPages === 1 ? 'page' : 'pages'}. ${issues[0]}${issues.length > 1 ? ` (+${issues.length - 1} more)` : ''}`,
      'error',
      6000,
    );
  } else if (result.errors.length > 0) {
    showToast(
      `${result.errors[0]}${issues.length > 1 ? ` (+${issues.length - 1} more)` : ''}`,
      'error',
      6000,
    );
  } else if (result.warnings.length > 0 && result.addedPages > 0) {
    showToast(
      `Added ${result.addedPages} ${result.addedPages === 1 ? 'page' : 'pages'}. ${result.warnings[0]}`,
      'warning',
      5000,
    );
  } else if (result.warnings.length > 0) {
    showToast(
      `${result.warnings[0]}${result.warnings.length > 1 ? ` (+${result.warnings.length - 1} more)` : ''}`,
      'warning',
      5000,
    );
  } else if (result.addedPages > 0) {
    showToast(
      `Added ${result.addedPages} ${result.addedPages === 1 ? 'page' : 'pages'} from ${result.addedFiles} ${result.addedFiles === 1 ? 'file' : 'files'}.`,
      'success',
      2800,
    );
  } else if (shouldClearLoadingToast) {
    showToast('No pages were added.', 'warning', 3000);
  }
}

fileInput.addEventListener('change', () => {
  const picked = fileInput.files ? Array.from(fileInput.files) : [];
  fileInput.value = '';
  if (picked.length > 0) {
    void handleFiles(picked);
  }
});

function openFilePicker(): void {
  if (store.exportBusy) {
    showToast('Please wait for the current export to finish.', 'warning');
    return;
  }
  warmPdfEngine();
  fileInput.click();
}

function handleUndo(): void {
  if (store.exportBusy) return;
  const label = store.undo();
  if (label) {
    showToast(`Undid ${label}.`, 'info', 2200);
  }
}

async function runExportPdf(mode: 'all' | 'selected', customName?: string): Promise<void> {
  if (store.exportBusy) return;
  const targetItems = mode === 'selected' ? store.getSelectedItems() : store.items;
  if (targetItems.length === 0) return;

  store.setExportState(true, 'Building PDF…');
  try {
    const { exportPdf } = await loadExportPdfModule();
    const result = await exportPdf(targetItems, store.options, mode, customName);
    showToast(
      `Downloaded ${result.filename} (${result.pageCount} ${result.pageCount === 1 ? 'page' : 'pages'}).`,
      'success',
    );
  } catch (err) {
    showToast(toUserErrorMessage(err, 'PDF export failed.'), 'error', 6000);
  } finally {
    store.setExportState(false, null);
  }
}

async function runExportSplit(parts: ExportSplitInput[], customName?: string): Promise<void> {
  if (store.exportBusy || parts.length === 0) return;

  store.setExportState(true, `Splitting 0 / ${parts.length}…`);
  try {
    const { exportSplitPdfs } = await loadExportPdfModule();
    const result = await exportSplitPdfs(
      parts,
      store.options,
      (current, total) => {
        store.setExportState(true, `Building PDF ${current} / ${total}…`);
      },
      customName,
    );
    showToast(
      result.isZip
        ? `Downloaded ${result.filename} (${result.partCount} PDFs).`
        : `Downloaded ${result.filename}.`,
      'success',
    );
  } catch (err) {
    showToast(toUserErrorMessage(err, 'Split PDF export failed.'), 'error', 6000);
  } finally {
    store.setExportState(false, null);
  }
}

async function runExportPng(customName?: string): Promise<void> {
  if (store.exportBusy) return;
  const selected = store.getSelectedItems();
  const targetItems = selected.length > 0 ? selected : store.items;
  if (targetItems.length === 0) return;

  store.setExportState(true, `Rendering 0 / ${targetItems.length}…`);
  try {
    const { exportPngs } = await loadExportPngModule();
    const result = await exportPngs(
      targetItems,
      (current, total) => {
        store.setExportState(true, `Rendering ${current} / ${total}…`);
      },
      customName,
    );
    showToast(
      result.isZip
        ? `Downloaded ${result.filename} (${result.pageCount} PNGs).`
        : `Downloaded ${result.filename}.`,
      'success',
    );
  } catch (err) {
    showToast(toUserErrorMessage(err, 'PNG export failed.'), 'error', 6000);
  } finally {
    store.setExportState(false, null);
  }
}

const exportModal = new ExportModal({
  onExportAll: (customName) => {
    void runExportPdf('all', customName);
  },
  onExportSelected: (customName) => {
    void runExportPdf('selected', customName);
  },
  onExportSplit: (parts, customName) => {
    void runExportSplit(parts, customName);
  },
  onExportPng: (customName) => {
    void runExportPng(customName);
  },
});

const metadataPopover = new MetadataPopover();

// Reuse pre-rendered static header/main/dropzone for instant LCP and zero CLS.
const existingHeader = app.querySelector('header');
const header = existingHeader ?? document.createElement('header');
if (!existingHeader) {
  header.className =
    'sticky top-0 z-40 border-b border-forest/12 bg-[#FBF8F3]/86 backdrop-blur-md text-ink pt-[env(safe-area-inset-top)]';
} else {
  header.classList.add('pt-[env(safe-area-inset-top)]');
}

const headerExportBtn = document.createElement('button');
headerExportBtn.type = 'button';
headerExportBtn.id = 'header-export-btn';
headerExportBtn.className = [
  'hidden btn-press h-9 max-w-[6.25rem] min-[400px]:max-w-[9.5rem] sm:max-w-none items-center gap-1 sm:gap-2 rounded-xl bg-forest px-2.5 sm:px-5',
  'text-xs sm:text-[13px] font-semibold text-[#FFFEFB] shadow-[0_4px_14px_rgba(31,86,74,0.24)] cursor-pointer shrink-0',
  'hover:bg-forest-hover disabled:opacity-55 disabled:cursor-wait',
].join(' ');
headerExportBtn.innerHTML = `
  <svg class="h-3.5 w-3.5 sm:h-4 sm:w-4 shrink-0" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
    <path d="M12 3v12"/>
    <path d="m7 10 5 5 5-5"/>
    <path d="M5 21h14"/>
  </svg>
  <span data-role="label" class="truncate">Export</span>
`;
headerExportBtn.addEventListener('click', () => {
  if (store.items.length === 0 || store.exportBusy) return;
  metadataPopover.close();
  previewModal.close();
  exportModal.open();
});

const existingHeaderActions = header.querySelector<HTMLElement>('[data-role="header-actions"]');
if (existingHeaderActions) {
  existingHeaderActions.className = 'flex items-center gap-1.5 sm:gap-2.5 shrink-0';
  const headerInner = existingHeaderActions.parentElement;
  if (headerInner) {
    headerInner.className =
      'mx-auto flex w-full max-w-[1440px] items-center justify-between gap-2 sm:gap-3 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] sm:px-10 h-16';
    const brandLink = headerInner.querySelector('a');
    if (brandLink) {
      brandLink.className =
        'inline-flex min-h-[40px] items-center gap-1.5 sm:gap-2.5 min-w-0 rounded-lg focus-visible:outline-2 focus-visible:outline-forest';
      const brandLabel = brandLink.querySelector('span');
      if (brandLabel) {
        brandLabel.className =
          'font-display text-[17px] sm:text-[24px] font-medium tracking-[-0.028em] text-ink leading-none truncate';
      }
    }
  }
  existingHeaderActions.append(metadataPopover.element, headerExportBtn);
} else {
  const headerInner = document.createElement('div');
  headerInner.className =
    'mx-auto flex w-full max-w-[1440px] items-center justify-between gap-2 sm:gap-3 pl-[max(0.75rem,env(safe-area-inset-left))] pr-[max(0.75rem,env(safe-area-inset-right))] sm:px-10 h-16';

  const leftGroup = document.createElement('div');
  leftGroup.className = 'flex items-center gap-2 sm:gap-3 min-w-0';

  const brand = document.createElement('a');
  brand.href = assetBase;
  brand.className = 'flex items-center gap-1.5 sm:gap-2.5 min-w-0 rounded-lg focus-visible:outline-2 focus-visible:outline-forest';
  const brandIcon = document.createElement('img');
  brandIcon.src = `${assetBase}icon.svg`;
  brandIcon.alt = '';
  brandIcon.className = 'h-7 w-7 sm:h-8 sm:w-8 rounded-lg shadow-[0_3px_10px_rgba(31,86,74,0.22)] shrink-0';
  brandIcon.width = 32;
  brandIcon.height = 32;
  const brandText = document.createElement('span');
  brandText.className =
    'font-display text-[17px] sm:text-[25px] font-medium tracking-[-0.028em] text-ink leading-none truncate';
  brandText.textContent = 'MellowBind';
  brand.append(brandIcon, brandText);
  leftGroup.append(brand);

  const rightGroup = document.createElement('div');
  rightGroup.className = 'flex items-center gap-1.5 sm:gap-2.5 shrink-0';
  rightGroup.append(metadataPopover.element, headerExportBtn);
  headerInner.append(leftGroup, rightGroup);
  header.append(headerInner);
  app.append(header);
}

const existingMain = app.querySelector('main');
const main = existingMain ?? document.createElement('main');
if (!existingMain) {
  main.className = 'relative z-0 flex-1 flex flex-col overflow-x-clip';
  app.append(main);
}

const previewModal = new PreviewModal();

const dropzoneCallbacks = {
  onFiles: (files: FileList | File[]) => {
    void handleFiles(files);
  },
  onPickClick: openFilePicker,
  onDragFilesIntent: warmPdfEngine,
};

const existingDropzone = document.getElementById('empty-dropzone');
const emptyDropzone = existingDropzone
  ? bindEmptyDropzone(existingDropzone, dropzoneCallbacks)
  : createEmptyDropzone(dropzoneCallbacks);

const grid = new PageGrid({
  onAddFilesClick: openFilePicker,
  onUndo: handleUndo,
  onRotateSelected: () => {
    if (store.exportBusy) return;
    const rotated = store.rotateSelected();
    if (rotated > 0) {
      showToast(`Rotated ${rotated} ${rotated === 1 ? 'page' : 'pages'} 90° clockwise.`, 'info', 1800);
    }
  },
  onDeleteSelected: () => {
    if (store.exportBusy) return;
    const deleted = store.deleteSelected();
    if (deleted > 0) {
      showToast(
        `Removed ${deleted} ${deleted === 1 ? 'page' : 'pages'}. ${getUndoToastHint()}`,
        'info',
        2800,
      );
    }
  },
  onPreview: (uid) => {
    metadataPopover.close();
    previewModal.open(uid);
  },
  onExportSplit: () => {
    if (store.exportBusy) return;
    const groups = store.getSplitGroups();
    if (groups.length < 2) {
      showToast('Add at least one cut between pages to split.', 'info', 2500);
      return;
    }
    void runExportSplit(groups.map((g) => ({ label: g.label, items: g.items })));
  },
});

if (!existingDropzone) {
  main.append(emptyDropzone);
}
main.append(grid.element);

mountGlobalDropOverlay(
  () => store.items.length > 0,
  (files) => {
    void handleFiles(files);
  },
);

function syncHeaderControls(): void {
  const hasItems = store.items.length > 0;
  const landingNav = header.querySelector<HTMLElement>('[data-role="landing-nav"]');
  if (landingNav) {
    landingNav.classList.add('hidden');
    landingNav.classList.toggle('md:flex', !hasItems);
  }
  // Hide Export completely on the landing page (no dimmed button).
  headerExportBtn.classList.toggle('hidden', !hasItems);
  headerExportBtn.classList.toggle('inline-flex', hasItems);
  headerExportBtn.disabled = store.exportBusy;
  headerExportBtn.setAttribute('aria-busy', String(store.exportBusy));
  headerExportBtn.title = store.exportBusy
    ? (store.exportStatus ?? 'Exporting…')
    : 'Choose export mode (PDF, Selected, PNG)';

  const labelEl = headerExportBtn.querySelector('[data-role="label"]');
  if (labelEl) {
    labelEl.textContent = store.exportBusy
      ? (store.exportStatus ?? 'Exporting…')
      : 'Export';
  }

  metadataPopover.sync();
}

function syncAll(reason: string): void {
  const hasItems = store.items.length > 0;
  emptyDropzone.classList.toggle('hidden', hasItems);
  syncHeaderControls();
  grid.sync(reason);
  previewModal.syncIfOpen();
  exportModal.syncIfOpen();
}

store.subscribe(syncAll);
syncAll('init');

function isEditableTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (tag === 'INPUT') {
    const input = target as HTMLInputElement;
    return input.type !== 'checkbox' && input.type !== 'radio';
  }
  return false;
}

window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape' && exportModal.isOpen) {
    e.preventDefault();
    exportModal.close();
    return;
  }

  if (isEditableTarget(e.target) || exportModal.isOpen) return;

  if (previewModal.isOpen) {
    if (e.key === 'Escape') {
      e.preventDefault();
      previewModal.close();
      return;
    }
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      previewModal.step(-1);
      return;
    }
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      previewModal.step(1);
      return;
    }
    if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === '+' || e.key === '=')) {
      e.preventDefault();
      previewModal.zoomIn();
      return;
    }
    if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === '-') {
      e.preventDefault();
      previewModal.zoomOut();
      return;
    }
    if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key === '0') {
      e.preventDefault();
      previewModal.resetZoom();
      return;
    }
    if (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'r') {
      if (store.exportBusy) return;
      e.preventDefault();
      previewModal.rotateCurrent();
      return;
    }
    if (!e.ctrlKey && !e.metaKey && !e.altKey && (e.key === 'Delete' || e.key === 'Backspace')) {
      if (store.exportBusy) return;
      e.preventDefault();
      previewModal.deleteCurrent();
      return;
    }
    return;
  }

  const isUndo = (e.ctrlKey || e.metaKey) && !e.shiftKey && !e.altKey && e.key.toLowerCase() === 'z';
  if (isUndo) {
    if (!store.canUndo) return;
    e.preventDefault();
    handleUndo();
    return;
  }

  if (e.key === 'Escape') {
    if (metadataPopover.isOpen) {
      e.preventDefault();
      metadataPopover.close(true);
      return;
    }
    if (store.clearSelection()) {
      e.preventDefault();
    }
    return;
  }

  if (e.ctrlKey || e.metaKey || e.altKey || store.exportBusy || store.mode === 'merge') return;

  if (e.key.toLowerCase() === 'r') {
    const rotated = store.rotateSelected();
    if (rotated > 0) {
      e.preventDefault();
      showToast(
        `Rotated ${rotated} ${rotated === 1 ? 'page' : 'pages'} 90° clockwise.`,
        'info',
        1800,
      );
    }
    return;
  }

  if (e.key === 'Delete' || e.key === 'Backspace') {
    const deleted = store.deleteSelected();
    if (deleted > 0) {
      e.preventDefault();
      showToast(
        `Removed ${deleted} ${deleted === 1 ? 'page' : 'pages'}. ${getUndoToastHint()}`,
        'info',
        2800,
      );
    }
  }
});
