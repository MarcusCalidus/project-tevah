import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import { filesOf } from '../../../tools/lib/repo-files.ts';

/** The rules of CONTRIBUTING section 4 for sound, held against the source of src/audio. */
const root = process.cwd();
const rel = (file: string): string => relative(root, file).split('\\').join('/');
const audio = filesOf(join(root, 'src', 'audio'));
const game = audio.filter((file) => !rel(file).startsWith('src/audio/audition/'));
const read = (file: string): string => readFileSync(file, 'utf8');
/** The code of a file without its comments, which may name what the code must not do. */
const code = (file: string): string => read(file).replace(/\/\*[\s\S]*?\*\//g, '').replace(/^\s*\/\/.*$/gm, '');

/** An audio element, however it is made. */
const ELEMENT = /\bAudio\(|HTML(?:Audio|Media)Element|createElement\(\s*['"`](?:audio|video)|createMediaElementSource|MediaElementAudioSourceNode|<audio/;
/** Sound that was recorded: a decoded file, a microphone. */
const RECORDED = /decodeAudioData|getUserMedia|mediaDevices|createMediaStreamSource|MediaRecorder/;
/** A request: `fetch` as a word, however it is reached, and code or data loaded while the game runs. */
const REQUEST = /\bfetch\b|XMLHttpRequest|WebSocket|EventSource|sendBeacon|\bimport\(|importScripts|new Worker\(/;

/** What the test uses of the game's sound (`Audio` in src/audio/index.ts). */
interface Sound {
  unlock(): Promise<void>;
  playMusic(id: string, options?: { readonly loop?: boolean }): void;
  playInterlude(id: string): void;
  endInterlude(): void;
  stopMusic(options?: { readonly fadeMs?: number }): void;
  setPart(id: string, part: 'harp' | 'drum', level: number): void;
  setVolume(volume: number): void;
  pause(): Promise<void>;
  resume(): Promise<void>;
}

describe('the sound follows its rules', () => {
  it('has source to check', () => {
    expect(game.length).toBeGreaterThan(8);
  });

  it('is synthesized: no audio element, no decoded file, no microphone, no request', () => {
    for (const file of audio) {
      expect(code(file), rel(file)).not.toMatch(ELEMENT);
      expect(code(file), rel(file)).not.toMatch(RECORDED);
      expect(code(file), rel(file)).not.toMatch(REQUEST);
    }
  });

  it('the test of forbidden ways sees them, and lets the game\'s own names through', () => {
    for (const way of ["new Audio('a.mp3')", "document.createElement('audio')", 'document.createElement( "audio" )', '<audio src="a.ogg">']) expect(way).toMatch(ELEMENT);
    for (const way of ["fetch('a.wav')", "globalThis['fetch']", 'await import(name)', 'new WebSocket(url)']) expect(way).toMatch(REQUEST);
    for (const fine of ['createAudio()', 'export interface Audio {', "createElement('canvas')", "import { play } from './engine/player.ts';"]) {
      expect(fine).not.toMatch(ELEMENT);
      expect(fine).not.toMatch(REQUEST);
    }
  });

  it('does not work around Silent Mode on iPhone and iPad: no audio session setting', () => {
    for (const file of audio) expect(code(file), rel(file)).not.toMatch(/audioSession/i);
  });

  it('makes its audio context in one place of the game code', () => {
    const makers = game.filter((file) => /new AudioContext\(/.test(code(file))).map(rel);
    expect(makers).toEqual(['src/audio/index.ts']);
  });

  it('is silent until it is unlocked: nothing that is asked of it before makes an audio context', async () => {
    let made = 0;
    vi.stubGlobal(
      'AudioContext',
      class {
        constructor() {
          made++;
          throw new Error('made');
        }
      },
    );
    try {
      // Loaded by its path: the module's types need the browser's library, which the tests are checked without.
      const module = (await import(pathToFileURL(join(root, 'src', 'audio', 'index.ts')).href)) as { createAudio(): Sound };
      const audio = module.createAudio();
      audio.playMusic('music.title_theme', { loop: true });
      audio.setVolume(0.5);
      audio.stopMusic();
      audio.playMusic('music.seasons');
      audio.setPart('music.seasons', 'drum', 0);
      audio.playInterlude('music.warning');
      audio.endInterlude();
      audio.stopMusic({ fadeMs: 1500 });
      audio.playMusic('music.seasons', { loop: true });
      await audio.pause();
      await audio.resume();
      expect(made).toBe(0);
      // The unlock is what makes it: here the stand-in refuses, and that is how the test sees it happen.
      await expect(audio.unlock()).rejects.toThrow('made');
      expect(made).toBe(1);
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it('draws nothing at random outside the seeded generator, so a sound is the same on every device', () => {
    for (const file of audio) expect(code(file), rel(file)).not.toMatch(/Math\.random/);
  });
});

describe('the audition page is for development only', () => {
  it('exists beside the code it plays', () => {
    expect(audio.map(rel)).toContain('src/audio/audition/index.html');
    expect(audio.map(rel)).toContain('src/audio/audition/audition.ts');
  });

  it('is not reachable from the game: nothing outside its folder names it', () => {
    const others = [...filesOf(join(root, 'src')).filter((file) => !rel(file).startsWith('src/audio/audition/')), join(root, 'index.html'), join(root, 'vite.config.ts')];
    for (const file of others) {
      if (!/\.(?:ts|html|css|json)$/.test(file)) continue;
      // The one mention allowed is the comment in src/audio/index.ts that says where the page is.
      expect(code(file), rel(file)).not.toMatch(/audition/i);
    }
  });

  it('is not an entry of the build: the build has the one page at the root', () => {
    const config = read(join(root, 'vite.config.ts'));
    expect(config).not.toMatch(/rollupOptions|input\s*:/);
  });
});
