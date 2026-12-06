import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { pathToFileURL } from 'node:url';
import ts from 'typescript';
import { describe, expect, it, vi } from 'vitest';
import { filesOf } from '../../../tools/lib/repo-files.ts';

/**
 * The rules of CONTRIBUTING section 4 for sound, held against the source of src/audio and, where a rule is the
 * whole game's (no audio element, one place that unpacks a recording), against all of src/ and the game's page.
 */
const root = process.cwd();
const rel = (file: string): string => relative(root, file).split('\\').join('/');
const audio = filesOf(join(root, 'src', 'audio'));
const game = audio.filter((file) => !rel(file).startsWith('src/audio/audition/'));
/** Everything the game is made of: its source, of whatever kind of file, and its page. */
const everything = [...filesOf(join(root, 'src')), join(root, 'index.html')];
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
const parsed = (path: string, source: string): ts.SourceFile => ts.createSourceFile(path, source, ts.ScriptTarget.Latest, true);

/** An audio element by its type, or by the node that plays one. A video is one too: it plays sound. */
const KIND = /HTML(?:Audio|Video|Media)Element|createMediaElementSource|MediaElementAudioSourceNode/;
/** Its constructor on a page, called or not, on whatever it is reached; and in a script that is no TypeScript, its name. */
const CONSTRUCTED = /\bnew\s+(?:[\w$]+\s*\.\s*)*Audio\b|\bAudio\s*\(/;
const NAMED = /\bAudio\b/;
/** Its tag, in whatever case: as markup, alone, and alone in quotes. */
const TAG_MARKUP = /<(?:audio|video)\b/i;
const TAG = /^\s*(?:audio|video)\s*$/i;
const TAG_QUOTED = /['"`]\s*(?:audio|video)\s*['"`]/i;

/**
 * The calls that make an element or find one by its tag, each with the places of the tag among what the call
 * is given; and every function that hands one of its own parameters on to such a call at such a place, which
 * makes it one of them: `el(tag, className)` round `document.createElement(tag)`, and a function round `el`.
 * They go by name: a function of that name anywhere is taken for one.
 */
type Makers = ReadonlyMap<string, ReadonlySet<number>>;
const BROWSER: readonly (readonly [string, number])[] = [
  ['createElement', 0],
  ['createElementNS', 1],
  ['querySelector', 0],
  ['querySelectorAll', 0],
  ['getElementsByTagName', 0],
];
/** The name a call goes by: `make(…)`, `page.make(…)`, `page['make'](…)`, `new Make(…)`. */
function called(call: ts.CallExpression | ts.NewExpression): string {
  const callee = call.expression;
  if (ts.isIdentifier(callee)) return callee.text;
  if (ts.isPropertyAccessExpression(callee)) return callee.name.text;
  if (ts.isElementAccessExpression(callee) && ts.isStringLiteralLike(callee.argumentExpression)) return callee.argumentExpression.text;
  return '';
}
/** The function a call stands in, if it has a name: its name and its parameters. */
function holder(call: ts.Node): { readonly name: string; readonly parameters: readonly ts.ParameterDeclaration[] } | undefined {
  for (let at: ts.Node | undefined = call.parent; at; at = at.parent) {
    if (!ts.isFunctionLike(at)) continue;
    let name: ts.Node | undefined = at.name;
    if (!name && (ts.isArrowFunction(at) || ts.isFunctionExpression(at))) {
      const kept = at.parent;
      if (ts.isVariableDeclaration(kept) || ts.isPropertyAssignment(kept) || ts.isPropertyDeclaration(kept)) name = kept.name;
    }
    return name && (ts.isIdentifier(name) || ts.isStringLiteralLike(name)) ? { name: name.text, parameters: [...at.parameters] } : undefined;
  }
  return undefined;
}
function makersOf(sources: readonly { readonly path: string; readonly text: string }[]): Makers {
  const places = new Map<string, Set<number>>(BROWSER.map(([name, place]) => [name, new Set([place])]));
  const files = sources.map(({ path, text }) => parsed(path, text));
  // Round and round until no function is added: a function round a function round the browser's call is one too.
  for (let grew = true; grew; ) {
    grew = false;
    const walk = (node: ts.Node): void => {
      if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
        for (const place of [...(places.get(called(node)) ?? [])]) {
          const given = node.arguments?.[place];
          if (!given || !ts.isIdentifier(given)) continue;
          const inside = holder(node);
          const index = inside ? inside.parameters.findIndex((parameter) => ts.isIdentifier(parameter.name) && parameter.name.text === given.text) : -1;
          if (!inside || index < 0 || places.get(inside.name)?.has(index)) continue;
          places.set(inside.name, (places.get(inside.name) ?? new Set<number>()).add(index));
          grew = true;
        }
      }
      ts.forEachChild(node, walk);
    };
    files.forEach(walk);
  }
  return places;
}
/** The makers of the game as it stands. */
const MAKERS = makersOf(
  everything
    .filter((file) => file.endsWith('.ts'))
    .map((file) => ({ path: rel(file), text: read(file) })),
);

/** Whether an identifier stands for a value: not for a type, and not where a type is declared, brought in or handed on. */
function valued(node: ts.Identifier): boolean {
  const parent = node.parent;
  if (ts.isPartOfTypeNode(node)) return false;
  if ((ts.isInterfaceDeclaration(parent) || ts.isTypeAliasDeclaration(parent)) && parent.name === node) return false;
  return !(ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent) || ts.isImportClause(parent));
}
/**
 * Whether TypeScript makes an audio element. It does by the constructor, however that is reached by its name
 * (`new Audio`, `globalThis.Audio`, `window['Audio']`, `{ Audio: Player } = window`): the game's own `Audio` is
 * a type and is never a value. It does by the tag handed to a maker at the tag's place, written out, in
 * whatever case and with whatever escapes, or kept under a name in the same file. And it does by markup in any
 * string. A string that is the tag and is handed to no maker is a word: the name of a tab, a setting, a class.
 */
function made(path: string, source: string, makers: Makers): boolean {
  const file = parsed(path, source);
  const tags = new Set<string>();
  const tagged = (node: ts.Node): boolean => (ts.isStringLiteralLike(node) && TAG.test(node.text)) || (ts.isIdentifier(node) && tags.has(node.text)) || ts.forEachChild(node, tagged) === true;
  const names = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer && tagged(node.initializer)) tags.add(node.name.text);
    ts.forEachChild(node, names);
  };
  names(file);
  const breach = (node: ts.Node): boolean => {
    if (ts.isIdentifier(node) && node.text === 'Audio' && valued(node)) return true;
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      if (TAG_MARKUP.test(node.text)) return true;
      if (node.text === 'Audio' && ts.isElementAccessExpression(node.parent) && node.parent.argumentExpression === node) return true;
    }
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      for (const place of makers.get(called(node)) ?? []) {
        const given = node.arguments?.[place];
        if (given && tagged(given)) return true;
      }
    }
    return ts.forEachChild(node, breach) === true;
  };
  return breach(file);
}
/** Whether a file makes an audio element, by the code or the markup it has. */
function element(path: string, source: string, makers: Makers = MAKERS): boolean {
  // Data and a style sheet make no element by a name, and a word in them is a word: only markup counts there.
  if (/\.(?:json|css)$/.test(path)) return TAG_MARKUP.test(source);
  if (KIND.test(source)) return true;
  if (path.endsWith('.ts')) return made(path, source, makers);
  return (/\.html?$/.test(path) ? CONSTRUCTED : NAMED).test(source) || TAG_MARKUP.test(source) || TAG_QUOTED.test(source);
}
/**
 * Markup written as text. Nowhere in src/audio: its one page makes its elements one by one, so that no element
 * comes in as a piece of text that is put together where no test can read it.
 */
const WRITTEN = /innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser|createContextualFragment|HTMLUnsafe|srcdoc/;
/**
 * The page. The sound of the game touches none: only the audition page, which is one, does. Without the
 * document no element is made. (The word `window` is left out on purpose: the ark has one, and a piece is named for it.)
 */
const PAGE = /\bdocument\b|\bHTML\w*Element\b|createElement/;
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
/**
 * An address given to an element, which loads it: a request too. As a property that is set, under its name in
 * brackets, as an attribute in whatever case, and as a key of what is laid on an element (`Object.assign`).
 */
const GIVEN = /\.src(?:object|set)?\s*=(?!=)|\[\s*['"`]src(?:set|object)?['"`]\s*\]|setAttribute(?:NS)?\([^)]*['"`]\s*src(?:set)?\s*['"`]/i;
const ADDRESS = /^src(?:set|object|doc)?$/i;
function addressed(path: string, source: string): boolean {
  if (!path.endsWith('.ts')) return false;
  const keyed = (node: ts.Node): boolean =>
    ((ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) && (ts.isIdentifier(node.name) || ts.isStringLiteralLike(node.name)) && ADDRESS.test(node.name.text)) ||
    ts.forEachChild(node, keyed) === true;
  return keyed(parsed(path, source));
}

/** What a file of src/audio does that it must not, by the code it has. Nothing, if it keeps the rules. */
function breaches(path: string, source: string): string[] {
  const found: string[] = [];
  if (element(path, source)) found.push('an audio element');
  if (WRITTEN.test(source)) found.push('markup written as text');
  if (!path.startsWith('src/audio/audition/') && PAGE.test(source)) found.push('the page touched outside the audition page');
  if (TAKEN.test(source)) found.push('sound taken in');
  if (REQUEST.test(source) || GIVEN.test(source) || addressed(path, source)) found.push('a request');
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

  it('has no audio element, writes no markup as text, touches no page but its own, takes in no sound and makes no request, and unpacks a recording in one file by one call', () => {
    for (const file of audio) expect(breaches(rel(file), code(file)), rel(file)).toEqual([]);
    // The decoder is there, and it is the audition page's decoder too: the page has none of its own.
    expect(audio.map(rel)).toContain(DECODER);
  });

  it('is the only place in the game where a recording is unpacked, whatever kind of file the rest is written in: the controller, which holds the bytes, hands them in', () => {
    const others = everything.filter((file) => !rel(file).startsWith('src/audio/'));
    expect(others.length).toBeGreaterThan(50);
    // No kind of file is left out: data and style sheets are read here too, and so would a script be that is
    // no TypeScript. The game's page is read with them: a script may stand on it.
    expect(others.some((file) => !/\.(?:ts|html)$/.test(file))).toBe(true);
    expect(others.map(rel)).toContain('index.html');
    for (const file of others) {
      const source = code(file);
      expect(source.match(UNPACKED), rel(file)).toBeNull();
      expect(source, rel(file)).not.toMatch(OTHER_DECODER);
    }
  });

  it('is a game without an audio or a video element, and without an audio session setting: nowhere in its source, and not on its page', () => {
    expect(everything.length).toBeGreaterThan(150);
    expect(everything.map(rel)).toContain('index.html');
    // The functions round the browser's creating call are known, by the names they have in the game today.
    expect(MAKERS.get('el')?.has(0)).toBe(true);
    expect(MAKERS.get('h')?.has(0)).toBe(true);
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
    expect(seen('index.html', '<script type="module">new AudioContext().decodeAudioData(bytes)</script>').match(UNPACKED)).not.toBeNull();
    // In a script that is no TypeScript a comment counts too; in TypeScript it does not.
    expect(seen('src/app/unpack.js', '// decodeAudioData').match(UNPACKED)).not.toBeNull();
    expect(seen('src/app/unpack.ts', '// decodeAudioData').match(UNPACKED)).toBeNull();
  });

  it('the test of forbidden ways sees an audio element however it is made, and takes no word for one', () => {
    // By its constructor, however that is reached by its name; by its type; by its tag at a maker, in whatever
    // case and with whatever escapes; and as markup in a string.
    for (const way of [
      "new Audio('a.mp3')",
      'new Audio()',
      'const player = new Audio;',
      'new window.Audio()',
      'new globalThis.Audio(address)',
      'const P = globalThis.Audio;\nexport const p = new P();',
      "const { Audio: P } = window;\nnew P('a');",
      'Reflect.construct(Audio, [address]);',
      "const P = window['Audio'];",
      'class Player extends Audio {}',
      'const player = node as HTMLAudioElement;',
      'context.createMediaElementSource(node)',
      "document.createElement('audio')",
      'document.createElement( "audio" )',
      "document.createElement('VIDEO')",
      "document.createElementNS(XHTML, 'Audio')",
      "document.createElement('\\u0061udio')",
      "document.createElement('\\x61udio')",
      "document['createElement']('audio')",
      "document.createElement(loud ? 'audio' : 'div')",
      "document.createElement('audio' as const)",
      "const a = el('audio'); a.setAttribute('src', u);",
      'const v = h(`video`, undefined, label);',
      "const tag = 'audio';\nconst a = el(tag);",
      "document.querySelector(' audio ')",
      "host.getElementsByTagName('video')",
      "host.insertAdjacentHTML('beforeend', '<audio controls>');",
      'host.innerHTML = \'<p>heard</p><AUDIO src="a">\';',
      'host.innerHTML = `text<video src="${address}">`;',
      'const markup = `${before}<audio>`;',
    ]) {
      expect(element('src/ui/player.ts', way), way).toBe(true);
      expect(breaches('src/audio/audition/audition.ts', way), way).toContain('an audio element');
    }
    // A word is no element: the name of a tab, of a setting, of a class; and the game's own `Audio` is a type.
    for (const fine of [
      "export type Tab = 'audio' | 'graphics';",
      "const TABS = ['audio', 'video'] as const;",
      "switch (tab) {\n  case 'audio':\n    break;\n}",
      "const row = el('div', 'audio');",
      "button.classList.add('audio');",
      "const settings = { 'audio': true, sound: 'audio' };",
      "selectTab('audio');",
      "const tag = 'audio';",
      "t('options.audio')",
      'if (settings.audio === false) return;',
      "document.querySelector('.audio-row')",
      "import { createAudio, type Audio } from '../audio/index.ts';",
      "import type { Audio } from '../audio/index.ts';",
      "export type { Audio } from './index.ts';",
      'export interface Audio {\n  unlock(): Promise<void>;\n}',
      'function wire(audio: Audio): Promise<Audio> {\n  return Promise.resolve(audio);\n}',
      'const audio = createAudio();',
      'const ready = wire(createAudio()) as Promise<Audio>;',
      'if (index < audio.length && index<video.length) return;',
      "createElement('canvas')",
      "input.accept = 'audio/*';",
    ]) {
      expect(element('src/ui/options.ts', fine), fine).toBe(false);
      expect(breaches('src/audio/audition/audition.ts', fine), fine).toEqual([]);
    }
    // On a page and in a script that is no TypeScript the same holds; in data and style only markup is an element.
    expect(element('src/audio/audition/index.html', '<body><Audio src="a"></Audio></body>')).toBe(true);
    expect(element('index.html', '<video autoplay muted></video>')).toBe(true);
    expect(element('index.html', '<script>const ring = new Audio;</script>')).toBe(true);
    expect(element('src/app/player.js', "document.createElement('audio')")).toBe(true);
    expect(element('src/app/player.js', 'const P = globalThis.Audio; new P();')).toBe(true);
    expect(element('src/lang/en/ui.json', '{ "options.sound": "Audio", "options.film": "Video", "options.note": "Audio (music and sounds)" }')).toBe(false);
    expect(element('src/lang/en/ui.json', '{ "options.sound": "<audio src=a>" }')).toBe(true);
    expect(element('src/ui/style.css', '.audio, .video { content: "audio"; }')).toBe(false);
  });

  it('the test of forbidden ways knows a function round a creating call by what it hands on, and one round that', () => {
    const own = makersOf([
      { path: 'a.ts', text: "export function make<K extends string>(kind: K, label = ''): HTMLElement {\n  const node = document.createElement(kind);\n  node.textContent = label;\n  return node;\n}" },
      {
        path: 'b.ts',
        text: "const row = (label: string, kind: string): HTMLElement => make(kind, label);\nclass Page {\n  cell(kind: string): HTMLElement {\n    return row('', kind);\n  }\n}\nconst find = (selector: string) => document.querySelector(selector);\nconst drawn = (space: string, kind: string) => document.createElementNS(space, kind);",
      },
    ]);
    const places = (name: string): number[] => [...(own.get(name) ?? [])];
    expect(places('make')).toEqual([0]);
    expect(places('row')).toEqual([1]);
    expect(places('cell')).toEqual([0]);
    expect(places('find')).toEqual([0]);
    expect(places('drawn')).toEqual([1]);
    expect(places('createElementNS')).toEqual([1]);
    for (const way of ["make('audio')", "row('heard', 'Video')", "new Page().cell('audio')", "find('audio')", "page['make']('AUDIO')", "drawn(XHTML, 'video')"]) expect(element('src/ui/x.ts', way, own), way).toBe(true);
    // The tag's place is the one that counts: a class or a label of that name is a word.
    for (const fine of ["make('div', 'audio')", "row('audio', 'div')", "drawn('audio', 'g')", "choose('audio')"]) expect(element('src/ui/x.ts', fine, own), fine).toBe(false);
  });

  it('the test of forbidden ways sees a request, markup written as text and a page touched, and lets the game\'s own names through', () => {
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
    // An address given to an element is a request, however it is given.
    for (const way of [
      "a.setAttribute('src', u);",
      "a.setAttribute('SRC', u);",
      "a.setAttributeNS(null, 'srcset', list);",
      'image.src = address;',
      'player.srcObject = stream;',
      'picture.srcset = list;',
      "frame['src'] = u;",
      "host.append(Object.assign(document.createElement('iframe'), { src: URL.createObjectURL(new Blob([bytes])) }));",
      "Object.assign(frame, { 'src': u });",
      'Object.assign(frame, { src });',
    ]) {
      expect(breaches('src/audio/audition/audition.ts', way), way).toEqual(['a request']);
    }
    // Markup written as text has no place in src/audio, whatever it holds: a tag can be put together in it.
    for (const way of ["host.innerHTML = '<aud' + 'io>';", "host.insertAdjacentHTML('beforeend', markup);", 'new DOMParser().parseFromString(markup, type)', 'host.setHTMLUnsafe(markup)', 'frame.srcdoc = markup;']) {
      expect(breaches('src/audio/audition/audition.ts', way), way).toContain('markup written as text');
    }
    // The sound of the game touches no page: only the audition page does, which is one.
    for (const way of ["const host = document.createElement('div');", 'document.addEventListener(name, wake);', 'const page = globalThis.document;', 'export function show(host: HTMLElement): void {}', 'const make = createElement;']) {
      expect(breaches('src/audio/engine/ambience.ts', way), way).toEqual(['the page touched outside the audition page']);
      expect(breaches('src/audio/audition/audition.ts', way), way).toEqual([]);
    }
    for (const fine of [
      'createAudio()',
      "import { play } from './engine/player.ts';",
      'const heard = holds > 0 ? undefined : scene;',
      'ambience?.use(recordings);',
      'const source = context.createBufferSource();',
      'if (a.src === b.src) return;',
      'export function copy(src: Float32Array, dst: Float32Array): void {\n  dst.set(src);\n}',
      'const timer = globalThis.setInterval(pump, TICK_MS);',
      "import { window } from './music/window.ts';\nexport const light = window.piece;",
    ]) {
      expect(breaches('src/audio/engine/ambience.ts', fine), fine).toEqual([]);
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
    // Every file, of whatever kind: a script that is no TypeScript could name it as well.
    const others = [...everything.filter((file) => !rel(file).startsWith('src/audio/audition/')), join(root, 'vite.config.ts')];
    expect(others.map(rel)).toContain('index.html');
    for (const file of others) {
      // The one mention allowed is the comment in src/audio/index.ts that says where the page is.
      expect(code(file), rel(file)).not.toMatch(/audition/i);
    }
  });

  it('is not an entry of the build: the build has the one page at the root', () => {
    const config = read(join(root, 'vite.config.ts'));
    expect(config).not.toMatch(/rollupOptions|input\s*:/);
  });
});
