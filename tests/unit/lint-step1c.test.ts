import { Linter } from 'eslint';
import { join } from 'node:path';
import { afterAll, describe, expect, it } from 'vitest';
import { checkImport } from '../../tools/eslint-rules/layers.ts';
import skips from '../../tools/eslint-rules/skips.ts';
import { lintAs, makeRepo, removeRepo } from './helpers.ts';

const only = (messages: string[], rule: string) => messages.filter((m) => m.startsWith(`${rule}:`));
const root = process.cwd();

describe('src/sim guards (step 1c, point 4)', () => {
  const sim = (code: string, path = 'src/sim/probe.ts') => lintAs(path, code);

  it.each([
    ['the Function constructor through .constructor', "export const a = (() => 1).constructor('return 1');"],
    ['the Function constructor through a chain', "export const a = [].constructor.constructor('return 1');"],
    ['constructor as a string key', "export const a = (() => 1)['constructor']('return 1');"],
    ['constructor through Reflect.get', "export const a = Reflect.get(() => 1, 'constructor');"],
    ['a destructured constructor', "const { constructor: F } = () => 1;\nexport const a = F;"],
    ['__proto__', 'export const a = ({}).__proto__;'],
    ['Temporal', 'export const a = Temporal.Now.instant();'],
    ['WeakRef', 'export const a = new WeakRef({});'],
    ['FinalizationRegistry', 'export const a = new FinalizationRegistry(() => {});'],
    ['localeCompare', "export const a = 'a'.localeCompare('b');"],
    ['toLocaleString', 'export const a = (1).toLocaleString();'],
    ['toLocaleLowerCase', "export const a = 'A'.toLocaleLowerCase();"],
    ['toLocaleUpperCase', "export const a = 'a'.toLocaleUpperCase();"],
    ['toLocaleDateString', 'export const a = [1].map((n) => n.toLocaleDateString());'],
    ['a destructured localeCompare', "const { localeCompare } = 'a';\nexport const a = localeCompare;"],
    ['Intl', "export const a = new Intl.NumberFormat('en').format(1);"],
    ['Intl as a type of its own name', "export const a = Intl.Collator;"],
  ])('fails %s', async (_name, code) => {
    expect((await sim(code)).length).toBeGreaterThan(0);
  });

  it('accepts a class with a constructor method, and comparison by code point', async () => {
    expect(await sim('export class A {\n  constructor(readonly n: number) {}\n}\nexport const lt = (a: string, b: string): boolean => a < b;')).toEqual([]);
  });

  it.each(['probe.mts', 'probe.cts', 'probe.tsx', 'probe.jsx'])('refuses a file %s under src/', async (name) => {
    for (const folder of ['src/sim', 'src/ui']) {
      expect((await lintAs(`${folder}/${name}`, 'export const a = 1;')).length, `${folder}/${name}`).toBeGreaterThan(0);
    }
  });
});

describe('no network from tools and tests (step 1c, point 5)', () => {
  const net = async (code: string, path: string) => only(await lintAs(path, code), 'tevah/no-network');
  const tool = (code: string) => net(code, 'tools/probe/index.ts');
  const test = (code: string) => net(code, 'tests/e2e/probe.spec.ts');

  it.each([
    "export const a = fetch('https://example.com/x');",
    "export const a = fetch('//example.com/x');",
    'export const a = (u: string) => fetch(u);',
    "export const a = new WebSocket('wss://example.com');",
    "export const a = new XMLHttpRequest();",
    "export const a = (page: { goto(u: string): void }) => page.goto('https://example.com/');",
    "export const a = (page: { goto(u: string): void }, host: string) => page.goto(`https://${host}/`);",
    "import https from 'node:https';\nexport const a = https;",
    "import axios from 'axios';\nexport const a = axios;",
    "import { execSync } from 'node:child_process';\nexport const a = execSync('curl -s https://example.com/x');",
    "import { spawnSync } from 'node:child_process';\nexport const a = spawnSync('wget', ['https://example.com/x']);",
    "export const a = (request: { get(u: string): void }) => request.get('https://example.com');",
    "export const a = window.open('https://example.com');",
    "export const a = new Worker('https://example.com/w.js');",
  ])('fails %s, in tools and in tests', async (code) => {
    expect((await tool(code)).length, 'tools').toBeGreaterThan(0);
    expect((await test(code)).length, 'tests').toBeGreaterThan(0);
  });

  it('accepts local and relative addresses', async () => {
    const code = [
      "export const a = fetch('http://127.0.0.1:4173/');",
      'export const b = (port: number) => fetch(`http://localhost:${port}/x`);',
      "export const c = (page: { goto(u: string): void }) => page.goto('http://127.0.0.1:4174/?lang=xx');",
      "export const d = (page: { goto(u: string): void }, q: string) => page.goto(`/?nosave=1&${q}`);",
      "export const e = fetch('/relative');",
      "export const f = fetch('http://[::1]:8000/');",
    ].join('\n');
    expect(await tool(code)).toEqual([]);
    expect(await test(code)).toEqual([]);
  });

  it('names CONTRIBUTING section 1 for a request to jw.org or wol.jw.org, anywhere', async () => {
    const calls = [
      "export const a = (page: { goto(u: string): void }) => page.goto('https://wol.jw.org/en/wol/binav/r1/lp-e/nwtsty');",
      "export const a = fetch('https://www.jw.org/en/');",
      "export const a = (page: { goto(u: string): void }) => page.goto('wol.jw.org/de');",
      "import { execSync } from 'node:child_process';\nexport const a = execSync('node -e 1 https://wol.jw.org/x');",
    ];
    for (const path of ['tools/probe/index.ts', 'tests/e2e/probe.spec.ts', 'tests/unit/probe.test.ts', 'playwright.config.ts', 'src/ui/probe.ts', 'src/content/probe.ts', 'src/app/probe.ts']) {
      for (const code of calls) {
        const found = (await lintAs(path, code)).filter((m) => m.startsWith('tevah/no-network:'));
        expect(found.length, `${path}: ${code}`).toBeGreaterThan(0);
        expect(found.join('\n'), `${path}: ${code}`).toContain('CONTRIBUTING section 1');
      }
    }
  });
});

describe('no network in src/, more ways (step 1c, point 5)', () => {
  const src = async (code: string, path = 'src/ui/probe.ts') => only(await lintAs(path, code), 'tevah/no-network');

  it.each([
    "export const a = () => { new Image().src = 'https://example.com/a.png'; };",
    "export const a = (i: HTMLImageElement) => { i.src = 'https://example.com/a.png'; };",
    "export const a = (l: HTMLLinkElement) => { l.href = '//example.com/a.css'; };",
    "export const a = (i: HTMLElement) => i.setAttribute('src', 'https://example.com/a.png');",
    "export const a = { src: 'https://example.com/a.png' };",
    "export const a = new Worker('https://example.com/w.js');",
    "export const a = new SharedWorker('//example.com/w.js');",
    "export const a = () => navigator.serviceWorker.register('/sw.js');",
    "export const a = () => window.open('https://example.com');",
    "export const a = (img: HTMLImageElement, host: string) => { img.src = `https://${host}/a.png`; };",
    "export const a = (el: HTMLAnchorElement) => { el.href = 'https://wol.jw.org/en'; };",
    "export const a = () => window.open('https://wol.jw.org/en');",
  ])('fails %s', async (code) => {
    expect((await src(code)).length).toBeGreaterThan(0);
  });

  it('accepts a local source, a worker built from a file of the project, and plain links', async () => {
    expect(
      await src(
        [
          "export const a = (i: HTMLImageElement) => { i.src = './a.png'; };",
          "export const b = new Worker(new URL('./w.ts', import.meta.url));",
          "export const c = (el: HTMLAnchorElement) => { el.href = '#top'; };",
        ].join('\n'),
        'src/app/probe.ts',
      ),
    ).toEqual([]);
  });

  it('allows the link that the player opens, built in src/content, and nowhere else', async () => {
    const code = "export const a = (el: HTMLAnchorElement) => { el.href = 'https://wol.jw.org/en/wol/binav/r1/lp-e/nwtsty'; };\nexport const b = { href: 'https://www.jw.org/en/' };";
    expect(await src(code, 'src/content/links.ts')).toEqual([]);
    expect((await src(code, 'src/ui/links.ts')).length).toBeGreaterThan(0);
    // The exception is for links; a request is not a link.
    expect((await src("export const a = fetch('https://wol.jw.org/en');", 'src/content/links.ts')).length).toBeGreaterThan(0);
    expect((await src("export const a = (i: HTMLImageElement) => { i.src = 'https://wol.jw.org/a.png'; };", 'src/content/links.ts')).length).toBeGreaterThan(0);
  });
});

describe('no text on the canvas, computed access (step 1c, point 6)', () => {
  const bad = async (code: string, path = 'src/render/probe.ts') => only(await lintAs(path, code), 'tevah/no-canvas-text');

  it.each([
    'export const a = (ctx: CanvasRenderingContext2D, k: string) => ctx[k];',
    'export const a = (c: OffscreenCanvasRenderingContext2D, k: string) => c[k];',
    "export const a = (cv: HTMLCanvasElement, k: string) => { const g = cv.getContext('2d'); return g?.[k as 'font']; };",
    "export const a = (cv: HTMLCanvasElement, k: string) => { const g = cv.getContext('2d'); const h = g; return h?.[k as 'font']; };",
    "import * as PIXI from 'pixi.js';\nexport const a = (k: string) => (PIXI as Record<string, unknown>)[k];",
    "import PIXI from 'pixi.js';\nexport const a = (k: string) => PIXI[k as 'Container'];",
    'export const a = (ctx: CanvasRenderingContext2D, k: string) => { const { [k as \'font\']: x } = ctx; return x; };',
    'export const a = (ctx: CanvasRenderingContext2D, k: string) => Reflect.get(ctx, k);',
    "import { SplitBitmapText } from 'pixi.js';\nexport const a = SplitBitmapText;",
    "import * as PIXI from 'pixi.js';\nexport const a = PIXI.SplitBitmapText;",
    "import { CanvasTextSystem } from 'pixi.js';\nexport const a = CanvasTextSystem;",
  ])('fails %s', async (code) => {
    expect((await bad(code)).length).toBeGreaterThan(0);
  });

  it('refuses it in every folder of src/ but allows it in src/render/label.ts', async () => {
    const code = 'export const a = (ctx: CanvasRenderingContext2D, k: string) => ctx[k];';
    for (const path of ['src/ui/probe.ts', 'src/art/probe.ts', 'src/app/probe.ts']) expect((await bad(code, path)).length, path).toBeGreaterThan(0);
    expect(await bad(code, 'src/render/label.ts')).toEqual([]);
  });

  it('accepts a named member, an array index and an unrelated computed key', async () => {
    const code = [
      "export const a = (ctx: CanvasRenderingContext2D) => ctx.measureText('x');",
      "export const b = (ctx: CanvasRenderingContext2D) => ctx['measureText']('x');",
      'export const c = (xs: number[], i: number) => xs[i];',
      'export const d = (o: Record<string, number>, k: string) => o[k];',
    ].join('\n');
    expect(await bad(code)).toEqual([]);
  });
});

describe('skipped tests fail lint (step 1c, point 9)', () => {
  const progress = makeRepo({ 'docs/progress.md': '# Progress\n\n## 2026-12-05 · Step 9: a slow test\n\nOpen question: the storage test needs a real browser.\n' });
  afterAll(() => removeRepo(progress));

  const lint = (code: string): string[] => {
    const linter = new Linter({ cwd: progress, configType: 'flat' });
    const messages = linter.verify(
      code,
      [{ files: ['**/*.js'], plugins: { tevah: { rules: { 'no-skipped-tests': skips as never } } }, rules: { 'tevah/no-skipped-tests': ['error', { root: progress }] }, languageOptions: { ecmaVersion: 2023, sourceType: 'module' } }],
      { filename: 'probe.test.js' },
    );
    return messages.map((m) => m.message);
  };

  it.each([
    "it.skip('a', () => {});",
    "it.todo('a');",
    "it.skipIf(true)('a', () => {});",
    "it.runIf(false)('a', () => {});",
    "describe.skip('a', () => {});",
    "describe.skipIf(true)('a', () => {});",
    "test.skip('a', () => {});",
    "test.fixme('a', () => {});",
    "test.describe.skip('a', () => {});",
    "test.describe.fixme('a', () => {});",
    "test('a', ({}, testInfo) => { testInfo.skip(true, 'no'); });",
    "xit('a', () => {});",
    "xdescribe('a', () => {});",
  ])('fails %s', (code) => {
    expect(lint(code).length).toBeGreaterThan(0);
  });

  it('fails an alias of the test function', () => {
    expect(lint("import { it as check } from 'vitest';\ncheck.skip('a', () => {});").length).toBeGreaterThan(0);
    expect(lint("import { test as spec } from './fixtures.ts';\nspec.skip('a', () => {});").length).toBeGreaterThan(0);
  });

  it('accepts a test that runs', () => {
    expect(lint("it('a', () => {});\ndescribe('b', () => { test('c', () => {}); });\nconst o = { skip: 1 };\nexport const n = o.skip;")).toEqual([]);
  });

  it('allows one skip with a comment on the line before that names an entry of docs/progress.md', () => {
    expect(lint('// allowed skip, docs/progress.md: "Step 9: a slow test"\nit.skip(\'a\', () => {});')).toEqual([]);
    // an entry that is not in the file, no entry, a blank line between, and the comment on the same line
    expect(lint('// allowed skip, docs/progress.md: "No such entry in there"\nit.skip(\'a\', () => {});')).toHaveLength(1);
    expect(lint("// it is slow\nit.skip('a', () => {});")).toHaveLength(1);
    expect(lint('// allowed skip, docs/progress.md: "Step 9: a slow test"\n\nit.skip(\'a\', () => {});')).toHaveLength(1);
    expect(lint('it.skip(\'a\', () => {}); // allowed skip, docs/progress.md: "Step 9: a slow test"')).toHaveLength(1);
  });

  it('is on in the repository configuration', async () => {
    expect(only(await lintAs('tests/unit/probe.test.ts', "it.skip('a', () => {});"), 'tevah/no-skipped-tests')).toHaveLength(1);
    expect(only(await lintAs('tests/e2e/probe.spec.ts', "test.fixme('a', () => {});"), 'tevah/no-skipped-tests')).toHaveLength(1);
  });
});

describe('import.meta.env is read in one file (step 1c, point 8)', () => {
  const env = async (code: string, path: string) => only(await lintAs(path, code), 'tevah/no-import-meta-env');

  it('refuses it everywhere but src/i18n/index.ts', async () => {
    const code = 'export const a = import.meta.env.DEV;';
    for (const path of ['src/app/probe.ts', 'src/ui/probe.ts', 'src/i18n/other.ts', 'tools/probe/index.ts', 'tests/unit/probe.test.ts']) {
      expect((await env(code, path)).length, path).toBe(1);
    }
    expect(await env(code, 'src/i18n/index.ts')).toEqual([]);
  });

  it('refuses it written another way', async () => {
    expect((await env("export const a = import.meta['env'];", 'src/app/probe.ts')).length).toBe(1);
    expect((await env('const m = import.meta;\nexport const a = m;', 'src/app/probe.ts')).length).toBe(1);
    expect((await env('export const { env } = import.meta;', 'src/app/probe.ts')).length).toBe(1);
  });

  it('still allows the properties that are not build flags', async () => {
    expect(await env("export const a = import.meta.url;\nexport const b = import.meta.glob('./*.ts');\nexport const c = import.meta.dirname;", 'src/app/probe.ts')).toEqual([]);
  });
});

describe('suppressions need a reason (step 1c, point 10)', () => {
  const ban = async (code: string) => only(await lintAs('src/app/probe.ts', code), '@typescript-eslint/ban-ts-comment');

  it('refuses @ts-expect-error and @ts-ignore without a reason', async () => {
    expect(await ban('// @ts-expect-error\nexport const a: number = "x";')).toHaveLength(1);
    expect(await ban('// @ts-ignore\nexport const a: number = "x";')).toHaveLength(1);
    expect(await ban('// @ts-expect-error: x\nexport const a: number = "x";')).toHaveLength(1);
  });

  it('accepts them with a reason on the same line, and @ts-nocheck never', async () => {
    expect(await ban('// @ts-expect-error: the value is checked at run time by the caller\nexport const a: number = "x";')).toEqual([]);
    expect(await ban('// @ts-ignore: the library types this wrongly, see its issue 12\nexport const a: number = "x";')).toEqual([]);
    expect(await ban('// @ts-nocheck: because\nexport const a = 1;')).toHaveLength(1);
  });
});

describe('layer rule: absolute paths, URLs and workers (step 1c, point 10)', () => {
  const layers = async (code: string, path = 'src/ui/probe.ts') => only(await lintAs(path, code), 'tevah/layers');

  it('checks an absolute /src/... import path like any other import', async () => {
    expect(checkImport('/src/render/index.ts', join(root, 'src/ui/a.ts'), root)).toBeDefined();
    expect(checkImport('/src/i18n/index.ts', join(root, 'src/ui/a.ts'), root)).toBeUndefined();
    expect(checkImport('/src/sim/data/rules.ts', join(root, 'src/ui/a.ts'), root)).toBeDefined();
    expect(checkImport(join(root, 'src/render/index.ts'), join(root, 'src/ui/a.ts'), root)).toBeDefined();
    expect(await layers("import { x } from '/src/render/index.ts';\nexport const a = x;")).toHaveLength(1);
    expect(await layers("export const a = () => import('/src/render/index.ts');")).toHaveLength(1);
    expect(await layers("import { x } from '/src/i18n/index.ts';\nexport const a = x;")).toEqual([]);
  });

  it('checks new URL(..., import.meta.url) and new Worker like an import', async () => {
    expect(await layers("export const a = new URL('../render/x.ts', import.meta.url);")).toHaveLength(1);
    expect(await layers("export const a = new Worker(new URL('../render/w.ts', import.meta.url));")).toHaveLength(1);
    expect(await layers("export const a = new Worker('../render/w.ts');")).toHaveLength(1);
    expect(await layers("export const a = new SharedWorker('/src/render/w.ts');")).toHaveLength(1);
    expect(await layers('export const a = (p: string) => new URL(p, import.meta.url);')).toHaveLength(1);
    expect(await layers("export const a = new Worker(new URL('../i18n/w.ts', import.meta.url));")).toEqual([]);
    expect(await layers("export const a = new URL('https://example.com/x', 'https://example.com');")).toEqual([]);
  });
});
