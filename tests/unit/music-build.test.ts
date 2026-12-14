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
  it('is none without a music index in assets/: the published build, CI\'s and the gate\'s ask for nothing', () => {
    const root = repo({ [`${LOCAL_MUSIC}/index.json`]: '{}', [`${LOCAL_MUSIC}/seasons.m4a`]: 'x' });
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

  it('is the local recordings in the playtest\'s build only, the index and the recordings it may name and nothing else', () => {
    const root = repo({ [`${LOCAL_MUSIC}/index.json`]: '{"format":1}', [`${LOCAL_MUSIC}/seasons.m4a`]: 'a', [`${LOCAL_MUSIC}/seasons.loop.m4a`]: 'b', [`${LOCAL_MUSIC}/notes.txt`]: 'c', [`${LOCAL_MUSIC}/Other.m4a`]: 'd' });
    const build = musicBuild(root, 'local');
    expect(build.present).toBe(true);
    writeBundle(build, root, 'tools/out/playtest');
    const copied = join(root, 'tools/out/playtest', MUSIC_ADDRESS);
    expect(readdirSync(copied).sort()).toEqual(['index.json', 'seasons.loop.m4a', 'seasons.m4a']);
    expect(readFileSync(join(copied, 'seasons.m4a'), 'utf8')).toBe('a');
  });

  it('refuses the playtest without an import, and any other value', () => {
    expect(() => musicBuild(repo(), 'local')).toThrow(/run npm run music:import first/);
    expect(() => musicBuild(repo(), 'yes')).toThrow(/only "local" is known/);
  });
});
