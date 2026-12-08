import { describe, expect, it } from 'vitest';
import { ALLOWED_MATH } from '../../tools/eslint-rules/sim-rt.ts';
import { lintAs } from './helpers.ts';

const only = (messages: string[], rule: string) => messages.filter((m) => m.startsWith(`${rule}:`));

describe('src/sim/rt gives the same game on every machine (tevah/sim-rt, docs/rtwp-rules.md section 16)', () => {
  const rt = async (code: string, path = 'src/sim/rt/probe.ts') => only(await lintAs(path, code), 'tevah/sim-rt');

  it.each([
    ['Math.sin', 'export const a = Math.sin(1);'],
    ['Math.cos', 'export const a = Math.cos(1);'],
    ['Math.pow', 'export const a = Math.pow(2, 3);'],
    ['Math.exp and Math.log', 'export const a = Math.exp(1) + Math.log(2);'],
    ['Math.atan2', 'export const a = Math.atan2(1, 2);'],
    ['Math.hypot', 'export const a = Math.hypot(3, 4);'],
    ['Math.PI', 'export const a = Math.PI;'],
    ["Math['sin']", "export const a = Math['sin'](1);"],
    ['the ** operator', 'export const a = (x: number): number => x ** 2;'],
    ['the **= operator', 'export const a = (x: number): number => {\n  let y = x;\n  y **= 2;\n  return y;\n};'],
  ])('fails %s', async (_name, code) => {
    expect((await rt(code)).length).toBeGreaterThan(0);
  });

  it('passes the square root and the other functions that are exact on every machine', async () => {
    expect(await rt('export const a = Math.sqrt(2);')).toEqual([]);
    const code = `export const a = [${[...ALLOWED_MATH].map((name) => `Math.${name}(1, 2)`).join(', ')}];`;
    expect(await rt(code)).toEqual([]);
    expect(await rt('export const a = (x: number): number => x * x + x / 2 - 1;')).toEqual([]);
  });

  it('holds in every file under src/sim/rt and in no other folder of src/sim', async () => {
    expect((await rt('export const a = Math.sin(1);', 'src/sim/rt/deep/probe.ts')).length).toBe(1);
    expect(await rt('export const a = Math.sin(1) + 2 ** 3;', 'src/sim/probe.ts')).toEqual([]);
  });
});
