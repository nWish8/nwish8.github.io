import { defineConfig } from 'vite';

export default defineConfig({
  // Relative base so the built site works from a subdirectory during review and
  // from the domain root once it replaces the current site.
  base: './',
  build: {
    outDir: 'dist',
    assetsInlineLimit: 2048,
    rollupOptions: {
      output: {
        // Three.js is the bulk of the payload and changes far less often than
        // the site code; splitting it lets it cache independently.
        manualChunks: { three: ['three'], motion: ['gsap', 'gsap/ScrollTrigger', 'lenis'] },
      },
    },
  },
});
