import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { HIDDEN_PROPERTIES, HOLDERS } from '../../tools/eslint-rules/hidden.ts';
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

  it('lists the hidden properties of the two full states and the names the maintainer named', () => {
    expect([...HIDDEN_PROPERTIES].sort()).toEqual(['changeAt', 'lastWarnSeason', 'lastWarnTurn', 'nearSettlement', 'preparedUntil', 'restNeglect', 'safeAfter', 'worshipNeglect']);
    for (const name of ['GameState', 'Campaign', 'setDesign', 'serializeCampaign', 'newGame', 'fixtureText']) expect(HOLDERS).toContain(name);
  });

  // Step 32d's review: fixtureState and fixtureCampaign left the index, so they are no longer HOLDERS; the file that has them
  // stays out of every other layer, which reaches the simulation through its index only.
  it('the prepared states are out of reach of every layer that works from the view, and of the app', async () => {
    for (const path of [...LAYERS, 'src/app/probe.ts']) {
      for (const code of [
        "import { fixtureState } from '../sim/fixtures.ts';\nexport const a = fixtureState;",
        "import { fixtureCampaign } from '../sim/fixtures.ts';\nexport const a = fixtureCampaign;",
        "export const a = async () => (await import('../sim/fixtures.ts')).fixtureState;",
      ]) {
        expect(only(await lintAs(path, code), 'tevah/layers').length, `${path}: ${code}`).toBeGreaterThan(0);
      }
    }
    expect(readFileSync('src/sim/index.ts', 'utf8')).not.toMatch(/\bfixture(State|Campaign)\b|fixtures\.ts/);
  });

  it.each(HOLDERS)('refuses to import %s in every layer that works from the view', async (name) => {
    for (const path of LAYERS) {
      expect((await hiddenIn(path, `import { ${name} } from ${SIM};\nexport const a = ${name};`)).length, `${path} ${name}`).toBeGreaterThan(0);
    }
  });

  it.each([
    `import type { GameState } from ${SIM};\nexport type A = GameState;`,
    `import { type Campaign } from ${SIM};\nexport type A = Campaign;`,
    `import { setDesign as set } from ${SIM};\nexport const a = set;`,
    `import { GameState } from '../app/controller-interface.ts';\nexport type A = GameState;`,
    `export type { GameState } from ${SIM};`,
    `export { newGame } from ${SIM};`,
    `export * from ${SIM};`,
    `export * from '../sim';`,
    `import * as sim from ${SIM};\nexport const a = sim.setDesign;`,
    `import * as sim from ${SIM};\nexport type A = sim.GameState;`,
    `import * as sim from ${SIM};\nexport const { newGame } = sim;`,
    `export type A = import(${SIM}).GameState;`,
    `export const a = async () => { const { setDesign } = await import(${SIM}); return setDesign; };`,
  ])('refuses the whole state in other spellings: %s', async (code) => {
    expect((await hiddenIn('src/ui/probe.ts', code)).length).toBeGreaterThan(0);
  });

  it('allows the view, the id lists, the map and the question functions', async () => {
    const code = [
      `import type { PlayerView, Source, MemberId } from ${SIM};`,
      `import { playerView, getMap, MEMBERS, isThreatened, owned, hexIndex } from ${SIM};`,
      'export const a = [playerView, getMap, MEMBERS, isThreatened, owned, hexIndex];',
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

  it('PlayerView really has unity and prepared.violence, and each full state really has its own hidden fields', () => {
    const view = readFileSync('src/sim/view.ts', 'utf8');
    expect(view).toMatch(/readonly unity: UnityWord/);
    expect(view).toMatch(/prepared: Readonly<Record<PrepareTopic, boolean>>/);
    // Each file for its own names, as a field (a comment that names one does not count).
    const own: Record<string, readonly string[]> = {
      'src/sim/types.ts': ['safeAfter', 'preparedUntil', 'lastWarnTurn'],
      'src/sim/rt/types.ts': ['changeAt', 'lastWarnSeason', 'worshipNeglect', 'restNeglect', 'nearSettlement'],
    };
    expect(Object.values(own).flat().sort()).toEqual([...HIDDEN_PROPERTIES].sort());
    for (const [file, names] of Object.entries(own)) {
      const types = readFileSync(file, 'utf8');
      for (const name of names) expect(types, `${file} ${name}`).toMatch(new RegExp(`^\\s*readonly ${name}:`, 'm'));
    }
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
    const code = `import { setDesign } from ${SIM};\nexport const a = (s: { unity: number }) => [setDesign, s.unity];`;
    expect(await hiddenIn('src/app/probe.ts', code.replace(SIM, "'../sim/index.ts'"))).toEqual([]);
    expect(await hiddenIn('src/content/probe.ts', 'export const a = (s: { unity: number }) => s.unity;')).toEqual([]);
    expect(await hiddenIn('tests/unit/probe.ts', code)).toEqual([]);
  });

  describe('the engine in real time (step 18)', () => {
    it.each([
      `import { rtEngine } from ${SIM};\nexport const a = rtEngine.tick;`,
      `import { rtEngine as engine } from ${SIM};\nexport const a = engine;`,
      `import { type rtEngine } from ${SIM};\nexport type A = typeof rtEngine;`,
      `export { rtEngine } from ${SIM};`,
      `import * as sim from ${SIM};\nexport const a = sim.rtEngine;`,
      `import * as sim from ${SIM};\nexport type A = typeof sim.rtEngine;`,
      `import * as sim from ${SIM};\nexport const { rtEngine } = sim;`,
      `export type A = typeof import(${SIM}).rtEngine;`,
      `export const a = async () => { const { rtEngine } = await import(${SIM}); return rtEngine; };`,
      `import type { RtState } from ${SIM};\nexport type A = RtState;`,
      `import * as sim from ${SIM};\nexport type A = sim.RtTickResult;`,
      // Step 21: the campaign in real time with its restore points, and what carries it.
      `import type { RtCampaign } from ${SIM};\nexport type A = RtCampaign;`,
      `import * as sim from ${SIM};\nexport type A = sim.RtCampaignTickResult;`,
      `import type { RtLoadResult as L } from ${SIM};\nexport type A = L;`,
      `import { rtSaves } from ${SIM};\nexport const a = rtSaves.loadRtCampaign;`,
    ])('refuses rtEngine and the state in real time as it refuses newGame: %s', async (code) => {
      for (const path of LAYERS) expect((await hiddenIn(path, code)).length, path).toBeGreaterThan(0);
    });

    it('allows rt: the calendar, the geometry, the ways and the id list', async () => {
      const code = [
        `import { rt } from ${SIM};`,
        `import type { RtPoint, RtEvent, RtAction, RtViewAlert, RtRestorePoint } from ${SIM};`,
        'export const a = [rt.SEASON_TICKS, rt.seasonOfTick(0), rt.yearOfTick(0), rt.centreOf(0), rt.hexAt({ x: 0, y: 0 }), rt.buildNetwork, rt.RT_EVENT_IDS, rt.RECALL_REFUSALS];',
        'export type B = [RtPoint, RtEvent, RtAction, RtViewAlert, RtRestorePoint];',
      ].join('\n');
      for (const path of LAYERS) expect(await hiddenIn(path, code), path).toEqual([]);
    });
  });

  it('is in force on the real configuration for every file in those folders', async () => {
    const messages = await lintAs('src/art/deep/probe.ts', 'export const a = (s: { safeAfter: number }) => s.safeAfter;');
    expect(only(messages, 'tevah/hidden')).toHaveLength(1);
  });
});
