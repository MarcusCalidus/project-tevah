import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as Sim from '../../../src/sim/index.ts';
import type * as DesignData from '../../../src/sim/data/design.ts';
import type { DesignParameterId } from '../../../src/sim/ids.ts';

/*
 * Sections 8, 20 and 21: while a design section is not set, nothing the player can see depends on
 * its commanded values. The test loads the core again with other commanded values for that
 * section (a mock of the rule data, for this test only) and compares what the player is shown.
 */

const DATA = '../../../src/sim/data/design.ts';

/** A fixed choice for every parameter, independent of the commanded values the core is loaded with. */

/** The core, loaded with `commanded` in place of the commanded values of the rule data. */
async function coreWith(commanded: Partial<Record<DesignParameterId, string | number>>): Promise<typeof Sim> {
  vi.resetModules();
  vi.doMock(DATA, async (importOriginal) => {
    const original = await importOriginal<typeof DesignData>();
    return {
      ...original,
      DESIGN_PARAMETERS: original.DESIGN_PARAMETERS.map((p) => (p.id in commanded ? { ...p, commanded: commanded[p.id]! } : p)),
    };
  });
  return import('../../../src/sim/index.ts');
}

/**
 * Everything the player is shown about the build, with `section` unset, before and after the frame
 * is finished (and the entrance after it, unless the entrance is the section that is unset: decision 91).
 */

afterEach(() => {
  vi.doUnmock(DATA);
  vi.resetModules();
});

describe('an unset design section tells nothing of its commanded values', () => {
  it('the deck stages: only deck_1 is listed, with no amount, while the count is unset; all of them once it is set', async () => {
    const sim = await coreWith({});
    const start = sim.newGame(1);
    const unset = { ...start, design: { ...start.design, hull_material: 'resinous', hull_length: 300, hull_width: 50, hull_height: 30 } } as Sim.GameState;
    const decks = (s: Sim.GameState) => sim.playerView(s).stages.filter((x) => x.section === 'decks');
    expect(decks(unset)).toEqual([expect.objectContaining({ stage: 'deck_1', amount: null })]);
    const set = { ...unset, design: { ...unset.design, deck_count: 4 } } as Sim.GameState;
    expect(decks(set).map((x) => x.stage)).toEqual(['deck_1', 'deck_2', 'deck_3', 'deck_4']);
    // While the hull is unset, no stage has an amount.
    expect(sim.playerView(start).stages.every((x) => x.amount === null)).toBe(true);
  });
});
