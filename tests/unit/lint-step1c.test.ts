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
      { filename: 'tests/unit/probe.test.js' },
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

describe('step 1c follow-up: ordinary accidents', () => {
  const only2 = (messages: string[], rule: string) => messages.filter((m) => m.startsWith(`${rule}:`));

  it('refuses the marker characters in a literal outside src/i18n/index.ts', async () => {
    for (const code of ["export const a = '⟦Gold⟧';", 'export const a = `⟪${1}⟫`;', "export const a = '⟧';"]) {
      expect(only2(await lintAs('src/ui/probe.ts', code), 'tevah/no-marker-characters'), code).not.toEqual([]);
    }
    expect(only2(await lintAs('src/i18n/index.ts', "export const a = '⟦';"), 'tevah/no-marker-characters')).toEqual([]);
    expect(only2(await lintAs('src/ui/probe.ts', "export const a = 'plain';"), 'tevah/no-marker-characters')).toEqual([]);
  });

  it('wants test and expect in tests/e2e from the fixture, not from Playwright', async () => {
    const fixture = (code: string, path = 'tests/e2e/probe.spec.ts') => lintAs(path, code).then((m) => only2(m, 'tevah/fixture-only'));
    expect(await fixture("import { test } from '@playwright/test';\nexport const a = test;")).toHaveLength(1);
    expect(await fixture("import { test as base, expect } from '@playwright/test';\nexport const a = [base, expect];")).toHaveLength(2);
    expect(await fixture("import * as pw from '@playwright/test';\nexport const a = pw;")).toHaveLength(1);
    expect(await fixture("import pw from '@playwright/test';\nexport const a = pw;")).toHaveLength(1);
    expect(await fixture("export { test } from '@playwright/test';")).toHaveLength(1);
    expect(await fixture("export const a = () => import('@playwright/test');")).toHaveLength(1);
    expect(await fixture("import { test } from './fixtures.ts';\nimport type { Page } from '@playwright/test';\nimport { chromium } from '@playwright/test';\nexport const a = [test, chromium];")).toEqual([]);
    expect(await fixture("import { test, expect } from '@playwright/test';\nexport const a = [test, expect];", 'tests/e2e/fixtures.ts')).toEqual([]);
    expect(await fixture("import { expect } from '@playwright/test';\nexport const a = expect;", 'tests/e2e/pseudo-check.ts')).toEqual([]);
  });

  it('refuses a literal that names jw.org, also when it is only put in a variable', async () => {
    const code = "export const u = 'https://wol.jw.org/en/wol/binav/r1/lp-e/nwtsty';\nexport const go = (page: { goto(u: string): void }) => page.goto(u);";
    for (const path of ['src/ui/probe.ts', 'src/app/probe.ts', 'tools/probe/index.ts', 'tests/e2e/probe.spec.ts', 'playwright.config.ts']) {
      expect(only2(await lintAs(path, code), 'tevah/no-network').length, path).toBeGreaterThan(0);
    }
    expect(only2(await lintAs('tools/probe/index.ts', 'export const u = `https://wol.jw.org/${1}`;'), 'tevah/no-network').length).toBeGreaterThan(0);
    for (const path of ['src/content/links.ts', 'tests/unit/links.test.ts']) {
      expect(only2(await lintAs(path, "export const u = 'https://wol.jw.org/en';"), 'tevah/no-network'), path).toEqual([]);
    }
    expect(only2(await lintAs('tests/e2e/probe.spec.ts', "export const u = 'https://example.com/';"), 'tevah/no-network')).toEqual([]);
  });

  it('refuses skip, fixme and fail on any identifier inside tests/, and it.fails', async () => {
    const skipped = async (code: string, path = 'tests/e2e/probe.spec.ts') => only2(await lintAs(path, code), 'tevah/no-skipped-tests');
    expect(await skipped("export const a = (ctx: { skip(): void }) => ctx.skip();")).toHaveLength(1);
    expect(await skipped("export const a = (info: { fixme(): void }) => info.fixme();")).toHaveLength(1);
    expect(await skipped("export const a = (x: { fail(): void }) => x.fail();", 'tests/unit/probe.test.ts')).toHaveLength(1);
    expect(await skipped("it.fails('a', () => {});", 'tests/unit/probe.test.ts')).toHaveLength(1);
    expect(await skipped("export const a = (ctx: { skip(): void }) => ctx.skip();", 'src/app/probe.ts')).toEqual([]);
    expect(await skipped('export const a = (o: { skip: number }) => o.skip;')).toEqual([]);
  });
});

describe('step 29e: a text shown as written comes from the generated credits data only (tools/eslint-rules/as-written.ts)', () => {
  const rule = (messages: string[]) => messages.filter((m) => m.startsWith('tevah/as-written:'));
  const I18N = "import { asWritten } from '../../i18n/index.ts';\n";
  const forged = {
    // 3. a cast to a branded type, in any shape
    'as AsWritten': "import type { AsWritten } from '../../i18n/index.ts';\nexport const a = 'Our own sentence.' as unknown as AsWritten;",
    '<AsWritten>': "import type { AsWritten } from '../../i18n/index.ts';\nexport const a = <AsWritten>'x';",
    'as readonly AsWritten[]': "import type { AsWritten } from '../../i18n/index.ts';\nexport const a = ['x'] as readonly AsWritten[];",
    'as CreditsData': "import type { CreditsData } from './types.ts';\nexport const a = JSON.parse('{}') as CreditsData;",
    'as CreditWork | null': "import type { CreditWork } from './types.ts';\nexport const a = {} as CreditWork | null;",
    'as Array<CreditLibrary>': "import type { CreditLibrary } from './types.ts';\nexport const a = [] as Array<CreditLibrary>;",
    'as T.CreditLicence': "import type * as T from './types.ts';\nexport const a = {} as T.CreditLicence;",
    'an alias at the import': "import type { AsWritten as Aw } from '../../i18n/index.ts';\nexport const a = 'x' as unknown as Aw;",
    // 1. at the call
    'as never in the call': `${I18N}export const a = asWritten('Our own sentence.' as never);`,
    'as never deep in the call': `${I18N}const o = { a: 'x' };\nexport const a = asWritten((o as never as { a: never }).a);`,
    'satisfies in the call': `${I18N}const o = { a: 'x' as never };\nexport const a = asWritten((o satisfies object).a);`,
    'a non-null ! in the call': `${I18N}const o: { a?: never } = {};\nexport const a = asWritten(o.a!);`,
    'a literal in the call': `${I18N}// @ts-expect-error -- a string is not the brand, but the rule must say so too\nexport const a = asWritten('x');`,
    'a call in the call': `${I18N}const f = (): never => { throw new Error(); };\nexport const a = asWritten(f());`,
    'a renamed asWritten': "import { asWritten as w } from '../../i18n/index.ts';\nexport const a = w('x' as never);",
    // 2. handed on as a value
    'asWritten handed on': `${I18N}const show = asWritten;\nexport const a = show;`,
    // 4. a type that names the brand through another name
    'Parameters<typeof asWritten>': `${I18N}type Named = Parameters<typeof asWritten>[0];\nexport const a = 'x' as unknown as Named;\nexport const b = asWritten;`,
    'an alias of AsWritten': "import type { AsWritten } from '../../i18n/index.ts';\ntype Named = AsWritten;\nexport const a = 'x' as unknown as Named;",
    'typeof asWritten elsewhere in a type': `${I18N}export const a = (f: typeof asWritten) => f;`,
  };

  it('refuses each form in the credits\' folder and elsewhere', async () => {
    for (const [name, code] of Object.entries(forged)) {
      expect(rule(await lintAs('src/ui/credits/screen-probe.ts', code)), name).not.toEqual([]);
      expect(rule(await lintAs('src/ui/play/probe.ts', code)), name).not.toEqual([]);
    }
  });

  it('refuses any type assertion but as const in the credits\' folder, and lets one pass elsewhere', async () => {
    for (const code of ["export const a = 'x' as string;", 'export const a = 1 as unknown as number;', 'const o: { a?: number } = {};\nexport const a = o.a!;', "export const a = { b: 1 } satisfies object;"]) {
      expect(rule(await lintAs('src/ui/credits/screen-probe.ts', code)), code).not.toEqual([]);
      expect(rule(await lintAs('src/ui/play/probe.ts', code)), code).toEqual([]);
    }
    expect(rule(await lintAs('src/ui/credits/screen-probe.ts', "export const a = ['x'] as const;"))).toEqual([]);
  });

  it('lets a plain read of the generated data pass, and the generated module and the tests cast', async () => {
    const plain = `${I18N}import { CREDITS } from './data.ts';\nexport const a = CREDITS.works.map((work) => asWritten(work.by));\nexport const b = asWritten(CREDITS.libraries[0].licenceText);`;
    expect(rule(await lintAs('src/ui/credits/screen-probe.ts', plain))).toEqual([]);
    expect(rule(await lintAs('src/ui/credits/data.ts', "import type { CreditsData } from './types.ts';\nexport const CREDITS = {} as unknown as CreditsData;"))).toEqual([]);
    expect(rule(await lintAs('tests/unit/ui/probe.test.ts', "import type { CreditsData } from '../../../src/ui/credits/types.ts';\nexport const a = {} as CreditsData;"))).toEqual([]);
    // The files that define the brand and the types name them in their types.
    expect(rule(await lintAs('src/ui/credits/types.ts', "import type { AsWritten } from '../../i18n/index.ts';\nexport type Name = AsWritten;\nexport const K = ['a'] as const;"))).toEqual([]);
  });

  it('passes the real screen', async () => {
    const { readFileSync } = await import('node:fs');
    expect(rule(await lintAs('src/ui/credits/screen.ts', readFileSync('src/ui/credits/screen.ts', 'utf8')))).toEqual([]);
  });
});
