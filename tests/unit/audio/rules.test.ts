import { readFileSync } from 'node:fs';
import { join, posix, relative } from 'node:path';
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
/**
 * Comments taken out of text that holds nothing but comments and space. A comment over several lines leaves its
 * line ends, so that a line of what is left is the same line of the file.
 */
const bare = (text: string): string => text.replace(/\/\*[\s\S]*?\*\//g, (comment) => comment.replace(/[^\n]/g, '') || ' ').replace(/\/\/.*$/gm, '');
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

/** Where something is found in a file: the line, and what stands there. */
interface Found {
  readonly line: number;
  readonly what: string;
}
const lineOf = (file: ts.SourceFile, node: ts.Node): number => file.getLineAndCharacterOfPosition(node.getStart(file)).line + 1;
/** Where a pattern is met in a text, each time it is. */
function met(source: string, pattern: RegExp, what?: string): Found[] {
  const all = new RegExp(pattern.source, pattern.flags.includes('g') ? pattern.flags : `${pattern.flags}g`);
  return [...source.matchAll(all)].map((match) => ({ line: source.slice(0, match.index).split('\n').length, what: what ?? `\`${match[0].trim().slice(0, 40)}\`` }));
}

/** An audio element by its type, or by the node that plays one. A video is one too: it plays sound. */
const KIND = /HTML(?:Audio|Video|Media)Element|createMediaElementSource|MediaElementAudioSourceNode/;
/** Its constructor on a page, called or not, on whatever it is reached; and in a script that is no TypeScript, its name. */
const CONSTRUCTED = /\bnew\s+(?:[\w$]+\s*\.\s*)*Audio\b|\bAudio\s*\(/;
const NAMED = /\bAudio\b/;
const SCRIPT = /\.(?:[cm]?jsx?|[cm]ts|tsx)$/;
/** Its tag, in whatever case: as markup, alone, and alone in quotes. */
const TAG_MARKUP = /<(?:audio|video)\b/i;
const TAG = /^\s*(?:audio|video)\s*$/i;
const TAG_QUOTED = /['"`]\s*(?:audio|video)\s*['"`]/i;

/**
 * The calls that make an element or find one by its tag, each with the places of the tag among what the call
 * is given. First the browser's own, under their names with a dot before: they are members, and a member call
 * of such a name on anything is taken for one. Then the game's: every function that hands one of its own
 * parameters on to a maker at the tag's place is a maker too, at that parameter's place (`el(tag, className)`
 * round `document.createElement(tag)`, and a function round `el`). Those go by the file they are declared in
 * and their name there, and a call is one of them only by a plain name that the calling file declares itself
 * or brings in by name. A method or a member that makes is one in its own file only, under the class or the
 * object it belongs to (`Panel.cell`, `dom.make`), and a call is one of those only on `this` in that class, on
 * that object, or on what was made by `new` of that class: a method called `get` somewhere makes no maker of
 * every `.get(…)`, not even in its own file.
 */
type Makers = ReadonlyMap<string, ReadonlySet<number>>;
const BROWSER: readonly (readonly [string, number])[] = [
  ['createElement', 0],
  ['createElementNS', 1],
  ['querySelector', 0],
  ['querySelectorAll', 0],
  ['getElementsByTagName', 0],
];
/** What is handed on, behind `as`, `!`, `satisfies` and brackets. */
function plain(given: ts.Expression): ts.Expression {
  let at = given;
  while (ts.isParenthesizedExpression(at) || ts.isAsExpression(at) || ts.isNonNullExpression(at) || ts.isSatisfiesExpression(at) || ts.isTypeAssertionExpression(at)) at = at.expression;
  return at;
}
/** Whether a pattern that takes a value apart gives one of its parts this name. */
function parts(pattern: ts.BindingName, name: string): boolean {
  if (ts.isIdentifier(pattern)) return pattern.text === name;
  return pattern.elements.some((part) => ts.isBindingElement(part) && parts(part.name, name));
}
/** Whether an import brings a value in under this name (a type that is brought in is none). */
function brings(statement: ts.ImportDeclaration, name: string): boolean {
  const clause = statement.importClause;
  if (!clause || clause.isTypeOnly) return false;
  if (clause.name?.text === name) return true;
  const bindings = clause.namedBindings;
  if (!bindings) return false;
  return ts.isNamespaceImport(bindings) ? bindings.name.text === name : bindings.elements.some((one) => one.name.text === name && !one.isTypeOnly);
}
/**
 * What a name means at a place in the code, by the nearest declaration round the place: a parameter, with what
 * it is when nothing is handed, or a value of the file's own, with what it is given; each if that is written
 * there. Nothing if the file declares no such name in sight of the place: then the name is the browser's, or
 * another file's.
 */
function meant(from: ts.Node, name: string): { readonly as: 'parameter' | 'value'; readonly given?: ts.Expression } | undefined {
  for (let at: ts.Node | undefined = from.parent; at; at = at.parent) {
    const parameter = ts.isFunctionLike(at) ? at.parameters.find((one) => parts(one.name, name)) : undefined;
    if (parameter) return ts.isIdentifier(parameter.name) && parameter.initializer ? { as: 'parameter', given: parameter.initializer } : { as: 'parameter' };
    if (!ts.isBlock(at) && !ts.isSourceFile(at) && !ts.isModuleBlock(at) && !ts.isCaseOrDefaultClause(at)) continue;
    for (const statement of at.statements) {
      if (ts.isVariableStatement(statement)) {
        for (const declared of statement.declarationList.declarations) {
          if (!parts(declared.name, name)) continue;
          return ts.isIdentifier(declared.name) && declared.initializer ? { as: 'value', given: declared.initializer } : { as: 'value' };
        }
      }
      if ((ts.isFunctionDeclaration(statement) || ts.isClassDeclaration(statement) || ts.isEnumDeclaration(statement) || ts.isModuleDeclaration(statement)) && statement.name?.text === name) return { as: 'value' };
      if (ts.isImportDeclaration(statement) && brings(statement, name)) return { as: 'value' };
    }
  }
  return undefined;
}
/** The class round a place in the code, by its name. */
function classAt(from: ts.Node): string | undefined {
  for (let at: ts.Node | undefined = from.parent; at; at = at.parent) if (ts.isClassLike(at)) return at.name?.text;
  return undefined;
}
/**
 * The name a function goes by where it is declared: a function, a constant that holds one, a class for its
 * constructor; and a method or a member that holds a function under its class, or under the constant that
 * holds the object it is a member of.
 */
function nameOf(made: ts.SignatureDeclaration): string | undefined {
  const member = (of: ts.Node, name: ts.Node): string | undefined => {
    if (!ts.isIdentifier(name) && !ts.isStringLiteralLike(name)) return undefined;
    if (ts.isClassLike(of)) return of.name ? `${of.name.text}.${name.text}` : undefined;
    let kept: ts.Node = of.parent;
    while (ts.isParenthesizedExpression(kept) || ts.isAsExpression(kept) || ts.isSatisfiesExpression(kept)) kept = kept.parent;
    return ts.isObjectLiteralExpression(of) && ts.isVariableDeclaration(kept) && ts.isIdentifier(kept.name) ? `${kept.name.text}.${name.text}` : undefined;
  };
  if (ts.isFunctionDeclaration(made)) return made.name?.text;
  if (ts.isConstructorDeclaration(made)) return made.parent.name?.text;
  if (ts.isMethodDeclaration(made)) return member(made.parent, made.name);
  if (!ts.isArrowFunction(made) && !ts.isFunctionExpression(made)) return undefined;
  let kept: ts.Node = made.parent;
  while (ts.isParenthesizedExpression(kept) || ts.isAsExpression(kept) || ts.isSatisfiesExpression(kept)) kept = kept.parent;
  if (ts.isVariableDeclaration(kept) && ts.isIdentifier(kept.name)) return kept.name.text;
  return ts.isPropertyAssignment(kept) || ts.isPropertyDeclaration(kept) ? member(kept.parent, kept.name) : undefined;
}
/** The nearest function round a place in the code that has a parameter of this name, and the parameter's place there. */
function parameterAt(from: ts.Node, name: string): { readonly holder: ts.SignatureDeclaration; readonly index: number } | undefined {
  for (let at: ts.Node | undefined = from.parent; at; at = at.parent) {
    if (!ts.isFunctionLike(at)) continue;
    const index = at.parameters.findIndex((parameter) => ts.isIdentifier(parameter.name) && parameter.name.text === name);
    if (index >= 0) return { holder: at, index };
  }
  return undefined;
}
/** A function that is given another name, as what it is given: `const make = h`, `const find = document.querySelector.bind(document)`. */
function renamed(initializer: ts.Expression): ts.Identifier | ts.PropertyAccessExpression | undefined {
  let held = plain(initializer);
  if (ts.isCallExpression(held) && ts.isPropertyAccessExpression(held.expression) && held.expression.name.text === 'bind') held = plain(held.expression.expression);
  return ts.isIdentifier(held) || ts.isPropertyAccessExpression(held) ? held : undefined;
}
/**
 * What a file calls by a plain name: its own functions and classes, a constant that holds a function or another
 * name for one, and what it brings in from another file by name.
 */
function boundIn(path: string, file: ts.SourceFile): ReadonlyMap<string, string> {
  const bound = new Map<string, string>();
  const walk = (node: ts.Node): void => {
    if ((ts.isFunctionDeclaration(node) || ts.isClassDeclaration(node)) && node.name) bound.set(node.name.text, `${path}#${node.name.text}`);
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const held = plain(node.initializer);
      if (ts.isArrowFunction(held) || ts.isFunctionExpression(held) || renamed(node.initializer)) bound.set(node.name.text, `${path}#${node.name.text}`);
    }
    if (ts.isImportDeclaration(node) && ts.isStringLiteral(node.moduleSpecifier) && node.moduleSpecifier.text.startsWith('.')) {
      const from = posix.join(posix.dirname(path), node.moduleSpecifier.text);
      const named = node.importClause?.namedBindings;
      if (named && ts.isNamedImports(named)) for (const one of named.elements) bound.set(one.name.text, `${from}#${(one.propertyName ?? one.name).text}`);
    }
    ts.forEachChild(node, walk);
  };
  walk(file);
  return bound;
}
/** The other names a file gives its functions, each with where the function it stands for may be known. */
function renamedIn(path: string, file: ts.SourceFile, bound: ReadonlyMap<string, string>): readonly (readonly [string, readonly string[]])[] {
  const names: [string, string[]][] = [];
  const walk = (node: ts.Node): void => {
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name) && node.initializer) {
      const of = renamed(node.initializer);
      if (of && ts.isIdentifier(of)) names.push([`${path}#${node.name.text}`, [bound.get(of.text) ?? `.${of.text}`]]);
      else if (of) names.push([`${path}#${node.name.text}`, [...(ts.isIdentifier(of.expression) ? [`${path}#${of.expression.text}.${of.name.text}`] : []), `.${of.name.text}`]]);
    }
    ts.forEachChild(node, walk);
  };
  walk(file);
  return names;
}
/** What a member is called on, by the names it may belong to: the class round `this`, an object, the class a thing was made of. */
function belongs(receiver: ts.Expression): readonly string[] {
  const on = plain(receiver);
  if (on.kind === ts.SyntaxKind.ThisKeyword) return [classAt(on)].filter((name) => name !== undefined);
  if (ts.isNewExpression(on)) return ts.isIdentifier(on.expression) ? [on.expression.text] : [];
  if (!ts.isIdentifier(on)) return [];
  const given = meant(on, on.text)?.given;
  const held = given ? plain(given) : undefined;
  return held && ts.isNewExpression(held) && ts.isIdentifier(held.expression) ? [on.text, held.expression.text] : [on.text];
}
/** The places of the tag in a call, if the call is a maker's. */
function placesOf(call: ts.CallExpression | ts.NewExpression, path: string, bound: ReadonlyMap<string, string>, makers: Makers): ReadonlySet<number> | undefined {
  let callee: ts.Expression = call.expression;
  while (ts.isParenthesizedExpression(callee)) callee = callee.expression;
  if (ts.isIdentifier(callee)) return makers.get(bound.get(callee.text) ?? `.${callee.text}`);
  if (!ts.isPropertyAccessExpression(callee) && !ts.isElementAccessExpression(callee)) return undefined;
  const member = ts.isPropertyAccessExpression(callee) ? callee.name.text : ts.isStringLiteralLike(callee.argumentExpression) ? callee.argumentExpression.text : undefined;
  if (member === undefined) return undefined;
  // A member call is the browser's own, or that of a member which makes in this very file, on what it belongs to.
  const own = belongs(callee.expression).find((name) => makers.has(`${path}#${name}.${member}`));
  return makers.get(`.${member}`) ?? (own === undefined ? undefined : makers.get(`${path}#${own}.${member}`));
}
function makersOf(sources: readonly { readonly path: string; readonly text: string }[]): Makers {
  const makers = new Map<string, Set<number>>(BROWSER.map(([name, place]) => [`.${name}`, new Set([place])]));
  const files = sources.map(({ path, text }) => {
    const file = parsed(path, text);
    const bound = boundIn(path, file);
    return { path, file, bound, names: renamedIn(path, file, bound) };
  });
  // Round and round until no function is added: a function round a function round the browser's call is one too.
  for (let grew = true; grew; ) {
    grew = false;
    for (const { path, file, bound, names } of files) {
      // Another name for a maker is a maker, at the same places.
      for (const [name, known] of names) {
        for (const place of known.flatMap((one) => [...(makers.get(one) ?? [])])) {
          if (makers.get(name)?.has(place)) continue;
          makers.set(name, (makers.get(name) ?? new Set<number>()).add(place));
          grew = true;
        }
      }
      const walk = (node: ts.Node): void => {
        if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
          for (const place of [...(placesOf(node, path, bound, makers) ?? [])]) {
            const given = node.arguments?.[place];
            const handed = given ? plain(given) : undefined;
            const from = handed && ts.isIdentifier(handed) ? parameterAt(node, handed.text) : undefined;
            const name = from ? nameOf(from.holder) : undefined;
            if (!from || name === undefined || makers.get(`${path}#${name}`)?.has(from.index)) continue;
            makers.set(`${path}#${name}`, (makers.get(`${path}#${name}`) ?? new Set<number>()).add(from.index));
            grew = true;
          }
        }
        ts.forEachChild(node, walk);
      };
      walk(file);
    }
  }
  return makers;
}
/** The makers of the game as it stands. */
const MAKERS = makersOf(
  everything
    .filter((file) => file.endsWith('.ts'))
    .map((file) => ({ path: rel(file), text: read(file) })),
);
/**
 * Four functions of the game that make elements, where they stand today (`file#name`), each handed the tag
 * first. They are named so that the test cannot go blind without anyone noticing: if the way it finds such
 * functions breaks, or one of these is moved, renamed or rewritten so that it is no longer followed, the test
 * fails and says so. That they are found is all that is asserted. A new function of the kind needs no entry
 * here: it is found by itself and held to the same rule.
 */
const KNOWN_MAKERS = ['src/ui/dom.ts#h', 'src/ui/panels/base.ts#el', 'src/ui/design/screen.ts#el', 'src/audio/audition/audition.ts#el'];
const MAKER_LOST =
  'A function that makes elements is no longer found where this test knows it (listed below as file#name). If it was moved or renamed, write its new file and name into KNOWN_MAKERS in tests/unit/audio/rules.test.ts. If it still stands there, it no longer hands the tag, its first parameter, straight to document.createElement or to another such function, and the test cannot follow it: see makersOf() in that file';

/** The page's own names for itself, on which the constructor can be reached. */
const ITSELF = /^(?:window|globalThis|self|top|parent|frames)$/;
const EITHER = [ts.SyntaxKind.BarBarToken, ts.SyntaxKind.QuestionQuestionToken, ts.SyntaxKind.AmpersandAmpersandToken];
/**
 * Where TypeScript makes an audio element.
 *  - By the constructor. `Audio` where a value stands is the browser's, unless a declaration round that place
 *    gives the name another meaning (the game's own `Audio` is a type and is never a value); and so is `Audio`
 *    taken from the page itself (`globalThis.Audio`, `window['Audio']`, `{ Audio: Player } = window`). A member
 *    of that name on anything else, the name of a member or of a key, is a name.
 *  - By the tag handed to a maker at the tag's place: written out, in whatever case and with whatever escapes,
 *    on either side of a choice, under a name that a declaration round the call gives it, or as what a parameter
 *    is when nothing is handed. A string that is the tag and is handed to no maker is a word: the name of a tab,
 *    a setting, a class.
 *  - By markup in any string.
 */
function made(path: string, source: string, makers: Makers): Found[] {
  const file = parsed(path, source);
  const bound = boundIn(path, file);
  const tagged = (given: ts.Expression, depth = 0): boolean => {
    const node = plain(given);
    if (ts.isStringLiteralLike(node)) return TAG.test(node.text);
    if (ts.isIdentifier(node)) {
      const value = depth < 8 ? meant(node, node.text)?.given : undefined;
      return value !== undefined && tagged(value, depth + 1);
    }
    if (ts.isConditionalExpression(node)) return tagged(node.whenTrue, depth) || tagged(node.whenFalse, depth);
    if (ts.isBinaryExpression(node) && EITHER.includes(node.operatorToken.kind)) return tagged(node.left, depth) || tagged(node.right, depth);
    return false;
  };
  const itself = (given: ts.Expression): boolean => {
    const node = plain(given);
    return (ts.isIdentifier(node) && ITSELF.test(node.text)) || (ts.isPropertyAccessExpression(node) && ITSELF.test(node.name.text) && itself(node.expression));
  };
  const constructor = (node: ts.Identifier): boolean => {
    const parent = node.parent;
    if (ts.isPropertyAccessExpression(parent) && parent.name === node) return itself(parent.expression);
    if (ts.isBindingElement(parent)) {
      const kept = parent.parent.parent;
      const from = ts.isVariableDeclaration(kept) || ts.isParameter(kept) ? kept.initializer : undefined;
      return (parent.propertyName ?? parent.name) === node && from !== undefined && itself(from);
    }
    // A key written short (`{ Audio }`) is the value of that name; any other name of a thing is a name.
    const named = !ts.isShorthandPropertyAssignment(parent) && 'name' in parent && parent.name === node;
    if (named || ts.isImportSpecifier(parent) || ts.isExportSpecifier(parent) || ts.isPartOfTypeNode(node)) return false;
    return meant(node, 'Audio') === undefined;
  };
  const found: Found[] = [];
  const walk = (node: ts.Node): void => {
    if (ts.isIdentifier(node) && node.text === 'Audio' && constructor(node)) found.push({ line: lineOf(file, node), what: 'the constructor `Audio`' });
    if (ts.isStringLiteralLike(node) || ts.isTemplateHead(node) || ts.isTemplateMiddle(node) || ts.isTemplateTail(node)) {
      const keyed = node.parent;
      if (TAG_MARKUP.test(node.text)) found.push({ line: lineOf(file, node), what: 'the markup of an audio or video element in a string' });
      else if (node.text === 'Audio' && ts.isElementAccessExpression(keyed) && keyed.argumentExpression === node && itself(keyed.expression)) found.push({ line: lineOf(file, node), what: 'the constructor `Audio`' });
    }
    if (ts.isCallExpression(node) || ts.isNewExpression(node)) {
      for (const place of placesOf(node, path, bound, makers) ?? []) {
        const given = node.arguments?.[place];
        if (given && tagged(given)) found.push({ line: lineOf(file, given), what: `the tag of an audio or video element handed to \`${node.expression.getText(file).slice(0, 60)}\`` });
      }
    }
    ts.forEachChild(node, walk);
  };
  walk(file);
  return found;
}
/** Where a file makes an audio element, by the code or the markup it has. */
function elements(path: string, source: string, makers: Makers = MAKERS): Found[] {
  const kind = met(source, KIND, 'the type of an audio element, or the node that plays one');
  if (path.endsWith('.ts')) return [...kind, ...made(path, source, makers)];
  const markup = met(source, TAG_MARKUP, 'the markup of an audio or video element');
  // On a page and in a script that is no TypeScript nothing is followed: the word alone in quotes is taken for the tag.
  const quoted = met(source, TAG_QUOTED, '`audio` or `video` alone in quotes, which in a file of this kind is taken for the tag; if it is only a word here, word it another way');
  if (/\.html?$/.test(path)) return [...kind, ...met(source, CONSTRUCTED, 'the constructor `Audio`'), ...markup, ...quoted];
  if (SCRIPT.test(path)) return [...kind, ...met(source, NAMED, 'the name `Audio`, which in a script that is no TypeScript is taken for the constructor'), ...markup, ...quoted];
  // Data, a style sheet, a picture, a note: they make no element by a name, and a word in them is a word. Only markup counts.
  return markup;
}
const element = (path: string, source: string, makers: Makers = MAKERS): boolean => elements(path, source, makers).length > 0;
/**
 * Markup written as text. Nowhere in src/audio: its one page makes its elements one by one, so that no element
 * comes in as a piece of text that is put together where no test can read it.
 */
const WRITTEN = /innerHTML|outerHTML|insertAdjacentHTML|document\.write|DOMParser|createContextualFragment|HTMLUnsafe|srcdoc/;
/**
 * The page. The sound of the game touches none: only the audition page, which is one, does. Without the
 * document no element is made, but for the few that have a constructor. (The word `window` is left out on
 * purpose: the ark has one, and a piece is named for it.)
 */
const PAGE = /\bdocument\b|\bHTML\w*Element\b|createElement|\bnew\s+(?:Image|Option)\b/;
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
 * Held against the audition page only: the rest of src/audio touches no page and so has no element, and a
 * `src` there is a buffer that is copied from.
 */
const GIVEN = /\.src(?:object|set)?\s*=(?!=)|\[\s*['"`]src(?:set|object)?['"`]\s*\]|setAttribute(?:NS)?\([^)]*['"`]\s*src(?:set)?\s*['"`]/i;
const ADDRESS = /^src(?:set|object|doc)?$/i;
function addressed(path: string, source: string): Found[] {
  if (!path.endsWith('.ts')) return [];
  const file = parsed(path, source);
  const found: Found[] = [];
  const walk = (node: ts.Node): void => {
    if ((ts.isPropertyAssignment(node) || ts.isShorthandPropertyAssignment(node)) && (ts.isIdentifier(node.name) || ts.isStringLiteralLike(node.name)) && ADDRESS.test(node.name.text)) {
      found.push({ line: lineOf(file, node), what: `the key \`${node.name.text}\`` });
    }
    ts.forEachChild(node, walk);
  };
  walk(file);
  return found;
}

/** The rules that are held against a file of src/audio, each with what to do when it is broken, for whoever meets it. */
const TO_DO = {
  'an audio element':
    "Every sound goes through the Web Audio API, so that the game stays quiet in Silent Mode on iPhone and iPad (CONTRIBUTING section 4): play it through `createAudio()` of src/audio/index.ts. If the line makes no element and `audio` or `video` is only a word there (a tab, a class), keep the word away from the tag's place in the call.",
  'markup written as text': 'Make the element with `createElement` and set its text, so that this test can read what is made.',
  'the page touched outside the audition page': 'The sound of the game knows no page. Move this to the audition page, or let the controller hand in what is needed.',
  'sound taken in': 'The game takes in no sound: no microphone, no stream, no recorder.',
  'a request': 'Nothing in src/audio knows where a file lies or asks for one: the controller reads the bytes and hands them in (`useAmbience`, `useRecorded`).',
  'another decoder': 'A recording is unpacked by the one call in src/audio/engine/decode.ts and by nothing else.',
  'a recording unpacked outside the decoder': 'Hand the bytes to `decode()` of src/audio/engine/decode.ts instead of calling the browser here.',
  'not the one call that unpacks': 'src/audio/engine/decode.ts holds exactly one call of `decodeAudioData`.',
} as const;
type Rule = keyof typeof TO_DO;
interface Breach extends Found {
  readonly rule: Rule;
}
/** Where a file of src/audio does what it must not, by the code it has. Nowhere, if it keeps the rules. */
function findings(path: string, source: string): Breach[] {
  const page = path.startsWith('src/audio/audition/');
  const of = (rule: Rule, found: readonly Found[]): Breach[] => found.map((one) => ({ ...one, rule }));
  const calls = met(source, UNPACKED);
  const counted: Found[] = calls.length === 1 ? [] : [{ line: calls[1]?.line ?? 1, what: `${calls.length} calls of \`decodeAudioData\`` }];
  return [
    ...of('an audio element', elements(path, source)),
    ...of('markup written as text', met(source, WRITTEN)),
    ...of('the page touched outside the audition page', page ? [] : met(source, PAGE)),
    ...of('sound taken in', met(source, TAKEN)),
    ...of('a request', [...met(source, REQUEST), ...(page ? [...met(source, GIVEN), ...addressed(path, source)] : [])]),
    ...of('another decoder', met(source, OTHER_DECODER)),
    ...(path === DECODER ? of('not the one call that unpacks', counted) : of('a recording unpacked outside the decoder', calls)),
  ];
}
/** A finding as it is told: the file and the line, the rule, what stands there, and what to do. */
const told = (path: string, one: Breach): string => `${path}:${one.line}: ${one.rule} (${one.what}). ${TO_DO[one.rule]}`;
/** The rules a file of src/audio breaks, each once. None, if it keeps them. */
const breaches = (path: string, source: string): Rule[] => [...new Set(findings(path, source).map((one) => one.rule))];

/** What the test uses of the game's sound (`Audio` in src/audio/index.ts). */
interface Sound {
  unlock(): Promise<void>;
  playMusic(id: string, options?: { readonly loop?: boolean }): void;
  playRotation(ids: readonly string[], options?: { readonly pauseMs?: number }): void;
  playInterlude(id: string): void;
  endInterlude(): void;
  stopMusic(options?: { readonly fadeMs?: number }): void;
  setPart(id: string, part: 'harp' | 'drum', level: number): void;
  playSound(id: string): void;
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
    const found = audio.flatMap((file) => findings(rel(file), code(file)).map((one) => told(rel(file), one)));
    expect(found, 'src/audio breaks a rule of the sound (CONTRIBUTING section 4). Each line below says where, which rule, what stands there, and what to do instead').toEqual([]);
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
    const found = others.flatMap((file) => {
      const source = code(file);
      return [...met(source, UNPACKED), ...met(source, OTHER_DECODER)].map((one) => `${rel(file)}:${one.line}: a recording unpacked outside src/audio (${one.what})`);
    });
    expect(found, 'A recording is unpacked in one place only, `decode()` of src/audio/engine/decode.ts. Whoever holds the bytes hands them to the sound (`useAmbience`, `useRecorded`) and calls no decoder of the browser. Found').toEqual([]);
  });

  it('is a game without an audio or a video element, and without an audio session setting: nowhere in its source, and not on its page', () => {
    expect(everything.length).toBeGreaterThan(150);
    expect(everything.map(rel)).toContain('index.html');
    // The functions round the browser's creating call are found, where the game has them today.
    expect(
      KNOWN_MAKERS.filter((maker) => !MAKERS.get(maker)?.has(0)),
      MAKER_LOST,
    ).toEqual([]);
    const made: string[] = [];
    const session: string[] = [];
    for (const file of everything) {
      const source = code(file);
      for (const one of elements(rel(file), source)) made.push(told(rel(file), { ...one, rule: 'an audio element' }));
      // Silent Mode on iPhone and iPad is kept, by whatever part of the game.
      for (const one of met(source, /audioSession/i)) session.push(`${rel(file)}:${one.line}: an audio session setting (${one.what})`);
    }
    expect(made, 'The game has an audio or a video element. Each line below says where, what stands there, and what to do instead').toEqual([]);
    expect(session, 'On iPhone and iPad the game stays quiet in Silent Mode, and nothing works round that (CONTRIBUTING section 4): no audio session setting. Found').toEqual([]);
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
    // By its constructor, however that is reached by its name; by its type; by its tag at the browser's creating
    // calls, in whatever case and with whatever escapes; and as markup in a string.
    for (const way of [
      "new Audio('a.mp3')",
      'new Audio()',
      'const player = new Audio;',
      'new window.Audio()',
      'new globalThis.Audio(address)',
      'const P = globalThis.Audio;\nexport const p = new P();',
      "const { Audio: P } = window;\nnew P('a');",
      'const { Audio } = self;\nnew Audio();',
      'Reflect.construct(Audio, [address]);',
      'const P = { Audio };\nnew P.Audio();',
      'export const size = (Audio: string): number => Audio.length;\nexport const player = new Audio();',
      'function ring(): void {\n  const Audio = 1;\n  void Audio;\n}\nexport const player = new Audio();',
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
      "(document.createElement)('audio')",
      "document.createElement(loud ? 'audio' : 'div')",
      "document.createElement(chosen ?? 'video')",
      "document.createElement('audio' as const)",
      "const make = (tag = 'audio'): HTMLElement => document.createElement(tag);\nexport const player = make();",
      "function make(tag: string = 'video'): HTMLElement {\n  return document.createElement(tag);\n}\nexport const film = make();",
      "const tag = 'audio';\nconst a = document.createElement(tag);",
      "const tag = 'audio';\nconst kept = tag;\nexport function player(): HTMLElement {\n  return document.createElement(kept);\n}",
      "export function player(): HTMLElement {\n  const kind = 'video';\n  return document.createElement(kind);\n}",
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
    // By its tag at a function of the game that is round a creating call, brought in by its name or by another.
    for (const way of [
      "import { h } from './dom.ts';\nconst v = h(`video`, undefined, label);",
      "import { h as build } from './dom.ts';\nconst v = build('AUDIO');",
      "import { el } from './panels/base.ts';\nconst a = el('audio');\na.setAttribute('src', u);",
      "import { el } from './panels/base.ts';\nconst tag = 'video';\nconst a = el(tag);",
    ]) {
      expect(element('src/ui/player.ts', way), way).toBe(true);
    }
    // The audition page has such a function of its own, and the test knows it there.
    const planted = "function el(tag: string): HTMLElement {\n  return document.createElement(tag);\n}\nconst a = el('audio');\na.setAttribute('src', u);";
    expect(breaches('src/audio/audition/audition.ts', planted)).toEqual(['an audio element', 'a request']);
    expect(breaches('src/audio/audition/audition.ts', planted.replace("el('audio')", "el('div', 'audio')").replace("a.setAttribute('src', u);", ''))).toEqual([]);
    // A word is no element: the name of a tab, of a setting, of a class, of a member; and the game's own `Audio` is a type.
    for (const fine of [
      "export type Tab = 'audio' | 'graphics';",
      "const TABS = ['audio', 'video'] as const;",
      "switch (tab) {\n  case 'audio':\n    break;\n}",
      "import { h } from './dom.ts';\nconst row = h('div', 'audio');",
      "import { h } from './dom.ts';\nconst group = h(tab === 'audio' ? 'fieldset' : 'div');",
      "import { h } from './dom.ts';\nconst kind = 'audio';\nexport function cell(kind: 'div' | 'p'): HTMLElement {\n  return h(kind);\n}",
      "const made = el('audio');",
      "const make = (tag = 'div'): HTMLElement => document.createElement(tag);\nexport const box = make();",
      "export function tabId(): string {\n  const kind = 'audio';\n  return kind;\n}\nexport function box(): HTMLElement {\n  const kind = 'div';\n  return document.createElement(kind);\n}",
      "const kind = 'audio';\nexport function box(kinds: string[]): HTMLElement[] {\n  return kinds.map((kind) => document.createElement(kind));\n}",
      "class Audio {}\nexport const own = new Audio();",
      "import { Audio } from './own.ts';\nexport const own = new Audio();",
      'export const size = (Audio: string): number => Audio.length;',
      "button.classList.add('audio');",
      "const volume = volumes.get('audio') ?? 1;",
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
      'class Wired implements Audio {}',
      'const audio = createAudio();',
      'const ready = wire(createAudio()) as Promise<Audio>;',
      'enum Tab {\n  Map,\n  Audio,\n  Graphics,\n}\nconst open = Tab.Audio;',
      "const titles = { Audio: 'options.audio' };\nconst title = titles.Audio;",
      "import * as Audio from '../audio/index.ts';\nconst audio = Audio.createAudio();",
      'if (index < audio.length && index<video.length) return;',
      "createElement('canvas')",
      "input.accept = 'audio/*';",
    ]) {
      expect(element('src/ui/options.ts', fine), fine).toBe(false);
      expect(breaches('src/audio/audition/audition.ts', fine), fine).toEqual([]);
    }
    // On a page and in a script that is no TypeScript the same holds; in data, style and whatever else only markup is an element.
    expect(element('src/audio/audition/index.html', '<body><Audio src="a"></Audio></body>')).toBe(true);
    expect(element('index.html', '<video autoplay muted></video>')).toBe(true);
    expect(element('index.html', '<script>const ring = new Audio;</script>')).toBe(true);
    expect(element('src/app/player.js', "document.createElement('audio')")).toBe(true);
    expect(element('src/app/player.mjs', 'const P = globalThis.Audio; new P();')).toBe(true);
    expect(element('src/lang/en/ui.json', '{ "options.sound": "Audio", "options.film": "Video", "options.note": "Audio (music and sounds)" }')).toBe(false);
    expect(element('src/lang/en/ui.json', '{ "options.sound": "<audio src=a>" }')).toBe(true);
    expect(element('src/ui/style.css', '.audio, .video { content: "audio"; }')).toBe(false);
    expect(element('src/ui/icon.svg', '<svg><title>Audio</title></svg>')).toBe(false);
    expect(element('src/ui/icon.svg', '<svg><foreignObject><audio src="a"></audio></foreignObject></svg>')).toBe(true);
  });

  it('the test of forbidden ways knows a function round a creating call by what it hands on, and one round that, and no other by its name', () => {
    const own = makersOf([
      {
        path: 'src/ui/make.ts',
        text: "export function make<K extends string>(kind: K, label = ''): HTMLElement {\n  const node = document.createElement(kind as keyof HTMLElementTagNameMap);\n  node.textContent = label;\n  return node;\n}\nexport const many = (kind: string, count: number): HTMLElement[] => Array.from({ length: count }, () => document.createElement(kind));\nexport class Panel {\n  readonly host: HTMLElement;\n  constructor(label: string, kind: string) {\n    this.host = make(kind, label);\n  }\n  cell(kind: string): HTMLElement {\n    return make(kind);\n  }\n}\nexport const dom = { build: (label: string, kind: string): HTMLElement => make(kind, label) };\nexport const get = (selector: string): Element | null => document.querySelector(selector);",
      },
      {
        path: 'src/ui/rows.ts',
        text: "import { make as build } from './make.ts';\nexport const row = (label: string, kind: string): HTMLElement => build(kind, label);\nexport const drawn = (space: string, kind: string) => document.createElementNS(space, kind);\nexport function level(volumes: Map<string, number>, name: string): number {\n  return volumes.get(name) ?? 1;\n}\nexport function listed(names: string[]): HTMLElement[] {\n  return names.map((name) => build(name));\n}\nexport class Host {\n  constructor(private readonly host: HTMLElement) {}\n  get(selector: string): Element | null {\n    return this.host.querySelector(selector);\n  }\n}\nexport const cellOf = build;\nconst find = document.querySelector.bind(document);\nexport const first = (selector: string): Element | null => find(selector);\nexport const same = level;",
      },
    ]);
    // A member called `get` on a map is no call of the function `get`, and makes no maker of what hands a name
    // on to it; and a name that is a parameter of a function without a name leads nowhere.
    const game = [...own].filter(([name]) => name.includes('#')).map(([name, places]) => `${name} ${[...places].join(',')}`);
    expect(game.sort()).toEqual([
      'src/ui/make.ts#Panel 1',
      'src/ui/make.ts#Panel.cell 0',
      'src/ui/make.ts#dom.build 1',
      'src/ui/make.ts#get 0',
      'src/ui/make.ts#make 0',
      'src/ui/make.ts#many 0',
      'src/ui/rows.ts#Host.get 0',
      'src/ui/rows.ts#cellOf 0',
      'src/ui/rows.ts#drawn 1',
      'src/ui/rows.ts#find 0',
      'src/ui/rows.ts#first 0',
      'src/ui/rows.ts#row 1',
    ]);
    // Another name for a maker is a maker: in its own file, and where it is brought in.
    for (const way of ["import { cellOf } from './rows.ts';\ncellOf('audio');", "import { first } from './rows.ts';\nfirst('video');", "import { cellOf as cell } from './rows.ts';\ncell('audio');"]) {
      expect(element('src/ui/x.ts', way, own), way).toBe(true);
    }
    // And another name for another name, in a file that is among those read.
    const twice = "import { cellOf as cell } from './rows.ts';\nconst one = cell;\nexport const player = one('audio');";
    const both = makersOf([
      { path: 'src/ui/rows.ts', text: 'export const cellOf = (kind: string): HTMLElement => document.createElement(kind);' },
      { path: 'src/ui/x.ts', text: twice },
    ]);
    expect([...(both.get('src/ui/x.ts#one') ?? [])]).toEqual([0]);
    expect(element('src/ui/x.ts', twice, both)).toBe(true);
    expect(element('src/ui/rows.ts', "const find = document.querySelector.bind(document);\nexport const player = find('audio');", own)).toBe(true);
    expect(element('src/ui/rows.ts', "const same = level;\nexport const loud = same(volumes, 'audio');", own)).toBe(false);
    expect(element('src/ui/x.ts', "import { same } from './rows.ts';\nsame(volumes, 'audio');", own)).toBe(false);
    // A method and a member that make are makers in their own file, on what they belong to, and no further.
    for (const way of [
      "export class Panel {\n  player(): HTMLElement {\n    return this.cell('audio');\n  }\n}",
      "const panel = new Panel('heard', 'div');\nexport const player = panel.cell('Video');",
      "export const player = new Panel('heard', 'div').cell('audio');",
      "dom.build('heard', 'audio');",
      "dom['build']('heard', 'audio');",
    ]) {
      expect(element('src/ui/make.ts', way, own), way).toBe(true);
      expect(element('src/ui/x.ts', way, own), way).toBe(false);
    }
    expect(element('src/ui/rows.ts', "const host = new Host(root);\nexport const player = host.get('audio');", own)).toBe(true);
    for (const fine of [
      "dom.build('audio', 'div');",
      "other.build('heard', 'audio');",
      "export class Other {\n  player(): HTMLElement {\n    return this.cell('audio');\n  }\n}",
    ]) {
      expect(element('src/ui/make.ts', fine, own), fine).toBe(false);
    }
    // A map's `get` beside a class whose `get` finds an element is a map's.
    expect(element('src/ui/rows.ts', "export const volume = (levels: Map<string, number>): number => levels.get('audio') ?? 1;", own)).toBe(false);
    for (const way of [
      "import { make } from './make.ts';\nmake('audio');",
      "import { make } from './make.ts';\nconst tag = 'audio';\nmake(tag);",
      "import { make } from './make.ts';\nmake(loud ? 'div' : 'video');",
      "import { many as some } from './make.ts';\nsome('AUDIO', 2);",
      "import { Panel } from './make.ts';\nnew Panel('heard', 'audio');",
      "import { get } from './make.ts';\nget('audio');",
      "import { row } from './rows.ts';\nrow('heard', 'Video');",
      "import { drawn } from './rows.ts';\ndrawn(XHTML, 'video');",
    ]) {
      expect(element('src/ui/x.ts', way, own), way).toBe(true);
    }
    // The tag's place is the one that counts, and the function is the one that was brought in, not one of its name.
    for (const fine of [
      "import { make } from './make.ts';\nmake('div', 'audio');",
      "import { row } from './rows.ts';\nrow('audio', 'div');",
      "import { drawn } from './rows.ts';\ndrawn('audio', 'g');",
      "import { Panel } from './make.ts';\nnew Panel('audio', 'div');",
      "import { level } from './rows.ts';\nlevel(volumes, 'audio');",
      "import { make } from '../app/make.ts';\nmake('audio');",
      "const volume = volumes.get('audio') ?? 1;",
      "get('audio');",
      "choose('audio');",
    ]) {
      expect(element('src/ui/x.ts', fine, own), fine).toBe(false);
    }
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
    // An address given to an element is a request, however it is given: on the audition page, which has elements.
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
    for (const way of [
      "const host = document.createElement('div');",
      'document.addEventListener(name, wake);',
      'const page = globalThis.document;',
      'export function show(host: HTMLElement): void {}',
      'const make = createElement;',
      'new Image().src = address;',
      "host.append(Object.assign(document.createElement('iframe'), { src: URL.createObjectURL(new Blob([bytes])) }));",
    ]) {
      expect(breaches('src/audio/engine/ambience.ts', way), way).toEqual(['the page touched outside the audition page']);
    }
    for (const way of ["const host = document.createElement('div');", 'document.addEventListener(name, wake);', 'export function show(host: HTMLElement): void {}', "sound.append(new Option(entry.id, entry.id));"]) {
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
      'copy({ src, dst });\nthis.src = samples;',
      'const timer = globalThis.setInterval(pump, TICK_MS);',
      "import { window } from './music/window.ts';\nexport const light = window.piece;",
    ]) {
      expect(breaches('src/audio/engine/ambience.ts', fine), fine).toEqual([]);
    }
  });

  it('says where a rule is broken, which rule and what to do, by the line of the file as it was written', () => {
    // Comments are taken out line for line: a line of what is looked at is the line of the file.
    const written = "import { h } from './dom.ts';\n/**\n * A note over\n * several lines.\n */\nexport const film = h('video'); /* and one\n more */ export const after = 1;\n// a last one\nexport const ring = new Audio();\n";
    const looked = seen('src/ui/film.ts', written);
    expect(looked.split('\n')).toHaveLength(written.split('\n').length);
    expect(elements('src/ui/film.ts', looked)).toEqual([
      { line: 6, what: 'the tag of an audio or video element handed to `h`' },
      { line: 9, what: 'the constructor `Audio`' },
    ]);
    expect(elements('index.html', '<body>\n<p>heard</p>\n<video autoplay></video>\n</body>')).toEqual([{ line: 3, what: 'the markup of an audio or video element' }]);
    // On a page there is no call to keep a word away from: the finding itself says what the word is taken for.
    expect(elements('index.html', '<head>\n<meta name="kind" content="Video">\n</head>')).toEqual([{ line: 2, what: expect.stringContaining('if it is only a word here, word it another way') }]);
    expect(elements('src/app/player.js', 'const P = globalThis.Audio;')).toEqual([{ line: 1, what: expect.stringContaining('taken for the constructor') }]);
    // In src/audio every finding is told with its file and line, its rule, what stands there and what to do.
    const sound = 'export const a = 1;\n\nvoid fetch(address);\nconst host = document.body;\n';
    expect(findings('src/audio/engine/ambience.ts', sound)).toEqual([
      { rule: 'the page touched outside the audition page', line: 4, what: '`document`' },
      { rule: 'a request', line: 3, what: '`fetch`' },
    ]);
    const lines = findings('src/audio/engine/ambience.ts', sound).map((one) => told('src/audio/engine/ambience.ts', one));
    expect(lines[0]).toBe(`src/audio/engine/ambience.ts:4: the page touched outside the audition page (\`document\`). ${TO_DO['the page touched outside the audition page']}`);
    expect(lines[1]).toBe(`src/audio/engine/ambience.ts:3: a request (\`fetch\`). ${TO_DO['a request']}`);
    expect(findings(DECODER, 'a.decodeAudioData(b);\nc.decodeAudioData(d);')).toEqual([{ rule: 'not the one call that unpacks', line: 2, what: '2 calls of `decodeAudioData`' }]);
    expect(findings(DECODER, 'export const none = 1;')).toEqual([{ rule: 'not the one call that unpacks', line: 1, what: '0 calls of `decodeAudioData`' }]);
    expect(findings('src/audio/audition/audition.ts', "const frame = make();\nObject.assign(frame, { src: address });")).toEqual([{ rule: 'a request', line: 2, what: 'the key `src`' }]);
    for (const sentence of Object.values(TO_DO)) expect(sentence).toMatch(/^\S.{30,}\.$/);
    // A maker that is lost is told with what to do about it.
    expect(MAKER_LOST).toContain('KNOWN_MAKERS');
    expect(KNOWN_MAKERS).toHaveLength(4);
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
      audio.playSound('sound.order_given');
      audio.playRotation(['music.clearing', 'music.frame'], { pauseMs: 20_000 });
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
