import { describe, expect, expectTypeOf, it } from 'vitest';
import { getMap, rt } from '../../../src/sim/index.ts';
import type { RtDoingId, RtLoadCargo } from '../../../src/sim/index.ts';
import { DOING_PICTURES, LOAD_MOVES, loadMove, ringOf, rtKindsAt } from '../../../src/art/rt-family.ts';
import type { DoingPicture } from '../../../src/art/rt-family.ts';
import { MOVES } from '../../../src/art/family.ts';

/**
 * Step 25b: what the map shows for each thing a member of the game in real time can be doing. The record
 * is over every id of the simulation's `MEMBER_DOINGS`, so that a doing added there without a picture
 * is a type error (and this test fails).
 */
describe('the picture of each doing (art/rt-family.ts)', () => {
  it('has a picture for every doing of the simulation and for nothing else', () => {
    expectTypeOf(DOING_PICTURES).toEqualTypeOf<Readonly<Record<RtDoingId, DoingPicture>>>();
    expect(Object.keys(DOING_PICTURES).sort()).toEqual([...rt.MEMBER_DOINGS].sort());
  });

  it('shows every walk as walking, and nothing else as walking', () => {
    const walks = ['walk_home', 'walk_to_work', 'walk_to_pile', 'carry', 'walk_to_errand', 'hurry_home'];
    for (const id of rt.MEMBER_DOINGS) expect(DOING_PICTURES[id].way, id).toBe(walks.includes(id));
  });

  it('uses only movements the figures have, and no new one', () => {
    for (const id of rt.MEMBER_DOINGS) {
      const p = DOING_PICTURES[id].place;
      if (p.kind === 'work') expect(MOVES as readonly string[], id).toContain(p.move);
    }
  });

  it('carries the crop and raw tar as the carrier does, and pulls logs on a rope (step 25c: the dragged log and the sledge, tests/unit/art/rt-timber.test.ts)', () => {
    expectTypeOf(LOAD_MOVES).toEqualTypeOf<Readonly<Record<RtLoadCargo, 'walk' | 'carry' | 'drag'>>>();
    expect(Object.keys(LOAD_MOVES).sort()).toEqual([...rt.LOAD_CARGOS].sort());
    expect(LOAD_MOVES).toEqual({ food: 'carry', raw_tar: 'carry', logs: 'drag' });
    expect(loadMove(null)).toBe('walk');
  });

  it('seats worship and comfort in the ring of the eight, and a talk in the ring of the two couples', () => {
    expect(DOING_PICTURES.worship.place).toEqual({ kind: 'seat', ring: 'evening' });
    expect(DOING_PICTURES.comfort.place).toEqual({ kind: 'seat', ring: 'comfort' });
    expect(DOING_PICTURES.talk.place).toEqual({ kind: 'seat', ring: 'talk' });
    const eight = ['noah', 'noah_wife', 'shem', 'shem_wife', 'ham', 'ham_wife', 'japheth', 'japheth_wife'] as const;
    expect(ringOf('talk', eight, ['shem', 'shem_wife', 'ham', 'ham_wife'])).toEqual(['shem', 'shem_wife', 'ham', 'ham_wife']);
    expect(ringOf('comfort', eight, ['shem', 'shem_wife', 'ham', 'ham_wife'])).toEqual(eight);
  });

  it('asks the layout for the kinds of work of a hex in the turn-based layout\'s order', () => {
    const map = getMap();
    expect(rtKindsAt(map, map.ark)).toEqual(['hew', 'join', 'coat', 'boil_tar', 'stay']);
    expect(rtKindsAt(map, map.home)[0]).toBe('store');
    const forest = map.hexes.find((h) => h.terrain === 'forest');
    expect(forest && rtKindsAt(map, forest.index)).toEqual(['stay', 'fell', 'haul']);
  });
});
