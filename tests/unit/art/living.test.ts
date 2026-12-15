/**
 * The living world, phase 1 (decisions 124 to 129): the family works where the season's plan sends
 * them, as soon as an order is given; the piles at the building ground follow the stocks; the family
 * sits together at home when nobody has work. Presentation only: the plan is the player's own input.
 */
import { describe, expect, it } from 'vitest';
import type { SiteWork } from '../../../src/art/ark.ts';
import { arkPlan, BAY_M, BEAM_STEPS, HEW_SIDE, HEW_STAND, NEAR_WORK, beamStacks, LOG_STEPS, logPiles, siteWork, STATIONS, TAR_STEPS, tarHeapSize } from '../../../src/art/ark.ts';
import { eveningShown, familyLayout, hexIndexAt, MOVE_OF, orderPlace, placesAt, siteFor } from '../../../src/art/family.ts';
import { rtKindsAt } from '../../../src/art/rt-family.ts';
import type { Doing, FigurePlace, PlannedOrders } from '../../../src/art/family.ts';
import before from './family-before-plans.json';
import { buildingGround, groundModel, MAT, newSample, onBuildingGround, sampleGround, SEEP } from '../../../src/art/ground.ts';
import { groundThing, roundBehindHead } from '../../../src/art/rounds.ts';
import type { RoundThing } from '../../../src/art/rounds.ts';
import { hiddenByTrees } from '../../../src/art/sight.ts';
import { hashInts } from '../../../src/art/hash.ts';
import { worldCentre } from '../../../src/art/hex.ts';
import { hexSteps, nephilimOf, villageLayout } from '../../../src/art/people.ts';
import { coverAt, homeLayout, onFieldEdge, settlementLayout, standAt, timberLevel, TIMBER_LEVELS } from '../../../src/art/placement.ts';
import { pieceSigned } from '../../../src/art/plots.ts';
import { shownAt, shownAtFor, shownHex } from '../../../src/render/explored.ts';
import { familyHexes, familyOf, peopleOf, shownPeople } from '../../../src/render/figures.ts';
import { CameraRig } from '../../../src/render/camera.ts';
import { hexCentre, mapRect } from '../../../src/render/coords.ts';
import { HeightGrid } from '../../../src/render/heights.ts';
import { sceneReport, sightsOf, WORK_KINDS } from '../../../src/render/inview.ts';
import type { WorkKind } from '../../../src/render/inview.ts';
import { DESIGN_PARAMETERS, FIXTURES, fixtureState, getMap, MEMBERS, newCampaign, playerView, referenceSeason } from '../../../src/sim/index.ts';
import type { Campaign, MemberId, Order, PlayerView, TaskId } from '../../../src/sim/index.ts';

const map = getMap();
const view = (f: (typeof FIXTURES)[number]): PlayerView => playerView(fixtureState(f));
const mid = view('midgame');
const late = view('late');
const start = view('start');
const footprint = new Set(map.arkFootprint);

/** A plan in which one member has an order and nobody else has one. */
/** An order of the simulation's shape for a task on a hex. */
function orderOf(task: TaskId, hex: number): Order {
  if (task === 'stay') return { task };
  if (task === 'haul') return { task, hex, cargo: map.hexes[hex]?.terrain === 'forest' ? 'logs' : 'raw_tar' };
  if (task === 'visit_smith') return { task, hex, sets: ['felling', 'shaping'] };
  return { task, hex };
}
const one = (member: MemberId, order: { task: TaskId; hex?: number }): PlannedOrders => ({ [member]: orderOf(order.task, order.hex ?? -1) });
const placeOf = (places: readonly FigurePlace[], member: MemberId): FigurePlace => places.find((p) => p.member === member) as FigurePlace;
const shownIn = (v: PlayerView, hex: number): boolean => shownHex(map, v, hex);

/** An explored hex of the given terrain, the first by index that is shown in the view. */
function hexOf(v: PlayerView, test: (hex: number) => boolean): number {
  const h = map.hexes.find((x) => shownIn(v, x.index) && test(x.index));
  if (!h) throw new Error('no such hex');
  return h.index;
}

/** A small seeded generator for the random plans. */
function rng(seed: number): () => number {
  let s = seed >>> 0 || 1;
  return () => {
    s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

/** A valid-looking order of every kind for a view: each task on a hex whose terrain the simulation allows for it. */
function ordersFor(v: PlayerView): Record<Exclude<TaskId, 'stay'>, number[]> {
  const shown = map.hexes.filter((h) => shownIn(v, h.index));
  const of = (t: string): number[] => shown.filter((h) => h.terrain === t).map((h) => h.index);
  const unexploredNext = map.hexes.filter((h) => !shownIn(v, h.index) && map.hexes.some((n) => hexSteps(map, n.index, h.index) === 1 && shownIn(v, n.index))).map((h) => h.index);
  const unsafe = new Set(v.regions.filter((r) => r.status === 'unsafe').map((r) => r.id));
  const safe = (list: number[]): number[] => list.filter((i) => !unsafe.has(map.hexes[i]?.region as never));
  return {
    fell: safe(of('forest')),
    haul: safe([...of('forest'), ...of('tarpit')]),
    hew: [...map.arkFootprint],
    join: [...map.arkFootprint],
    boil_tar: [...map.arkFootprint],
    coat: [...map.arkFootprint],
    gather_tar: safe(of('tarpit')),
    farm: safe(of('field').filter((i) => map.householdFields.includes(i))),
    store: [map.home, ...map.arkFootprint],
    explore: safe([...shown.filter((h) => h.terrain !== 'water' && !footprint.has(h.index)).map((h) => h.index), ...unexploredNext]),
    warn: safe(of('settlement')),
    visit_smith: safe(of('settlement').filter((i) => map.smiths.includes(i))),
  };
}

/** A random plan: each member has no order, `stay`, or a random order of a random kind. */
function randomPlan(v: PlayerView, seed: number): PlannedOrders {
  const r = rng(seed);
  const by = ordersFor(v);
  const tasks = (Object.keys(by) as (keyof typeof by)[]).filter((t) => by[t].length > 0);
  const out: Partial<Record<MemberId, Order>> = {};
  for (const m of MEMBERS) {
    const k = r();
    if (k < 0.15) continue;
    if (k < 0.25) {
      out[m] = { task: 'stay' };
      continue;
    }
    const task = tasks[Math.floor(r() * tasks.length)] as keyof typeof by;
    const hexes = by[task];
    out[m] = orderOf(task, hexes[Math.floor(r() * hexes.length)] as number);
  }
  return out;
}

/** The views of a few seeded campaigns, a season at a time (the reference strategy plays them). */
function seededViews(seeds: readonly number[], every: number, upTo: number): PlayerView[] {
  const out: PlayerView[] = [];
  for (const seed of seeds) {
    let c: Campaign = newCampaign(seed);
    for (let t = 0; t < upTo && !c.current.complete; t++) {
      if (t % every === 0) out.push(playerView(c.current));
      const r = referenceSeason(c);
      if (!r.ok) break;
      c = r.campaign;
    }
  }
  return out;
}

/** Points of a seep's crusted rim and of its middle, as round things (family.ts keeps them from behind a head). */
function seepRim(hex: number): RoundThing[] {
  const h = map.hexes[hex] as { col: number; row: number };
  const c = worldCentre(h.col, h.row);
  const out: RoundThing[] = [];
  for (let k = 0; k < 24; k++) for (const f of [0.35, 0.7, 1]) for (const up of [0.3, 0.8]) out.push(groundThing(map, c.x + SEEP.x + Math.cos((k / 24) * Math.PI * 2) * SEEP.rx * f, c.y + SEEP.y + Math.sin((k / 24) * Math.PI * 2) * SEEP.ry * f, up, 0.3));
  return out;
}

/** Every rule of a figure's place: on the ground it may stand on, clear of every other figure and of the houses. */
function expectFair(v: PlayerView, places: readonly FigurePlace[], what: string): void {
  const model = groundModel(map);
  const s = newSample();
  const home = homeLayout(map);
  const g = buildingGround(map);
  const hull = siteWork(map, v).hull;
  expect(places.length, what).toBe(8);
  expect(new Set(places.map((p) => p.member)).size, what).toBe(8);
  places.forEach((p, i) => {
    sampleGround(model, p.x, p.y, 64, s);
    // Nobody but a tar gatherer on the stained ground round a seep.
    if (s.mat === MAT.stain) expect(p.doing, `${what}: ${p.member} on the stain`).toBe('gather_tar');
    // A tar gatherer with no part of the seep's crust behind the head.
    if (p.doing === 'gather_tar') expect(roundBehindHead(map, p.x, p.y, 1.62, seepRim(p.hex)), `${what}: ${p.member} framed by the crust`).toBe(false);
    // Since step 24 a member on a field's hex may stand on its piece's edge (bound or headland), never on a bank or the rows.
    const bound = map.hexes[p.hex]?.terrain === 'field' && onFieldEdge(map, p.x, p.y);
    if (!bound) expect([MAT.soil, MAT.bed, MAT.wet, MAT.tar, MAT.bank], `${what}: ${p.member} ${p.doing} on ground ${s.mat}`).not.toContain(s.mat);
    // Never on the rows, measured from the ground as painted: on a plot's soil only where no furrow is
    // drawn yet (the headland), whatever onFieldEdge says (fault 5 of the review of step 24).
    if (s.mat === MAT.soil) expect(Math.abs(s.aux), `${what}: ${p.member} ${p.doing} on a furrow`).toBe(0);
    for (const q of places.slice(i + 1)) expect(Math.hypot(p.x - q.x, p.y - q.y), `${what}: ${p.member} and ${q.member}`).toBeGreaterThanOrEqual(0.04);
    if (p.hex === map.home) {
      for (const b of home.buildings) {
        const half = b.role === 'dwelling' ? { x: 0.19, y: 0.205 } : { x: b.width / 2, y: b.depth / 2 };
        expect(Math.abs(p.x - b.x) > half.x || Math.abs(p.y - b.y) > half.y, `${what}: ${p.member} in a house`).toBe(true);
      }
    }
    if (footprint.has(p.hex) && g) {
      expect(onBuildingGround(g, p.x, p.y), `${what}: ${p.member} off the building ground`).toBe(true);
      if (hull) expect(p.x > hull.x0 - 0.01 && p.x < hull.x1 + 0.01 && p.y > hull.y0 - 0.01 && p.y < hull.y1 + 0.01, `${what}: ${p.member} in the hull`).toBe(false);
    }
    if (map.hexes[p.hex]?.terrain === 'settlement') {
      const l = settlementLayout(map, p.hex);
      if (l.pen) expect(Math.hypot(p.x - l.pen.x, p.y - l.pen.y), `${what}: ${p.member} in the pen`).toBeGreaterThan(0.2 * l.pen.scale);
    }
    // Nobody stands on the stretch another member walks to and fro along.
    for (const q of places) {
      if (q === p || !q.route) continue;
      for (let k = 0; k + 1 < q.route.length; k++) {
        const a = q.route[k] as { x: number; y: number };
        const b = q.route[k + 1] as { x: number; y: number };
        const dx = b.x - a.x;
        const dy = b.y - a.y;
        const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
        const d = Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
        if (!p.route) expect(d, `${what}: ${p.member} on ${q.member}'s way`).toBeGreaterThanOrEqual(0.035);
        // Two carriers' stretches never meet.
        for (const r of p.route ?? []) {
          const u = Math.max(0, Math.min(1, ((r.x - a.x) * dx + (r.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
          expect(Math.hypot(r.x - a.x - dx * u, r.y - a.y - dy * u), `${what}: ${p.member}'s way meets ${q.member}'s`).toBeGreaterThanOrEqual(0.035);
        }
      }
    }
    // A working movement is the order's own (or the borrowed one listed in MOVE_OF), never another work's.
    expect(p.move === MOVE_OF[p.doing] || p.move === 'stand' || (p.doing === 'evening' && p.move === 'sit_b'), `${what}: ${p.member} ${p.doing} as ${p.move}`).toBe(true);
  });
}

describe('the plan reaches the map: each member works where the order sends them (decision 128)', () => {
  it('puts the member at the order’s place with the order’s work, for every kind of order', () => {
    const cases: { v: PlayerView; task: Exclude<TaskId, 'stay'>; hex: number; expect: string }[] = [
      { v: mid, task: 'fell', hex: hexOf(mid, (i) => map.hexes[i]?.terrain === 'forest' && (mid.timber.find((t) => t.hex === i)?.logs ?? 0) > 0), expect: 'fell' },
      { v: mid, task: 'haul', hex: hexOf(mid, (i) => map.hexes[i]?.terrain === 'forest'), expect: 'carry' },
      { v: mid, task: 'haul', hex: hexOf(mid, (i) => map.hexes[i]?.terrain === 'tarpit'), expect: 'carry' },
      { v: mid, task: 'hew', hex: map.ark, expect: 'hew' },
      { v: mid, task: 'join', hex: map.arkFootprint[0] as number, expect: 'hew' },
      { v: late, task: 'coat', hex: map.arkFootprint[map.arkFootprint.length - 1] as number, expect: 'stoop' },
      { v: late, task: 'boil_tar', hex: map.ark, expect: 'stoop' },
      { v: mid, task: 'gather_tar', hex: hexOf(mid, (i) => map.hexes[i]?.terrain === 'tarpit'), expect: 'stoop' },
      { v: mid, task: 'farm', hex: hexOf(mid, (i) => map.householdFields.includes(i)), expect: 'stoop' },
      { v: mid, task: 'store', hex: map.home, expect: 'carry' },
      { v: mid, task: 'explore', hex: hexOf(mid, (i) => map.hexes[i]?.terrain === 'hill' || map.hexes[i]?.terrain === 'plain'), expect: 'stand' },
      { v: mid, task: 'warn', hex: hexOf(mid, (i) => map.hexes[i]?.terrain === 'settlement'), expect: 'stand' },
      { v: mid, task: 'visit_smith', hex: hexOf(mid, (i) => map.smiths.includes(i)), expect: 'stand' },
    ];
    for (const c of cases) {
      for (const member of ['noah', 'ham_wife'] as const) {
        const places = familyLayout(map, c.v, 'auto', one(member, { task: c.task, hex: c.hex }));
        const p = placeOf(places, member);
        expect(p.hex, `${c.task}`).toBe(orderPlace(map, orderOf(c.task, c.hex)));
        expect(p.doing, `${c.task}`).toBe(c.task as Doing);
        expect(p.move, `${c.task} by ${member}`).toBe(c.expect);
        // Where the work is: in the order's hex, or on the building ground for the site's tasks.
        const h = map.hexes[p.hex] as { col: number; row: number };
        if (footprint.has(p.hex)) expect(footprint.has(hexIndexAt(map, p.x, p.y))).toBe(true);
        // A field's piece may reach a little past its hex (step 24): at work there, the member stands at it.
        else if (c.task === 'farm') expect(pieceSigned(map, p.hex, p.x, p.y)).toBeGreaterThan(-0.08);
        else expect(Math.hypot(p.x - worldCentre(h.col, h.row).x, p.y - worldCentre(h.col, h.row).y)).toBeLessThan(0.5);
        if (c.task === 'fell') {
          // Beside a standing tree.
          const trees = standAt(map, p.hex, timberLevel((c.v.timber.find((t) => t.hex === p.hex)?.logs ?? 0) / ((map.hexes[p.hex]?.fullTimber ?? 1) || 1)), (n) => shownIn(c.v, n)).trees;
          expect(Math.min(...trees.map((t) => Math.hypot(t.x - p.x, t.y - p.y)))).toBeLessThan(0.04);
        }
        if (c.task === 'hew' || c.task === 'join' || c.task === 'coat' || c.task === 'boil_tar') {
          // At one of the building ground's work spots.
          const spots = siteWork(map, c.v).spots;
          expect(spots.some((s) => Math.hypot(s.x - p.x, s.y - p.y) < 1e-9)).toBe(true);
        }
        if (c.task === 'haul' || c.task === 'store') expect(p.route?.length ?? 0).toBeGreaterThanOrEqual(2);
        if (c.task === 'visit_smith') {
          const smithy = settlementLayout(map, p.hex).smithy;
          expect(smithy).not.toBeNull();
          if (smithy) expect(Math.hypot(p.x - smithy.x, p.y - smithy.y)).toBeLessThan(0.81 * smithy.scale);
          // In front of the smithy, never behind it (the camera looks north).
          if (smithy) expect(p.y).toBeGreaterThan(smithy.y - 0.05);
        }
        // Everyone else has no order: they stand where the view puts them, doing nothing.
        for (const q of places) if (q.member !== member) expect([q.doing, q.move, q.hex]).toEqual(['stay', 'stand', c.v.members.find((m) => m.id === q.member)?.position]);
      }
    }
  });

  it('reads an order on any hex of the footprint as the simulation does: the site’s work on the building ground, storing at home', () => {
    for (const hex of map.arkFootprint) {
      for (const task of ['hew', 'join', 'boil_tar', 'coat'] as const) expect(orderPlace(map, { task, hex })).toBe(map.ark);
      expect(orderPlace(map, { task: 'store', hex })).toBe(map.home);
    }
    expect(orderPlace(map, { task: 'stay' })).toBeNull();
    expect(orderPlace(map, undefined)).toBeNull();
  });

  it('explores a hex still under the mist from the edge of its explored neighbour, looking across, and draws nothing on the hidden hex', () => {
    const hidden = map.hexes.find((h) => !shownIn(mid, h.index) && map.hexes.some((n) => hexSteps(map, n.index, h.index) === 1 && shownIn(mid, n.index)));
    expect(hidden).toBeDefined();
    if (!hidden) return;
    const places = familyOf(map, mid, 'auto', one('shem', { task: 'explore', hex: hidden.index }));
    const p = placeOf(places, 'shem');
    expect(p.doing).toBe('explore');
    expect(hexSteps(map, p.hex, hidden.index)).toBe(1);
    expect(shownIn(mid, p.hex)).toBe(true);
    expect(shownAt(map, mid, p.x, p.y)).toBe(true);
    // Facing the hidden hex.
    const t = worldCentre(hidden.col, hidden.row);
    expect(Math.sin(p.rotation) * (t.x - p.x) + Math.cos(p.rotation) * (t.y - p.y)).toBeGreaterThan(0);
  });

  it('never shows work for a member without an order or with `stay`, and never last season’s work once a plan is given', () => {
    for (const f of FIXTURES) {
      const v = view(f);
      for (const plan of [{}, Object.fromEntries(MEMBERS.map((m) => [m, { task: 'stay' }]))] as PlannedOrders[]) {
        const places = familyLayout(map, v, 'auto', plan);
        const evening = eveningShown(map, v, plan);
        for (const p of places) {
          expect(p.doing).toBe(evening ? 'evening' : 'stay');
          expect(['stand', 'sit_a', 'sit_b']).toContain(p.move);
          expect(p.hex).toBe(v.members.find((m) => m.id === p.member)?.position);
        }
      }
    }
  });

  const AFTER_THE_PINS: readonly string[] = ['stage_end', 'lamech'];
  it('without a plan places the eight exactly as at 7b8cacc (places, movements, facings); only the piles differ, and in the fixture “design” the hewing trestle that now stays lets a joiner work at it instead of standing in the hull', () => {
    const pinned = before as unknown as Record<string, [string, number, string, string, number, number, number, number][]>;
    let compared = 0;
    // Step 26f, round 2: a hewer at a trestle's end stands HEW_STAND (0.5 m) past the log's end and
    // HEW_SIDE (0.2 m) aside, the axis on the right, no longer 0.9 m past it on the axis (world units:
    // 0.02 nearer the end, 0.01 aside). The layout's spot whose old place this row stood at, if any.
    let site: SiteWork | null = null;
    const movedSpot = (old: readonly [string, number, string, string, number, number, number, number]): { x: number; y: number } | null => {
      for (const p of site?.spots ?? []) {
        if (p.doing !== 'hew' || !p.legacy) continue;
        const side = p.rotation < 0 ? 1 : -1;
        const was = { x: p.x + (side * (0.9 - HEW_STAND)) / 20, y: p.y - (side * HEW_SIDE) / 20 };
        if (Math.abs(was.x - old[4]) < 2e-6 && Math.abs(was.y - old[5]) < 2e-6) return { x: p.x, y: p.y };
      }
      return null;
    };
    const hewersMoved: string[] = [];
    for (const f of FIXTURES) {
      // `stage_end` and `lamech` (for the sound) did not exist when the old layout was recorded, so they have no pinned places. Any other
      // fixture without a pin is a pin that went missing, and fails.
      if (AFTER_THE_PINS.includes(f)) continue;
      expect(`${f}:auto` in pinned, `no pinned places for the fixture ${f}`).toBe(true);
      const v = view(f);
      site = siteWork(map, v);
      for (const phase of ['auto', 'day'] as const) {
        const now = familyLayout(map, v, phase).map((p) => [p.member, p.hex, p.doing, p.move, +p.x.toFixed(6), +p.y.toFixed(6), +p.rotation.toFixed(6), p.route ? p.route.length : 0]);
        const then = pinned[`${f}:${phase}`] as unknown[][];
        expect(now.length).toBe(8);
        now.forEach((row, i) => {
          const old = then[i] as [string, number, string, string, number, number, number, number];
          if (f === 'design' && old[0] === 'shem_wife') {
            // Before: the building ground was cleared while the decks waited for their design, and she stood at the hex's middle, inside the hull.
            const hull = siteWork(map, v).hull;
            expect(hull && old[4] > hull.x0 && old[4] < hull.x1 && old[5] > hull.y0 && old[5] < hull.y1).toBe(true);
            expect(row[3]).toBe('hew');
            expect(siteWork(map, v).spots.some((s) => s.legacy && Math.abs(s.x - (row[4] as number)) < 1e-6 && Math.abs(s.y - (row[5] as number)) < 1e-6)).toBe(true);
            return;
          }
          if (f === 'midgame' && old[0] === 'shem_wife') {
            // Step 26d lays a deck bay by bay: with the first deck at three quarters the work is in bay 8,
            // not in bay 5 (the second step's sixth bay of the old order), and the gear's row with its
            // trestle, where she joins, stands three bays (33.375 m) further east. All else as before.
            const work = arkPlan(map, v)?.work;
            expect(work).toMatchObject({ stage: 'deck_1', step: 1, bay: 8 });
            expect(row, `${f} ${phase} ${old[0]}`).toEqual([...old.slice(0, 4), +(old[4] + (3 * BAY_M) / 20).toFixed(6), ...old.slice(5)]);
            compared++;
            return;
          }
          const moved = old[3] === 'hew' ? movedSpot(old) : null;
          if (moved) {
            // Step 26f, round 2: a hewer at a trestle's end (art/ark.ts HEW_STAND, HEW_SIDE), so that the
            // adze comes down on the log. Who, where, what, facing as before; the place moved by exactly that.
            expect(row, `${f} ${phase} ${old[0]}`).toEqual([...old.slice(0, 4), +moved.x.toFixed(6), +moved.y.toFixed(6), ...old.slice(6)]);
            hewersMoved.push(`${f}:${phase} ${old[0]}: (${old[4]}, ${old[5]}) -> (${row[4]}, ${row[5]})`);
            compared++;
            return;
          }
          if (old[2] === 'farm') {
            // Step 24 made the fields joined plots: a member at work on one stands at its new outline
            // (checked as fair ground by the other tests); who, where and what are as before.
            expect(row.slice(0, 4), `${f} ${phase} ${old[0]}`).toEqual(old.slice(0, 4));
            compared++;
            return;
          }
          // Step 26l, round 2, item 6: in “late” Ham's wife (hewing) and in “complete” Shem's wife (joining) stood at
          // the hex's middle, inside the hull, as no gear was left to work at; re-pinned at the foot of the hull's
          // south wall, 11.6 m south of it (0.5 m off the wall, clear of its blocks by half a body), facing the wall.
          // A member warning at a settlement (Noah in every pin) was re-pinned in step 26l, round 2: without a
          // plan too, nobody of the settlement stands within 4 m of him or is turned to him within 7 m, so
          // he moved (at 187 by 4.39 m, in early, design and complete; at 309 by 5.03 m, in midgame) and
          // faces the settlement's middle from there. His place, facing and work are pinned exactly again.
          expect(row, `${f} ${phase} ${old[0]}`).toEqual(old);
          compared++;
        });
      }
    }
    expect(compared).toBe(94);
    // Shem's wife at the trestle in the fixture “early”, without a plan and by day: the only pinned hewers.
    expect(hewersMoved).toEqual(['early:auto shem_wife: (8.248125, 7.689453) -> (8.228125, 7.699453)', 'early:day shem_wife: (8.248125, 7.689453) -> (8.228125, 7.699453)']);
    console.log(`hewers moved:\n${hewersMoved.join('\n')}`);
  });

  it('is the same for the same map, view and plan', () => {
    const plan = randomPlan(mid, 7);
    expect(familyOf(map, mid, 'auto', plan)).toEqual(familyOf(map, mid, 'auto', plan));
    expect(peopleOf(map, mid, 'auto', plan)).toEqual(peopleOf(map, mid, 'auto', plan));
  });
});

describe('a warning', () => {
  it('is given apart, at the settlement’s edge: nobody of the settlement within 4 m, and nobody within 7 m faces the member', () => {
    let checked = 0;
    for (const v of [mid, late, view('early')]) {
      for (const st of map.settlements.filter((i) => shownIn(v, i))) {
        const people = villageLayout(map, st);
        for (const who of MEMBERS) {
          const p = placeOf(familyOf(map, v, 'auto', { [who]: orderOf('warn', st) }), who);
          expect(p.doing).toBe('warn');
          for (const q of people) {
            const d = Math.hypot(q.x - p.x, q.y - p.y);
            expect(d * 20, `${st} ${who} beside ${q.move}`).toBeGreaterThanOrEqual(4);
            if (d < 0.35) expect((Math.sin(q.rotation) * (p.x - q.x) + Math.cos(q.rotation) * (p.y - q.y)) / d, `${st} ${who}: ${q.move} faces the member`).toBeLessThanOrEqual(0.5);
          }
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(8);
  });

  /**
   * The sweep of 2026-12-15 read a woman at arm's length in front of "Noah" at the midgame market: she and the man are the
   * settlement's two who talk (`talk_a`, `talk_b`, art/people.ts), and nobody of the family is on that hex in the fixture. This holds
   * what section 4 asks wherever a member of the family stands at a settlement, on the play screen (any plan, the empty one too) and in
   * real time (`placesAt`): every settlement figure's place and every point of its walk at least 4 m (0.2) away, and none within 7 m
   * (0.35) turned to the member. Only the smith's customer may come closer (section 2), and only to the smith. Step 26l, round 2: the
   * layout without a plan (the fixture map page, src/app/map-page.ts) keeps the same rule.
   */
  it('keeps every member at a settlement apart from its people: the fixtures and seeded campaigns, without a plan, with no orders, warning, looking about and staying, and in real time', () => {
    const views = [...FIXTURES.map(view), ...seededViews([11, 23, 37], 6, 160)];
    let checked = 0;
    const expectApart = (p: Pick<FigurePlace, 'x' | 'y' | 'hex' | 'doing'>, what: string): void => {
      if (map.hexes[p.hex]?.terrain !== 'settlement' || p.doing === 'visit_smith') return;
      for (const q of villageLayout(map, p.hex)) {
        const d = Math.min(...[q, ...(q.route ?? [])].map((r) => Math.hypot(r.x - p.x, r.y - p.y)));
        expect(d * 20, `${what}: beside ${q.key} (${q.move})`).toBeGreaterThanOrEqual(4);
        const at = Math.hypot(q.x - p.x, q.y - p.y);
        if (at < 0.35) expect((Math.sin(q.rotation) * (p.x - q.x) + Math.cos(q.rotation) * (p.y - q.y)) / at, `${what}: ${q.key} (${q.move}) faces the member`).toBeLessThanOrEqual(0.5);
      }
      checked++;
    };
    views.forEach((v, vi) => {
      for (const p of familyOf(map, v, 'auto', {})) expectApart(p, `view ${vi}, no orders, ${p.member}`);
      for (const phase of ['auto', 'day'] as const) for (const p of familyLayout(map, v, phase)) expectApart(p, `view ${vi}, without a plan (${phase}), ${p.member}`);
      for (const st of map.settlements.filter((i) => shownIn(v, i))) {
        for (const task of ['warn', 'explore'] as const) {
          const plan = Object.fromEntries(MEMBERS.map((m) => [m, orderOf(task, st)])) as PlannedOrders;
          for (const p of familyOf(map, v, 'auto', plan)) expectApart(p, `view ${vi}, all ${task} at ${st}, ${p.member}`);
        }
        for (const [mi, table] of placesAt(map, v, MEMBERS, st, rtKindsAt(map, st), shownAtFor(map, v)).entries()) {
          for (const [doing, p] of table) expectApart(p, `view ${vi}, real time at ${st}, ${MEMBERS[mi]} ${doing}`);
        }
      }
    });
    expect(checked).toBeGreaterThan(1000);
  });
});

/**
 * Item 6 of step 26l: on the fixture “complete” a member stood 0.4 m off the hull's east end wall, and the corner
 * timbers (0.30 m proud of both faces, on blocks 0.38 m out) covered half of her from the north and the south;
 * without a plan, a hewer or joiner whose work had no gear left stood at the hex's middle, inside the hull. No
 * member's place lies in the ark as drawn or within half a body of it (0.25 m): the hull's walls with the
 * blocks under them (0.18 m out, tools/blender/models_ark.py BLOCK_OUT), the corner timbers on their blocks
 * (0.38 m out of both faces), the entrance's ramp of earth once the entrance stands (4.6 m long from 0.2 m out,
 * 4 m wide with banks of 1.6 m to each side), and the staging's sections. For every fixture and the seeded
 * campaigns: without a plan, with the empty plan, with random plans, with all eight at each kind of work on the
 * building ground, and in real time (`placesAt`) at every hex of the footprint.
 */
describe('no member stands in the ark or against it', () => {
  const BODY = 0.25 / 20;
  const keepOut = (v: PlayerView): { x0: number; x1: number; y0: number; y1: number }[] => {
    const site = siteWork(map, v);
    const hull = site.hull;
    if (!hull) return [];
    const m = 1 / 20;
    const out = [{ x0: hull.x0 - 0.18 * m - BODY, x1: hull.x1 + 0.18 * m + BODY, y0: hull.y0 - 0.18 * m - BODY, y1: hull.y1 + 0.18 * m + BODY }];
    for (const x of [hull.x0, hull.x1]) for (const y of [hull.y0, hull.y1]) out.push({ x0: Math.min(x, x + Math.sign(x - (hull.x0 + hull.x1) / 2) * 0.38 * m) - BODY, x1: Math.max(x, x + Math.sign(x - (hull.x0 + hull.x1) / 2) * 0.38 * m) + BODY, y0: Math.min(y, y + Math.sign(y - (hull.y0 + hull.y1) / 2) * 0.38 * m) - BODY, y1: Math.max(y, y + Math.sign(y - (hull.y0 + hull.y1) / 2) * 0.38 * m) + BODY });
    const plan = arkPlan(map, v);
    if (plan?.shape) {
      const s = plan.shape;
      if (plan.pieces.some((p) => p.node === 'door_side')) {
        const x = s.bayX[s.doorBay] as number;
        out.push({ x0: x - (2 + 1.6) * m - BODY, x1: x + (2 + 1.6) * m + BODY, y0: hull.y1, y1: hull.y1 + (0.2 + 4.6) * m + BODY });
      }
      if (plan.pieces.some((p) => p.node === 'door_end')) out.push({ x0: hull.x0 - (0.2 + 4.6) * m - BODY, x1: hull.x0, y0: s.rowY - (2 + 1.6) * m - BODY, y1: s.rowY + (2 + 1.6) * m + BODY });
    }
    // A staging section as models_ark_gear.py builds it: a platform 3.6 m by 1.6 m, its ramp 6.4 m to the west.
    for (const q of site.gear) if (q.kind === 'scaffold') out.push({ x0: q.x - (1.8 + 6.4) * m - BODY, x1: q.x + 1.8 * m + BODY, y0: q.y - 0.8 * m - BODY, y1: q.y + 0.8 * m + BODY });
    return out;
  };
  it('keeps every member out of the hull, its blocks, corner timbers, ramp and staging, by half a body', () => {
    const views = [...FIXTURES.map(view), ...seededViews([11, 23, 37], 6, 160)];
    const site = new Set([map.ark, ...map.arkFootprint]);
    let checked = 0;
    const problems: string[] = [];
    views.forEach((v, vi) => {
      const boxes = keepOut(v);
      if (boxes.length === 0) return;
      const look = (p: Pick<FigurePlace, 'x' | 'y'>, what: string): void => {
        checked++;
        const b = boxes.find((r) => p.x > r.x0 && p.x < r.x1 && p.y > r.y0 && p.y < r.y1);
        if (b) problems.push(`view ${vi} ${what} at (${p.x.toFixed(3)}, ${p.y.toFixed(3)})`);
      };
      for (const phase of ['auto', 'day'] as const) for (const p of familyLayout(map, v, phase)) look(p, `without a plan (${phase}) ${p.member} ${p.doing}`);
      for (const p of familyOf(map, v, 'auto', {})) look(p, `empty plan ${p.member} ${p.doing}`);
      for (let k = 0; k < 4; k++) for (const p of familyOf(map, v, 'auto', randomPlan(v, hashInts(vi, k, 7)))) look(p, `random plan ${k} ${p.member} ${p.doing}`);
      for (const task of ['hew', 'join', 'coat', 'boil_tar', 'stay'] as const) {
        const plan = Object.fromEntries(MEMBERS.map((m) => [m, orderOf(task, map.ark)])) as PlannedOrders;
        for (const p of familyOf(map, v, 'auto', plan)) look(p, `all ${task} ${p.member}`);
      }
      for (const hex of site) {
        for (const [mi, table] of placesAt(map, v, MEMBERS, hex, rtKindsAt(map, hex), shownAtFor(map, v)).entries()) {
          for (const [doing, p] of table) look(p, `real time at ${hex} ${MEMBERS[mi]} ${doing}`);
        }
      }
    });
    expect(checked).toBeGreaterThan(5000);
    expect(problems.slice(0, 20)).toEqual([]);
  }, 600_000);
});

describe('the evening at home', () => {
  it('shows when all eight are at home and nobody has work this season; the first order of work ends it', () => {
    expect(eveningShown(map, start, {})).toBe(true);
    expect(familyLayout(map, start, 'auto', {}).every((p) => p.doing === 'evening')).toBe(true);
    expect(eveningShown(map, start, { noah: { task: 'stay' } })).toBe(true);
    const fell = hexOf(start, (i) => map.hexes[i]?.terrain === 'forest');
    expect(eveningShown(map, start, { noah: { task: 'fell', hex: fell } })).toBe(false);
    const places = familyLayout(map, start, 'auto', { noah: { task: 'fell', hex: fell } });
    expect(places.some((p) => p.doing === 'evening')).toBe(false);
    // Storing is work at home: no evening either.
    expect(eveningShown(map, start, { ham: { task: 'store', hex: map.home } })).toBe(false);
    // Somebody who ended the last season away from home: no evening, whatever the plan.
    const away: PlayerView = { ...start, members: start.members.map((m, i) => (i === 3 ? { ...m, position: fell } : m)) };
    expect(eveningShown(map, away, {})).toBe(false);
  });
});

describe('eight figures, each on fair ground, over seeded campaigns and random plans', () => {
  const views = [...FIXTURES.map(view), ...seededViews([11, 23, 37], 6, 160)];
  it(`keeps every rule for ${views.length} views × 12 plans`, () => {
    let checked = 0;
    let working = 0;
    views.forEach((v, vi) => {
      for (let k = 0; k < 12; k++) {
        const plan = randomPlan(v, hashInts(vi, k, 99));
        const places = familyOf(map, v, 'auto', plan);
        expectFair(v, places, `view ${vi} plan ${k}`);
        // All eight are drawn: none on a hidden hex or in the mist's edge.
        const drawn = shownPeople(map, v, 'auto', plan).filter((p) => p.body.startsWith('figure_'));
        expect(drawn.length, `view ${vi} plan ${k}`).toBe(8);
        // Each member with an order is at its place (or beside a hidden hex they explore).
        for (const p of places) {
          const at = orderPlace(map, plan[p.member]);
          if (at === null) continue;
          if (shownIn(v, at)) expect(p.hex).toBe(at);
          else expect(hexSteps(map, p.hex, at)).toBe(1);
          if (p.move !== 'stand') working++;
        }
        checked++;
      }
    });
    expect(checked).toBeGreaterThan(100);
    expect(working).toBeGreaterThan(checked);
    // Heavy: many views and plans; a loaded machine needs more than the default minute.
  }, 300_000);

  it('keeps every Nephilim figure more than two steps from every figure of the family, also when a plan sends a member to the edge of a threatened region', () => {
    let tried = 0;
    for (const f of FIXTURES) {
      const v = view(f);
      const giants = nephilimOf(map, v);
      for (const g of giants) {
        // A member sent to explore a hex beside the figure's hex, or two steps from it.
        const near = map.hexes.filter((h) => shownIn(v, h.index) && hexSteps(map, h.index, g.hex) >= 1 && hexSteps(map, h.index, g.hex) <= 2 && !footprint.has(h.index));
        for (const h of near.slice(0, 4)) {
          const plan = one('japheth', { task: 'explore', hex: h.index });
          const people = peopleOf(map, v, 'auto', plan);
          const family = people.filter((p) => p.body.startsWith('figure_'));
          const hexes = new Set(familyHexes(map, familyOf(map, v, 'auto', plan)));
          for (const p of family) hexes.add(hexIndexAt(map, p.x, p.y));
          for (const n of people.filter((p) => p.body.startsWith('nephilim_'))) {
            for (const hex of hexes) expect(hexSteps(map, hex, n.hex), `${f}: ${n.key} beside ${hex}`).toBeGreaterThan(2);
          }
          // The figure the member came near is gone for the season.
          expect(people.some((p) => p.key === g.key)).toBe(false);
          tried++;
        }
      }
    }
    expect(tried).toBeGreaterThan(3);
    // Heavy: many views and plans; a loaded machine needs more than the default minute.
  }, 300_000);
});

describe('the piles at the building ground follow the stocks', () => {
  it('grow in a few clear steps and are gone at nothing (as the stock strip shows it, to a tenth)', () => {
    expect(logPiles(0)).toEqual([]);
    expect(logPiles(0.04)).toEqual([]);
    expect(logPiles(0.05)).toEqual([3]);
    expect(logPiles(LOG_STEPS[0] - 0.1)).toEqual([3]);
    expect(logPiles(LOG_STEPS[0])).toEqual([6]);
    expect(logPiles(LOG_STEPS[1])).toEqual([6, 5]);
    expect(logPiles(LOG_STEPS[2])).toEqual([6, 5, 6]);
    expect(logPiles(500)).toEqual([6, 5, 6]);
    expect(beamStacks(0)).toBe(0);
    expect(beamStacks(0.3)).toBe(1);
    expect(beamStacks(BEAM_STEPS[0])).toBe(2);
    expect(tarHeapSize(0)).toBe(0);
    expect(tarHeapSize(1)).toBeLessThan(tarHeapSize(TAR_STEPS[0]));
    expect(tarHeapSize(TAR_STEPS[0])).toBeLessThan(tarHeapSize(TAR_STEPS[1]));
    // Never shrinking as a stock grows.
    let last = -1;
    for (let a = 0; a < 120; a += 0.5) {
      const size = logPiles(a).reduce((s, n) => s + n, 0) * 10 + beamStacks(a) * 100 + tarHeapSize(a);
      expect(size).toBeGreaterThanOrEqual(last);
      last = size;
    }
  });

  it('shows exactly what the view’s stocks hold, on trodden earth, clear of the hull and of every worker, for every design and every step', () => {
    const model = groundModel(map);
    const s = newSample();
    const g = buildingGround(map);
    expect(g).not.toBeNull();
    if (!g) return;
    const options = (id: string): readonly (number | string)[] => (DESIGN_PARAMETERS.find((p) => p.id === id)?.options ?? []) as readonly (number | string)[];
    const bases = [start, view('early'), mid, view('design'), late];
    const amounts = [0, 3, 15, 45, 90];
    let checked = 0;
    for (const base of bases) {
      for (const length of [null, ...options('hull_length')]) {
        for (const width of options('hull_width')) {
          const design = length === null ? base.design : { ...base.design, hull_length: length, hull_width: width };
          for (const a of amounts) {
            const v: PlayerView = { ...base, design: design as PlayerView['design'], stock: { ...base.stock, logs: a, beams: a, rawTar: a / 3, pitch: 0 } };
            const site = siteWork(map, v);
            const complete = site.gear.length === 0 && site.spots.length === 0 && site.hull !== null;
            if (complete) continue;
            // Every step's piles on every design, the largest hull too.
            expect(site.logs.map((l) => l.count)).toEqual(logPiles(a));
            expect(site.gear.filter((q) => q.kind === 'beamStack').length).toBe(beamStacks(a));
            expect(site.tar === null).toBe(tarHeapSize(a / 3) === 0);
            if (site.tar) expect(site.tar.size).toBe(tarHeapSize(a / 3));
            // The tar pot stands with tar at the site.
            if (a > 0) expect(site.gear.some((q) => q.kind === 'tarPot')).toBe(true);
            const pieces = [
              // A pile of logs at its largest step is about 2.7 m long and 1.8 m deep (the model at its scale, turned a little).
              ...site.logs.map((l) => ({ x: l.x, y: l.y, hx: 1.45 / 20, hy: 1.0 / 20 })),
              ...site.gear.filter((q) => q.kind === 'beamStack' || q.kind === 'tarPot').map((q) => ({ x: q.x, y: q.y, hx: q.halfX, hy: q.halfY })),
              ...(site.tar ? [{ x: site.tar.x, y: site.tar.y, hx: (1.2 * site.tar.size) / 20, hy: (1.0 * site.tar.size) / 20 }] : []),
              // Every station's room, whether or not its gear stands.
              ...site.stations.filter((q) => !site.gear.some((g) => g.kind === q.kind && g.x === q.x && g.y === q.y)).map((q) => ({ x: q.x, y: q.y, hx: q.halfX, hy: q.halfY })),
            ];
            // Every station's room and every work place is in the camera's sight: south of the hull or off its ends,
            // never behind it; and clear of the blocks under the hull's edge and the corner timbers (0.3 m out, 0.6 m kept).
            if (site.hull) {
              const hull = site.hull;
              // (Every pile too.)
              const piles = [...site.logs, ...site.gear.filter((q) => q.kind === 'beamStack'), ...(site.tar ? [site.tar] : [])];
              for (const q of [...site.stations, ...site.spots, ...piles]) expect(q.y > hull.y1 || q.x < hull.x0 || q.x > hull.x1, `${length}x${width}: ${q.x.toFixed(2)}, ${q.y.toFixed(2)} behind the hull`).toBe(true);
              // Nothing stands in front of the staging (a level beam before its posts makes crosses).
              for (const st of site.gear.filter((q) => q.kind === 'scaffold')) {
                for (const q of [...site.stations, ...piles]) if (q.y > st.y) expect(Math.abs(q.x - st.x) > st.halfX, `${length}x${width}: in front of the staging`).toBe(true);
              }
              for (const q of site.stations) expect(q.x + q.halfX < hull.x0 - 0.6 / 20 || q.x - q.halfX > hull.x1 + 0.6 / 20 || q.y - q.halfY > hull.y1 + 0.6 / 20 || q.y + q.halfY < hull.y0 - 0.6 / 20).toBe(true);
              for (const q of site.spots) expect(q.x < hull.x0 - 0.6 / 20 || q.x > hull.x1 + 0.6 / 20 || q.y > hull.y1 + 0.6 / 20 || q.y < hull.y0 - 0.6 / 20).toBe(true);
            }
            // Every station has its room: four trestles, four pots.
            expect(site.stations.filter((q) => q.kind === 'hewing').length).toBe(STATIONS);
            expect(site.stations.filter((q) => q.kind === 'tarPot').length).toBe(STATIONS);
            for (const p of pieces) {
              for (const [dx, dy] of [[0, 0], [-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
                const x = p.x + dx * p.hx;
                const y = p.y + dy * p.hy;
                expect(onBuildingGround(g, x, y), `${length}x${width} at ${a}`).toBe(true);
                sampleGround(model, x, y, 64, s);
                expect(s.mat, `${length}x${width} at ${a}: ${x.toFixed(3)}, ${y.toFixed(3)}`).toBe(MAT.site);
                if (site.hull) expect(x > site.hull.x0 && x < site.hull.x1 && y > site.hull.y0 && y < site.hull.y1).toBe(false);
              }
              // No work spot inside a pile or a station.
              for (const w of site.spots) expect(Math.abs(w.x - p.x) > p.hx * 0.8 || Math.abs(w.y - p.y) > p.hy * 0.8).toBe(true);
              for (const t of site.tools) expect(Math.abs(t.x - p.x) > p.hx * 0.8 || Math.abs(t.y - p.y) > p.hy * 0.8).toBe(true);
            }
            // Piles never overlap one another.
            pieces.forEach((p, i) => pieces.slice(i + 1).forEach((q) => expect(Math.abs(p.x - q.x) >= p.hx + q.hx - 0.005 || Math.abs(p.y - q.y) >= p.hy + q.hy - 0.005).toBe(true)));
            checked++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(100);
  });

  it('keeps figures of the family clear of the piles and the tar pot at every step', () => {
    for (const a of [0, 3, 15, 45, 90]) {
      for (const base of [mid, late]) {
        const v: PlayerView = { ...base, stock: { ...base.stock, logs: a, beams: a, rawTar: a / 3, pitch: a } };
        const plan = Object.fromEntries(MEMBERS.map((m, i) => [m, { task: (['hew', 'join', 'boil_tar', 'coat'] as const)[i % 4], hex: map.ark }])) as PlannedOrders;
        const places = familyLayout(map, v, 'auto', plan);
        expectFair(v, places, `stocks ${a}`);
        const site = siteWork(map, v);
        for (const p of places) {
          for (const l of site.logs) expect(Math.hypot(p.x - l.x, p.y - l.y)).toBeGreaterThan(0.06);
          if (site.tar) expect(Math.hypot(p.x - site.tar.x, p.y - site.tar.y)).toBeGreaterThan((1.0 * site.tar.size) / 20);
        }
      }
    }
  });
});

describe('what is heard is what is drawn', () => {
  const rect = mapRect(map);
  const ground = { x0: rect.x0 - 2, z0: rect.z0 - 2, x1: rect.x1 + 2, z1: rect.z1 + 2 };
  it('counts in `sceneInView().work` exactly the figures drawn at work, by kind, with a plan', () => {
    const heights = HeightGrid.forMap(map, ground, 0.1);
    heights.reveal(map, (h) => shownHex(map, mid, h));
    const level = heights.smoothed();
    const rig = new CameraRig(rect, (x, z) => level.at(x, z));
    rig.resize(1440, 900);
    for (let k = 0; k < 8; k++) {
      const plan = randomPlan(mid, 500 + k);
      const sights = sightsOf(map, mid, 'auto', plan);
      const drawn = shownPeople(map, mid, 'auto', plan).filter((p) => p.body.startsWith('figure_'));
      const places = familyOf(map, mid, 'auto', plan);
      const expected = places.filter((p) => (WORK_KINDS as readonly string[]).includes(p.doing) && p.move !== 'stand' && drawn.some((d) => d.key === p.member));
      expect(sights.work.length).toBe(expected.length);
      for (const w of sights.work) {
        const p = expected.find((q) => q.x === w.x && q.y === w.z) as FigurePlace;
        expect(p).toBeDefined();
        expect(w.kind).toBe(p.doing as WorkKind);
        // The drawn figure does that work's movement (or the one it borrows, MOVE_OF).
        expect(p.move).toBe(MOVE_OF[p.doing]);
      }
      // And the report over the ark, from close, hears only kinds that are drawn.
      const c = hexCentre(map, map.ark);
      const cam = rig.clamp({ x: c.x, z: c.z, dist: rig.distOf(0.2) });
      const r = sceneReport({ map, view: mid, rig, cam, heightAt: (x, z) => heights.at(x, z), sights, drawn: { figures: true, herds: true, smithy: true, stalls: true } });
      for (const kind of WORK_KINDS) if (r.work[kind] > 0) expect(sights.work.some((w) => w.kind === kind)).toBe(true);
    }
  });

  it('hears all eight at work when all eight are ordered to one work at the building ground', () => {
    const plan = Object.fromEntries(MEMBERS.map((m) => [m, orderOf('hew', map.ark)])) as PlannedOrders;
    expect(familyOf(map, mid, 'auto', plan).filter((p) => p.move === 'hew').length).toBe(8);
    expect(sightsOf(map, mid, 'auto', plan).work.filter((w) => w.kind === 'hew').length).toBe(8);
  });
});

describe('a member with a work order is always drawn doing that work', () => {
  it('at every stage of the ark, for every kind of order, with up to all eight at the same work', () => {
    const stages = seededViews([5], 2, 200);
    expect(stages.length).toBeGreaterThan(40);
    let checked = 0;
    for (const v of [...FIXTURES.map(view), ...stages]) {
      const by = ordersFor(v);
      // Every kind, and exploring both a known hex and one still under the mist.
      const jobs: [keyof typeof by, number][] = [];
      for (const task of Object.keys(by) as (keyof typeof by)[]) {
        const list = by[task];
        const picks = task === 'explore' ? [list.find((i) => shownIn(v, i)), list.find((i) => !shownIn(v, i))] : [list[0]];
        for (const hex of picks) if (hex !== undefined) jobs.push([task, hex]);
      }
      for (const [task, hex] of jobs) {
        // Everyone at that work, and everyone but one (who has another order).
        for (const plan of [Object.fromEntries(MEMBERS.map((m) => [m, orderOf(task, hex)])), Object.fromEntries(MEMBERS.slice(1).map((m) => [m, orderOf(task, hex)]))] as PlannedOrders[]) {
          const places = familyOf(map, v, 'auto', plan);
          for (const p of places) {
            if (!plan[p.member]) continue;
            const timber = v.timber.find((t) => t.hex === p.hex)?.logs ?? 0;
            // The one exception: felling in a wood with no timber left, which brings nothing: the member stands among the stumps.
            if (task === 'fell' && timber <= 0) expect(p.move).toBe('stand');
            else expect(p.move, `turn ${v.turn} ${v.currentStage} ${task} by ${p.member}`).toBe(MOVE_OF[task as Doing]);
            // A wood with timber left keeps trees, and the feller is at one of them.
            if (task === 'fell' && timber > 0) {
              const trees = standAt(map, p.hex, timberLevel(timber / ((map.hexes[p.hex]?.fullTimber ?? 1) || 1)), (n) => shownIn(v, n)).trees;
              expect(trees.length).toBeGreaterThan(0);
              expect(Math.min(...trees.map((t) => Math.hypot(t.x - p.x, t.y - p.y)))).toBeLessThan(0.04);
            }
            checked++;
          }
          expectFair(v, places, `turn ${v.turn} ${task}`);
        }
      }
    }
    expect(checked).toBeGreaterThan(3000);
    // Heavy: many views and plans; a loaded machine needs more than the default minute.
  }, 300_000);

  it('sets up a station for whoever works at it, and none for nobody', () => {
    const none = siteFor(map, mid, {});
    const all = siteFor(map, mid, Object.fromEntries(MEMBERS.map((m) => [m, orderOf('hew', map.ark)])) as PlannedOrders);
    // The work's own trestle, and the four stations with a plan's hewers.
    expect(all.gear.filter((g) => g.kind === 'hewing').length).toBe(STATIONS + 1);
    expect(none.gear.filter((g) => g.kind === 'hewing').length).toBe(1);
    // The rooms are the same whoever works: a station appears where its room is.
    expect(all.stations).toEqual(none.stations);
    expect(all.gear.filter((q) => q.kind === 'hewing' && all.stations.some((st) => st.kind === 'hewing' && Math.abs(st.x - q.x) < 1e-9 && Math.abs(st.y - q.y) < 1e-9)).length).toBe(STATIONS);
  });
});

describe('what the camera sees of the work', () => {
  it('every place at the building ground’s work is in sight past the full forest, off the staging and the entrance’s ramp, for every design', () => {
    const options = (id: string): readonly (number | string)[] => (DESIGN_PARAMETERS.find((p) => p.id === id)?.options ?? []) as readonly (number | string)[];
    let checked = 0;
    let close = 0;
    for (const base of [view('early'), mid, view('design'), late]) {
      for (const length of [null, ...options('hull_length')]) {
        for (const width of options('hull_width')) {
          const v: PlayerView = length === null ? base : { ...base, design: { ...base.design, hull_length: length, hull_width: width } as PlayerView['design'] };
          const site = siteWork(map, v);
          const work = arkPlan(map, v)?.work;
          for (const q of site.spots.filter((p) => p.slot >= 0)) {
            if (q.doing === 'join' || q.doing === 'coat') {
              // Joiners and coaters at the part being built: the bay under work and its neighbours, in sight where the trees allow.
              if (work) expect(Math.abs(q.x - work.x), `${length}x${width}: ${q.doing} ${q.slot} far from the work`).toBeLessThanOrEqual((NEAR_WORK * BAY_M) / 20 + 1e-9);
            } else {
              // The stations: seen from the middle zoom, but on the largest hulls, whose ground in front of the wood is full.
              if (((length as number | null) ?? 0) < 300) expect(hiddenByTrees(map, v, q.x, q.y, 'middle'), `${length}x${width}: ${q.doing} ${q.slot} hidden by trees`).toBe(false);
            }
            if (!hiddenByTrees(map, v, q.x, q.y, 'all')) close++;
            // The staging runs from its lowest section's west end to just past its top (art/ark.ts: the climbing way's model ends 1.9 m past the top section's middle).
            const sections = site.gear.filter((g) => g.kind === 'scaffold');
            if (sections.length > 0) {
              const from = Math.min(...sections.map((g) => g.x - g.halfX));
              const to = Math.max(...sections.map((g) => g.x)) + 1.9 / 20;
              expect(q.x <= from - 0.5 / 20 || q.x >= to + 0.5 / 20 || q.y > (sections[0] as { y: number }).y + 2 / 20, `${length}x${width}: ${q.doing} against the staging`).toBe(true);
            }
            checked++;
          }
          const plan = arkPlan(map, v);
          const door = plan?.pieces.some((p) => p.node === 'door_side') && plan.shape;
          if (door && plan) {
            const bx = plan.shape.bayX[plan.shape.doorBay] as number;
            for (const q of site.spots.filter((p) => p.slot >= 0 && (p.doing === 'join' || p.doing === 'coat'))) expect(Math.abs(q.x - bx) > (BAY_M / 20) * 0.5, `${length}x${width}: under the ramp`).toBe(true);
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
    // Most places are seen from the closest zoom as well.
    expect(close / checked).toBeGreaterThan(0.6);
    console.info(`work places in sight at the closest zoom: ${((100 * close) / checked).toFixed(0)} %`);
  });

  it('puts fellers at the trees on the wood’s edge toward the camera, and explorers on open land before a field or a wood', () => {
    for (const v of [mid, late, view('early')]) {
      for (const f of map.forests.filter((i) => shownIn(v, i) && (v.timber.find((t) => t.hex === i)?.logs ?? 0) > 0).slice(0, 4)) {
        const trees = standAt(map, f, timberLevel((v.timber.find((t) => t.hex === f)?.logs ?? 0) / ((map.hexes[f]?.fullTimber ?? 1) || 1)), (n) => shownIn(v, n)).trees;
        const front = (t: { x: number; y: number }): boolean => !trees.some((o) => o !== t && o.y > t.y + 0.01 && o.y < t.y + 0.3 && Math.abs(o.x - t.x) < 0.07);
        const places = familyOf(map, v, 'auto', { noah: orderOf('fell', f), shem: orderOf('fell', f) });
        for (const who of ['noah', 'shem'] as const) {
          const p = placeOf(places, who);
          const tree = trees.reduce((a, b) => (Math.hypot(a.x - p.x, a.y - p.y) < Math.hypot(b.x - p.x, b.y - p.y) ? a : b));
          expect(front(tree), `${f}: ${who} inside the wood`).toBe(true);
        }
      }
      const hidden = map.hexes.filter((h) => !shownIn(v, h.index) && map.hexes.some((n) => hexSteps(map, n.index, h.index) === 1 && shownIn(v, n.index)));
      for (const h of hidden.slice(0, 20)) {
        const p = placeOf(familyOf(map, v, 'auto', { ham: orderOf('explore', h.index) }), 'ham');
        const open = map.hexes.some((n) => hexSteps(map, n.index, h.index) === 1 && shownIn(v, n.index) && n.terrain !== 'forest' && n.terrain !== 'field');
        if (open) expect(['forest', 'field'], `${h.index}: explored from ${map.hexes[p.hex]?.terrain}`).not.toContain(map.hexes[p.hex]?.terrain);
      }
    }
  });
});

describe('a change of plan', () => {
  it('moves only the member whose order changed: every other member keeps place, movement, facing and stretch, over many seeded plans', () => {
    let checks = 0;
    for (const v of [mid, late, view('early'), view('design'), ...seededViews([41], 10, 120)]) {
      const by = ordersFor(v);
      const tasks = (Object.keys(by) as (keyof typeof by)[]).filter((t) => by[t].length > 0);
      for (let k = 0; k < 10; k++) {
        const base = randomPlan(v, hashInts(v.turn, k, 7));
        const r = rng(hashInts(v.turn, k, 8));
        const who = MEMBERS[Math.floor(r() * 8)] as MemberId;
        const task = tasks[Math.floor(r() * tasks.length)] as keyof typeof by;
        const hexes = by[task];
        for (const changed of [{ ...base, [who]: orderOf(task, hexes[Math.floor(r() * hexes.length)] as number) }, { ...base, [who]: undefined }, { ...base, [who]: orderOf('stay', -1) }] as PlannedOrders[]) {
          const a = familyOf(map, v, 'auto', base);
          const b = familyOf(map, v, 'auto', changed);
          if (eveningShown(map, v, base) !== eveningShown(map, v, changed)) continue;
          for (let i = 0; i < 8; i++) {
            if (a[i]?.member === who) continue;
            expect(b[i], `turn ${v.turn} plan ${k}: ${who} → ${task} moved ${a[i]?.member}`).toEqual(a[i]);
            checks++;
          }
        }
      }
    }
    expect(checks).toBeGreaterThan(1000);
    // Heavy: many views and plans; a loaded machine needs more than the default minute.
  }, 300_000);

  it('two members at the same work in one place each have their own spot, whatever the others do', () => {
    const forest = hexOf(mid, (i) => map.hexes[i]?.terrain === 'forest' && (mid.timber.find((t) => t.hex === i)?.logs ?? 0) > 0);
    const field = hexOf(mid, (i) => map.householdFields.includes(i));
    const settlement = hexOf(mid, (i) => map.hexes[i]?.terrain === 'settlement');
    for (const [task, hex] of [['fell', forest], ['farm', field], ['warn', settlement], ['haul', forest]] as const) {
      const two = familyOf(map, mid, 'auto', { noah: orderOf(task, hex), shem: orderOf(task, hex) });
      const alone = familyOf(map, mid, 'auto', { shem: orderOf(task, hex) });
      expect(placeOf(two, 'shem')).toEqual(placeOf(alone, 'shem'));
      expect(Math.hypot(placeOf(two, 'noah').x - placeOf(two, 'shem').x, placeOf(two, 'noah').y - placeOf(two, 'shem').y)).toBeGreaterThanOrEqual(0.04);
    }
  });

  it('costs little', () => {
    const base = randomPlan(mid, 3);
    const forest = hexOf(mid, (i) => map.hexes[i]?.terrain === 'forest');
    const changed = { ...base, japheth_wife: orderOf('fell', forest) };
    // What one update of the figures computes (figures.ts `update`: everyone shown, for the view and the plan), warmed once.
    shownPeople(map, mid, 'auto', base);
    const runs = 20;
    const t0 = performance.now();
    for (let i = 0; i < runs; i++) shownPeople(map, mid, 'auto', i % 2 ? changed : base);
    const each = (performance.now() - t0) / runs;
    expect(each).toBeLessThan(250);
    console.info(`layout of everyone after a change of plan: ${each.toFixed(1)} ms`);
  });
});

describe('nothing hidden leaks, and nothing is drawn from a stale cache', () => {
  /** A copy of the map with fresh caches (every art cache is keyed by the map object). */
  const copy = (): typeof map => structuredClone(map) as typeof map;

  it('places an explorer of a hidden hex the same whatever that hex holds (its terrain, whether it can be crossed)', () => {
    const hidden = map.hexes.filter((h) => !shownIn(mid, h.index) && h.terrain !== 'water' && map.hexes.some((n) => hexSteps(map, n.index, h.index) === 1 && shownIn(mid, n.index))).slice(0, 3);
    expect(hidden.length).toBeGreaterThan(0);
    for (const target of hidden) {
      const plan = one('ham', { task: 'explore', hex: target.index });
      const base = placeOf(familyOf(copy(), mid, 'auto', plan), 'ham');
      for (const terrain of ['plain', 'hill', 'forest', 'water'] as const) {
        const other = copy();
        (other.hexes[target.index] as { terrain: string }).terrain = terrain;
        const p = placeOf(familyOf(other, mid, 'auto', plan), 'ham');
        expect([p.hex, p.x, p.y, p.rotation, p.move], `${target.index} as ${terrain}`).toEqual([base.hex, base.x, base.y, base.rotation, base.move]);
      }
    }
  });

  it('reads nothing of unexplored land: with every unexplored hex’s terrain and woods changed, the family, the stations, the gear and the piles are the same', () => {
    let compared = 0;
    for (const v of [start, view('early'), mid, late]) {
      const other = copy() as unknown as { hexes: { index: number; terrain: string; fullTimber: number }[]; forests: number[] };
      const hidden = new Set(map.hexes.filter((h) => !shownIn(v, h.index)).map((h) => h.index));
      expect(hidden.size).toBeGreaterThan(0);
      // Woods where there were none and none where there were: every hidden forest becomes plain, every hidden plain or hill a wood.
      for (const h of other.hexes) {
        if (!hidden.has(h.index)) continue;
        if (h.terrain === 'forest') {
          h.terrain = 'plain';
          h.fullTimber = 0;
        } else if (h.terrain === 'plain' || h.terrain === 'hill') {
          h.terrain = 'forest';
          h.fullTimber = 60;
        }
      }
      other.forests = other.hexes.filter((h) => h.terrain === 'forest').map((h) => h.index);
      const changed = other as unknown as typeof map;
      const strip = (s: ReturnType<typeof siteWork>) => ({ gear: s.gear, stations: s.stations, logs: s.logs, tar: s.tar, spots: s.spots, tools: s.tools });
      expect(strip(siteWork(changed, v))).toEqual(strip(siteWork(map, v)));
      for (let k = 0; k < 6; k++) {
        const plan = k === 0 ? (Object.fromEntries(MEMBERS.map((m, i) => [m, orderOf((['hew', 'boil_tar', 'join', 'coat'] as const)[i % 4] as TaskId, map.ark)])) as PlannedOrders) : randomPlan(v, 900 + k);
        expect(familyOf(changed, v, 'auto', plan), `plan ${k}`).toEqual(familyOf(map, v, 'auto', plan));
        expect(strip(siteFor(changed, v, plan))).toEqual(strip(siteFor(map, v, plan)));
        compared++;
      }
    }
    expect(compared).toBe(24);
  }, 300_000);

  it('never places a member where the rules were not checked, also on land changed beyond the explored edge', () => {
    const model0 = (m: typeof map) => groundModel(m);
    let checked = 0;
    for (const v of [start, mid]) {
      const other = copy() as unknown as { hexes: { index: number; terrain: string; fullTimber: number }[]; forests: number[] };
      for (const h of other.hexes) if (!shownIn(v, h.index) && h.terrain !== 'water') h.terrain = h.terrain === 'forest' ? 'plain' : 'forest';
      other.forests = other.hexes.filter((h) => h.terrain === 'forest').map((h) => h.index);
      const changed = other as unknown as typeof map;
      const model = model0(changed);
      const s = newSample();
      const edge = map.hexes.filter((h) => !shownIn(v, h.index) && map.hexes.some((n) => hexSteps(map, n.index, h.index) === 1 && shownIn(v, n.index)));
      for (const h of edge) {
        const places = familyOf(changed, v, 'auto', Object.fromEntries(MEMBERS.map((m) => [m, orderOf('explore', h.index)])) as PlannedOrders);
        places.forEach((p, i) => {
          sampleGround(model, p.x, p.y, 64, s);
          // On a field's hex its piece's edge is fair ground (step 24), a bank on it is not.
          const bound = changed.hexes[p.hex]?.terrain === 'field' && onFieldEdge(changed, p.x, p.y);
          if (!bound) expect([MAT.bed, MAT.wet, MAT.bank, MAT.tar], `${h.index}: ${p.member} in water or tar`).not.toContain(s.mat);
          for (const q of places.slice(i + 1)) expect(Math.hypot(p.x - q.x, p.y - q.y), `${h.index}: ${p.member} on ${q.member}`).toBeGreaterThanOrEqual(0.04);
          const c = map.hexes[p.hex] as { col: number; row: number };
          expect(Math.hypot(p.x - worldCentre(c.col, c.row).x, p.y - worldCentre(c.col, c.row).y)).toBeLessThan(0.5);
          checked++;
        });
      }
    }
    expect(checked).toBeGreaterThan(100);
  }, 300_000);

  it('keeps the ground cover of a shown wood out of its trunks, as the trees are drawn', () => {
    let checked = 0;
    for (const v of [start, mid, late]) {
      for (const f of map.forests.filter((i) => shownIn(v, i))) {
        const known = (n: number): boolean => shownIn(v, n);
        const trees = standAt(map, f, TIMBER_LEVELS - 1, known).trees;
        for (const p of coverAt(map, f, known)) {
          if (p.kind !== 'fern' && p.kind !== 'forestRock' && p.kind !== 'oldStump') continue;
          for (const t of trees) expect(Math.hypot(t.x - p.x, t.y - p.y), `${f}: ${p.kind} in a trunk`).toBeGreaterThanOrEqual(0.04 - 1e-9);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(50);
  });

  it('draws a view after a season exactly as a fresh start would: new land, a region turned unsafe', () => {
    const before = [start, view('early'), mid];
    const unsafe: PlayerView = { ...mid, regions: mid.regions.map((r, i) => (i === mid.regions.findIndex((x) => x.status === 'threatened') ? { ...r, status: 'unsafe' as const } : r)) };
    const opened: PlayerView = { ...mid, explored: mid.explored.map(() => 1) };
    for (const v of before) peopleOf(map, v, 'auto', randomPlan(v, 1));
    for (const v of [view('late'), unsafe, opened]) {
      const plan = randomPlan(v, 2);
      expect(shownPeople(map, v, 'auto', plan)).toEqual(shownPeople(copy(), v, 'auto', plan));
    }
  });

  it('answers the mist as `shownAt` does, for every view', () => {
    for (const v of [start, mid, late]) {
      const at = shownAtFor(map, v);
      for (let i = 0; i < 4000; i++) {
        const x = (i % 80) * 0.31 + 0.05;
        const z = Math.floor(i / 80) * 0.37 + 0.05;
        expect(at(x, z)).toBe(shownAt(map, v, x, z));
      }
    }
  });
});
