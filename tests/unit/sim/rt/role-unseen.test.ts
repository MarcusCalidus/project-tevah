import { describe, expect, it, vi } from 'vitest';
import type { MemberId, RoleId, TerrainId } from '../../../../src/sim/ids.ts';
import type * as MapGen from '../../../../src/sim/mapgen.ts';
import type { GameMap } from '../../../../src/sim/mapgen.ts';
import type * as Act from '../../../../src/sim/rt/act.ts';
import type * as Geometry from '../../../../src/sim/rt/geometry.ts';
import type * as Outlook from '../../../../src/sim/rt/outlook.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';

/*
 * Step 22c, the review's F1 (rules section 17): what the game answers about a role and its zone before
 * it is taken (`checkRole`, `act` with `set_role`, the outlook of the role) depends only on what the
 * player's view shows. On several seeds and three reaches of exploring, for every role with a zone and
 * a zone centred on every third hex, the answers are the same when the land that is not explored is
 * changed under the mist: its terrain, its timber and piles, its tar pits and its settlements replaced
 * by nothing (plain land), or by something else (forest where there was none, tar pits where there was
 * forest, timber and piles on it). The map is replaced through `getMap`, and the core loaded afresh for
 * each map, so that nothing it worked out from the real map is kept.
 */

const box = vi.hoisted(() => ({ map: null as GameMap | null }));
vi.mock('../../../../src/sim/mapgen.ts', async (original) => {
  const real = await original<typeof MapGen>();
  return { ...real, getMap: () => box.map ?? real.getMap() };
});

const ROLES_WITH_ZONE: readonly RoleId[] = ['feller', 'tar_gatherer', 'farmer', 'hauler'];
const ASKED: MemberId = 'japheth';

type Core = {
  readonly act: typeof Act;
  readonly outlook: typeof Outlook;
  readonly geometry: typeof Geometry;
};

/** The core loaded afresh with `map` as the map (null: the real one). */
async function coreWith(map: GameMap | null): Promise<Core> {
  box.map = map;
  vi.resetModules();
  return {
    act: await import('../../../../src/sim/rt/act.ts'),
    outlook: await import('../../../../src/sim/rt/outlook.ts'),
    geometry: await import('../../../../src/sim/rt/geometry.ts'),
  };
}

/** The real map with the land not explored in `explored` changed: to plain land with nothing on it, or to forest and tar pits. */
function changedMap(real: GameMap, explored: readonly number[], how: 'nothing' | 'else'): GameMap {
  const hidden = (h: number): boolean => explored[h] !== 1;
  const hexes = real.hexes.map((x, h) => {
    if (!hidden(h)) return { ...x };
    const terrain: TerrainId = how === 'nothing' ? 'plain' : x.terrain === 'forest' ? 'tarpit' : 'forest';
    return { ...x, terrain };
  });
  const of = (t: TerrainId) => hexes.map((x, h) => (x.terrain === t ? h : -1)).filter((h) => h >= 0);
  const gone = (h: number): boolean => how === 'nothing' && hidden(h);
  return {
    ...structuredClone(real),
    hexes,
    forests: of('forest'),
    tarpits: of('tarpit'),
    settlements: real.settlements.filter((h) => !gone(h)),
    smiths: real.smiths.filter((h) => !gone(h)),
    tents: real.tents.filter((h) => !gone(h)),
    settlementFields: real.settlementFields.filter((h) => !gone(h)),
    fields: real.fields.filter((h) => !gone(h)),
  };
}

/** The state with what lies on land not explored changed to match a changed map: no timber and no piles there, or timber and piles everywhere there. */
function changedState(s: RtState, map: GameMap, how: 'nothing' | 'else'): RtState {
  const hidden = (h: number): boolean => s.explored[h] !== 1;
  const timber = s.timber.map((t, h) => (!hidden(h) ? t : how === 'nothing' || map.hexes[h]?.terrain !== 'forest' ? 0 : 40));
  const piles = s.piles.filter((p) => !hidden(p.hex));
  if (how === 'else') for (let h = 0; h < s.explored.length; h += 7) if (hidden(h)) piles.push({ hex: h, logs: 12, rawTar: 3 });
  return { ...s, timber, piles: piles.sort((a, b) => a.hex - b.hex) };
}

/** Every answer about a role with a zone for `ASKED`, for a zone centred on every third hex. */
function answers(core: Core, s: RtState): unknown[] {
  const out: unknown[] = [];
  for (let h = 0; h < s.explored.length; h += 3) {
    const zone = core.geometry.centreOf(h);
    for (const role of ROLES_WITH_ZONE) {
      const check = core.act.checkRole(s, ASKED, role, zone);
      const confirmed = check.ok && check.notes.includes('region_threatened');
      const done = core.act.act(s, { type: 'set_role', member: ASKED, role, zone, confirmed });
      const held = done.ok ? done.state.members.find((m) => m.id === ASKED) : null;
      out.push({ h, role, check, done: done.ok ? { role: held?.role, zone: held?.zone, consent: held?.consent } : done, outlook: core.outlook.outlook(s, ASKED, role, zone) });
    }
  }
  return out;
}

describe('step 22c: asking about a role never tells what lies on land not explored (F1)', () => {
  it.each([1, 2, 3])('seed %i: the same answers with the land under the mist changed, at three reaches of exploring', { timeout: 120_000 }, async (seed) => {
    const real = await coreWith(null);
    const { getMap } = await import('../../../../src/sim/mapgen.ts');
    const H = await import('./helpers.ts');
    const map = getMap();
    const home = real.geometry.centreOf(map.home);
    const near = (h: number, reach: number): boolean => {
      const c = real.geometry.centreOf(h);
      return (c.x - home.x) ** 2 + (c.y - home.y) ** 2 <= reach * reach;
    };
    let refusals = 0;
    let yeses = 0;
    const reasons = new Set<string>();
    for (const reach of [0, 150_000, 300_000]) {
      // A household at work: a feller and a hauler in the explored wood nearest home, a farmer at the fields.
      box.map = null;
      const start = H.fedGame(seed, 300);
      const explored = start.explored.map((e, h) => (e === 1 || near(h, reach) ? 1 : 0));
      let s = H.patchRt(start, { explored });
      const wood = map.forests.filter((h) => explored[h] === 1).sort((a, b) => real.geometry.distanceMm(real.geometry.centreOf(a), home) - real.geometry.distanceMm(real.geometry.centreOf(b), home))[0];
      if (wood !== undefined) {
        s = H.acting(s, { type: 'set_role', member: 'shem', role: 'feller', zone: real.geometry.centreOf(wood) }, { type: 'set_role', member: 'ham', role: 'hauler', zone: real.geometry.centreOf(wood) });
      }
      s = H.acting(s, { type: 'set_role', member: 'noah_wife', role: 'farmer' });
      // The answers on the real map, from a core loaded afresh with it.
      const base = answers(await coreWith(null), s);
      for (const how of ['nothing', 'else'] as const) {
        const changed = changedMap(map, explored, how);
        const other = await coreWith(changed);
        expect(answers(other, changedState(s, changed, how)), `reach ${reach}, ${how}`).toEqual(base);
      }
      for (const a of base as { check: { ok: boolean; reason?: string } }[]) {
        if (a.check.ok) yeses++;
        else {
          refusals++;
          reasons.add(a.check.reason ?? '');
        }
      }
    }
    box.map = null;
    // Both answers came up, also refusals of zones with land not explored in reach.
    expect(yeses).toBeGreaterThan(0);
    expect(refusals).toBeGreaterThan(0);
    expect([...reasons]).toEqual(expect.arrayContaining(['unexplored', 'zone_empty']));
  });
});
