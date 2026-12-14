/**
 * The local playtest of the album's recordings (step 33): builds the game with the recordings that
 * `npm run music:import` wrote into `local/music/`, into a folder of its own that git ignores (`local/playtest/`),
 * and serves it on a port of its own until it is stopped (Ctrl-C). Only this build has the recordings: `npm run build`,
 * CI and the gate build without them, as before.
 *
 *   npm run music:playtest [-- --port 4188] [--music local/music] [--out local/playtest] [--build-only]
 *
 * `--music` is the folder the import wrote, `--out` the folder the build goes to (both inside `local/`, which git, the
 * lint and the asset check leave alone), `--port` the port it is served on.
 */
import { spawn, spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import { join, resolve } from 'node:path';
import { folderProblems, readIndex } from './music-index.ts';
import type { MusicIndex } from './music-index.ts';
import { LOCAL_MUSIC } from './vite-music.ts';

const args = process.argv.slice(2);
const option = (name: string): string | undefined => {
  const at = args.indexOf(`--${name}`);
  return at >= 0 ? args[at + 1] : undefined;
};
/** Not a port of the gate's servers (4200 and up), nor Vite's own (5173, 4173), nor another tool's. */
const PORT = Number(option('port') ?? 4188);
const BUILD_ONLY = args.includes('--build-only');
/** Where the import wrote the recordings. */
const MUSIC = option('music') ?? LOCAL_MUSIC;
/** Inside the git-ignored `local/`, which the lint and the asset check leave alone, as they leave `dist/`. */
const OUT = option('out') ?? 'local/playtest';
if (!resolve(OUT).startsWith(`${resolve('local')}/`) || !resolve(MUSIC).startsWith(`${resolve('local')}/`)) {
  console.error('--out and --music must lie inside local/, which git, the lint and the asset check leave alone.');
  process.exit(1);
}
const vite = join('node_modules', '.bin', 'vite');

function fail(message: string): never {
  console.error(message);
  process.exit(1);
}

const free = (port: number): Promise<boolean> =>
  new Promise((done) => {
    const server = createServer();
    server.once('error', () => done(false));
    server.listen(port, '127.0.0.1', () => server.close(() => done(true)));
  });

let index: MusicIndex;
try {
  index = readIndex(join(MUSIC, 'index.json'));
} catch (error) {
  fail(`No usable ${MUSIC}/index.json (${error instanceof Error ? error.message : String(error)}). Import the recordings first: npm run music:import -- --masters <folder> --album <album-manifest.json> --midi <folder>`);
}
const problems = folderProblems(resolve(MUSIC), index);
if (problems.length > 0) fail(`${MUSIC} differs from its index:\n  ${problems.join('\n  ')}\nImport again: npm run music:import -- ...`);
if (!Number.isInteger(PORT) || PORT < 1024) fail(`--port must be a port number, not ${option('port')}`);
if (!BUILD_ONLY && !(await free(PORT))) fail(`Port ${PORT} is in use. Stop what serves there, or choose another: npm run music:playtest -- --port <number>`);

const env = { ...process.env, TEVAH_MUSIC: 'local', TEVAH_MUSIC_DIR: MUSIC };
console.log(`Building the game with ${Object.keys(index.pieces).length} recordings into ${OUT}/ ...`);
const built = spawnSync(vite, ['build', '--outDir', OUT, '--emptyOutDir', '--logLevel', 'warn'], { env, stdio: 'inherit' });
if (built.status !== 0) fail('The build failed.');
if (BUILD_ONLY) process.exit(0);

const server = spawn(vite, ['preview', '--outDir', OUT, '--port', String(PORT), '--strictPort', '--host', '127.0.0.1'], { env, stdio: ['ignore', 'pipe', 'inherit'] });
const stop = (): void => {
  if (server.pid !== undefined && server.exitCode === null) process.kill(server.pid);
};
process.on('SIGINT', () => {
  stop();
  process.exit(0);
});
process.on('SIGTERM', () => {
  stop();
  process.exit(0);
});
server.on('exit', (code) => process.exit(code ?? 0));
let told = false;
server.stdout.on('data', () => {
  if (told) return;
  told = true;
  const base = `http://127.0.0.1:${PORT}/`;
  console.log(
    [
      '',
      'The local playtest is served (Ctrl-C stops it):',
      `  the game, turn by turn:   ${base}`,
      `  the game in real time:    ${base}?rt=1`,
      '',
      'The recordings arrive in the background after the title; until a piece has arrived and is unpacked, its synthesized score plays.',
      'Each recording beside its score: the audition page of the development server (choose index.json and the .m4a files of',
      `${MUSIC}/ there by hand; the page loads nothing by itself):`,
      '  npm run dev   then   http://localhost:5173/src/audio/audition/index.html',
      '',
    ].join('\n'),
  );
});
