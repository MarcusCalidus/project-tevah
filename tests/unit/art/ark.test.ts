import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { arkPlan, BAY_M, siteWork } from '../../../src/art/ark.ts';
import type { ArkPiece } from '../../../src/art/ark.ts';
import { buildingGround } from '../../../src/art/site.ts';
import { fixtureState, getMap, playerView } from '../../../src/sim/index.ts';
import type { PlayerView, StageId, StageInfo } from '../../../src/sim/index.ts';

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
  const stages: StageInfo[] = (Object.keys(has) as StageId[]).map((stage) => {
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

const nodes = (pieces: readonly ArkPiece[], name: string): ArkPiece[] => pieces.filter((p) => p.node === name);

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
    const roof = arkPlan(map, viewOf(COMMANDED, { ...ALL_DONE, window: (n + 3) / (3 * n), door: 0 }));
    expect(roof && nodes(roof.pieces, 'roof_1').length).toBe(n);
    expect(roof?.pieces.filter((p) => p.node === 'roof_2').map((p) => p.bay)).toEqual([0, 1]);
    expect(roof?.pieces.filter((p) => p.node === 'roof_3').map((p) => p.bay)).toEqual([0]);
    expect(roof?.pieces.filter((p) => p.node === 'roof_tar').map((p) => p.bay)).toEqual([0]);
    expect(roof?.work).toMatchObject({ stage: 'window', bay: 1 });
    // Coating both sides: the outside course by course, then the inside.
    const coat = arkPlan(map, viewOf(COMMANDED, { frame: 1, deck_1: 1, deck_2: 1, deck_3: 1, compartments: 1, coating: 3.5 / 5 }));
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
    // The fixtures: early has the hull only, midgame the decks, late no window or door.
    const early = arkPlan(map, playerView(fixtureState('early')));
    expect(early?.pieces.every((p) => p.stage === 'frame')).toBe(true);
    const late = arkPlan(map, playerView(fixtureState('late')));
    expect(late?.pieces.some((p) => p.stage === 'window' || p.stage === 'door')).toBe(false);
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

describe('the gear and the people at the work', () => {
  it('follows the work: staging only where walls, upper decks, the roof or the outer coat are worked on, never taller than the wall beside it', () => {
    const at = (built: Partial<Record<StageId, number>>) => siteWork(map, viewOf(COMMANDED, built));
    expect(at({ frame: 0.1 }).gear.some((g) => g.kind === 'scaffold')).toBe(false);
    const walls = at({ frame: 0.8 });
    const levels = walls.gear.filter((g) => g.kind === 'scaffold').map((g) => g.level);
    expect(levels).toEqual([1, 2, 3]);
    // Frame step 4 lays courses 19–30 on walls already 19 courses high.
    for (const l of levels) expect(2.8 * l - 0.24).toBeLessThanOrEqual((HW * 19) / 30 + 1e-6);
    expect(at({ frame: 1, deck_1: 0.5 }).gear.some((g) => g.kind === 'scaffold')).toBe(false);
    expect(at({ frame: 1, deck_1: 1, deck_2: 0.5 }).gear.some((g) => g.kind === 'scaffold')).toBe(true);
    const roof = at({ ...ALL_DONE, window: 0.5, door: 0 });
    expect(Math.max(...roof.gear.filter((g) => g.kind === 'scaffold').map((g) => g.level))).toBe(4);
    const coat = at({ frame: 1, deck_1: 1, deck_2: 1, deck_3: 1, compartments: 1, coating: 0.1 });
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
        for (const s of site.spots) expect(s.y).toBeGreaterThan(hull.y1);
      }
    }
  });
});
