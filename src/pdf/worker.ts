import * as pdfjsLib from 'pdfjs-dist';
import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';

let initialized = false;

export function initPdfWorker(): void {
  if (initialized && pdfjsLib.GlobalWorkerOptions.workerSrc === pdfWorker) return;
  pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;
  initialized = true;
}

export { pdfjsLib };
