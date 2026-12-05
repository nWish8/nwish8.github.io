import { defineConfig } from 'vite';

// Vite honours --port and config, but not PORT from the environment. Reading it
// here lets a launcher assign a free port instead of hardcoding one.
const port = process.env.PORT ? Number(process.env.PORT) : undefined;

export default defineConfig({
  // Relative base so the built site works from a subdirectory during review and
  // from the domain root once it replaces the current site.
  base: './',
  server: { port },
  preview: { port },
  build: {
    outDir: 'dist',
    assetsInlineLimit: 2048,
    // The yacht scene's chunk (three.js plus the model) is ~600 kB raw,
    // ~155 kB gzipped. It loads after the page, so it does not hold up first
    // paint.
    chunkSizeWarningLimit: 650,
  },
});
