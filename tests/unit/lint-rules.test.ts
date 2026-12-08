import { ESLint } from 'eslint';
import { describe, expect, it } from 'vitest';
import { checkImport } from '../../tools/eslint-rules/layers.ts';

const root = process.cwd();
const file = (path: string) => `${root}/${path}`;

describe('layer rule (docs/development.md, "What may import what")', () => {
  const ok = (from: string, spec: string) => expect(checkImport(spec, file(from), root)).toBeUndefined();
  const bad = (from: string, spec: string) => expect(checkImport(spec, file(from), root)).toBeDefined();

  it('lets each layer import what the table allows', () => {
    ok('src/sim/a.ts', './b.ts');
    ok('src/sim/data/a.ts', '../index.ts');
    ok('src/content/a.ts', '../sim/index.ts');
    ok('src/i18n/a.ts', '../lang/en/ui.json');
    ok('src/i18n/a.ts', '../content/index.ts');
    ok('src/i18n/a.ts', '../sim/index.ts');
    ok('src/art/a.ts', 'pixi.js');
    ok('src/render/a.ts', '../art/index.ts');
    ok('src/render/a.ts', '../i18n/index.ts');
    ok('src/ui/a.ts', '../i18n/index.ts');
    ok('src/ui/a.ts', '../content/index.ts');
    ok('src/ui/a.ts', '../app/controller-interface.ts');
    ok('src/ui/a.ts', '../app/rt-interface.ts');
    ok('src/app/a.ts', '../render/index.ts');
    ok('src/app/a.ts', '../ui/index.ts');
    ok('tools/campaign/a.ts', '../../src/sim/index.ts');
    ok('tools/campaign/a.ts', 'node:fs');
  });

  it('refuses the rest', () => {
    bad('src/sim/a.ts', '../content/index.ts');
    bad('src/sim/a.ts', '../../tools/x.ts');
    bad('src/sim/a.ts', 'pixi.js');
    bad('src/sim/a.ts', 'node:fs');
    bad('src/content/a.ts', '../i18n/index.ts');
    bad('src/i18n/a.ts', '../ui/index.ts');
    bad('src/art/a.ts', '../ui/index.ts');
    bad('src/audio/a.ts', '../render/index.ts');
    bad('src/render/a.ts', '../ui/index.ts');
    bad('src/render/a.ts', '../app/main.ts');
    bad('src/ui/a.ts', '../render/index.ts');
    bad('src/ui/a.ts', 'pixi.js');
    bad('src/ui/a.ts', '../app/main.ts');
    bad('src/ui/a.ts', '../art/index.ts');
    bad('tools/campaign/a.ts', '../../src/content/index.ts');
    bad('tools/campaign/a.ts', '../../src/sim/data/rules.ts');
  });

  it('lets other layers reach src/sim through its index only', () => {
    ok('src/ui/a.ts', '../sim/index.ts');
    ok('src/ui/a.ts', '../sim/index');
    bad('src/ui/a.ts', '../sim/data/rules.ts');
    bad('src/app/a.ts', '../sim/state.ts');
  });
});

describe('ESLint on the real configuration', () => {
  const lint = async (path: string, code: string) => {
    const eslint = new ESLint({ cwd: root });
    const [result] = await eslint.lintText(code, { filePath: file(path) });
    return (result?.messages ?? []).map((m) => `${m.ruleId}: ${m.message}`);
  };

  it('forbids Math.random, Date, timers, DOM and outside imports in src/sim', async () => {
    const code = [
      'export const a = Math.random();',
      'export const b = new Date();',
      'export const c = Date.now();',
      'setTimeout(() => {}, 1);',
      'setInterval(() => {}, 1);',
      'export const d = performance.now();',
      'export const e = document.title;',
      'export const f = globalThis.Date;',
      "import { t } from '../i18n/index.ts';",
      'export const g = t;',
    ].join('\n');
    const messages = await lint('src/sim/probe.ts', code);
    expect(messages.filter((m) => m.startsWith('no-restricted-properties')).length).toBeGreaterThanOrEqual(2);
    expect(messages.filter((m) => m.startsWith('no-restricted-globals')).length).toBeGreaterThanOrEqual(6);
    expect(messages.some((m) => m.startsWith('tevah/layers'))).toBe(true);
  });

  it('allows the same code outside src/sim', async () => {
    const messages = await lint('src/app/probe.ts', 'export const a = Math.random();\nexport const b = new Date();');
    expect(messages).toEqual([]);
  });

  it('accepts clean simulation code', async () => {
    expect(await lint('src/sim/probe.ts', "import { x } from './other.ts';\nexport const y = x + 1;")).toEqual([]);
  });
});
