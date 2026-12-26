# MellowBind

A calm, local-first PDF workbench that runs entirely in your browser. Organize, merge, split, rotate, inspect, scrub metadata, and export PDFs or 2× PNGs without uploading a single byte.

**Live App:** https://aravindhanjeeva.github.io/MellowBind/

- [Merge PDF Offline](https://aravindhanjeeva.github.io/MellowBind/merge-pdf/)
- [Split PDF Privately](https://aravindhanjeeva.github.io/MellowBind/split-pdf/)
- [Remove PDF Metadata](https://aravindhanjeeva.github.io/MellowBind/remove-pdf-metadata/)
- [Convert PDF to 2× PNG](https://aravindhanjeeva.github.io/MellowBind/pdf-to-png/)

## Privacy & Offline Architecture

- **100% client-side:** Powered by `pdfjs-dist` (bundled local worker), `pdf-lib`, `sortablejs`, and `fflate`. No backend, no telemetry, and no external API calls.
- **Strict production CSP:** Built output injects a Content Security Policy meta tag enforcing `connect-src 'none'`, `script-src 'self'`, `object-src 'none'`, and `base-uri 'self'` so the app cannot phone home.
- **Offline PWA:** Installable progressive web app via `vite-plugin-pwa` with precached app shell, latin variable fonts, icons, and the local PDF.js worker.
- **Fast initial load:** `pdf-lib`, `pdfjs-dist`, and `fflate` are lazy-loaded when the user selects or drops files, keeping the landing page lightweight.
- **Memory-safe & local:** Source bytes are stored once in memory per file, thumbnails render lazily via `IntersectionObserver`, and object URLs are revoked after downloads.

## Workflows

- **Organize:** Drag and drop PDFs, JPGs, or PNGs onto the workbench. Reorder pages with drag-and-drop, multi-select (`Click`, `Shift+Click`), rotate selected pages 90° clockwise, delete, and undo. Switch between **Multi-column** grid and **Single-column** large view.
- **Merge:** View loaded files as compact rows, reorder files up or down, trim each source with a `Keep` page range (e.g., `1-3, 5`), or reset back to `All`.
- **Split:** Place visual scissor cuts between pages in either Multi-column or Single-column view, use quick presets (`Every page`, `Every 2`, `By file`), or apply custom ranges with `Apply ranges`, then export a ZIP of PDF parts.
- **Metadata:** Click **Metadata** next to **Export** to inspect embedded PDF Info fields and toggle **Scrub on export** (clears metadata fields and timestamps when writing exported PDFs).
- **Preview & Zoom:** Open any page in Quick Preview to inspect at higher resolution, zoom (`50%`–`300%`), step between pages, rotate, or delete.
- **Export:** Choose **All Pages (PDF)** (or **Current Output (ZIP)** when split cuts are active), **Selected Pages (PDF)**, or **Images (2× PNG)**. Form fields are flattened safely before copying pages, and rotations are additive.

## Keyboard Shortcuts

| Context | Shortcut | Action |
| --- | --- | --- |
| Grid | `R` | Rotate selected pages 90° clockwise |
| Grid | `Delete` / `Backspace` | Remove selected pages |
| Grid | `Ctrl+Z` / `Cmd+Z` | Undo last edit |
| Grid | `Escape` | Close Metadata popover or clear selection |
| Preview | `ArrowLeft` / `ArrowRight` | Previous / next page |
| Preview | `+` / `-` / `0` | Zoom in / zoom out / reset zoom |
| Preview | `R` | Rotate current page 90° clockwise |
| Preview | `Delete` / `Backspace` | Remove current page |
| Preview / Export | `Escape` | Close modal |

## Local Development

Requires Node.js 22+ and npm.

```bash
npm ci
npm run dev
```

Type-check and build the static production bundle:

```bash
npm run typecheck
npm run build
npm run preview
```

## GitHub Pages Deployment

MellowBind ships with `base: './'` in `vite.config.ts` and a ready-to-use GitHub Actions workflow at [.github/workflows/deploy.yml](./.github/workflows/deploy.yml).

1. Push this repository to GitHub with `main` as the default branch.
2. Open **Settings → Pages** and set **Source** to **GitHub Actions**.
3. Push to `main` (or trigger the **Deploy MellowBind to GitHub Pages** workflow manually via `workflow_dispatch`).
4. The workflow installs dependencies with `npm ci`, runs `npm run build`, uploads `dist/`, and deploys to `https://<username>.github.io/<repo>/`.

## Tech Stack

- Vite + Vanilla TypeScript + Tailwind CSS v4
- `pdf-lib`, `pdfjs-dist`, `sortablejs`, `fflate`
- `vite-plugin-pwa`
- Self-hosted variable fonts (`Fraunces Variable`, `Manrope Variable`, `JetBrains Mono Variable`)
