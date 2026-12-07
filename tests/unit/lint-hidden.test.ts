import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HIDDEN_PROPERTIES, HOLDERS, RT_HOLDERS, RT_NAMESPACE } from '../../tools/eslint-rules/hidden.ts';
import { lintAs } from './helpers.ts';

const only = (messages: string[], rule: string) => messages.filter((m) => m.startsWith(`${rule}:`));
const SIM = "'../sim/index.ts'";

describe('hidden values stay hidden (tevah/hidden)', () => {
  const hiddenIn = async (path: string, code: string) => only(await lintAs(path, code), 'tevah/hidden');
  const LAYERS = ['src/ui/probe.ts', 'src/render/probe.ts', 'src/art/probe.ts', 'src/audio/probe.ts', 'src/i18n/probe.ts'];

  it('names only real exports of src/sim/index.ts', () => {
    const index = readFileSync('src/sim/index.ts', 'utf8');
    for (const name of HOLDERS) expect(new RegExp(`\\b${name}\\b`).test(index), name).toBe(true);
  });

  it('lists the properties of the full states and the names the maintainer named', () => {
    expect([...HIDDEN_PROPERTIES].sort()).toEqual(['changeAt', 'lastWarnSeason', 'lastWarnTurn', 'preparedUntil', 'safeAfter']);
    for (const name of ['GameState', 'Campaign', 'resolveSeason', 'endSeason', 'newGame', 'newCampaign', 'fixtureState', 'fixtureCampaign']) expect(HOLDERS).toContain(name);
  });

  it.each(HOLDERS)('refuses to import %s in every layer that works from the view', async (name) => {
    for (const path of LAYERS) {
      expect((await hiddenIn(path, `import { ${name} } from ${SIM};\nexport const a = ${name};`)).length, `${path} ${name}`).toBeGreaterThan(0);
    }
  });

  it.each([
    `import type { GameState } from ${SIM};\nexport type A = GameState;`,
    `import { type Campaign } from ${SIM};\nexport type A = Campaign;`,
    `import { endSeason as end } from ${SIM};\nexport const a = end;`,
    `import { GameState } from '../app/controller-interface.ts';\nexport type A = GameState;`,
    `export type { GameState } from ${SIM};`,
    `export { newGame } from ${SIM};`,
    `export * from ${SIM};`,
    `export * from '../sim';`,
    `import * as sim from ${SIM};\nexport const a = sim.resolveSeason;`,
    `import * as sim from ${SIM};\nexport type A = sim.GameState;`,
    `import * as sim from ${SIM};\nexport const { newCampaign } = sim;`,
    `export type A = import(${SIM}).GameState;`,
    `export const a = async () => { const { endSeason } = await import(${SIM}); return endSeason; };`,
  ])('refuses the whole state in other spellings: %s', async (code) => {
    expect((await hiddenIn('src/ui/probe.ts', code)).length).toBeGreaterThan(0);
  });

  it('allows the view, the id lists, the map and the question functions', async () => {
    const code = [
      `import type { PlayerView, Source, MemberId } from ${SIM};`,
      `import { playerView, getMap, MEMBERS, forecast, checkOrder, unityWord, hexIndex } from ${SIM};`,
      'export const a = [playerView, getMap, MEMBERS, forecast, checkOrder, unityWord, hexIndex];',
      'export type B = [PlayerView, Source, MemberId];',
    ].join('\n');
    for (const path of LAYERS) expect(await hiddenIn(path, code), path).toEqual([]);
  });

  it.each(HIDDEN_PROPERTIES)('refuses to read the property %s', async (name) => {
    for (const path of LAYERS) {
      expect((await hiddenIn(path, `export const a = (s: Record<string, number>) => s.${name};`)).length, `${path} .${name}`).toBe(1);
    }
    expect((await hiddenIn('src/ui/probe.ts', `export const a = (s: Record<string, number>) => s?.${name};`)).length).toBe(1);
    expect((await hiddenIn('src/ui/probe.ts', `export const a = (s: Record<string, number>) => s['${name}'];`)).length).toBe(1);
    expect((await hiddenIn('src/ui/probe.ts', `export const a = (s: Record<string, number>) => { const { ${name} } = s; return ${name}; };`)).length).toBe(1);
    expect((await hiddenIn('src/ui/probe.ts', `export const a = (s: Record<string, number>) => { const { ${name}: x } = s; return x; };`)).length).toBe(1);
    expect((await hiddenIn('src/ui/probe.ts', `export type A = { ${name}: number }['${name}'];`)).length).toBe(1);
  });

  it('allows what PlayerView has: the unity word and prepared.violence', async () => {
    const code = [
      `import type { PlayerView } from ${SIM};`,
      'export const a = (v: PlayerView) => [v.unity, v.prepared.violence, v.prepared.ridicule];',
      'export const b = ({ unity }: PlayerView) => unity;',
    ].join('\n');
    for (const path of LAYERS) expect(await hiddenIn(path, code), path).toEqual([]);
  });

  it('PlayerView really has unity and prepared.violence, and the full state really has the three hidden names', () => {
    const view = readFileSync('src/sim/view.ts', 'utf8');
    expect(view).toMatch(/readonly unity: UnityWord/);
    expect(view).toMatch(/prepared: Readonly<Record<PrepareTopic, boolean>>/);
    const types = readFileSync('src/sim/types.ts', 'utf8') + readFileSync('src/sim/rt/types.ts', 'utf8');
    for (const name of HIDDEN_PROPERTIES) expect(types, name).toMatch(new RegExp(`\\b${name}\\b`));
  });

  it('still forbids the full state, which is the way to the unity number and the violence level', async () => {
    const code = `import type { GameState } from ${SIM};\nexport const a = (s: GameState) => [s.unity, s.violence];`;
    expect((await hiddenIn('src/ui/probe.ts', code)).length).toBeGreaterThan(0);
  });

  it('does not mind other names, a string, or an own key', async () => {
    const code = "export const a = (s: { unityWord: string; violent: boolean }) => [s.unityWord, s.violent, 'unity', { unity: 1 }];";
    expect(await hiddenIn('src/ui/probe.ts', code)).toEqual([]);
  });

  it('covers src/i18n too, which may import the id types of the simulation', async () => {
    const code = `import type { GameState } from ${SIM};\nexport const a = (s: GameState) => s.preparedUntil;`;
    expect((await hiddenIn('src/i18n/probe.ts', code)).length).toBeGreaterThan(0);
    expect(await hiddenIn('src/i18n/probe.ts', `import type { Task } from ${SIM};\nexport const b = (t: Task) => t;`)).toEqual([]);
  });

  it('applies to these five layers only: src/app and src/sim hold the state', async () => {
    const code = `import { endSeason } from ${SIM};\nexport const a = (s: { unity: number }) => [endSeason, s.unity];`;
    expect(await hiddenIn('src/app/probe.ts', code.replace(SIM, "'../sim/index.ts'"))).toEqual([]);
    expect(await hiddenIn('src/content/probe.ts', 'export const a = (s: { unity: number }) => s.unity;')).toEqual([]);
    expect(await hiddenIn('tests/unit/probe.ts', code)).toEqual([]);
  });

  describe('the engine in real time, rt (step 18)', () => {
    it('names only real members of rt, which src/sim/index.ts makes from src/sim/rt/index.ts', () => {
      const index = readFileSync('src/sim/index.ts', 'utf8');
      expect(index).toContain("import * as rtEngine from './rt/index.ts';");
      expect(index).toContain(`export const ${RT_NAMESPACE} = Object.freeze({ ...rtEngine });`);
      const rtIndex = readFileSync('src/sim/rt/index.ts', 'utf8');
      for (const name of RT_HOLDERS) expect(new RegExp(`export \\{ ${name} \\}`).test(rtIndex), name).toBe(true);
      expect([...RT_HOLDERS].sort()).toEqual(['act', 'endSeason', 'newRtGame', 'tick']);
      for (const name of ['RtState', 'RtRegion', 'RtTickResult', 'RtActResult']) expect(HOLDERS).toContain(name);
    });

    it.each(RT_HOLDERS)('refuses rt.%s in every layer that works from the view', async (name) => {
      for (const path of LAYERS) {
        expect((await hiddenIn(path, `import { rt } from ${SIM};\nexport const a = rt.${name};`)).length, `${path} ${name}`).toBeGreaterThan(0);
        expect((await hiddenIn(path, `import { rt } from ${SIM};\nexport type A = typeof rt.${name};`)).length, `${path} type ${name}`).toBeGreaterThan(0);
      }
    });

    it.each([
      `import * as sim from ${SIM};\nexport const a = sim.rt.tick;`,
      `import * as sim from ${SIM};\nexport type A = typeof sim.rt.act;`,
      `import type { RtState } from ${SIM};\nexport type A = RtState;`,
      `import * as sim from ${SIM};\nexport type A = sim.RtTickResult;`,
      `import { rt as r } from ${SIM};\nexport const a = r.newRtGame;`,
      `import { rt } from ${SIM};\nexport const { act } = rt;`,
      `import * as sim from ${SIM};\nexport const { endSeason } = sim.rt;`,
      `import * as sim from ${SIM};\nexport const { rt: { tick } } = sim;`,
      `export const a = async () => { const { rt } = await import(${SIM}); return rt.tick; };`,
      `export type A = typeof import(${SIM}).rt.tick;`,
      `export { rt } from ${SIM};`,
      `export { rt as engine } from ${SIM};`,
    ])('refuses the state in real time in other spellings: %s', async (code) => {
      expect((await hiddenIn('src/ui/probe.ts', code)).length).toBeGreaterThan(0);
    });

    it('allows the calendar, the geometry and the id list of rt', async () => {
      const code = [
        `import { rt } from ${SIM};`,
        'export const a = [rt.centreOf, rt.hexAt, rt.SEASON_TICKS, rt.seasonOfTick, rt.RT_EVENT_IDS];',
        `export type P = import(${SIM}).RtPoint;`,
      ].join('\n');
      for (const path of LAYERS) expect(await hiddenIn(path, code), path).toEqual([]);
    });

    it('refuses the hidden properties of the state in real time', async () => {
      for (const name of ['changeAt', 'lastWarnSeason']) {
        expect((await hiddenIn('src/render/probe.ts', `export const a = (s: Record<string, number>) => s.${name};`)).length, name).toBe(1);
      }
    });
  });

  it('is in force on the real configuration for every file in those folders', async () => {
    const messages = await lintAs('src/art/deep/probe.ts', 'export const a = (s: { safeAfter: number }) => s.safeAfter;');
    expect(only(messages, 'tevah/hidden')).toHaveLength(1);
  });
});
