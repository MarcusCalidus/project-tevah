import { defineConfig } from 'vite';
import { musicBuild } from './tools/music/vite-music.ts';

// The album's recordings: in every build that has a music index in `assets/` (this repository's, since step 34), and the local
// playtest's own (`TEVAH_MUSIC=local`, from `TEVAH_MUSIC_DIR` or `local/music`, by `npm run music:playtest`); see tools/music/vite-music.ts.
const music = musicBuild(import.meta.dirname, process.env['TEVAH_MUSIC'], process.env['TEVAH_MUSIC_DIR']);

export default defineConfig(({ command }) => ({
  base: './',
  // `assets/` is the one home of models, textures and fonts (docs/development.md, "Assets"). Vite copies it as it is
  // to the root of the build output (`assets/models/a.glb` becomes `dist/models/a.glb`), and serves it the same way in
  // `npm run dev`. Code names a file with a relative address, for example './models/a.glb'. `npm run assets` holds
  // every file that arrives in the build against `assets/manifest.json`.
  publicDir: 'assets',
  // `__TEVAH_DEV__`: true on the development server only (`npm run dev`), false in every build: the worker of decision 204's answers
  // says on the console there, once, that it failed and the answers moved to the main thread (src/app/rt/page.ts, step 22k).
  define: { __TEVAH_MUSIC__: JSON.stringify(music.present), __TEVAH_DEV__: JSON.stringify(command === 'serve') },
  plugins: [music.plugin],
  build: {
    outDir: 'dist',
    emptyOutDir: true,
    assetsInlineLimit: 0,
    target: 'es2023',
  },
  // Step 22k: the worker of decision 204's answers is a module worker (`new Worker(new URL('./stay-worker.ts', import.meta.url), { type:
  // 'module' })` in src/app/rt/page.ts), built as its own chunk under `assets/` and addressed relative to the script that makes it.
  worker: { format: 'es' },
  preview: {
    host: '127.0.0.1',
    port: 4173,
    strictPort: true,
  },
}));
