import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { LOCAL_MUSIC, MUSIC_ADDRESS, musicBuild } from '../../tools/music/vite-music.ts';

const roots: string[] = [];
const repo = (files: Record<string, string> = {}): string => {
  const root = mkdtempSync(join(tmpdir(), 'tevah-music-build-'));
  roots.push(root);
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(join(root, path, '..'), { recursive: true });
    writeFileSync(join(root, path), text);
  }
  return root;
};
afterEach(() => {
  for (const root of roots.splice(0)) rmSync(root, { recursive: true, force: true });
});

/** Runs the plugin's step after the build, as Vite does, for a build into `outDir` of `root`. */
const writeBundle = (build: ReturnType<typeof musicBuild>, root: string, outDir: string): void => {
  const plugin = build.plugin as unknown as { configResolved(config: unknown): void; writeBundle(): void };
  plugin.configResolved({ root, build: { outDir } });
  plugin.writeBundle();
};

describe('the music of a build', () => {
  it('is none without a music index in assets/: such a build asks for nothing', () => {
    const root = repo({ [`${LOCAL_MUSIC}/index.json`]: '{}', [`${LOCAL_MUSIC}/seasons.aac`]: 'x' });
    for (const asked of [undefined, '']) {
      const build = musicBuild(root, asked);
      expect(build.present).toBe(false);
      writeBundle(build, root, 'dist');
      // The local recordings are not copied into a build that did not ask for them.
      expect(existsSync(join(root, 'dist'))).toBe(false);
    }
  });

  it('is there once a music index lies in assets/, where Vite copies it as every asset', () => {
    expect(musicBuild(repo({ [`assets/${MUSIC_ADDRESS}/index.json`]: '{}' }), undefined).present).toBe(true);
  });

  it('is there in this repository since step 34: the published build, CI\'s and the gate\'s have the recordings', () => {
    expect(musicBuild(process.cwd(), undefined).present).toBe(true);
    expect(existsSync(join(process.cwd(), 'assets', MUSIC_ADDRESS, 'index.json'))).toBe(true);
  });

  it('is the local recordings in the playtest\'s build only, the index and the recordings it may name and nothing else', () => {
    const root = repo({ [`${LOCAL_MUSIC}/index.json`]: '{"format":2}', [`${LOCAL_MUSIC}/seasons.aac`]: 'a', [`${LOCAL_MUSIC}/seasons.loop.aac`]: 'b', [`${LOCAL_MUSIC}/notes.txt`]: 'c', [`${LOCAL_MUSIC}/Other.aac`]: 'd', [`${LOCAL_MUSIC}/old.m4a`]: 'e' });
    const build = musicBuild(root, 'local');
    expect(build.present).toBe(true);
    writeBundle(build, root, 'local/playtest');
    const copied = join(root, 'local/playtest', MUSIC_ADDRESS);
    expect(readdirSync(copied).sort()).toEqual(['index.json', 'seasons.aac', 'seasons.loop.aac']);
    expect(readFileSync(join(copied, 'seasons.aac'), 'utf8')).toBe('a');
  });

  it('serves the recordings on the development server as audio/aac, the index as JSON, and passes everything else on', () => {
    const root = repo({ [`${LOCAL_MUSIC}/index.json`]: '{"format":2}', [`${LOCAL_MUSIC}/seasons.aac`]: 'a', [`${LOCAL_MUSIC}/notes.txt`]: 'c' });
    const plugin = musicBuild(root, 'local').plugin as unknown as { configureServer(server: unknown): void };
    let handle: ((request: { url?: string }, response: unknown, next: () => void) => void) | undefined;
    plugin.configureServer({ middlewares: { use: (one: typeof handle) => (handle = one) } });
    const ask = (url: string) => {
      const answer = { type: '', body: '', passed: false };
      handle?.({ url }, { setHeader: (_name: string, value: string) => (answer.type = value), end: (bytes: Buffer) => (answer.body = bytes.toString()) }, () => (answer.passed = true));
      return answer;
    };
    expect(ask(`/${MUSIC_ADDRESS}/seasons.aac`)).toEqual({ type: 'audio/aac', body: 'a', passed: false });
    expect(ask(`/${MUSIC_ADDRESS}/index.json?t=1`)).toEqual({ type: 'application/json', body: '{"format":2}', passed: false });
    expect(ask(`/${MUSIC_ADDRESS}/notes.txt`).passed).toBe(true);
    expect(ask(`/${MUSIC_ADDRESS}/window.aac`).passed).toBe(true);
  });

  it('takes the local recordings from another folder where one is named, as a second playtest does', () => {
    const root = repo({ 'local/round2/music/index.json': '{"format":2}', 'local/round2/music/window.aac': 'w' });
    const build = musicBuild(root, 'local', 'local/round2/music');
    expect(build.present).toBe(true);
    writeBundle(build, root, 'local/round2/playtest');
    expect(readdirSync(join(root, 'local/round2/playtest', MUSIC_ADDRESS)).sort()).toEqual(['index.json', 'window.aac']);
    expect(() => musicBuild(root, 'local', 'local/elsewhere')).toThrow(/local\/elsewhere\/index\.json/);
  });

  it('refuses the playtest without an import, and any other value', () => {
    expect(() => musicBuild(repo(), 'local')).toThrow(/run npm run music:import first/);
    expect(() => musicBuild(repo(), 'yes')).toThrow(/only "local" is known/);
  });
});
