import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { checkFileLayer, checkGlob, checkImport, layerOf } from '../../tools/eslint-rules/layers.ts';
import { lintAs } from './helpers.ts';

const root = process.cwd();
const file = (path: string) => join(root, path);
const only = (messages: string[], rule: string) => messages.filter((m) => m.startsWith(`${rule}:`));

describe('layer rule: dynamic imports, globs, unknown folders (step 1b, point 3)', () => {
  it('reports a forbidden dynamic import on its node instead of crashing', async () => {
    const messages = await lintAs('src/ui/probe.ts', "export const load = () => import('../render/index.ts');");
    expect(only(messages, 'tevah/layers')).toHaveLength(1);
  });

  it('finds a forbidden import written as a template literal, and an unchecked computed one', async () => {
    const messages = await lintAs(
      'src/ui/probe.ts',
      ['export const a = () => import(`../render/index.ts`);', 'export const b = (n: string) => import(`../${n}/x.ts`);', 'export const c = (n: string) => import(n);'].join('\n'),
    );
    expect(only(messages, 'tevah/layers')).toHaveLength(3);
  });

  it('allows an import that the table allows, in either spelling', async () => {
    const code = "export const a = () => import('../i18n/index.ts');\nexport const b = () => import(`../i18n/index.ts`);";
    expect(only(await lintAs('src/ui/probe.ts', code), 'tevah/layers')).toEqual([]);
  });

  it('finds a forbidden import type, and require()', async () => {
    const messages = await lintAs('src/ui/probe.ts', "export type X = import('../render/index.ts').Y;\nexport const r = require('../render/index.ts');");
    expect(only(messages, 'tevah/layers').length).toBeGreaterThanOrEqual(2);
  });

  it('finds import.meta.glob into a layer that is not allowed', async () => {
    const bad = await lintAs('src/ui/probe.ts', "export const m = import.meta.glob('../render/*.ts');");
    expect(only(bad, 'tevah/layers')).toHaveLength(1);
    const computed = await lintAs('src/ui/probe.ts', 'export const m = (p: string) => import.meta.glob(p);');
    expect(only(computed, 'tevah/layers')).toHaveLength(1);
    const array = await lintAs('src/ui/probe.ts', "export const m = import.meta.glob(['./a/*.ts', '../render/*.ts']);");
    expect(only(array, 'tevah/layers')).toHaveLength(1);
    const ok = await lintAs('src/ui/probe.ts', "export const m = import.meta.glob('../i18n/*.ts');");
    expect(only(ok, 'tevah/layers')).toEqual([]);
  });

  it('applies the glob check to the fixed part of the pattern', () => {
    const f = file('src/ui/a.ts');
    expect(checkGlob('../i18n/*.ts', f, root)).toBeUndefined();
    expect(checkGlob('./**/*.ts', f, root)).toBeUndefined();
    expect(checkGlob('../render/**/*.ts', f, root)).toBeDefined();
    expect(checkGlob('/src/render/*.ts', f, root)).toBeDefined();
    expect(checkGlob('../{i18n,render}/*.ts', f, root)).toBeDefined();
    expect(checkGlob('./*/../../render/*.ts', f, root)).toBeDefined();
    expect(checkGlob('../sim/data/*.ts', f, root)).toBeDefined();
    expect(checkGlob('../*/index.ts', f, root)).toBeDefined();
  });

  it('fails a folder under src/ that the table does not list, and files directly in src/', async () => {
    expect(layerOf(file('src/extras/a.ts'), root)).toBe('unknown');
    expect(checkFileLayer(file('src/extras/a.ts'), root)).toBeDefined();
    expect(checkFileLayer(file('src/loose.ts'), root)).toBeDefined();
    expect(checkFileLayer(file('src/ui/a.ts'), root)).toBeUndefined();
    const messages = await lintAs('src/extras/probe.ts', 'export const a = 1;');
    expect(only(messages, 'tevah/layers')).toHaveLength(1);
  });

  it('refuses an import of a folder under src/ that is not a layer, even from app', () => {
    expect(checkImport('../extras/a.ts', file('src/app/a.ts'), root)).toBeDefined();
    expect(checkImport('../extras/a.ts', file('src/ui/a.ts'), root)).toBeDefined();
  });

  it('works when ESLint runs from a subfolder of the repository', async () => {
    const code = "import { x } from '../render/index.ts';\nexport const a = x;";
    for (const cwd of [join(root, 'src', 'ui'), join(root, 'tools')]) {
      const messages = await lintAs('src/ui/probe.ts', code, cwd);
      expect(only(messages, 'tevah/layers'), cwd).toHaveLength(1);
    }
  });
});

describe('src/sim guards (step 1b, point 7)', () => {
  const sim = (code: string) => lintAs('src/sim/probe.ts', code);

  it.each([
    ['globalThis.Math', 'export const a = globalThis.Math.random();'],
    ['globalThis["Math"]', "export const a = globalThis['Math'];"],
    ['an alias of Math', 'const M = Math;\nexport const a = M.random();'],
    ['a destructured random', 'const { random } = Math;\nexport const a = random();'],
    ['Reflect.get(Math)', "export const a = Reflect.get(Math, 'random');"],
    ['Math passed on', 'export const a = [Math];'],
    ['Math["random"]', "export const a = Math['random']();"],
    ['Math.random', 'export const a = Math.random();'],
    ['Intl.DateTimeFormat', "export const a = new Intl.DateTimeFormat('en').format();"],
    ['eval', "export const a = eval('1');"],
    ['indirect eval', "export const a = (0, eval)('1');"],
    ['new Function', "export const a = new Function('return 1');"],
    ['Function()', "export const a = Function('return 1');"],
    ['an alias of Function', "const F = Function;\nexport const a = F('return 1');"],
    ['self and global', 'export const a = [self, global];'],
    ['crypto', 'export const a = crypto.getRandomValues(new Uint8Array(1));'],
  ])('fails %s', async (_name, code) => {
    expect((await sim(code)).length).toBeGreaterThan(0);
  });

  it.each([
    'export const a = Math.floor(2.5) + Math.max(1, 2) + Math.PI;',
    'export const a = Math.imul(3, 5);',
    'export const f = (n: number): number => Math.trunc(n);',
    'export const o = { Math: 1, Function: 2 };\nexport const p = o.Math + o.Function;',
  ])('accepts %s', async (code) => {
    expect(await sim(code)).toEqual([]);
  });

  it('covers .js and .mjs files too', async () => {
    for (const name of ['probe.js', 'probe.mjs']) {
      const messages = await lintAs(`src/sim/${name}`, 'export const a = Math.random();');
      expect(messages.length, name).toBeGreaterThan(0);
    }
  });
});

describe('no network anywhere in src/ (step 1b, point 7)', () => {
  const app = (code: string, path = 'src/app/probe.ts') => lintAs(path, code);

  it.each([
    "export const a = fetch('/x');",
    "export const a = window.fetch('/x');",
    "export const a = globalThis['fetch']('/x');",
    "export const a = new XMLHttpRequest();",
    "export const a = new WebSocket('wss://x');",
    "export const a = new EventSource('/x');",
    "export const a = navigator.sendBeacon('/x');",
    "export const a = () => import('https://example.com/x.js');",
    'export const a = () => import(`http://example.com/x.js`);',
    "export const a = () => import('//example.com/x.js');",
    "import x from 'https://example.com/x.js';\nexport const a = x;",
  ])('fails %s', async (code) => {
    expect(only(await app(code), 'tevah/no-network').length).toBeGreaterThan(0);
  });

  it('applies in every folder of src/ and in .js and .mjs files', async () => {
    for (const path of ['src/ui/probe.ts', 'src/render/probe.ts', 'src/art/probe.ts', 'src/app/probe.js', 'src/app/probe.mjs']) {
      expect(only(await app("export const a = fetch('/x');", path), 'tevah/no-network').length, path).toBeGreaterThan(0);
    }
  });

  it('accepts code without network use', async () => {
    expect(await app("export const a = () => import('./other.ts');\nexport const f = { fetch: 1 };")).toEqual([]);
  });
});

describe('no text on the canvas (step 1b, point 2)', () => {
  const render = (code: string, path = 'src/render/probe.ts') => lintAs(path, code);
  const bad = (messages: string[]) => only(messages, 'tevah/no-canvas-text');

  it.each([
    "import { Text } from 'pixi.js';\nexport const a = new Text();",
    "import { BitmapText } from 'pixi.js';\nexport const a = BitmapText;",
    "import { HTMLText } from 'pixi.js';\nexport const a = HTMLText;",
    "import { SplitText } from 'pixi.js';\nexport const a = SplitText;",
    "import { Text as Label } from 'pixi.js';\nexport const a = Label;",
    "import * as PIXI from 'pixi.js';\nexport const a = new PIXI.Text();",
    "import * as PIXI from 'pixi.js';\nconst { Text } = PIXI;\nexport const a = Text;",
    "export { Text } from 'pixi.js';",
    "export * from 'pixi.js';",
    "import { Text } from '@pixi/text';\nexport const a = Text;",
    "export const a = () => import('pixi.js');",
    'export const a = (c: CanvasRenderingContext2D) => c.fillText("x", 0, 0);',
    'export const a = (c: CanvasRenderingContext2D) => c.strokeText("x", 0, 0);',
    'export const a = (c: CanvasRenderingContext2D) => c["fillText"]("x", 0, 0);',
    'export const a = (c: CanvasRenderingContext2D) => { const { fillText } = c; return fillText; };',
  ])('fails %s', async (code) => {
    expect(bad(await render(code)).length).toBeGreaterThan(0);
  });

  it('applies everywhere in src/ except src/render/label.ts', async () => {
    const code = 'export const a = (c: CanvasRenderingContext2D) => c.fillText("x", 0, 0);';
    for (const path of ['src/render/other.ts', 'src/ui/probe.ts', 'src/art/probe.ts', 'src/app/probe.ts', 'src/app/probe.js']) {
      expect(bad(await render(code, path)).length, path).toBeGreaterThan(0);
    }
    expect(bad(await render(code, 'src/render/label.ts'))).toEqual([]);
  });

  it('accepts the other PixiJS classes and measureText', async () => {
    const code = "import { Container, Graphics } from 'pixi.js';\nexport const a = [Container, Graphics];\nexport const m = (c: CanvasRenderingContext2D) => c.measureText('x');";
    expect(bad(await render(code))).toEqual([]);
  });
});
