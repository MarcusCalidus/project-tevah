import { defineConfig } from 'vite';
import { musicBuild } from './tools/music/vite-music.ts';

// The album's recordings: in no build unless there is a music index in `assets/`, or the local playtest asks for its
// own (`TEVAH_MUSIC=local`, from `TEVAH_MUSIC_DIR` or `local/music`, by `npm run music:playtest`); see tools/music/vite-music.ts.
const music = musicBuild(import.meta.dirname, process.env['TEVAH_MUSIC'], process.env['TEVAH_MUSIC_DIR']);

export default defineConfig({
  base: './',
  // `assets/` is the one home of models, textures and fonts (docs/development.md, "Assets"). Vite copies it as it is
  // to the root of the build output (`assets/models/a.glb` becomes `dist/models/a.glb`), and serves it the same way in
  // `npm run dev`. Code names a file with a relative address, for example './models/a.glb'. `npm run assets` holds
  // every file that arrives in the build against `assets/manifest.json`.
  publicDir: 'assets',
  define: { __TEVAH_MUSIC__: JSON.stringify(music.present) },
  plugins: [music.plugin],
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
