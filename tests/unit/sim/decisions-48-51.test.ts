import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import * as sim from '../../../src/sim/index.ts';
import { STATE_KEYS } from '../../../src/sim/validate.ts';
import { map } from './helpers.ts';
import { fixtureCampaign } from '../../../src/sim/fixtures.ts';

/*
 * Round 3 of the simulation core: decisions 48 (any member warns) and 51 (food goes into the ark
 * once the compartments are built), the smith as section 22 now reads, and the review's leftovers.
 */

// A save as plain JSON, to be edited by hand.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Json = Record<string, any>;

describe('saving: the new fields of section 22 and unknown fields', () => {
  const text = sim.serializeCampaign(fixtureCampaign('early'));
  /** The save with `change` applied to its parsed form. */
  const edited = (change: (c: Json) => void) => {
    const c = JSON.parse(text) as Json;
    change(c);
    return sim.deserializeCampaign(JSON.stringify(c));
  };
  const refused = (field: string, reason = 'invalid_state') => ({ ok: false, reason, field });

  it('tool conditions from 0 to 100 load; anything outside, of the wrong kind or missing is refused', () => {
    for (const v of [0, 0.5, 59.9, 100]) expect(edited((c) => (c.current.tools.felling = v)).ok, String(v)).toBe(true);
    for (const v of [100.001, 101, -0.001, -1, '50', null, true, Number.NaN]) {
      expect(edited((c) => (c.current.tools.felling = v)), String(v)).toEqual(refused('current.tools.felling'));
      expect(edited((c) => (c.restorePoints[0].tools.shaping = v)), String(v)).toEqual(refused('restorePoints[0].tools.shaping'));
    }
    expect(edited((c) => delete c.seasonStart.tools.shaping)).toEqual(refused('seasonStart.tools.shaping'));
    expect(edited((c) => (c.current.tools = [100, 100]))).toEqual(refused('current.tools'));
  });

  it('a set of tools the game does not have is refused', () => {
    expect(edited((c) => (c.current.tools.sword = 100))).toEqual(refused('current.tools.sword'));
    expect(edited((c) => (c.current.tools.saw = 100))).toEqual(refused('current.tools.saw'));
  });

  it('smithOfferTold must be true or false', () => {
    for (const v of [true, false]) expect(edited((c) => (c.current.smithOfferTold = v)).ok).toBe(true);
    for (const v of [1, 'yes', null]) expect(edited((c) => (c.current.smithOfferTold = v)), String(v)).toEqual(refused('current.smithOfferTold'));
    expect(edited((c) => delete c.current.smithOfferTold)).toEqual(refused('current.smithOfferTold'));
  });

  it('a field that a state or a campaign does not have is refused, wherever it is', () => {
    const cases: [string, (c: Json) => void][] = [
      ['current.note', (c) => (c.current.note = 1)],
      ['current.stock.gold', (c) => (c.current.stock.gold = 5)],
      ['current.members[0].practice.sing', (c) => (c.current.members[0].practice.sing = 1)],
      ['current.members[1].nickname', (c) => (c.current.members[1].nickname = 'x')],
      ['current.regions[2]', (c) => (c.current.regions[2].extra = true)],
      ['current.fields[0]', (c) => (c.current.fields[0].extra = 1)],
      ['current.preparedUntil.other', (c) => (c.current.preparedUntil.other = 1)],
      ['current.skillPoints.other', (c) => (c.current.skillPoints.other = 1)],
      ['current.design.colour', (c) => (c.current.design.colour = 'red')],
      ['current.built.mast', (c) => (c.current.built.mast = 1)],
      ['current.lastEvents[0].extra', (c) => (c.current.lastEvents[0].extra = 1)],
      ['seasonStart.note', (c) => (c.seasonStart.note = 1)],
      ['restorePoints[0].note', (c) => (c.restorePoints[0].note = 1)],
    ];
    for (const [field, change] of cases) expect(edited(change), field).toEqual(refused(field));
    expect(edited((c) => (c.current.piles = [{ hex: map.home, logs: 1, rawTar: 0, extra: 1 }]))).toEqual(refused('current.piles[0]'));
    expect(edited((c) => (c.current.disagreement = { a: 'shem', b: 'ham', variant: 0, extra: 1 }))).toEqual(refused('current.disagreement'));
    expect(edited((c) => (c.notes = 'x'))).toEqual(refused('notes', 'invalid'));
    // Parameters of report entries and events stay free: they are ids and numbers.
    expect(edited((c) => (c.current.lastEvents = [{ id: 'commission', params: { extra: 1 } }])).ok).toBe(true);
  });

  it('the field list matches a new game exactly', () => {
    expect(Object.keys(sim.newGame(1)).sort()).toEqual([...STATE_KEYS].sort());
  });

  it('format 3 (decision 48): a format-2 save loads; each warning response names Noah; the save itself is not changed', () => {
    // Three seasons in which Noah warns at the first settlement, played by the season engine of commit cf51d0b8 and recorded
    // (`saves/format5-seed1-warned-turn3.json`; the folder's README says how), because that engine was deleted in step 32d.
    const recorded = sim.deserializeCampaign(readFileSync(new URL('./saves/format5-seed1-warned-turn3.json', import.meta.url), 'utf8'));
    if (!recorded.ok) throw new Error(JSON.stringify(recorded));
    const c = recorded.campaign;
    expect(sim.FORMAT_VERSION).toBe(5);
    const old = JSON.parse(sim.serializeCampaign(c)) as Json;
    old.formatVersion = 2;
    let stripped = 0;
    for (const s of [old.current, old.seasonStart, ...old.restorePoints]) {
      for (const e of s.lastEvents) {
        if (e.id === 'warn_response') {
          delete e.params.member;
          stripped++;
        }
      }
    }
    expect(stripped).toBeGreaterThan(0);
    const v2 = JSON.stringify(old);
    const loaded = sim.deserializeCampaign(v2);
    if (!loaded.ok) throw new Error(JSON.stringify(loaded));
    expect(loaded.campaign.formatVersion).toBe(sim.FORMAT_VERSION);
    expect(loaded.campaign).toEqual(c);
    expect(JSON.stringify(old)).toBe(v2);
    expect(Object.keys(sim.MIGRATIONS).sort()).toEqual(['1', '2', '3', '4']);
    // A format-1 save still loads through both migrations.
    const v1 = JSON.parse(v2) as Json;
    v1.formatVersion = 1;
    for (const s of [v1.current, v1.seasonStart, ...v1.restorePoints]) {
      delete s.tools;
      delete s.smithOfferTold;
    }
    const fromV1 = sim.deserializeCampaign(JSON.stringify(v1));
    if (!fromV1.ok) throw new Error(JSON.stringify(fromV1));
    expect(fromV1.campaign.current.lastEvents).toEqual(c.current.lastEvents);
  });
});
