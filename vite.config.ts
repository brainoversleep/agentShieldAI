import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';
import { resolve } from 'node:path';

const root = resolve(import.meta.dirname, 'src/ui');

// Builds the extension pages (popup, options/dashboard, onboarding).
// The service worker and content scripts are bundled by scripts/build.mjs.
export default defineConfig({
  root,
  base: './',
  publicDir: resolve(import.meta.dirname, 'public'),
  plugins: [react(), tailwindcss()],
  build: {
    outDir: resolve(import.meta.dirname, 'dist'),
    emptyOutDir: true,
    target: 'chrome116',
    sourcemap: false,
    // The preload polyfill uses fetch(); extension pages forbid network access.
    modulePreload: { polyfill: false },
    rollupOptions: {
      input: {
        popup: resolve(root, 'popup/index.html'),
        options: resolve(root, 'options/index.html'),
        onboarding: resolve(root, 'onboarding/index.html'),
      },
    },
  },
});
