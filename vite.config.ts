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

export default defineConfig({
  base: './',
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 600,
    rollupOptions: {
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
      injectRegister: 'script',
      includeManifestIcons: false,
      manifest: {
        id: './',
        name: 'MellowBind',
        short_name: 'MellowBind',
        description: 'Cozy, 100% local, offline-capable PDF workbench.',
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
        maximumFileSizeToCacheInBytes: 5 * 1024 * 1024,
        cleanupOutdatedCaches: true,
        clientsClaim: true,
        skipWaiting: true,
        navigateFallback: 'index.html',
      },
    }),
  ],
});
