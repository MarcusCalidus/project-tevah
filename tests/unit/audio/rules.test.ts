import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { filesOf } from '../../../tools/lib/repo-files.ts';

/** The rules of CONTRIBUTING section 4 for sound, held against the source of src/audio. */
const root = process.cwd();
const rel = (file: string): string => relative(root, file).split('\\').join('/');
const audio = filesOf(join(root, 'src', 'audio'));
const game = audio.filter((file) => !rel(file).startsWith('src/audio/audition/'));
const read = (file: string): string => readFileSync(file, 'utf8');
/** Comments taken out of text that holds nothing but comments and space. */
const bare = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, ' ').replace(/\/\/.*$/gm, '');
/**
 * TypeScript without its comments, which may name what the code must not do. The file is read as TypeScript
 * reads it: every word, string and pattern of the code is kept as it stands, and only what lies between them
 * is cleared. So a string that holds the beginning of a comment (`'audio/*'`) hides nothing that follows it.
 */
function uncommented(path: string, source: string): string {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  let out = '';
  let at = 0;
  const walk = (node: ts.Node): void => {
    // The notes above a declaration are comments, however much TypeScript reads in them.
    if (node.kind >= ts.SyntaxKind.FirstJSDocNode && node.kind <= ts.SyntaxKind.LastJSDocNode) return;
    const parts = node.getChildren(file);
    if (parts.length > 0) {
      parts.forEach(walk);
      return;
    }
    const start = node.getStart(file);
    const end = node.getEnd();
    if (end <= start || start < at) return;
    out += bare(source.slice(at, start)) + source.slice(start, end);
    at = end;
  };
  walk(file);
  return out + bare(source.slice(at));
}
/**
 * The code of a file without its comments. A file that is no TypeScript (a page, a style sheet, data) is taken
 * whole, comments and all: nothing in it can be hidden, and what a comment there names counts too.
 */
const code = (file: string): string => (file.endsWith('.ts') ? uncommented(rel(file), read(file)) : read(file));

/** An audio element, however it is made. */
const ELEMENT = /\bAudio\(|HTML(?:Audio|Media)Element|createElement\(\s*['"`](?:audio|video)|createMediaElementSource|MediaElementAudioSourceNode|<audio/;
/** Sound taken in while the game runs: a microphone, a stream, a recorder. Nowhere. */
const TAKEN = /getUserMedia|mediaDevices|createMediaStreamSource|MediaRecorder/;
/**
 * A recording that is unpacked. The recordings of CONTRIBUTING section 4 (instruments, ambience) are unpacked
 * in one file, by one call, from bytes that are handed to it; anywhere else in the game's source it is a breach.
 */
const UNPACKED = /decodeAudioData/g;
const DECODER = 'src/audio/engine/decode.ts';
/** Another way to unpack a recording than the one call: the browser's own decoder of packed sound. Nowhere. */
const OTHER_DECODER = /\bAudioDecoder\b|\bEncodedAudioChunk\b/;
/**
 * A request: `fetch` as a word, however it is reached, and code or data loaded while the game runs or packed
 * in with the code (a worker, a module by its address, a file imported as an address or as text, the name of
 * a sound file). Nowhere, the decoder included: nothing in src/audio knows where a recording lies.
 */
const REQUEST =
  /\bfetch\b|XMLHttpRequest|WebSocket|WebTransport|EventSource|sendBeacon|\bimport\s*\(|importScripts|\b(?:Shared)?Worker\s*\(|addModule|import\.meta\.(?:glob|url)|['"`][^'"`\n]*\?(?:url|inline|raw|worker|sharedworker)\b|['"`][^'"`\n]*\.(?:ogg|oga|opus|wav|flac|mp3|m4a|aac|weba|webm|aiff?)(?:\?[^'"`\n]*)?['"`]/;

/** What a file of src/audio does that it must not, by the code it has. Nothing, if it keeps the rules. */
function breaches(path: string, source: string): string[] {
  const found: string[] = [];
  if (ELEMENT.test(source)) found.push('an audio element');
  if (TAKEN.test(source)) found.push('sound taken in');
  if (REQUEST.test(source)) found.push('a request');
  if (OTHER_DECODER.test(source)) found.push('another decoder');
  const unpacked = source.match(UNPACKED)?.length ?? 0;
  if (path === DECODER ? unpacked !== 1 : unpacked > 0) found.push(path === DECODER ? 'not the one call that unpacks' : 'a recording unpacked outside the decoder');
  return found;
}

/** What the test uses of the game's sound (`Audio` in src/audio/index.ts). */
interface Sound {
  unlock(): Promise<void>;
  playMusic(id: string, options?: { readonly loop?: boolean }): void;
  playRotation(ids: readonly string[], options?: { readonly pauseMs?: number }): void;
  playInterlude(id: string): void;
  endInterlude(): void;
  stopMusic(options?: { readonly fadeMs?: number }): void;
  setPart(id: string, part: 'harp' | 'drum', level: number): void;
  useAmbience(recordings: { readonly layers: readonly string[]; read(layer: string): Promise<ArrayBuffer> } | undefined): void;
  setScene(scene: { readonly land: Readonly<Record<string, number>>; readonly nearness: number } | undefined): void;
  strike(kind: 'fell' | 'hew' | 'join' | 'smith'): void;
  setVolume(volume: number): void;
  pause(): Promise<void>;
  resume(): Promise<void>;
}

describe('the sound follows its rules', () => {
  it('has source to check, all of it TypeScript but the audition page: nothing comes in as a file of another kind', () => {
    expect(game.length).toBeGreaterThan(8);
    expect(audio.map(rel).filter((path) => !path.endsWith('.ts'))).toEqual(['src/audio/audition/index.html']);
  });

  it('has no audio element, takes in no sound and makes no request, and unpacks a recording in one file by one call', () => {
    for (const file of audio) expect(breaches(rel(file), code(file)), rel(file)).toEqual([]);
    // The decoder is there, and it is the audition page's decoder too: the page has none of its own.
    expect(audio.map(rel)).toContain(DECODER);
  });

  it('is the only place in the game where a recording is unpacked: the controller, which holds the bytes, hands them in', () => {
    const others = filesOf(join(root, 'src')).filter((file) => file.endsWith('.ts') && !rel(file).startsWith('src/audio/'));
    expect(others.length).toBeGreaterThan(50);
    for (const file of others) {
      const source = code(file);
      expect(source.match(UNPACKED), rel(file)).toBeNull();
      expect(source, rel(file)).not.toMatch(OTHER_DECODER);
    }
  });

  it('looks at the code as it is: a string or a pattern that holds the beginning of a comment hides nothing after it', () => {
    const call = 'void context.decodeAudioData(bytes);';
    const request = "void fetch('./water.ogg');";
    const hidden = [
      // The line of the audition page that the test once could not see past.
      `input.accept = 'audio/*';\n${call}\n${request}\n/** A comment that would have closed it. */\nexport const after = 1;`,
      `const pattern = /\\/\\*/;\n${call}\n${request}\n/* closed here */`,
      `const text = \`a line\n// that begins like a comment: \${1 + 1}\`;\n${call}\n${request}`,
      `const address = "http://nowhere"; ${call} ${request}`,
      `const quote = 'it\\'s /* not a comment'; ${call} ${request} /* a real one */`,
    ];
    for (const source of hidden) {
      const seen = uncommented('src/audio/audition/audition.ts', source);
      expect(seen, source).toContain(call);
      expect(seen, source).toContain(request);
      expect(breaches('src/audio/audition/audition.ts', seen), source).toEqual(['a request', 'a recording unpacked outside the decoder']);
    }
    // And a comment is taken out, whichever kind it is, with what it names; the code beside it stays as it is.
    const noted = [
      `/** Never call decodeAudioData or fetch here. */\nexport function plain(): number {\n  // no fetch, no decodeAudioData\n  return 1; /* fetch */ // decodeAudioData\n}\n// fetch at the end`,
      `export const a = 1; /* decodeAudioData\n fetch */ export const b = 'kept // as it is';`,
    ];
    for (const source of noted) {
      const seen = uncommented('src/audio/engine/ambience.ts', source);
      expect(seen).not.toMatch(/fetch|decodeAudioData/);
      expect(breaches('src/audio/engine/ambience.ts', seen)).toEqual([]);
    }
    expect(uncommented('a.ts', noted[1] as string)).toContain("export const b = 'kept // as it is';");
    expect(uncommented('a.ts', 'await import(name);')).toBe('await import(name);');
    // The audition page as it stands: its file input is seen, and so is everything after it.
    const page = code(join(root, 'src', 'audio', 'audition', 'audition.ts'));
    expect(page).toContain("input.accept = 'audio/*';");
    expect(page).toContain("pick.addEventListener('drop'");
    expect(page).toContain('tevahAudition');
  });

  it('the test of unpacking fails for the call anywhere but in the decoder, for a second call there, and for a request anywhere', () => {
    const call = 'return await context.decodeAudioData(bytes);';
    expect(breaches(DECODER, call)).toEqual([]);
    // The same call in any other file of src/audio, the audition page included.
    for (const elsewhere of ['src/audio/engine/ambience.ts', 'src/audio/engine/sampler.ts', 'src/audio/index.ts', 'src/audio/audition/audition.ts', 'src/audio/engine/decode2.ts']) {
      expect(breaches(elsewhere, call), elsewhere).toEqual(['a recording unpacked outside the decoder']);
    }
    // The decoder has the one call and no other: not a second one, and not none (then the name is free for something else).
    expect(breaches(DECODER, `${call}\n${call}`)).toEqual(['not the one call that unpacks']);
    expect(breaches(DECODER, 'export const nothing = 1;')).toEqual(['not the one call that unpacks']);
    // A request is a breach everywhere, in the decoder as anywhere: it is handed its bytes.
    for (const path of [DECODER, 'src/audio/engine/ambience.ts', 'src/audio/audition/audition.ts']) {
      expect(breaches(path, `const bytes = await (await fetch(url)).arrayBuffer();\n${path === DECODER ? call : ''}`), path).toEqual(['a request']);
    }
    // A microphone or an audio element is none of the recordings that are allowed, in the decoder either.
    expect(breaches(DECODER, `${call}\nnavigator.mediaDevices.getUserMedia({ audio: true });`)).toEqual(['sound taken in']);
    expect(breaches(DECODER, `${call}\nnew Audio(address);`)).toEqual(['an audio element']);
    // And the name of a sound file is where a recording lies: the decoder knows no path.
    expect(breaches(DECODER, `${call}\nconst brook = './audio/ambience/water/brook.ogg';`)).toEqual(['a request']);
    // The browser's other decoder is a second way to unpack, in the decoder as anywhere.
    for (const path of [DECODER, 'src/audio/engine/ambience.ts']) {
      expect(breaches(path, `${path === DECODER ? call : ''}\nconst unpacker = new AudioDecoder({ output, error });`), path).toEqual(['another decoder']);
    }
  });

  it('the test of forbidden ways sees them, and lets the game\'s own names through', () => {
    for (const way of ["new Audio('a.mp3')", "document.createElement('audio')", 'document.createElement( "audio" )', '<audio src="a.ogg">']) expect(way).toMatch(ELEMENT);
    for (const way of [
      "fetch('a.wav')",
      "globalThis['fetch']",
      'await import(name)',
      'await import (name)',
      'new WebSocket(url)',
      'new Worker(url)',
      'new SharedWorker(url)',
      'context.audioWorklet.addModule(url)',
      "import.meta.glob('./*.ogg')",
      "import brook from './brook.ogg?url';",
      'import brook from "./brook.ogg?inline";',
      "import Unpacker from './unpack.ts?worker&inline';",
      "import brook from './brook.ogg';",
      "new URL('./brook.opus', import.meta.url)",
      "const address = `./audio/ambience/water/brook.m4a`;",
    ]) {
      expect(way).toMatch(REQUEST);
    }
    for (const fine of ['createAudio()', 'export interface Audio {', "createElement('canvas')", "import { play } from './engine/player.ts';", "input.accept = 'audio/*';", 'const heard = holds > 0 ? undefined : scene;', "ambience?.use(recordings);"]) {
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
      audio.playRotation(['music.market', 'music.danger'], { pauseMs: 20_000 });
      let read = 0;
      audio.useAmbience({
        layers: ['leaves', 'water'],
        read: () => {
          read++;
          return Promise.resolve(new ArrayBuffer(8));
        },
      });
      audio.setScene({ land: { forest: 0.5, water: 0.5 }, nearness: 1 });
      audio.strike('fell');
      audio.setScene(undefined);
      await audio.pause();
      await audio.resume();
      expect(made).toBe(0);
      // No recording is read for a sound that cannot be heard yet.
      expect(read).toBe(0);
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
