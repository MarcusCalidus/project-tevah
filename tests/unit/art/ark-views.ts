/**
 * Views of the ark for the tests of `src/art/ark.ts` (step 26d): a design with each stage built to a
 * share, the designs the tests use, and the ark's progress at the start and the end of every stage.
 * As `ark.test.ts` builds its views (`viewOf` there), but in the simulation's order for the design.
 */
import { createHash } from 'node:crypto';
import { arkPlan } from '../../../src/art/ark.ts';
import { getMap, playerView, stageList } from '../../../src/sim/index.ts';
import type { PlayerView, StageId, StageInfo } from '../../../src/sim/index.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';

export type Design = PlayerView['design'];

const base = playerView(fixtureState('complete'));

/** Every stage a design has, each with its share built (0–1); the first one not finished is current. */
export function viewOf(design: Partial<Design>, built: Partial<Record<StageId, number>>): PlayerView {
  const d = { ...base.design, ...Object.fromEntries(Object.keys(base.design).map((k) => [k, null])), ...design } as Design;
  const decks = typeof d.deck_count === 'number' ? d.deck_count : 0;
  const has: Record<StageId, boolean> = {
    frame: d.hull_length !== null,
    deck_1: decks >= 1,
    deck_2: decks >= 2,
    deck_3: decks >= 3,
    deck_4: decks >= 4,
    compartments: d.compartments_layout !== null,
    coating: d.coating_sides !== null,
    window: d.window_gap !== null,
    door: d.door_position !== null,
  };
  let current = false;
  // The stages in the simulation's own order (its list for the design, then those the design has not
  // got), never in one fixed here. (`ark.test.ts` takes the complete fixture's list, which has no
  // fourth deck: there a fourth deck comes after the roof.)
  const order = [...stageList(d), ...base.stages.map((st) => st.stage), ...(Object.keys(has) as StageId[])].filter((id, i, all) => all.indexOf(id) === i);
  const stages: StageInfo[] = order.map((stage) => {
    const amount = has[stage] ? 100 : null;
    const share = built[stage] ?? 0;
    const finished = amount !== null && share >= 1;
    const isCurrent = !current && amount !== null && !finished;
    if (isCurrent) current = true;
    return { stage, section: 'hull', skill: 'carpentry', material: 'beams', amount, built: amount === null ? 0 : share * 100, finished, current: isCurrent } as StageInfo;
  });
  return { ...base, design: d, stages, currentStage: stages.find((s) => s.current)?.stage ?? null };
}

export const COMMANDED: Partial<Design> = { hull_material: 'resinous', hull_length: 300, hull_width: 50, hull_height: 30, deck_count: 3, compartments_layout: 'compartments', coating_sides: 'both', window_gap: 1, door_position: 'side' };
/** The designs of `ark.test.ts`: 12, 8, 14 and 10 bays; 3, 1, 4 and 2 decks; every entrance. */
export const DESIGNS: Partial<Design>[] = [
  COMMANDED,
  { hull_material: 'any_wood', hull_length: 200, hull_width: 40, hull_height: 20, deck_count: 1, compartments_layout: 'open_holds', coating_sides: 'inside', window_gap: 3, door_position: 'end' },
  { hull_material: 'resinous', hull_length: 350, hull_width: 60, hull_height: 40, deck_count: 4, compartments_layout: 'compartments', coating_sides: 'outside', window_gap: 2, door_position: 'top' },
  { hull_material: 'resinous', hull_length: 250, hull_width: 50, hull_height: 30, deck_count: 2, compartments_layout: 'compartments', coating_sides: 'both', window_gap: 1, door_position: 'side' },
];

/** The design's stages in the simulation's order, with every stage before `stage` finished and `stage` at `share`. */
export function stageAt(design: Partial<Design>, stage: StageId, share: number): PlayerView {
  const order = viewOf(design, {}).stages.filter((s) => s.amount !== null).map((s) => s.stage);
  const built: Partial<Record<StageId, number>> = {};
  for (const s of order.slice(0, order.indexOf(stage))) built[s] = 1;
  built[stage] = share;
  return viewOf(design, built);
}

/** For every design and every stage it has: the view at the stage's start and at its end. */
export function stageEnds(): { name: string; view: PlayerView }[] {
  const out: { name: string; view: PlayerView }[] = [];
  DESIGNS.forEach((design, d) => {
    for (const s of viewOf(design, {}).stages) {
      if (s.amount === null) continue;
      for (const share of [0, 1]) out.push({ name: `design ${d}, ${s.stage} at ${share * 100}%`, view: stageAt(design, s.stage, share) });
    }
  });
  return out;
}

/**
 * The plan at the start and the end of every stage of every design, each hashed (sha256 of
 * `JSON.stringify(arkPlan(...))`, the first 16 hex digits): what `ark-stage-ends.json` pins.
 */
export function stageEndHashes(): Record<string, string> {
  const map = getMap();
  return Object.fromEntries(stageEnds().map(({ name, view }) => [name, createHash('sha256').update(JSON.stringify(arkPlan(map, view))).digest('hex').slice(0, 16)]));
}
