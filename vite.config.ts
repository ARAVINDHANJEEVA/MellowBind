import { resolve } from 'node:path';
import { defineConfig, type Plugin } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { VitePWA } from 'vite-plugin-pwa';

const PRODUCTION_CSP = [
  "default-src 'self'",
  "script-src 'self'",
  "style-src 'self' 'unsafe-inline'",
  "img-src 'self' blob: data:",
  "font-src 'self' data:",
  "worker-src 'self' blob:",
  "connect-src 'none'",
  "object-src 'none'",
  "base-uri 'self'",
  "form-action 'none'",
  "manifest-src 'self'",
].join('; ') + ';';

function productionCspPlugin(): Plugin {
  return {
    name: 'mellowbind-production-csp',
    apply: 'build',
    transformIndexHtml(html) {
      const metaTag = `    <meta http-equiv="Content-Security-Policy" content="${PRODUCTION_CSP}" />`;
      return html.replace('<head>', `<head>\n${metaTag}`);
    },
  };
}

/**
 * vite-plugin-pwa injects root-relative "./manifest.webmanifest" and "./registerSW.js"
 * when base is './'. Rewrite them to "../" on nested multi-page routes so every page
 * resolves the manifest and service worker without 404s.
 */
function subpagePwaPathsPlugin(): Plugin {
  return {
    name: 'mellowbind-subpage-pwa-paths',
    apply: 'build',
    enforce: 'post',
    transformIndexHtml: {
      order: 'post',
      handler(html, ctx) {
        const normalized = ctx.filename.replace(/\\/g, '/');
        const isSubpage = /\/(merge-pdf|split-pdf|remove-pdf-metadata|pdf-to-png)\/index\.html$/.test(normalized);
        if (!isSubpage) return html;
        return html.replace(
          'href="./manifest.webmanifest"',
          'href="../manifest.webmanifest"',
        );
      },
    },
  };
}

export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    sourcemap: false,
    chunkSizeWarningLimit: 600,
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        mergePdf: resolve(__dirname, 'merge-pdf/index.html'),
        splitPdf: resolve(__dirname, 'split-pdf/index.html'),
        removePdfMetadata: resolve(__dirname, 'remove-pdf-metadata/index.html'),
        pdfToPng: resolve(__dirname, 'pdf-to-png/index.html'),
      },
      output: {
        manualChunks(id) {
          const normalized = id.replace(/\\/g, '/');
          if (!normalized.includes('/node_modules/')) return undefined;
          if (
            normalized.includes('/node_modules/pdf-lib/') ||
            normalized.includes('/node_modules/@pdf-lib/') ||
            normalized.includes('/node_modules/pako/') ||
            normalized.includes('/node_modules/tslib/')
          ) {
            return 'pdf-lib';
          }
          if (normalized.includes('/node_modules/pdfjs-dist/')) {
            return 'pdfjs';
          }
          return 'vendor';
        },
      },
    },
  },
  plugins: [
    tailwindcss(),
    productionCspPlugin(),
    VitePWA({
      registerType: 'autoUpdate',
      injectRegister: null,
      includeManifestIcons: false,
      manifest: {
        id: './',
        name: 'MellowBind',
        short_name: 'MellowBind',
        description: 'Free, 100% local, offline-capable PDF workbench to merge, split, rotate, scrub metadata, and export 2× PNGs with zero uploads.',
        categories: ['utilities', 'productivity'],
        theme_color: '#FBF8F3',
        background_color: '#F1ECE3',
        display: 'standalone',
        start_url: './',
        scope: './',
        lang: 'en',
        icons: [
          {
            src: './icon.svg',
            sizes: 'any',
            type: 'image/svg+xml',
            purpose: 'any',
          },
          {
            src: './icon-192.png',
            sizes: '192x192',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: './icon-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'any',
          },
          {
            src: './icon-maskable-512.png',
            sizes: '512x512',
            type: 'image/png',
            purpose: 'maskable',
          },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,css,html,svg,png,ico,woff,woff2,mjs}'],
        globIgnores: [
          '**/*-{cyrillic,greek,vietnamese,latin-ext,extra}-*.woff2',
          'og-image.png',
        ],
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        navigateFallback: null,
      },
    }),
    subpagePwaPathsPlugin(),
  ],
});
