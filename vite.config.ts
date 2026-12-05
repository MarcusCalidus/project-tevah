import { defineConfig } from 'vite';

export default defineConfig({
  base: './',
  // `assets/` is the one home of models, textures and fonts (docs/development.md, "Assets"). Vite copies it as it is
  // to the root of the build output (`assets/models/a.glb` becomes `dist/models/a.glb`), and serves it the same way in
  // `npm run dev`. Code names a file with a relative address, for example './models/a.glb'. `npm run assets` holds
  // every file that arrives in the build against `assets/manifest.json`.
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
