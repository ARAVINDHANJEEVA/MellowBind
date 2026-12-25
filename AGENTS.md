# Project Rules: Mellowbind

## Stack & Deployment
- App Name: Mellowbind (client-side, local-first PDF workbench).
- Stack: Vite + Vanilla TypeScript + Tailwind CSS v4. Do not add React, Vue, or Redux.
- Dependencies: `pdf-lib`, `pdfjs-dist`, `sortablejs`, `fflate`.
- 100% static client-side output for GitHub Pages. No backend, no external API calls, no `SharedArrayBuffer`.
- `vite.config.ts` MUST set `base: './'` so all assets and workers resolve under `username.github.io/mellowbind/`.

## PDF Implementation Invariants
- Import the PDF.js worker via Vite URL import:
  `import pdfWorker from 'pdfjs-dist/build/pdf.worker.min.mjs?url';`
  `pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorker;`
  Never hardcode `/pdf.worker.min.js`.
- Store each uploaded file's raw `Uint8Array` once in a `Map<string, SourceFile>`. Track grid items as lightweight `{ uid, sourceId, pageIndex, rotation, selected }` objects.
- Render thumbnails lazily via `IntersectionObserver` at low scale (`0.35`).
- In `pdf-lib`, call `srcDoc.getForm().flatten()` (inside `try/catch`) BEFORE calling `outDoc.copyPages()`.
- Rotation is additive: `(copiedPage.getRotation().angle + item.rotation) % 360`.
- Always call `URL.revokeObjectURL()` after triggering file downloads.
- Catch encrypted/password-protected PDF errors cleanly and show a non-blocking toast message.