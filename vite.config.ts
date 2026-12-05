import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  // The models, textures and sky in assets/ (each listed in assets/manifest.json) are served and shipped as they are.
  publicDir: 'assets',
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsInlineLimit: 0,
    target: 'es2023',
  },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
  },
});
