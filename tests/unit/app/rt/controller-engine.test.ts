import { describe, expect, it } from 'vitest';
import { getMap, neighbours, rt, rtEngine, rtSaves } from '../../../../src/sim/index.ts';
import type { RtAction, RtCampaign } from '../../../../src/sim/index.ts';
import type { RtController } from '../../../../src/app/rt/index.ts';
import { harness, heldText, started, stepThrough } from './helpers.ts';
import type { Harness } from './helpers.ts';

/*
 * The controller against the engine alone (review of step 28, S1): one script of several seasons is played
 * through the controller and straight through `rtEngine`, with the same seed and the same actions at the same
 * ticks, and the two campaigns are the same text at every tick compared. So the controller adds nothing to
 * the game and loses nothing of it: no action of its own, no tick more or less, no restore point changed.
 */

const S = rt.SEASON_TICKS;
/**
 * A seed whose first concerned alert falls while the script plays, with seasons left after it for the recall
 * to be played out (found by trying seeds; the test says so if it no longer does). With the values of step 22b
 * an alert that concerns this script's household is rare in twelve seasons: of the seeds 1 to 60 only seven
 * bring one, and seed 15 brings it earliest, at the end of the ninth season.
 */
const SEED = 15;
const SEASONS = 12;
const END = SEASONS * S;

const map = getMap();

/** The script's actions at tick 0 and after: a design set, roles with zones, the routine, an order. The recall is added where the alert falls. */
function script(start: RtCampaign): Map<number, RtAction[]> {
  const explored = start.current.explored;
  const home = rt.centreOf(map.home);
  const forests = map.forests.filter((h) => explored[h]).sort((a, b) => rt.distanceMm(rt.centreOf(a), home) - rt.distanceMm(rt.centreOf(b), home));
  const edge = map.hexes.map((_, i) => i).filter((i) => !explored[i] && neighbours(i).some((n) => explored[n]));
  return new Map<number, RtAction[]>([
    [
      0,
      [
        { type: 'set_design', section: 'hull', values: { hull_material: 'resinous', hull_length: 300, hull_width: 50, hull_height: 30 } },
        { type: 'set_role', member: 'noah', role: 'feller', zone: rt.centreOf(forests[0]!) },
        { type: 'set_role', member: 'shem', role: 'feller', zone: rt.centreOf(forests.at(-1)!) },
        { type: 'set_role', member: 'ham_wife', role: 'farmer' },
        { type: 'set_role', member: 'shem_wife', role: 'farmer' },
        { type: 'set_role', member: 'ham', role: 'hauler' },
        { type: 'set_worship', rotation: [{ format: 'account', topic: null }, { format: 'prayer', topic: null }] },
      ],
    ],
    [30, [{ type: 'order', member: 'japheth', order: { kind: 'explore', ...rt.centreOf(edge[SEED % edge.length]!) } }]],
    [2 * S + 41, [{ type: 'set_rest', on: false }]],
    [3 * S + 7, [{ type: 'set_rest', on: true }, { type: 'set_zone', member: 'shem', zone: rt.centreOf(forests[1]!) }]],
  ]);
}

function acted(campaign: RtCampaign, action: RtAction): RtCampaign {
  const r = rtEngine.actCampaign(campaign, action);
  if (!r.ok) throw new Error(`the engine refused ${JSON.stringify(action)}: ${r.reason}`);
  return r.campaign;
}

/**
 * Plays the script on the engine alone. A recall is given for the region of the first alert that concerns
 * the household, at the tick it falls; the actions as given, by tick, and the text at every tick of `at`.
 */
function byEngine(at: ReadonlySet<number>): { actions: Map<number, RtAction[]>; texts: Map<number, string>; recalled: number | null } {
  let c = rtEngine.newRtCampaign(SEED);
  const actions = script(c);
  const texts = new Map<number, string>();
  let recalled: number | null = null;
  for (;;) {
    const tick = c.current.tick;
    for (const action of actions.get(tick) ?? []) c = acted(c, action);
    if (at.has(tick)) texts.set(tick, rtSaves.serializeRtCampaign(c));
    if (tick >= END) break;
    const r = rtEngine.tickCampaign(c);
    if (!r.ok) throw new Error(`the script failed at tick ${tick}: ${JSON.stringify(r)}`);
    c = r.campaign;
    const alert = c.current.lastEvents.find((e) => e.id === 'region_threatened' && e.params['concerns'] === true);
    if (alert && recalled === null) {
      recalled = c.current.tick;
      actions.set(recalled, [...(actions.get(recalled) ?? []), { type: 'recall', region: alert.params['region'] as never }]);
    }
  }
  return { actions, texts, recalled };
}

/** Plays the same actions at the same ticks through the controller (its test hook's `step`), and the text at every tick of `at`. */
async function byController(h: Harness, c: RtController, actions: ReadonlyMap<number, RtAction[]>, at: ReadonlySet<number>): Promise<Map<number, string>> {
  const texts = new Map<number, string>();
  const targets = [...new Set([...actions.keys(), ...at])].sort((a, b) => a - b);
  for (const target of targets) {
    await stepThrough(c, target - (c.view()?.tick ?? 0));
    expect(c.view()?.tick).toBe(target);
    for (const action of actions.get(target) ?? []) expect(await c.dispatch(action), JSON.stringify(action)).toEqual({ ok: true });
    if (at.has(target)) texts.set(target, await heldText(h, c));
  }
  return texts;
}

describe('the controller against the engine alone', () => {
  it(`plays a script of ${SEASONS} seasons to the same campaign as the engine, text for text, at every tick compared`, async () => {
    const at = new Set([0, 30, S - 1, S, 2 * S + 41, 3 * S + 7, 5 * S + 150, 8 * S, END]);
    const engine = byEngine(at);
    // The seed brings an alert that concerns the household while the script plays, and the recall answers it.
    expect(engine.recalled, `seed ${SEED} no longer brings a concerned alert in ${SEASONS} seasons: choose another`).not.toBeNull();
    const recalled = engine.recalled ?? 0;
    // And not at the script's very end: the recall is played for at least two seasons.
    expect(recalled, `seed ${SEED} brings its alert too late for the recall to be played: choose another`).toBeLessThanOrEqual(END - 2 * S);
    for (const t of [recalled - 1, recalled]) at.add(t);
    const again = byEngine(at);
    const h = harness();
    const c = await started(h, SEED);
    const controller = await byController(h, c, again.actions, at);
    expect([...controller.keys()].sort((a, b) => a - b)).toEqual([...at].sort((a, b) => a - b));
    for (const tick of at) expect(controller.get(tick) === again.texts.get(tick), `tick ${tick}`).toBe(true);
  }, 60_000);

  it('a new campaign through the controller is, at tick 0, exactly the engine’s new campaign of the seed', async () => {
    for (const seed of [1, 12, 977]) {
      const h = harness();
      const c = await started(h, seed);
      await c.flush();
      expect(h.campaign.peek() === rtSaves.serializeRtCampaign(rtEngine.newRtCampaign(seed)), `seed ${seed}`).toBe(true);
      // The same through an action over a game held, with its token.
      const token = c.stored();
      expect(await c.dispatch({ type: 'new_campaign', seed: seed + 1, replace: true, token: token.state === 'present' ? token.token : '' })).toEqual({ ok: true });
      await c.flush();
      expect(h.campaign.peek() === rtSaves.serializeRtCampaign(rtEngine.newRtCampaign(seed + 1)), `seed ${seed + 1}`).toBe(true);
    }
  });
});
