import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { arkPlan, BAY_M, DOOR_VARIANT, FAR_FLOOR_AT, HALF_HI, HALF_LO, SEAM_VARIANT, siteWork, stepNode } from '../../../src/art/ark.ts';
import type { ArkPiece, ArkPlan } from '../../../src/art/ark.ts';
import { buildingGround } from '../../../src/art/site.ts';
import { getMap, playerView } from '../../../src/sim/index.ts';
import type { PlayerView, StageId, StageInfo } from '../../../src/sim/index.ts';
import stageEndsBefore from './ark-stage-ends.json';
import { deckSpans } from './ark-floors.ts';
import { DESIGNS as VIEW_DESIGNS, stageAt, stageEndHashes } from './ark-views.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';

const map = getMap();
const base = playerView(fixtureState('complete'));
const C = 0.445;
const HW = 12.905;
const Z1 = 0.88;

type Design = PlayerView['design'];

/** Every stage a design has, each with its share built (0–1); the first one not finished is current. */
function viewOf(design: Partial<Design>, built: Partial<Record<StageId, number>>): PlayerView {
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
  // The stages in the simulation's own order (as its view lists them), never in one fixed here.
  const order = [...base.stages.map((st) => st.stage), ...(Object.keys(has) as StageId[])].filter((id, i, all) => all.indexOf(id) === i);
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

const COMMANDED: Partial<Design> = { hull_material: 'resinous', hull_length: 300, hull_width: 50, hull_height: 30, deck_count: 3, compartments_layout: 'compartments', coating_sides: 'both', window_gap: 1, door_position: 'side' };
const DESIGNS: Partial<Design>[] = [
  COMMANDED,
  { hull_material: 'any_wood', hull_length: 200, hull_width: 40, hull_height: 20, deck_count: 1, compartments_layout: 'open_holds', coating_sides: 'inside', window_gap: 3, door_position: 'end' },
  { hull_material: 'resinous', hull_length: 350, hull_width: 60, hull_height: 40, deck_count: 4, compartments_layout: 'compartments', coating_sides: 'outside', window_gap: 2, door_position: 'top' },
  { hull_material: 'resinous', hull_length: 250, hull_width: 50, hull_height: 30, deck_count: 2, compartments_layout: 'compartments', coating_sides: 'both', window_gap: 1, door_position: 'side' },
];
const ALL_DONE: Partial<Record<StageId, number>> = { frame: 1, deck_1: 1, deck_2: 1, deck_3: 1, deck_4: 1, compartments: 1, coating: 1, window: 1, door: 1 };

/** The pieces of a build step (in the entrance's bay its `_door` variant stands for it). */
const nodes = (pieces: readonly ArkPiece[], name: string): ArkPiece[] => pieces.filter((p) => stepNode(p.node) === name);

describe('the ark from the view (art/ark.ts)', () => {
  it('has no ark while the hull has no size: only the pegged ground', () => {
    expect(arkPlan(map, viewOf({}, {}))).toBeNull();
    expect(arkPlan(map, playerView(fixtureState('start')))).toBeNull();
  });

  it('puts every design together from bays of 25 cubits, east end at the building ground, scaled by its width, height and light gap', () => {
    const g = buildingGround(map);
    for (const design of DESIGNS) {
      const plan = arkPlan(map, viewOf(design, ALL_DONE));
      expect(plan).not.toBeNull();
      if (!plan || !g) continue;
      const n = (design.hull_length as number) / 25;
      expect(plan.shape.bays).toBe(n);
      expect(plan.shape.east).toBeCloseTo(g.arkEast, 6);
      expect(plan.shape.east - plan.shape.west).toBeCloseTo((n * BAY_M) / 20, 6);
      expect(plan.shape.west).toBeGreaterThan(g.strip.x0);
      const s = ((design.hull_height as number) * C - (design.window_gap as number) * C) / HW;
      const w = (design.hull_width as number) / 50;
      // The frame: every step in every bay; the ends from the end bay file, the east one mirrored.
      for (const step of [1, 2, 3, 4]) expect(nodes(plan.pieces, `frame_${step}`).length).toBe(n);
      for (const p of nodes(plan.pieces, 'frame_4')) {
        expect(p.sy).toBeCloseTo(s, 6);
        expect(p.sz).toBeCloseTo(w, 6);
        expect(p.file).toBe(p.bay === 0 || p.bay === n - 1 ? 'end' : 'mid');
        if (p.bay === n - 1) expect(p.mirror).toBe(true);
        if (p.bay === 0) expect(p.mirror).toBe(false);
      }
      // The roof at the hull's height; the light gap's posts on the walls, as tall as the gap.
      for (const p of nodes(plan.pieces, 'roof_3')) expect(p.y).toBeCloseTo((design.hull_height as number) * C, 6);
      for (const p of nodes(plan.pieces, 'roof_1')) {
        expect(p.y).toBeCloseTo(s * HW, 6);
        expect(p.sy).toBeCloseTo(design.window_gap as number, 6);
      }
      // The entrance where the design puts it, and only there.
      const door = plan.pieces.filter((p) => p.node.startsWith('door'));
      expect(door.length).toBe(1);
      expect(door[0]?.node).toBe(`door_${design.door_position}`);
      if (design.door_position === 'end') expect(door[0]?.bay).toBe(0);
      else expect(door[0]?.file).toBe('mid');
    }
  });

  it('lays the decks at their storeys and repeats the rooms on every deck (an open hull, before the roof)', () => {
    for (const design of DESIGNS) {
      const k = design.deck_count as number;
      const plan = arkPlan(map, viewOf(design, { ...ALL_DONE, window: 0, door: 0 }));
      if (!plan) throw new Error('no plan');
      const s = ((design.hull_height as number) * C - (design.window_gap as number) * C) / HW;
      const storey = (j: number): number => s * Z1 + ((j - 1) * s * (HW - Z1)) / k;
      for (let j = 2; j <= k; j++) for (const p of nodes(plan.pieces, `deck${j}_1`)) expect(p.y).toBeCloseTo(storey(j), 6);
      expect(plan.pieces.some((p) => /^deck[2-4]_/.test(p.node) && Number(p.node[4]) > k)).toBe(false);
      const room = design.compartments_layout === 'open_holds' ? 'rooms_b_1' : 'rooms_a_3';
      // Under a whole deck the rooms below it are hidden: the top storey everywhere, every storey at the entrance.
      const ys = new Set(nodes(plan.pieces, room).map((p) => p.y.toFixed(4)));
      expect(ys.has(storey(k).toFixed(4))).toBe(true);
      for (const p of nodes(plan.pieces, room)) expect(p.sy).toBeCloseTo((s * (HW - Z1)) / (k * 4.0083), 4);
    }
  });

  it('shows progress step by step across the bays, and the roof bay by bay from the west', () => {
    const n = 12;
    const half = arkPlan(map, viewOf(COMMANDED, { frame: 0.5 }));
    expect(half && nodes(half.pieces, 'frame_2').length).toBe(n);
    expect(half && nodes(half.pieces, 'frame_3').length).toBe(0);
    const some = arkPlan(map, viewOf(COMMANDED, { frame: (n + 3) / (4 * n) }));
    expect(some?.pieces.filter((p) => p.node === 'frame_2').map((p) => p.bay)).toEqual([0, 1, 2]);
    expect(some?.work).toMatchObject({ stage: 'frame', step: 1, bay: 3 });
    const roof = arkPlan(map, viewOf(COMMANDED, { ...ALL_DONE, window: (n + 3) / (3 * n) }));
    expect(roof && nodes(roof.pieces, 'roof_1').length).toBe(n);
    expect(roof?.pieces.filter((p) => p.node === 'roof_2').map((p) => p.bay)).toEqual([0, 1]);
    expect(roof?.pieces.filter((p) => p.node === 'roof_3').map((p) => p.bay)).toEqual([0]);
    expect(roof?.pieces.filter((p) => p.node === 'roof_tar').map((p) => p.bay)).toEqual([0]);
    expect(roof?.work).toMatchObject({ stage: 'window', bay: 1 });
    // Coating both sides: the outside course by course, then the inside.
    const coat = arkPlan(map, viewOf(COMMANDED, { frame: 1, door: 1, deck_1: 1, deck_2: 1, deck_3: 1, compartments: 1, coating: 3.5 / 5 }));
    expect(coat && nodes(coat.pieces, 'tar_out_3').length).toBe(n);
    expect(coat && nodes(coat.pieces, 'tar_in_1').length).toBeGreaterThan(0);
    expect(coat && nodes(coat.pieces, 'tar_in_2').length).toBe(0);
  });

  it('draws no stage of a section that is not set, and no value the player has not chosen', () => {
    const hull = { hull_material: 'resinous', hull_length: 300, hull_width: 50, hull_height: 30 } as Partial<Design>;
    const plan = arkPlan(map, viewOf(hull, { frame: 1 }));
    expect(plan?.pieces.every((p) => p.node.startsWith('frame_'))).toBe(true);
    // Without a light gap the walls run to the full height; nothing of the commanded gap shows.
    for (const p of plan?.pieces ?? []) expect(p.sy).toBeCloseTo((30 * C) / HW, 6);
    expect(plan?.shape.decks).toBeNull();
    // Rooms need decks; a layout set without decks shows nothing.
    const rooms = arkPlan(map, viewOf({ ...hull, compartments_layout: 'compartments' }, { frame: 1, compartments: 1 }));
    expect(rooms?.pieces.some((p) => p.node.startsWith('rooms'))).toBe(false);
    // The fixtures, read as they are: the plan draws the stages whose sections are set, as far as they
    // are built and in the simulation's own order (a stage shows only once every set stage before it in
    // `view.stages` is finished), and nothing of a stage not set or not begun. Every finished stage shows
    // (the entrance on top waits for its roof).
    for (const f of ['early', 'midgame', 'late', 'complete'] as const) {
      const v = playerView(fixtureState(f));
      const plan = arkPlan(map, v);
      if (!plan) throw new Error(`no plan for ${f}`);
      const shown = new Set(plan.pieces.map((p) => p.stage));
      const set = v.stages.filter((st) => st.amount !== null);
      for (const st of v.stages) {
        if (st.amount === null || st.built <= 0) expect(shown.has(st.stage)).toBe(false);
        if (shown.has(st.stage)) for (const before of set.slice(0, set.indexOf(st))) expect(before.finished).toBe(true);
        if (st.finished && !(st.stage === 'door' && v.design.door_position === 'top' && !shown.has('window'))) expect(shown.has(st.stage)).toBe(true);
      }
      // A frame whose entrance is set has the opening in the entrance's bay from its first wall step on.
      if (v.design.door_position === 'side' || v.design.door_position === 'end') {
        const bay = v.design.door_position === 'end' ? 0 : plan.shape.doorBay;
        for (const p of plan.pieces) if (/^frame_[2-4]/.test(p.node)) expect(p.node.endsWith(DOOR_VARIANT)).toBe(p.bay === bay);
      }
    }
    // A frame whose entrance is not yet set (the view names it missing): the hull's bottom only.
    const missing = { ...viewOf({ ...COMMANDED, door_position: null }, { frame: 0.6 }), designMissing: ['door'] } as PlayerView;
    const bottom = arkPlan(map, missing);
    expect(bottom?.pieces.length).toBeGreaterThan(0);
    expect(bottom?.pieces.every((p) => p.node === 'frame_1')).toBe(true);
  });

  it('gives the same scene for the same view', () => {
    for (const f of ['early', 'midgame', 'late', 'complete'] as const) {
      const v = playerView(fixtureState(f));
      expect(arkPlan(map, v)).toEqual(arkPlan(map, playerView(fixtureState(f))));
      expect(siteWork(map, v)).toEqual(siteWork(map, playerView(fixtureState(f))));
    }
  });

  it('keeps the complete commanded ark within the kit’s budgets, inside parts under the roof left out', () => {
    const tris = (file: string): Map<string, number> => {
      const b = readFileSync(join('assets', 'models', `${file}.glb`));
      const json = JSON.parse(b.subarray(20, 20 + b.readUInt32LE(12)).toString()) as { nodes: { name: string; mesh?: number }[]; meshes: { primitives: { indices: number }[] }[]; accessors: { count: number }[] };
      const out = new Map<string, number>();
      for (const node of json.nodes) if (node.mesh !== undefined) out.set(node.name, (json.meshes[node.mesh]?.primitives ?? []).reduce((a, p) => a + (json.accessors[p.indices]?.count ?? 0) / 3, 0));
      return out;
    };
    const files = { mid: tris('ark_bay_mid'), end: tris('ark_bay_end'), far: tris('ark_far'), midLow: tris('ark_bay_mid_lod1'), endLow: tris('ark_bay_end_lod1') };
    const plan = arkPlan(map, viewOf(COMMANDED, ALL_DONE));
    if (!plan) throw new Error('no plan');
    const full = plan.pieces.reduce((a, p) => a + (files[p.file === 'end' ? 'end' : 'mid'].get(p.node) ?? 0), 0);
    const low = plan.pieces.reduce((a, p) => a + (files[p.file === 'end' ? 'endLow' : 'midLow'].get(p.node) ?? 0), 0);
    const far = plan.far.reduce((a, p) => a + (p.file === 'far' ? (files.far.get(p.node) ?? 0) : (files[p.file === 'end' ? 'endLow' : 'midLow'].get(p.node) ?? 0)), 0);
    expect(full).toBeLessThanOrEqual(70_000);
    expect(low).toBeLessThanOrEqual(7_000);
    expect(far).toBeLessThan(low);
    // Under the finished roof: no deck, room or inside coat but at the entrance.
    for (const p of plan.pieces) if (/^(deck|rooms_|tar_in)/.test(p.node)) expect(p.bay).toBe(plan.shape.doorBay);
  });
});

describe('the entrance is built with the walls (decision 91)', () => {
  const WALLS = ['frame_2', 'frame_3', 'frame_4', 'tar_out_1', 'tar_out_2', 'tar_out_3', 'tar_in_1', 'tar_in_2'];
  const ROOF = ['roof_2', 'roof_3', 'roof_tar'];
  const SEAM = ['frame_2', 'frame_3', 'frame_4', 'tar_out_1', 'tar_out_2', 'tar_out_3'];
  const entranceBay = (plan: ArkPlan, at: string): number => (at === 'end' ? 0 : plan.shape.doorBay);

  it('leaves the opening in the walls from the first course on, side and end, with the frame at every step', () => {
    for (const at of ['side', 'end'] as const) {
      for (const frame of [0.25, 0.5, 0.75, 1]) {
        const plan = arkPlan(map, viewOf({ ...COMMANDED, door_position: at }, { frame }));
        if (!plan) throw new Error('no plan');
        const bay = entranceBay(plan, at);
        const steps = Math.round(frame * 4);
        for (let k = 2; k <= steps; k++) {
          // In the entrance's bay the step stands as its variant with the opening; no whole wall covers it.
          const here = plan.pieces.filter((p) => p.bay === bay && stepNode(p.node) === `frame_${k}`);
          expect(here.map((p) => p.node)).toEqual([`frame_${k}${DOOR_VARIANT}`]);
          expect(here[0]?.file).toBe(at === 'end' ? 'end' : 'mid');
          expect(here[0]?.mirror).toBe(false);
          // Every other bay has the whole wall (at the seam, the entrance's bay of the side, its `_seam` variant).
          for (const p of nodes(plan.pieces, `frame_${k}`)) {
            if (p.bay !== bay) expect(p.node).toBe(p.bay === plan.shape.doorBay ? `frame_${k}${SEAM_VARIANT}` : `frame_${k}`);
          }
          expect(nodes(plan.pieces, `frame_${k}`).length).toBe(plan.shape.bays);
        }
        for (let k = steps + 1; k <= 4; k++) expect(nodes(plan.pieces, `frame_${k}`).length).toBe(0);
        // No roof variant for a wall entrance.
        expect(plan.pieces.some((p) => ROOF.includes(stepNode(p.node)) && p.node.endsWith(DOOR_VARIANT))).toBe(false);
      }
    }
  });

  it('keeps every wall node of the entrance\'s bay the variant with the opening, for every step that stands', () => {
    for (const at of ['side', 'end'] as const) {
      const plan = arkPlan(map, viewOf({ ...COMMANDED, door_position: at }, ALL_DONE));
      if (!plan) throw new Error('no plan');
      const bay = entranceBay(plan, at);
      for (const p of plan.pieces) if (WALLS.includes(stepNode(p.node))) expect(p.node.endsWith(DOOR_VARIANT)).toBe(p.bay === bay);
    }
  });

  it('frames an entrance on top into the roof: the walls whole, the roof\'s steps in its bay leave the hatch', () => {
    const plan = arkPlan(map, viewOf({ ...COMMANDED, door_position: 'top' }, ALL_DONE));
    if (!plan) throw new Error('no plan');
    for (const p of plan.pieces) {
      if (WALLS.includes(stepNode(p.node))) expect(p.node.endsWith(DOOR_VARIANT)).toBe(false);
      if (ROOF.includes(stepNode(p.node))) expect(p.node.endsWith(DOOR_VARIANT)).toBe(p.bay === plan.shape.doorBay);
      // Bay D, at the seam, has the walls with its own joints.
      if (SEAM.includes(stepNode(p.node))) expect(p.node.endsWith(SEAM_VARIANT)).toBe(p.bay === plan.shape.doorBay);
    }
  });

  it('stands one wall piece per bay and step, the right variant in each bay, the bays east of D mirrored (every hull length and entrance)', () => {
    for (const hull_length of [200, 250, 300, 350]) {
      for (const at of ['side', 'end', 'top'] as const) {
        // (all built but the roof, which hides the inside coat outside the entrance's bay)
        const plan = arkPlan(map, viewOf({ ...COMMANDED, hull_length, door_position: at }, { ...ALL_DONE, window: 0 }));
        if (!plan) throw new Error('no plan');
        const d = plan.shape.doorBay;
        for (const step of WALLS) {
          const here = nodes(plan.pieces, step);
          expect(here.map((p) => p.bay).sort((a, b) => a - b), `${hull_length} ${at} ${step}`).toEqual(Array.from({ length: plan.shape.bays }, (_, b) => b));
          for (const p of here) {
            const door = (at === 'side' && p.bay === d) || (at === 'end' && p.bay === 0);
            const seam = !door && at !== 'side' && p.bay === d && SEAM.includes(step);
            expect(p.node, `${hull_length} ${at} bay ${p.bay}`).toBe(step + (door ? DOOR_VARIANT : seam ? SEAM_VARIANT : ''));
            expect(p.mirror, `${hull_length} ${at} bay ${p.bay}`).toBe(p.bay > d);
          }
        }
      }
    }
  });

  it('shows the door\'s nodes with its own stage, right after the frame, whatever stage comes next', () => {
    for (const at of ['side', 'end'] as const) {
      const before = arkPlan(map, viewOf({ ...COMMANDED, door_position: at }, { frame: 1 }));
      expect(before?.pieces.some((p) => p.node.startsWith('door_'))).toBe(false);
      const after = arkPlan(map, viewOf({ ...COMMANDED, door_position: at }, { frame: 1, door: 1 }));
      if (!after) throw new Error('no plan');
      const door = after.pieces.filter((p) => p.node.startsWith('door_'));
      expect(door.map((p) => p.node)).toEqual([`door_${at}`]);
      expect(door[0]?.bay).toBe(entranceBay(after, at));
      expect(door[0]?.file).toBe(at === 'end' ? 'end' : 'mid');
      // Its walls already have the opening it fits into.
      expect(after.pieces.some((p) => p.bay === door[0]?.bay && p.node === `frame_4${DOOR_VARIANT}`)).toBe(true);
    }
    // On top, the hatch's frame stands once the roof over it is on; before that the door stage shows nothing.
    const early = arkPlan(map, viewOf({ ...COMMANDED, door_position: 'top' }, { frame: 1, door: 1 }));
    expect(early?.pieces.some((p) => p.node.startsWith('door_'))).toBe(false);
    const roofed = arkPlan(map, viewOf({ ...COMMANDED, door_position: 'top' }, { ...ALL_DONE }));
    const top = roofed?.pieces.filter((p) => p.node.startsWith('door_')) ?? [];
    expect(top.map((p) => p.node)).toEqual(['door_top']);
    expect(roofed?.pieces.some((p) => p.bay === top[0]?.bay && p.node === `roof_2${DOOR_VARIANT}`)).toBe(true);
  });

  it('draws no walls and nothing of an entrance while the entrance is not set: no place is guessed', () => {
    for (const frame of [0.25, 0.5, 0.75, 1]) {
      const plan = arkPlan(map, viewOf({ ...COMMANDED, door_position: null }, { frame }));
      if (!plan) throw new Error('no plan');
      expect(plan.pieces.every((p) => p.node === 'frame_1')).toBe(true);
      expect(plan.pieces.some((p) => p.node.endsWith(DOOR_VARIANT) || p.node.startsWith('door_'))).toBe(false);
    }
    const all = arkPlan(map, viewOf({ ...COMMANDED, door_position: null }, ALL_DONE));
    expect(all?.pieces.every((p) => p.node === 'frame_1')).toBe(true);
  });
});

describe('the work at the entrance, which follows the frame', () => {
  it('puts the work, the gear and the people at the entrance\'s bay while the door is the stage being built', () => {
    for (const at of ['side', 'end', 'top'] as const) {
      const v = viewOf({ ...COMMANDED, door_position: at }, { frame: 1 });
      const plan = arkPlan(map, v);
      if (!plan) throw new Error('no plan');
      const bay = at === 'end' ? 0 : plan.shape.doorBay;
      expect(plan.work).toMatchObject({ stage: 'door', bay, level: 0 });
      const site = siteWork(map, v);
      // No staging for work at the foot of the hull; the stacks and trestles stand by.
      expect(site.gear.some((g) => g.kind === 'scaffold')).toBe(false);
      expect(site.gear.some((g) => g.kind === 'hewing')).toBe(true);
      const join = site.spots.filter((p) => p.doing === 'join');
      // Three places as before plans reached the map, and one for each of the eight under a plan.
      expect(join.filter((p) => p.legacy).length).toBe(3);
      expect(new Set(join.filter((p) => p.slot >= 0).map((p) => p.slot)).size).toBe(8);
      if (at === 'end') {
        // Off the end wall, facing it.
        for (const p of join) {
          expect(p.x).toBeLessThan(plan.shape.west);
          expect(p.rotation).toBeCloseTo(Math.PI / 2, 9);
        }
      } else {
        // At the south wall by the entrance's bay, facing it.
        const x = plan.shape.bayX[bay] as number;
        // At the bay under work: the places as before plans reached the map and every member's own place under a plan.
        for (const p of join) {
          expect(Math.abs(p.x - x)).toBeLessThan((BAY_M / 20) * 1.5 + 1e-9);
          expect(p.rotation).toBeCloseTo(Math.PI, 9);
        }
      }
    }
  });
});

describe('the far ark shows what the near ark shows', () => {
  const key = (p: ArkPiece): string => `${p.node}@${p.bay}:${p.y.toFixed(5)}:${p.sy.toFixed(5)}:${p.sz.toFixed(5)}`;
  const has = (far: readonly ArkPiece[], node: string): boolean => far.some((p) => p.node === node);
  const replacedNear = (p: ArkPiece, n: number, far: readonly ArkPiece[]): boolean =>
    p.node.startsWith('frame_') ||
    p.node.startsWith(`deck${n}_`) ||
    p.node.startsWith('tar_out') ||
    (p.node === 'roof_1' && has(far, 'far_gap')) ||
    // The roof's coat holds the roof whole (step 26n): once it stands, it shows the roof too.
    ((p.node === 'roof_2' || p.node === 'roof_3') && (has(far, 'far_roof') || has(far, 'far_roof_tar'))) ||
    (p.node === 'roof_tar' && has(far, 'far_roof_tar'));
  const inEveryBay = (plan: ArkPlan, node: string): boolean => new Set(nodes(plan.pieces, node).map((p) => p.bay)).size === plan.shape.bays;

  it('for every deck count, light gap (or none yet) and size: walls, top deck and roof at the design’s own heights', () => {
    let checked = 0;
    for (const deck_count of [1, 2, 3, 4] as const) {
      for (const window_gap of [null, 1, 2, 3] as const) {
        for (const [hull_length, hull_width, hull_height] of [
          [200, 40, 20],
          [250, 50, 30],
          [300, 50, 30],
          [350, 60, 40],
        ] as const) {
          const design: Partial<Design> = { ...COMMANDED, deck_count, window_gap, hull_length, hull_width, hull_height, door_position: 'side' };
          for (const built of [{ frame: 1, door: 1, deck_1: 1, deck_2: 1, deck_3: 1, deck_4: 1, compartments: 0.4 }, ALL_DONE]) {
            const plan = arkPlan(map, viewOf(design, built));
            if (!plan) throw new Error('no plan');
            const near = new Set(plan.pieces.map(key));
            // Every bay node of the far ark is one of the near ark's, placed alike.
            for (const p of plan.far.filter((q) => q.file !== 'far')) expect(near.has(key(p))).toBe(true);
            // What the far ark leaves out of the near one is only what its stand-ins show.
            const farKeys = new Set(plan.far.map(key));
            for (const p of plan.pieces) if (!farKeys.has(key(p))) expect(replacedNear(p, deck_count, plan.far)).toBe(true);
            // The shell's walls as high as the bays' walls; no far roof with a band of its own.
            const shell = plan.far.find((p) => p.node === 'far_shell');
            expect(shell?.sy).toBeCloseTo(nodes(plan.pieces, 'frame_4')[0]?.sy ?? NaN, 9);
            for (const p of nodes(plan.far, 'roof_1')) expect(p.sy).toBeCloseTo(window_gap ?? NaN, 9);
            // The light gap and the roof: only once they stand in every bay, at the bays' own heights
            // and the design's own gap; none while no gap is set.
            const gapFar = plan.far.find((p) => p.node === 'far_gap');
            expect(gapFar !== undefined).toBe(window_gap !== null && inEveryBay(plan, 'roof_1'));
            if (gapFar) {
              const r1 = nodes(plan.pieces, 'roof_1')[0];
              expect(gapFar.y).toBeCloseTo(r1?.y ?? NaN, 9);
              expect(gapFar.sy).toBeCloseTo(r1?.sy ?? NaN, 9);
              expect(gapFar.sy).toBeCloseTo(window_gap ?? NaN, 9);
            }
            for (const [farNode, nearNodes] of [
              ['far_roof', ['roof_2', 'roof_3']],
              ['far_roof_tar', ['roof_tar']],
            ] as const) {
              const f = plan.far.find((p) => p.node === farNode);
              // The roof's own stand-in only until its coat stands, which holds it whole (step 26n: the two
              // had fought at the farthest zoom in a pale streak along the ridge).
              const covered = farNode === 'far_roof' && inEveryBay(plan, 'roof_tar');
              expect(f !== undefined).toBe(window_gap !== null && nearNodes.every((nn) => inEveryBay(plan, nn)) && !covered);
              if (f) {
                expect(f.y).toBeCloseTo(nodes(plan.pieces, nearNodes[0])[0]?.y ?? NaN, 9);
                expect(f.y).toBeCloseTo(plan.shape.wallTop + (window_gap ?? NaN) * C, 9);
                expect(f.sy).toBe(1);
              }
            }
            if (window_gap === null) expect(plan.far.some((p) => p.node === 'far_gap' || p.node.startsWith('far_roof'))).toBe(false);
            // The outer coat: where the near ark has every course of it, as high as its walls.
            const coatFar = plan.far.find((p) => p.node === 'far_coat');
            expect(coatFar !== undefined).toBe(inEveryBay(plan, 'tar_out_3'));
            if (coatFar) expect(coatFar.sy).toBeCloseTo(nodes(plan.pieces, 'tar_out_3')[0]?.sy ?? NaN, 9);
            // The entrance has no stand-in: it stays the near ark's own node, in its own bay.
            for (const p of plan.far.filter((q) => q.node.startsWith('door_'))) expect(near.has(key(p))).toBe(true);
            // The top deck where the near ark has it.
            const floor = plan.far.find((p) => p.node === 'far_floor');
            const open = !plan.pieces.some((p) => p.node === 'roof_2');
            if (open) {
              expect(floor).toBeDefined();
              const s = plan.shape.wallTop / HW;
              const top = deck_count === 1 ? s * Z1 : (nodes(plan.pieces, `deck${deck_count}_1`)[0]?.y ?? NaN);
              expect((floor?.y ?? NaN) + FAR_FLOOR_AT * (floor?.sy ?? NaN)).toBeCloseTo(top, 6);
            } else expect(floor).toBeUndefined();
            checked++;
          }
        }
      }
    }
    expect(checked).toBe(4 * 4 * 4 * 2);
  });
});

describe('the gear and the people at the work', () => {
  it('follows the work: staging only where walls, upper decks, the roof or the outer coat are worked on, never taller than the wall beside it', () => {
    const at = (built: Partial<Record<StageId, number>>) => siteWork(map, viewOf(COMMANDED, built));
    expect(at({ frame: 0.1 }).gear.some((g) => g.kind === 'scaffold')).toBe(false);
    const walls = at({ frame: 0.8 });
    const levels = walls.gear.filter((g) => g.kind === 'scaffold').map((g) => g.level);
    expect(levels).toEqual([1, 2, 3]);
    // Frame step 4 lays courses 19–30 on walls already 19 courses high.
    for (const l of levels) expect(2.8 * l - 0.24).toBeLessThanOrEqual((HW * 19) / 30 + 1e-6);
    expect(at({ frame: 1, door: 1, deck_1: 0.5 }).gear.some((g) => g.kind === 'scaffold')).toBe(false);
    expect(at({ frame: 1, door: 1, deck_1: 1, deck_2: 0.5 }).gear.some((g) => g.kind === 'scaffold')).toBe(true);
    const roof = at({ ...ALL_DONE, window: 0.5 });
    expect(Math.max(...roof.gear.filter((g) => g.kind === 'scaffold').map((g) => g.level))).toBe(4);
    const coat = at({ frame: 1, door: 1, deck_1: 1, deck_2: 1, deck_3: 1, compartments: 1, coating: 0.1 });
    expect(coat.gear.some((g) => g.kind === 'tarPot')).toBe(true);
    expect(coat.gear.some((g) => g.kind === 'hewing')).toBe(false);
    expect(at(ALL_DONE).gear).toEqual([]);
  });

  it('stands on the building ground beside the hull, the staging at the bay under work', () => {
    const g = buildingGround(map);
    if (!g) throw new Error('no ground');
    for (const design of DESIGNS) {
      for (const share of [0.05, 0.5, 0.8]) {
        const v = viewOf(design, { frame: share });
        const site = siteWork(map, v);
        const plan = arkPlan(map, v);
        const hull = site.hull;
        if (!hull || !plan) throw new Error('no hull');
        for (const q of site.gear) {
          expect(q.x - q.halfX).toBeGreaterThanOrEqual(Math.min(g.x0, hull.x0) - 1e-6);
          expect(q.x + q.halfX).toBeLessThanOrEqual(g.x1 + 0.1);
          expect(q.y).toBeGreaterThan(hull.y1);
          expect(q.y + q.halfY).toBeLessThan(g.y1);
        }
        const top = site.gear.filter((q) => q.kind === 'scaffold').at(-1);
        if (top && plan.work) expect(Math.abs(top.x - plan.work.x)).toBeLessThan(0.6);
        // South of the hull, or (the stations of a plan, placed where the camera sees them) off its ends.
        for (const s of site.spots) expect(s.y > hull.y1 || s.x < hull.x0 || s.x > hull.x1).toBe(true);
      }
    }
  });

  it('places the gear and the people from the building ground alone before a width is set: the same for every design', () => {
    const g = buildingGround(map);
    if (!g) throw new Error('no ground');
    const none = siteWork(map, viewOf({}, {}));
    expect(none.hull).toBeNull();
    expect(none.gear.length).toBeGreaterThan(0);
    for (const q of none.gear) {
      expect(q.y + q.halfY).toBeLessThan(g.y1);
      expect(q.y).toBeGreaterThan(g.rowY);
    }
    // Along the ground's own south edge, not off the wall of a commanded hull.
    expect(Math.max(...none.gear.map((q) => q.y + q.halfY))).toBeGreaterThan(g.y1 - 0.2);
    // A view whose design has a length but no width yet, or other values outside the hull: no ark, the same scene.
    const partial = siteWork(map, viewOf({ deck_count: 2, window_gap: 3, coating_sides: 'inside' }, {}));
    expect(partial).toEqual(none);
    expect(siteWork(map, viewOf({ hull_length: 250, hull_height: 40 }, {}))).toEqual(none);
  });
});

describe('a deck is laid bay by bay from the west (step 26d)', () => {
  it('places at the start and the end of every stage of every design what 57f792a0 placed (the plan, hashed)', () => {
    // ark-stage-ends.json: the hashes of `arkPlan` at those points (ark-views.ts `stageEndHashes`),
    // recorded on the code of 57f792a0 with `node tests/unit/art/record-ark-stage-ends.ts`. Only which
    // nodes stand in the middle of a deck changed.
    const now = stageEndHashes();
    expect(Object.keys(now).length).toBe(60);
    expect(now).toEqual(stageEndsBefore);
  });

  it('behind the front every bay whole, ahead every bay bare, the front bay with the floor toward the laid bays; the work in the front bay; the drawn share true to the number', () => {
    let worst = 0;
    for (const design of VIEW_DESIGNS) {
      const n = (design.hull_length as number) / 25;
      for (let k = 1; k <= (design.deck_count as number); k++) {
        const stage = `deck_${k}` as StageId;
        for (let done = 0; done < 2 * n; done++) {
          const plan = arkPlan(map, stageAt(design, stage, (done + 0.5) / (2 * n)));
          if (!plan) throw new Error('no plan');
          const at = `${n} bays, deck ${k}, ${done} units`;
          const front = Math.floor(done / 2);
          for (let b = 0; b < n; b++) {
            const here = plan.pieces.filter((p) => p.bay === b && p.node.startsWith(`deck${k}_`)).map((p) => p.node);
            // At the front: in a bay as it is, the first step and the west half of the second; in a
            // mirrored bay (its first step east of its middle), the half of the second toward the laid bays alone.
            const atFront = b > plan.shape.doorBay ? [`deck${k}_2${HALF_HI}`] : [`deck${k}_1`, `deck${k}_2${HALF_LO}`];
            const want = b < front ? [`deck${k}_1`, `deck${k}_2`] : b === front && done % 2 === 1 ? atFront : [];
            // Under the deck above (none yet) nothing is hidden: the pieces are exactly these.
            expect(here.sort(), `${at}, bay ${b}`).toEqual(want.sort());
            expect(plan.pieces.some((p) => p.bay === b && p.mirror !== b > plan.shape.doorBay), `${at}, bay ${b} mirrored`).toBe(false);
          }
          expect(plan.work, at).toMatchObject({ stage, bay: front, step: done % 2, x: plan.shape.bayX[front] });
          // Far out the same bays show the same nodes (low detail): a deck half laid does not jump with the zoom.
          const deckOf = (l: readonly ArkPiece[]): string[] => l.filter((p) => p.node.startsWith(`deck${k}_`)).map((p) => `${p.node}@${p.bay}`).sort();
          expect(deckOf(plan.far), at).toEqual(deckOf(plan.pieces));
          // The picture of progress shows no more and no less than is built: the laid floor, read from
          // the kit, runs from the west end to within a tenth of a bay of (units done ÷ 2) bays, near and far.
          for (const [set, list, low] of [['near', plan.pieces, false], ['far', plan.far, true]] as const) {
            const spans = deckSpans(list, k, low);
            const drawn = done === 0 ? 0 : (spans[spans.length - 1]?.[1] ?? 0) / BAY_M;
            if (done > 0) expect(spans.length, `${at}, ${set}: one stretch of floor`).toBe(1);
            const off = Math.abs(drawn - done / 2);
            worst = Math.max(worst, off);
            expect(off, `${at}, ${set}: drawn ${drawn.toFixed(3)} bays for ${done / 2}`).toBeLessThanOrEqual(0.1);
          }
        }
      }
    }
    expect(worst).toBeGreaterThan(0.05);
  });
});
