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
 * What is looked at in a file. TypeScript is its code without its comments. A file of any other kind (a page, a
 * style sheet, data, a script that is no TypeScript) is taken whole, comments and all: nothing in it can be
 * hidden, and what a comment there names counts too.
 */
const seen = (path: string, text: string): string => (path.endsWith('.ts') ? uncommented(path, text) : text);
const code = (file: string): string => seen(rel(file), read(file));
/** The strings of TypeScript, each as it is written: plain ones, and templates in their parts. */
function strings(path: string, source: string): string[] {
  const file = ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);
  const found: string[] = [];
  const PARTS = [ts.SyntaxKind.TemplateHead, ts.SyntaxKind.TemplateMiddle, ts.SyntaxKind.TemplateTail];
  const walk = (node: ts.Node): void => {
    if (ts.isStringLiteralLike(node) || PARTS.includes(node.kind)) found.push(node.getText(file));
    ts.forEachChild(node, walk);
  };
  walk(file);
  return found;
}

/** An audio element by its constructor or its type. A video is one too: it plays sound. */
const ELEMENT = /\bnew\s+(?:[\w$]+\s*\.\s*)*Audio\b|\bAudio\s*\(|HTML(?:Audio|Video|Media)Element|createMediaElementSource|MediaElementAudioSourceNode/;
/**
 * An audio element by its tag, in whatever case the tag is written. As markup, wherever text may be set as
 * markup; and as the bare name in a string, which is how a creating call is given it, and a helper round such a
 * call, and a search for one that is there (`createElement('audio')`, `el('AUDIO')`, `querySelector('video')`).
 */
const TAG_MARKUP = /<(?:audio|video)\b/i;
const TAG_BARE = /^['"`]\s*(?:audio|video)\s*['"`]$/i;
const TAG_QUOTED = /['"`]\s*(?:audio|video)\s*['"`]/i;
/** Whether a file makes an audio element, by the code or the markup it has. */
function element(path: string, source: string): boolean {
  // Data and a style sheet make no element by a name, and a word in them is a word: only markup counts there.
  if (/\.(?:json|css)$/.test(path)) return TAG_MARKUP.test(source);
  if (ELEMENT.test(source)) return true;
  // In TypeScript a tag stands in a string: `Promise<Audio>` and `index < audio.length` are none.
  if (path.endsWith('.ts')) return strings(path, source).some((text) => TAG_MARKUP.test(text) || TAG_BARE.test(text));
  return TAG_MARKUP.test(source) || TAG_QUOTED.test(source);
}
/**
 * Markup written as text. Nowhere in src/audio: its one page makes its elements one by one, so that no element
 * comes in as a piece of text that is put together where no test can read it.
 */
const WRITTEN = /innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser|createContextualFragment|HTMLUnsafe|srcdoc/;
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
 * a sound file), and an address given to an element, which loads it (`src`, `srcset`, `srcObject`). Nowhere,
 * the decoder included: nothing in src/audio knows where a recording lies.
 */
const REQUEST =
  /\bfetch\b|XMLHttpRequest|WebSocket|WebTransport|EventSource|sendBeacon|\bimport\s*\(|importScripts|\b(?:Shared)?Worker\s*\(|addModule|import\.meta\.(?:glob|url)|\.src(?:Object|set)?\s*=(?!=)|setAttribute(?:NS)?\([^)]*['"`]src(?:set)?['"`]|['"`][^'"`\n]*\?(?:url|inline|raw|worker|sharedworker)\b|['"`][^'"`\n]*\.(?:ogg|oga|opus|wav|flac|mp3|m4a|aac|weba|webm|aiff?)(?:\?[^'"`\n]*)?['"`]/;

/** What a file of src/audio does that it must not, by the code it has. Nothing, if it keeps the rules. */
function breaches(path: string, source: string): string[] {
  const found: string[] = [];
  if (element(path, source)) found.push('an audio element');
  if (WRITTEN.test(source)) found.push('markup written as text');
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

  it('has no audio element, writes no markup as text, takes in no sound and makes no request, and unpacks a recording in one file by one call', () => {
    for (const file of audio) expect(breaches(rel(file), code(file)), rel(file)).toEqual([]);
    // The decoder is there, and it is the audition page's decoder too: the page has none of its own.
    expect(audio.map(rel)).toContain(DECODER);
  });

  it('is the only place in the game where a recording is unpacked, whatever kind of file the rest is written in: the controller, which holds the bytes, hands them in', () => {
    const others = filesOf(join(root, 'src')).filter((file) => !rel(file).startsWith('src/audio/'));
    expect(others.length).toBeGreaterThan(50);
    // No kind of file is left out: data and style sheets are read here too, and so would a script be that is no TypeScript.
    expect(others.some((file) => !file.endsWith('.ts'))).toBe(true);
    for (const file of others) {
      const source = code(file);
      expect(source.match(UNPACKED), rel(file)).toBeNull();
      expect(source, rel(file)).not.toMatch(OTHER_DECODER);
    }
  });

  it('is a game without an audio or a video element, and without an audio session setting: nowhere in its source, and not on its page', () => {
    const everything = [...filesOf(join(root, 'src')), join(root, 'index.html')];
    expect(everything.length).toBeGreaterThan(150);
    expect(everything.map(rel)).toContain('index.html');
    for (const file of everything) {
      const source = code(file);
      expect(element(rel(file), source), rel(file)).toBe(false);
      // Silent Mode on iPhone and iPad is kept, by whatever part of the game.
      expect(source, rel(file)).not.toMatch(/audioSession/i);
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
    // The call is seen however it is reached by its name, in the decoder as a second one and elsewhere as one.
    for (const reached of ['const { decodeAudioData } = context;', 'const { decodeAudioData: unpack } = context;', "void context['decodeAudioData'](bytes);", 'const unpack = context.decodeAudioData.bind(context);']) {
      expect(breaches('src/audio/engine/ambience.ts', reached), reached).toEqual(['a recording unpacked outside the decoder']);
      expect(breaches(DECODER, `${call}\n${reached}`), reached).toEqual(['not the one call that unpacks']);
    }
    // Outside src/audio it is seen in whatever kind of file it stands: a script beside a declaration is read whole.
    const planted = 'export function unpack(c, b) { return c.decodeAudioData(b); }';
    for (const path of ['src/app/unpack.js', 'src/app/unpack.mjs', 'src/app/unpack.cjs', 'src/app/unpack.jsx', 'src/app/unpack.ts', 'src/app/data.json', 'src/ui/page.html']) {
      expect(seen(path, planted).match(UNPACKED), path).not.toBeNull();
    }
    // In a script that is no TypeScript a comment counts too; in TypeScript it does not.
    expect(seen('src/app/unpack.js', '// decodeAudioData').match(UNPACKED)).not.toBeNull();
    expect(seen('src/app/unpack.ts', '// decodeAudioData').match(UNPACKED)).toBeNull();
  });

  it('the test of forbidden ways sees them, and lets the game\'s own names through', () => {
    // An audio element: by its constructor, by its tag in a creating call or in a helper's, in whatever case, and as markup.
    for (const way of [
      "new Audio('a.mp3')",
      'new Audio()',
      'const player = new Audio;',
      'new window.Audio()',
      'new globalThis.Audio(address)',
      'const player = node as HTMLAudioElement;',
      'context.createMediaElementSource(node)',
      "document.createElement('audio')",
      'document.createElement( "audio" )',
      "document.createElement('VIDEO')",
      "document.createElementNS(XHTML, 'Audio')",
      "const a = el('audio'); a.setAttribute('src', u);",
      'const v = h(`video`, { controls: true });',
      "const tag = 'audio';",
      "document.querySelector(' audio ')",
      "host.insertAdjacentHTML('beforeend', '<audio controls>');",
      'host.innerHTML = \'<p>heard</p><AUDIO src="a">\';',
      'host.innerHTML = `text<video src="${address}">`;',
      'const markup = `${before}<audio>`;',
    ]) {
      expect(element('src/audio/audition/audition.ts', way), way).toBe(true);
      expect(breaches('src/audio/audition/audition.ts', way), way).toContain('an audio element');
    }
    // On a page and in a script that is no TypeScript the same holds; in data and style only markup is an element.
    expect(element('src/audio/audition/index.html', '<body><Audio src="a"></Audio></body>')).toBe(true);
    expect(element('index.html', '<video autoplay muted></video>')).toBe(true);
    expect(element('src/app/player.js', "document.createElement('audio')")).toBe(true);
    expect(element('src/lang/en/ui.json', '{ "options.sound": "Audio", "options.film": "Video", "options.note": "Audio (music and sounds)" }')).toBe(false);
    expect(element('src/lang/en/ui.json', '{ "options.sound": "<audio src=a>" }')).toBe(true);
    expect(element('src/ui/style.css', '.audio, .video { content: "audio"; }')).toBe(false);
    // Markup written as text has no place in src/audio, whatever it holds: a tag can be put together in it.
    for (const way of ["host.innerHTML = '<aud' + 'io>';", "host.insertAdjacentHTML('beforeend', markup);", 'new DOMParser().parseFromString(markup, type)', 'host.setHTMLUnsafe(markup)', 'frame.srcdoc = markup;']) {
      expect(breaches('src/audio/audition/audition.ts', way), way).toContain('markup written as text');
    }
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
      "a.setAttribute('src', u);",
      "a.setAttributeNS(null, 'srcset', list);",
      'image.src = address;',
      'player.srcObject = stream;',
      'picture.srcset = list;',
    ]) {
      expect(way).toMatch(REQUEST);
    }
    for (const fine of [
      'createAudio()',
      'const audio = createAudio();',
      'export interface Audio {',
      'function wire(audio: Audio): void {}',
      'const ready: Promise<Audio> = wire();',
      'if (index < audio.length && index<video.length) return;',
      "createElement('canvas')",
      "document.querySelector('.audio-row')",
      "const kind: 'music' | 'sound' = 'music';",
      "import { play } from './engine/player.ts';",
      "input.accept = 'audio/*';",
      'const heard = holds > 0 ? undefined : scene;',
      'ambience?.use(recordings);',
      'const source = context.createBufferSource();',
      'if (a.src === b.src) return;',
    ]) {
      expect(breaches('src/audio/audition/audition.ts', fine), fine).toEqual([]);
    }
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
