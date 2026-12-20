/**
 * The album's recordings in a build (steps 33 and 34), for the Vite configuration. A build has music when there is a
 * music index at `assets/audio/music/index.json`, where the recordings lie since step 34 (Vite copies `assets/` to the
 * build as it does every asset): so every build of this repository has them, the published one, CI's and the gate's
 * among them. The local playtest (`TEVAH_MUSIC=local`, set only by `npm run music:playtest` and by hand for `npm run
 * dev`) takes the files imported into `local/music/` (or `TEVAH_MUSIC_DIR`) instead: they are served at the same address
 * in `npm run dev` and copied into that one build. A build without an index has no music and
 * makes no request for it. The game is told which by a constant (`__TEVAH_MUSIC__`, read in `src/app/sound/music-build.ts`).
 */
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import type { Plugin } from 'vite';

/** Where the recordings lie in the build, below its root; the game asks for `./audio/music/index.json`. */
export const MUSIC_ADDRESS = 'audio/music';
/** Where the local playtest's recordings are imported to (git-ignored). */
export const LOCAL_MUSIC = 'local/music';
/** The names of the files that are served and copied: the index, and the recordings it names. */
const SERVED = /^(?:index\.json|[a-z0-9_]+(?:\.loop)?\.aac)$/;

export interface MusicBuild {
  /** Whether the build has music: the value of `__TEVAH_MUSIC__`. */
  readonly present: boolean;
  /** Serves and copies the local recordings, where the playtest asks for them. */
  readonly plugin: Plugin;
}

/**
 * What `TEVAH_MUSIC` asks for, with the repository at `root`. `folder` (`TEVAH_MUSIC_DIR`) is where the local recordings
 * lie, relative to `root`: `local/music` without it. Throws if the local playtest is asked for without an import.
 */
export function musicBuild(root: string, asked: string | undefined, folder?: string): MusicBuild {
  const local = asked === 'local';
  if (asked !== undefined && asked !== '' && !local) throw new Error(`TEVAH_MUSIC=${asked}: only "local" is known (the local playtest)`);
  const dir = folder !== undefined && folder !== '' ? folder : LOCAL_MUSIC;
  const from = resolve(root, dir);
  if (local && !existsSync(join(from, 'index.json'))) throw new Error(`TEVAH_MUSIC=local, and there is no ${dir}/index.json: run npm run music:import first`);
  const present = local || existsSync(resolve(root, 'assets', MUSIC_ADDRESS, 'index.json'));
  let outDir = 'dist';
  const plugin: Plugin = {
    name: 'tevah-local-music',
    configResolved(config) {
      outDir = resolve(config.root, config.build.outDir);
    },
    configureServer(server) {
      if (!local) return;
      server.middlewares.use((request, response, next) => {
        const path = (request.url ?? '').split('?')[0] ?? '';
        const at = path.lastIndexOf(`/${MUSIC_ADDRESS}/`);
        const name = at >= 0 ? path.slice(at + MUSIC_ADDRESS.length + 2) : '';
        if (!SERVED.test(name) || !existsSync(join(from, name))) {
          next();
          return;
        }
        // As Vite's preview server and GitHub Pages send it: by the extension, `.aac` as audio/aac.
        response.setHeader('Content-Type', name.endsWith('.json') ? 'application/json' : 'audio/aac');
        response.end(readFileSync(join(from, name)));
      });
    },
    writeBundle() {
      if (!local) return;
      const to = join(outDir, MUSIC_ADDRESS);
      mkdirSync(to, { recursive: true });
      for (const name of readdirSync(from)) if (SERVED.test(name)) copyFileSync(join(from, name), join(to, name));
    },
  };
  return { present, plugin };
}
