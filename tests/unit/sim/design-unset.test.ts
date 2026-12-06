import { afterEach, describe, expect, it, vi } from 'vitest';
import type * as Sim from '../../../src/sim/index.ts';
import type * as DesignData from '../../../src/sim/data/design.ts';
import { DESIGN_PARAMETERS } from '../../../src/sim/data/design.ts';
import { DESIGN_SECTIONS } from '../../../src/sim/ids.ts';
import type { DesignParameterId, SectionId } from '../../../src/sim/ids.ts';

/*
 * Sections 8, 20 and 21: while a design section is not set, nothing the player can see depends on
 * its commanded values. The test loads the core again with other commanded values for that
 * section (a mock of the rule data, for this test only) and compares what the player is shown.
 */

const DATA = '../../../src/sim/data/design.ts';

/** A fixed choice for every parameter, independent of the commanded values the core is loaded with. */
const CHOSEN: Readonly<Record<DesignParameterId, string | number>> = {
  hull_material: 'resinous',
  hull_length: 300,
  hull_width: 50,
  hull_height: 30,
  deck_count: 2,
  compartments_layout: 'open_holds',
  coating_sides: 'inside',
  window_gap: 2,
  door_position: 'end',
};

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
function shown(sim: typeof Sim, section: SectionId): string {
  const out: unknown[] = [];
  for (const frameDone of [false, true]) {
    const start = sim.newGame(1);
    const design = Object.fromEntries(
      sim.DESIGN_PARAMETERS.map((p) => [p.id, p.section === section ? null : CHOSEN[p.id]]),
    ) as Sim.DesignValues;
    const state: Sim.GameState = {
      ...start,
      design,
      built: {
        ...start.built,
        frame: frameDone && section !== 'hull' ? 720 : 100,
        door: frameDone && section !== 'hull' && section !== 'door' ? 60 : 0,
      },
      recentBuilt: [20, 20, 20, 20],
      stock: { ...start.stock, beams: 40, logs: 20 },
      learned: ['carpentry', 'joinery'],
    };
    out.push({
      view: sim.playerView(state),
      forecast: sim.forecast(state, sim.emptyPlan()),
      stages: sim.stageStatus(state),
      list: sim.stageList(design),
      needed: sim.designNeeded(state),
      missing: sim.designMissing(state),
      // Decision 104: the outlook of the orders at the site.
      outlooks: (['join', 'hew', 'coat'] as const).map((task) => sim.orderOutlook(state, sim.emptyPlan(), 'shem', { task, hex: sim.getMap().ark })),
      current: sim.currentStage(state),
      amounts: sim.STAGES.map((s) => sim.stageAmount(design, s)),
    });
  }
  return JSON.stringify(out);
}

afterEach(() => {
  vi.doUnmock(DATA);
  vi.resetModules();
});

describe('an unset design section tells nothing of its commanded values', () => {
  for (const section of DESIGN_SECTIONS) {
    it(`section ${section}: the view, the stages and the forecast are the same whatever is commanded`, async () => {
      const real = shown(await coreWith({}), section);
      const params = DESIGN_PARAMETERS.filter((p) => p.section === section);
      for (const param of params) {
        for (const option of param.options) {
          const other = shown(await coreWith({ [param.id]: option }), section);
          expect(other, `${param.id} commanded as ${option}`).toBe(real);
        }
      }
    }, 60_000);
  }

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
