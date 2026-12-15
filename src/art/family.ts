/**
 * Where the eight members of the household stand on the map and which movement each one plays, from
 * the player's view only (`PlayerView`: each member's hex, and the last season's report). Pure: the
 * same view gives the same places. Nothing is drawn here; the renderer (src/render/figures.ts) puts
 * the family's figures where this says.
 *
 * What a member does comes from the plan when one is given (`PlannedOrders`: the orders the player
 * has given this season, decision 128): a member with an order stands at the order's place and does
 * that work; a member with `stay` or with no order yet stands at the hex where the view puts them,
 * never at last season's work. The plan is the player's own input; nothing hidden is read from it.
 *
 * Without a plan (the planning view, older callers) the view alone decides: the view gives each
 * member's hex (`members[].position`) and the report of the last season names what each member did
 * (`felled`, `hauled`, `sown`, …, with `member` among its parameters). That is the work shown. A
 * member with nothing in the report stands at their hex (at home: in the yard).
 *
 * With a plan, every member's place for each kind of work is their own (`planTable`): it depends on
 * the map, the view and the member, never on the orders of the others, and no two members' places
 * meet; so giving or changing one order moves that member's figure only. A member with a work order
 * is always drawn doing that work (the building ground has a place at a station or at the wall for
 * each of the eight, art/ark.ts), with one exception: felling where no tree stands any more.
 *
 * The evening (`phase` 'evening', or 'auto' by the rule in `eveningShown`) seats everyone who is at
 * home in a loose group in the yard, south of the house, alternating the two ways of sitting.
 *
 * Rules kept here (CONTRIBUTING sections 3 and 4): nobody stands on a field's rows, in a house, in the
 * river or on another figure; a member at work on the building ground stands at the end of a trestle,
 * never in front of or behind its level beam (a body across a level beam makes a cross).
 */

import { normalizeOrder } from '../sim/index.ts';
import type { GameMap, MemberId, Order, PlayerView } from '../sim/index.ts';
import { features } from './features.ts';
import { buildingGround, onBuildingGround, groundModel, hexDistance, MAT, newSample, sampleGround, SEEP } from './ground.ts';
import { newPlotPoint, pieceSigned, plotAt, showPlots } from './plots.ts';
import { hashInts, SALT, Variation } from './hash.ts';
import { hexAtWorld, worldCentre } from './hex.ts';
import type { Point } from './hex.ts';
import { hexSteps, villageLayout } from './people.ts';
import { atFrontEdge, homeLayout, onFieldEdge, pileLayout, settlementLayout, standAt, timberLevel } from './placement.ts';
import { arkKeepOut, gearBlocks, siteWork, STATIONS } from './ark.ts';
import { cattleAt } from './cattle.ts';
import { bodyRadius } from './herds.ts';
import { groundThing, roundBehindHead, roundThingsAt } from './rounds.ts';
import type { RoundThing } from './rounds.ts';
import type { SiteBusy, SiteWork, WorkSpot } from './ark.ts';
import type { GroundView } from './ground-view.ts';

/** The movements of the figures' file (tools/blender/figures_moves.py). */
export const MOVES = ['stand', 'walk', 'carry', 'fell', 'hew', 'stoop', 'sit_a', 'sit_b'] as const;
export type Move = (typeof MOVES)[number];

/** What a member is shown doing: a task of the game, read from the report, or the evening. */
export type Doing = 'fell' | 'haul' | 'hew' | 'join' | 'gather_tar' | 'boil_tar' | 'coat' | 'farm' | 'store' | 'explore' | 'warn' | 'visit_smith' | 'stay' | 'evening';

export interface FigurePlace {
  readonly member: MemberId;
  readonly hex: number;
  readonly doing: Doing;
  readonly move: Move;
  /** Where the figure stands (world units), and which way it faces: it looks along (sin rotation, cos rotation) in (x, y), so 0 is south. */
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  /** For `walk` and `carry`: the stretch it walks to and fro along (two or more points); null otherwise. */
  readonly route: readonly Point[] | null;
  /** 0–1, for the renderer: where in its movement the figure starts, so the family does not move in step. */
  readonly phase: number;
}

export type Phase = 'day' | 'evening' | 'auto';

/** The report's work entries, by what they show. */
const DOING_OF: Readonly<Record<string, Doing>> = {
  felled: 'fell',
  hauled: 'haul',
  hewn: 'hew',
  joined: 'join',
  gathered_tar: 'gather_tar',
  boiled_tar: 'boil_tar',
  coated: 'coat',
  sown: 'farm',
  tended: 'farm',
  harvested: 'farm',
  stored: 'store',
  explored: 'explore',
  warned: 'warn',
  tools_repaired: 'visit_smith',
  tools_unpaid: 'visit_smith',
  stayed: 'stay',
};

/** The movement that fits what a member does. */
export const MOVE_OF: Readonly<Record<Doing, Move>> = {
  fell: 'fell',
  hew: 'hew',
  join: 'hew',
  haul: 'carry',
  store: 'carry',
  farm: 'stoop',
  gather_tar: 'stoop',
  boil_tar: 'stoop',
  coat: 'stoop',
  explore: 'stand',
  warn: 'stand',
  visit_smith: 'stand',
  stay: 'stand',
  evening: 'sit_a',
};

/** The orders given so far this season (the plan's `orders`), as the controller holds them. */
export type PlannedOrders = Readonly<Partial<Record<MemberId, Order>>>;

/** A copy of the orders, in the members' order (the map keeps its own). */
export function plannedOrders(orders: PlannedOrders): PlannedOrders {
  const out: Partial<Record<MemberId, Order>> = {};
  for (const [member, o] of Object.entries(orders) as [MemberId, Order | undefined][]) if (o) out[member] = { ...o };
  return out;
}

/**
 * The hex where a member does an order, as the season's resolution reads it (the simulation's own
 * `normalizeOrder`, decision 79: a site task on any hex of the footprint is done on the building
 * ground, `store` given there at home). Null for `stay` and no order.
 */
export function orderPlace(map: GameMap, order: Order | undefined): number | null {
  if (!order || order.task === 'stay') return null;
  const o = normalizeOrder(order);
  return o.task === 'stay' ? null : o.hex;
}

/**
 * The rule for the evening, until the interface switches it with the phases of a season: the
 * family's evening is shown when all eight are at home and none of them has work. With a plan: no
 * member has an order this season other than `stay` (so at the start of a season in which all eight
 * came home, until the first work is ordered). Without one: the last season's report gives none of
 * them work (a new campaign, or a season of rest). Otherwise the day's work is shown.
 */
export function eveningShown(map: GameMap, view: PlayerView, plan: PlannedOrders | null = null): boolean {
  if (view.members.length === 0 || !view.members.every((m) => m.position === map.home)) return false;
  if (plan) return view.members.every((m) => orderPlace(map, plan[m.id]) === null);
  return !view.lastReport.some((r) => typeof r.params['member'] === 'string' && DOING_OF[r.id] !== undefined && DOING_OF[r.id] !== 'stay');
}

/** Whether the things of a hex are drawn for a view (render/explored.ts `shownHex`: explored, home or the footprint). */
function hexShown(map: GameMap, view: GroundView, hex: number): boolean {
  return hex === map.home || hex === map.ark || (map.arkFootprint ?? []).includes(hex) || (view.explored[hex] ?? 0) > 0;
}

/** The hex index under a world point (clamped to the map). */
export function hexIndexAt(map: GameMap, x: number, y: number): number {
  const { col, row } = hexAtWorld(x, y);
  return Math.min(map.rows - 1, Math.max(0, row)) * map.cols + Math.min(map.cols - 1, Math.max(0, col));
}

/** Options of `familyLayout`. */
export interface LayoutOptions {
  /** Whether a ground point is clear of the mist (render/explored.ts `shownAt`): nobody is placed where it is not. */
  readonly shown?: (x: number, y: number) => boolean;
}

/** What each member did according to the report (the last entry that names them). */
function doings(view: PlayerView): Map<string, Doing> {
  const out = new Map<string, Doing>();
  for (const r of view.lastReport) {
    const m = r.params['member'];
    const d = DOING_OF[r.id];
    if (typeof m === 'string' && d) out.set(m, d);
  }
  return out;
}

/** Least distance between two figures, and from a figure to a building's footprint edge (world units; a hex is 20 m). */
const APART = 0.045;
/** At a settlement: how far every one of its people stays from a member of the family (4 m), and within what distance none is turned to the member (7 m), world units. */
export const PEOPLE_APART = 0.2;
export const PEOPLE_FACING = 0.35;
/** Whether a person at `q`, looking along (sin rotation, cos rotation), is turned to the point (x, y) within PEOPLE_FACING (less than 60 degrees off). */
export function facesPoint(q: { x: number; y: number; rotation: number }, x: number, y: number): boolean {
  const d = Math.hypot(x - q.x, y - q.y);
  return d < PEOPLE_FACING && (Math.sin(q.rotation) * (x - q.x) + Math.cos(q.rotation) * (y - q.y)) / (d || 1) > 0.5;
}
/** A member at work on a field stands this far out from its piece's outline, on the grass (world units). */
const FARM_OUT = 0.035;
/** On the bound: at least this far in from the outline, and this far clear of a bank (world units). */
const STAND_IN = 0.012;
const piece = newPlotPoint();
/** How far beyond a head of cattle's body the family keeps (world units: half a metre). */
const CATTLE_CLEAR = 0.025;
/** Half the length of the stretch a carrying member walks. */
const ROUTE_HALF = 0.14;

interface Block {
  readonly x: number;
  readonly y: number;
  readonly r: number;
}

/** Everything a figure must keep clear of on a hex: houses, tents, the smithy, the pen, the site's furniture. */
function blocks(map: GameMap, hex: number, site: SiteWork, stations = false): Block[] {
  const h = map.hexes[hex];
  if (!h) return [];
  const out: Block[] = [];
  if (hex === map.home) {
    for (const b of homeLayout(map).buildings) out.push({ x: b.x, y: b.y, r: Math.max(b.width, b.depth) * 0.75 });
  }
  if (hex === map.ark || (map.arkFootprint ?? []).includes(hex)) {
    out.push(...gearBlocks(site));
    // With a plan, every station's room, whether or not its gear stands: nobody's place depends on whether someone works there.
    if (stations) for (const q of site.stations) out.push({ x: q.x, y: q.y, r: Math.max(q.halfX, q.halfY) * 0.75 });
    for (const l of site.logs) out.push({ x: l.x, y: l.y, r: 0.1 });
    if (site.tar) out.push({ x: site.tar.x, y: site.tar.y, r: (1.3 * site.tar.size) / 20 + 0.02 });
    for (const t of site.tools) out.push({ x: t.x, y: t.y, r: 0.03 });
  }
  if (h.terrain === 'settlement') {
    // The cattle graze where they graze (cattle.ts): the family keeps clear of every spot and every
    // step of their ways, by a body's length and a little.
    for (const a of cattleAt(map, hex)) {
      const r = bodyRadius(a.animal) / 20 + CATTLE_CLEAR;
      for (let i = 0; i < a.spots.length; i++) {
        const p = a.spots[i] as Point;
        const q = (a.spots[i + 1] ?? p) as Point;
        const n = Math.max(1, Math.ceil(Math.hypot(q.x - p.x, q.y - p.y) / 0.01));
        for (let k = 0; k <= n; k++) out.push({ x: p.x + ((q.x - p.x) * k) / n, y: p.y + ((q.y - p.y) * k) / n, r });
      }
    }
    // The village people stand where they stand whoever comes: the family keeps clear of them.
    for (const p of villageLayout(map, hex)) out.push({ x: p.x, y: p.y, r: 0.045 });
    const s = settlementLayout(map, hex);
    for (const t of s.clusters) out.push({ x: t.x, y: t.y - 0.14 * t.scale, r: 0.3 * t.scale });
    for (const t of s.dwellings) out.push({ x: t.x, y: t.y, r: 0.2 * t.scale });
    for (const t of s.tents) out.push({ x: t.x, y: t.y, r: 0.2 * t.scale });
    for (const t of [s.smithy, s.wares, s.pen]) if (t) out.push({ x: t.x, y: t.y, r: 0.22 * t.scale });
  }
  return out;
}

/** What one member is to show: where, what, and for exploring a hidden hex, the hex looked at. */
interface Want {
  readonly hex: number;
  readonly doing: Doing;
  /** The hidden hex an explorer looks at from the edge of `hex`; -1 for none. */
  readonly target: number;
}

/** What the places already taken are, for one placing: points where someone stands, and the stretches someone walks. */
interface Taken {
  readonly placed: Point[];
  readonly walked: Point[];
  /** Without a plan: the carriers' stretches so far (each carrier on a stretch of their own, as before). */
  readonly routes: (readonly Point[])[];
}

/** What every placing on a view shares. */
interface Env {
  readonly map: GameMap;
  readonly view: GroundView;
  /** The members in the household's order: the order in which their places are worked out. */
  readonly members: readonly MemberId[];
  readonly site: SiteWork;
  readonly siteRounds: readonly RoundThing[];
  readonly shown: ((x: number, y: number) => boolean) | undefined;
  /** With a plan: the stations' rooms are kept clear too, and nobody works at nothing. */
  readonly planned: boolean;
  readonly model: ReturnType<typeof groundModel>;
  readonly sample: ReturnType<typeof newSample>;
}

/** Points along a stretch, a hundredth of a hex apart. */
function along(route: readonly Point[]): Point[] {
  const out: Point[] = [];
  for (let i = 0; i + 1 < route.length; i++) {
    const a = route[i] as Point;
    const b = route[i + 1] as Point;
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.01));
    for (let k = 0; k <= n; k++) out.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
  }
  return out;
}

const onFootprint = (map: GameMap, hex: number): boolean => hex === map.ark || (map.arkFootprint ?? []).includes(hex);

/**
 * One member's place for one thing to show, clear of what is taken. `variant` keeps the hash of each
 * kind apart (0 without a plan, as before). Returns null when the member's hex does not exist.
 */
function placeOne(env: Env, mi: number, member: MemberId, want: Want, variant: number, taken: Taken): FigurePlace | null {
  const { map, view, site, shown, planned, model, sample } = env;
  const hex = want.hex;
  const doing = want.doing;
  const h = map.hexes[hex];
  if (!h) return null;
  const c = worldCentre(h.col, h.row);
  const v = new Variation(variant === 0 ? hashInts(mi, hex, SALT.family) : hashInts(mi, hex, SALT.family, variant));
  const phaseOf = v.next();
  const block = blocks(map, hex, site, planned);
  // A pile of logs or a heap of tar on the hex (placement.ts pileLayout): nobody stands in it.
  if (planned) {
    const q = view.piles.find((r) => r.hex === hex);
    const l = q ? pileLayout(map, hex, q.logs, q.rawTar) : null;
    if (l?.logs) block.push({ x: l.logs.x, y: l.logs.y, r: 0.08 });
    if (l?.tar) block.push({ x: l.tar.x, y: l.tar.y, r: 0.07 });
  }
  const onSite = onFootprint(map, hex);
  const rounds = onSite ? [...roundThingsAt(map, hex), ...env.siteRounds] : [...roundThingsAt(map, hex)];
  // With a plan, the seep's crusted rim (tar_seep.glb, an arc as high as a hip) is a round thing: no part of it behind a head.
  // The map no longer draws that model (step 26l: render/objects.ts); the rule stays, so that the places stay as they were.
  if (planned && h.terrain === 'tarpit') {
    const sx = c.x + SEEP.x;
    const sy = c.y + SEEP.y;
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2;
      for (const f of [0.35, 0.7, 1]) for (const up of [0.3, 0.8]) rounds.push(groundThing(map, sx + Math.cos(a) * SEEP.rx * f, sy + Math.sin(a) * SEEP.ry * f, up, 0.3));
    }
  }
  // With a plan, a heap of raw tar waiting at a tar pit is a round thing too (and is kept clear of).
  const pile = planned ? view.piles.find((q) => q.hex === hex) : undefined;
  const heap = pile ? pileLayout(map, hex, pile.logs, pile.rawTar).tar : null;
  if (heap) rounds.push(groundThing(map, heap.x, heap.y, 0.3, 1.2));
  const ground = buildingGround(map);
  const hull = site.hull;
  // The hull with its blocks, corner timbers and ramp, and the staging, each grown by half a body (ark.ts arkKeepOut).
  const keepOut = hull ? arkKeepOut(map, view, site) : [];
  const inArk = (x: number, y: number): boolean => keepOut.some((r) => x > r.x0 && x < r.x1 && y > r.y0 && y < r.y1);
  const { placed, walked } = taken;
  // At a settlement, with a plan or without: nobody of the settlement stands within PEOPLE_APART of the
  // member (their places and every point of their walks), and nobody within PEOPLE_FACING turns to the
  // member: the people go on with their day and do not listen (CONTRIBUTING section 4). The one who
  // visits the smith deals with him (section 2): the smith at his anvil is left out for that member.
  const people = h.terrain === 'settlement' ? villageLayout(map, hex).filter((q) => doing !== 'visit_smith' || q.move !== 'smith') : [];
  // The smith's customer keeps from them where the smithy leaves room; at a crowded smithy (187, step 26l) he stands as before.
  let keepFromPeople = true;
  const amongPeople = (x: number, y: number): boolean => people.some((q) => Math.hypot(x - q.x, y - q.y) < PEOPLE_APART || (q.route ?? []).some((r) => Math.hypot(x - r.x, y - r.y) < PEOPLE_APART) || facesPoint(q, x, y));
  /** `bound`: a member at work on a field may stand on its piece's bound, off its banks. */
  const clear = (x: number, y: number, keep = APART, bound = false): boolean => {
    // (Kept off the settlement's people, a member also keeps out of the hex's far corners, within 9.6 m of its middle.)
    if (keepFromPeople && people.length > 0 && (amongPeople(x, y) || Math.hypot(x - c.x, y - c.y) > 0.48)) return false;
    // The footprint is one place (tier1-rules section 2): a member there may stand anywhere on the building ground, never inside the hull.
    if (onSite && ground) {
      if (!onBuildingGround(ground, x, y)) return false;
    } else if (hexDistance(x - c.x, y - c.y) > 0.46 && !(doing === 'farm' && pieceSigned(map, hex, x, y) > -FARM_OUT * 2)) return false;
    if (inArk(x, y)) return false;
    if (shown && !shown(x, y)) return false;
    sampleGround(model, x, y, 64, sample);
    // On a field's hex a member may stand on its piece's edge (the piece fills the hex): its bound or
    // headland, off its banks and its rows.
    const edge = (bound || h.terrain === 'field') && (sample.mat === MAT.bank || sample.mat === MAT.soil) && onFieldEdge(map, x, y);
    if (((sample.mat === MAT.soil || sample.mat === MAT.bank) && !edge) || sample.mat === MAT.bed || sample.mat === MAT.wet || sample.mat === MAT.tar) return false;
    // With a plan, only the tar gatherers stand in the stained hollow round a seep: anyone else there looks to stand in the pit.
    if (planned && doing !== 'gather_tar' && sample.mat === MAT.stain) return false;
    if (block.some((b) => Math.hypot(x - b.x, y - b.y) < b.r)) return false;
    // No jar, pot or ring just behind the member's head (rounds.ts).
    if (rounds.length > 0 && roundBehindHead(map, x, y, 1.62, rounds)) return false;
    if (keep > 0 && walked.some((p) => Math.hypot(x - p.x, y - p.y) < keep)) return false;
    return !placed.some((p) => Math.hypot(x - p.x, y - p.y) < keep);
  };
  const put = (d: Doing, move: Move, x: number, y: number, rotation: number, route: readonly Point[] | null = null): FigurePlace => ({ member, hex, doing: d, move, x, y, rotation, route, phase: phaseOf });
  const face = (x: number, y: number, tx: number, ty: number): number => Math.atan2(tx - x, ty - y);
  /** A clear spot on a ring round (cx, cy), by the member's hash; the first that is clear. */
  const around = (cx: number, cy: number, r0: number, r1: number, south = false, tries = 32): Point | null => {
    for (let k = 0; k < tries; k++) {
      const a = south ? v.range(0.25, Math.PI - 0.25) : v.range(0, Math.PI * 2);
      const r = v.range(r0, r1);
      const x = cx + Math.cos(a) * r;
      const y = cy + Math.sin(a) * r;
      if (clear(x, y)) return { x, y };
    }
    return null;
  };
  /** The first clear spot on a fine grid over the hex, by the member's hash (when no ring had one). */
  const anywhere = (): Point => {
    const n = 13;
    const start = Math.floor(v.next() * n * n);
    for (let k = 0; k < n * n; k++) {
      const i = (start + k) % (n * n);
      const x = c.x + ((i % n) / (n - 1) - 0.5) * 0.8;
      const y = c.y + (Math.floor(i / n) / (n - 1) - 0.5) * 0.8;
      if (clear(x, y)) return { x, y };
    }
    // With a plan, a finer grid over the hex before giving up: no place skips the rules.
    if (planned) {
      const n2 = 41;
      for (let k = 0; k < n2 * n2; k++) {
        const x = c.x + ((k % n2) / (n2 - 1) - 0.5) * 0.92;
        const y = c.y + (Math.floor(k / n2) / (n2 - 1) - 0.5) * 0.92;
        if (clear(x, y)) return { x, y };
      }
    }
    // Without a plan, on the building ground (step 26l: a member stood at the hex's middle, inside the
    // hull): at the foot of the hull's south wall, where the work is set out, nearest the hex's middle.
    if (!planned && onSite && ground && hull) {
      for (let d = 0.025; d < 0.076; d += 0.005) {
        for (let k = 0; k <= 16; k++) {
          const x = c.x + (k % 2 === 0 ? k / 2 : -(k + 1) / 2) * 0.025;
          if (clear(x, hull.y1 + d)) return { x, y: hull.y1 + d };
        }
      }
    }
    // On the building ground: anywhere on it, south of the hull first (the hex's middle lies in the hull),
    // nearest the hex's middle (step 26l: since the ark's corner timbers keep a member off the end wall,
    // the eight staying at the east end's hex went to the ground's west end, 130 m off, the first clear
    // point of this grid).
    if (onSite && ground) {
      const nx = 41;
      const ny = 13;
      let best: Point | null = null;
      let bestD = Infinity;
      for (let j = ny - 1; j >= 0; j--) {
        for (let i = 0; i < nx; i++) {
          const x = ground.x0 + 0.05 + ((ground.x1 - ground.x0 - 0.1) * i) / (nx - 1);
          const y = ground.y0 + 0.05 + ((ground.y1 - ground.y0 - 0.1) * j) / (ny - 1);
          const d = Math.hypot(x - c.x, y - c.y) + (hull && y < hull.y1 ? 10 : 0);
          if (d < bestD && clear(x, y)) {
            best = { x, y };
            bestD = d;
          }
        }
      }
      if (best) return best;
    }
    // With a plan, where no place keeps every rule: the place that breaks the fewest and least
    // important ones (`brokenRules`), never on another member, in water or tar, in the hull or off the place.
    if (planned) {
      let best: Point | null = null;
      let worst = Infinity;
      const n3 = 41;
      for (let k = 0; k < n3 * n3; k++) {
        const x = (onSite && ground ? ground.x0 : c.x - 0.46) + ((k % n3) / (n3 - 1)) * (onSite && ground ? ground.x1 - ground.x0 : 0.92);
        const y = (onSite && ground ? ground.y0 : c.y - 0.46) + (Math.floor(k / n3) / (n3 - 1)) * (onSite && ground ? ground.y1 - ground.y0 : 0.92);
        const w = brokenRules(x, y);
        if (w < worst) {
          worst = w;
          best = { x, y };
        }
      }
      if (best) return best;
    }
    // Without a plan, as before plans reached the map.
    return { x: c.x, y: c.y };
  };
  /**
   * How badly a place breaks the rules of `clear`, by a fixed order of importance (Infinity for a
   * place that is never taken): a round thing behind the head 1, the mist's edge 2, a carrier's
   * stretch 4, a house, pen or piece of gear 8, a field's rows or the stain round a seep 16.
   */
  const brokenRules = (x: number, y: number): number => {
    if (onSite && ground) {
      if (!onBuildingGround(ground, x, y)) return Infinity;
    } else if (hexDistance(x - c.x, y - c.y) > 0.46) return Infinity;
    if (inArk(x, y)) return Infinity;
    if (placed.some((p) => Math.hypot(x - p.x, y - p.y) < APART)) return Infinity;
    sampleGround(model, x, y, 64, sample);
    const edge = h.terrain === 'field' && (sample.mat === MAT.bank || sample.mat === MAT.soil) && onFieldEdge(map, x, y);
    if ((sample.mat === MAT.bank && !edge) || sample.mat === MAT.bed || sample.mat === MAT.wet || sample.mat === MAT.tar) return Infinity;
    let w = 0;
    if (rounds.length > 0 && roundBehindHead(map, x, y, 1.62, rounds)) w += 1;
    if (shown && !shown(x, y)) w += 2;
    if (walked.some((p) => Math.hypot(x - p.x, y - p.y) < APART)) w += 4;
    if (block.some((b) => Math.hypot(x - b.x, y - b.y) < b.r)) w += 8;
    if ((sample.mat === MAT.soil && !edge) || (doing !== 'gather_tar' && sample.mat === MAT.stain)) w += 16;
    return w;
  };
  /** Near (cx, cy), facing it; walking needs a route, so a carrier without one stands. With a plan a worker here still does the work. */
  const standAround = (d: Doing, cx: number, cy: number, r0: number, r1: number): FigurePlace => {
    const p = around(cx, cy, r0, r1, true) ?? around(c.x, c.y, 0.1, 0.42) ?? anywhere();
    const move = MOVE_OF[d] === 'carry' || MOVE_OF[d] === 'walk' ? 'stand' : MOVE_OF[d];
    return put(d, move, p.x, p.y, face(p.x, p.y, cx, cy));
  };

  switch (doing) {
    case 'explore': {
      const t = map.hexes[want.target];
      if (planned && t) {
        // Towards the hidden hex, a little way in from the shared border, looking across it.
        const to = worldCentre(t.col, t.row);
        const p = around(c.x + (to.x - c.x) * 0.28, c.y + (to.y - c.y) * 0.28, 0, 0.1) ?? around(c.x, c.y, 0.05, 0.3) ?? anywhere();
        return put('explore', 'stand', p.x, p.y, face(p.x, p.y, to.x, to.y));
      }
      return standAround('explore', c.x, c.y, h.terrain === 'settlement' ? 0.22 : 0.12, h.terrain === 'settlement' ? 0.34 : 0.3);
    }
    case 'visit_smith': {
      // With a plan: beside the smithy, on its south side, looking at it (the smith goes on at his anvil).
      const smithy = planned && h.terrain === 'settlement' ? settlementLayout(map, hex).smithy : null;
      // Never behind it, where the shed would hide the member from the camera.
      const find = (): Point | null => (smithy ? (around(smithy.x, smithy.y, 0.26 * smithy.scale, 0.34 * smithy.scale, true, 64) ?? around(smithy.x, smithy.y, 0.3 * smithy.scale, 0.55 * smithy.scale, true, 160) ?? around(smithy.x, smithy.y, 0.5 * smithy.scale, 0.8 * smithy.scale, true, 160)) : null);
      let p = find();
      if (smithy && !p) {
        keepFromPeople = false;
        p = find();
        keepFromPeople = true;
      }
      if (smithy && p) return put('visit_smith', 'stand', p.x, p.y, face(p.x, p.y, smithy.x, smithy.y));
      return standAround('visit_smith', c.x, c.y, h.terrain === 'settlement' ? 0.22 : 0.12, h.terrain === 'settlement' ? 0.34 : 0.3);
    }
    case 'fell': {
      // Beside a standing tree, side-on to the view, so the swing is seen from the side.
      const logs = view.timber.find((t) => t.hex === hex)?.logs ?? 0;
      const trees = h.terrain === 'forest' ? standAt(map, hex, timberLevel(logs / (h.fullTimber || 1)), (n) => hexShown(map, view, n)).trees : [];
      // With a plan, the trees at the stand's edge toward the camera first (no other trunk just south
      // of them), so that the feller is seen and not hidden in the wood.
      const front = (t: Point): boolean => atFrontEdge(trees, t);
      const order = trees.map((t, i) => ({ t, k: hashInts(i, mi, SALT.family) + (planned && !front(t) ? 2 ** 32 : 0) })).sort((a, b) => a.k - b.k);
      for (const { t } of order) {
        for (const side of [1, -1]) {
          const x = t.x + side * 0.035;
          const y = t.y + 0.006;
          // Clear of every other trunk, not only of the one being felled.
          if (!clear(x, y) || trees.some((o) => o !== t && Math.hypot(o.x - x, o.y - y) < 0.03)) continue;
          return put('fell', 'fell', x, y, side > 0 ? -Math.PI / 2 : Math.PI / 2);
        }
      }
      // With a plan and no tree left standing, there is nothing to fell: the member stands among the stumps.
      if (planned && trees.length === 0) {
        const p = around(c.x, c.y, 0.15, 0.35, true) ?? anywhere();
        return put('fell', 'stand', p.x, p.y, face(p.x, p.y, c.x, c.y));
      }
      return standAround('fell', c.x, c.y, 0.15, 0.35);
    }
    case 'hew':
    case 'join':
    case 'coat':
    case 'boil_tar': {
      if (onSite && planned) {
        // The member's own place at this work (art/ark.ts: one for each of the eight); joining
        // before the walls have places is done at a trestle, with the adze.
        const mine = (d: WorkSpot['doing']): WorkSpot | undefined => site.spots.find((p) => p.doing === d && p.slot === mi);
        const p0 = (d: WorkSpot['doing']): WorkSpot | undefined => site.spots.find((p) => p.doing === d && p.slot >= 0);
        const hasJoin = site.spots.some((p) => p.doing === 'join' && p.slot >= 0);
        const spot = mine(doing === 'join' && !hasJoin ? 'hew' : doing);
        if (spot) return put(doing, MOVE_OF[doing], spot.x, spot.y, spot.rotation);
        // No place of their own (the ground ran out of room): at the work all the same, near its first place.
        const near = p0(doing === 'join' && !hasJoin ? 'hew' : doing) ?? site.gear.find((q) => q.kind !== 'scaffold');
        if (near) return standAround(doing, near.x, near.y + 0.04, 0.06, 0.2);
      } else if (onSite) {
        // As before plans reached the map: hewers at a trestle's ends looking along its log, joiners
        // and coaters at the wall's foot past the staging, tar boilers by the pot.
        const fits = (d: string): boolean => d === doing || (doing === 'join' && d === 'hew') || (doing === 'hew' && d === 'join');
        const legacy = site.spots.filter((p) => p.legacy);
        const mine = legacy.filter((p) => fits(p.doing));
        const others = doing === 'join' ? legacy.filter((p) => p.doing === 'join') : [];
        const order = [...mine.filter((p) => p.doing === doing), ...mine.filter((p) => p.doing !== doing), ...others];
        for (const p of order) {
          if (placed.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < APART)) continue;
          return put(doing, MOVE_OF[doing], p.x, p.y, p.rotation);
        }
      }
      return standAround(doing, c.x, c.y, 0.15, 0.35);
    }
    case 'farm': {
      // Just outside the piece's outline on the grass, facing in; where that is taken (by a
      // neighbouring piece, the mist or another member), on the piece's own bound off its banks.
      // Never on its rows. The piece may reach a little past its hex (art/plots.ts), and the member
      // with it.
      const plot = features(map).plots[hex];
      if (plot) {
        const inPiece = (r: number, a: number): boolean => plotAt(map, c.x + Math.cos(a) * r, c.y + Math.sin(a) * r, piece) && piece.owner === hex;
        for (let k = 0; k < (planned ? 64 : 24); k++) {
          const a = v.range(0, Math.PI * 2);
          let lo = 0;
          let hi = 0.8;
          for (let i = 0; i < 20; i++) {
            const mid = (lo + hi) / 2;
            if (inPiece(mid, a)) lo = mid;
            else hi = mid;
          }
          const x = c.x + Math.cos(a) * (lo + FARM_OUT);
          const y = c.y + Math.sin(a) * (lo + FARM_OUT);
          if (clear(x, y)) return put('farm', 'stoop', x, y, face(x, y, c.x, c.y));
          // On the bound: halfway across it, inside the piece.
          plotAt(map, c.x + Math.cos(a) * lo * 0.98, c.y + Math.sin(a) * lo * 0.98, piece);
          const inward = Math.max(STAND_IN, piece.bound / 2);
          const bx = c.x + Math.cos(a) * (lo - inward);
          const by = c.y + Math.sin(a) * (lo - inward);
          if (clear(bx, by, APART, true)) return put('farm', 'stoop', bx, by, face(bx, by, c.x, c.y));
        }
      }
      return standAround('farm', c.x, c.y, 0.38, 0.44);
    }
    case 'gather_tar': {
      if (h.terrain === 'tarpit') {
        const sx = c.x + SEEP.x;
        const sy = c.y + SEEP.y;
        for (let k = 0; k < (planned ? 64 : 24); k++) {
          const a = v.range(0, Math.PI * 2);
          // With a plan, a second ring a little further out when the first is full.
          const out = planned && k >= 32 ? 1.6 : 1;
          const x = sx + Math.cos(a) * SEEP.rx * 1.25 * out;
          const y = sy + Math.sin(a) * SEEP.ry * 1.35 * out;
          if (!clear(x, y)) continue;
          return put('gather_tar', 'stoop', x, y, face(x, y, sx, sy));
        }
      }
      return standAround('gather_tar', c.x, c.y, 0.15, 0.35);
    }
    case 'haul':
    case 'store': {
      // Along a worn path through the hex if there is one, else a short straight walk on clear ground;
      // every step of it clear of plots, water, tar and houses.
      const walkable = (r: readonly Point[] | null): r is Point[] => {
        if (!r || r.length < 2) return false;
        for (let i = 0; i + 1 < r.length; i++) {
          const a = r[i] as Point;
          const b = r[i + 1] as Point;
          const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.03));
          for (let k = 0; k <= n; k++) if (!clear(a.x + ((b.x - a.x) * k) / n, a.y + ((b.y - a.y) * k) / n, 0)) return false;
        }
        return true;
      };
      // Each carrier on a stretch of their own (two on one stretch would walk through each other).
      const own = (r: Point[] | null): r is Point[] => {
        if (!walkable(r)) return false;
        const a = r[0] as Point;
        const b = r[r.length - 1] as Point;
        const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
        // With a plan, the whole stretch keeps clear of everyone standing and of every other carrier's stretch.
        if (planned) {
          for (const q of along(r)) if (placed.some((p) => Math.hypot(q.x - p.x, q.y - p.y) < APART) || walked.some((p) => Math.hypot(q.x - p.x, q.y - p.y) < APART)) return false;
        }
        return !taken.routes.some((o) => Math.hypot((o[0] as Point).x + (o[o.length - 1] as Point).x - 2 * mid.x, (o[0] as Point).y + (o[o.length - 1] as Point).y - 2 * mid.y) < 2 * APART * 2) && !placed.some((p) => Math.hypot(p.x - mid.x, p.y - mid.y) < APART);
      };
      let route: Point[] | null = null;
      for (let k = 0; k < 6 && !own(route); k++) route = pathStretch(map, hex, v.next());
      // With a plan, also other stretches along the worn paths, a shorter one where the longer is taken.
      if (planned) for (let k = 0; k < 48 && !own(route); k++) route = pathStretch(map, hex, v.next(), v.range(0.15, 0.85), k < 24 ? 1 : 0.6);
      // With a plan, more tries and then shorter stretches, so that a carrier at a crowded place still carries.
      const passes = planned ? [1, 1, 0.6, 0.4, 0.3, 0.3] : [1];
      passes.forEach((scale, pass) => {
        const n = pass === 0 ? 24 : 128;
        for (let k = 0; k < n && !own(route); k++) {
          const a = v.range(0, Math.PI);
          const reach = pass === 0 ? 0.25 : 0.38;
          const ox = c.x + v.range(-reach, reach);
          const oy = c.y + v.range(-reach, reach);
          const half = ROUTE_HALF * scale;
          route = [
            { x: ox - Math.cos(a) * half, y: oy - Math.sin(a) * half },
            { x: ox + Math.cos(a) * half, y: oy + Math.sin(a) * half },
          ];
        }
      });
      if (!route || !own(route)) return standAround(doing, c.x, c.y, 0.12, 0.35);
      const first = route[0] as Point;
      const last = route[route.length - 1] as Point;
      const mid = { x: (first.x + last.x) / 2, y: (first.y + last.y) / 2 };
      return put(doing, 'carry', mid.x, mid.y, face(first.x, first.y, last.x, last.y), route);
    }
    case 'warn': {
      if (planned && h.terrain === 'settlement') {
        // With a plan: apart, at the settlement's edge, looking in. Nobody of the settlement stands
        // within a few metres, and nobody within 7 m faces the member: the people go on
        // with their day and do not listen (CONTRIBUTING section 4), and no group seems to.
        const apart = (x: number, y: number): boolean => !amongPeople(x, y);
        for (let k = 0; k < 160; k++) {
          const a = k < 96 ? v.range(0.25, Math.PI - 0.25) : v.range(0, Math.PI * 2);
          const r = v.range(0.3, 0.42);
          const x = c.x + Math.cos(a) * r;
          const y = c.y + Math.sin(a) * r;
          if (clear(x, y) && apart(x, y)) return put('warn', 'stand', x, y, face(x, y, c.x, c.y));
        }
        // Then anywhere on the hex that is apart, nearest its edge first.
        const grid: Point[] = [];
        for (let i = 0; i < 17; i++) for (let j = 0; j < 17; j++) grid.push({ x: c.x + (i / 16 - 0.5) * 0.9, y: c.y + (j / 16 - 0.5) * 0.9 });
        grid.sort((p0, p1) => hexDistance(p1.x - c.x, p1.y - c.y) - hexDistance(p0.x - c.x, p0.y - c.y));
        for (const g of grid) if (clear(g.x, g.y) && apart(g.x, g.y)) return put('warn', 'stand', g.x, g.y, face(g.x, g.y, c.x, c.y));
      }
      // At the place: by the yard of a settlement, or about the hex explored.
      return standAround(doing, c.x, c.y, h.terrain === 'settlement' ? 0.22 : 0.12, h.terrain === 'settlement' ? 0.34 : 0.3);
    }
    default:
      // At home: in the yard, south of the house; elsewhere about the hex.
      if (hex === map.home) return standAround('stay', c.x, c.y + 0.12, 0.12, 0.26);
      return standAround('stay', c.x, c.y, 0.12, 0.3);
  }
}

/** The evening's seat of the member at `seat` among `n` at home (the yard, south of the house). */
function seatOf(map: GameMap, member: MemberId, mi: number, seat: number, n: number): FigurePlace {
  const homeHex = map.hexes[map.home];
  const hc = homeHex ? worldCentre(homeHex.col, homeHex.row) : { x: 0, y: 0 };
  const ring = { x: hc.x + 0.07, y: hc.y + 0.36, r: 0.075 };
  const v = new Variation(hashInts(mi, map.home, SALT.family));
  const phaseOf = v.next();
  const a = (seat / Math.max(1, n)) * Math.PI * 2 + 0.35;
  const r = ring.r * (0.9 + 0.2 * v.next());
  const x = ring.x + Math.cos(a) * r * 1.15;
  const y = ring.y + Math.sin(a) * r * 0.85;
  return { member, hex: map.home, doing: 'evening', move: seat % 2 === 0 ? 'sit_a' : 'sit_b', x, y, rotation: Math.atan2(ring.x - x, ring.y - y), route: null, phase: phaseOf };
}

/** What a member shows under the plan: the order's place and work; `stay`, no order or a hidden hex: where the view puts them. */
function wantOf(map: GameMap, view: PlayerView, plan: PlannedOrders, m: PlayerView['members'][number]): Want {
  const at = orderPlace(map, plan[m.id]);
  const order = plan[m.id];
  if (at === null || !order || order.task === 'stay') return { hex: m.position, doing: 'stay', target: -1 };
  const doing = order.task as Doing;
  if (hexShown(map, view, at)) return { hex: at, doing, target: -1 };
  // Exploring a hex still under the mist: from the edge of the shown neighbour nearest the member,
  // looking across (nothing stands on a hidden hex, and nothing of it is read).
  if (doing === 'explore') {
    // Open shown land before a field (whose rows nobody stands on) and a wood (where the trees would hide the member), then the nearest.
    const wood = (n: { terrain: string }): number => (n.terrain === 'forest' ? 2 : n.terrain === 'field' ? 1 : 0);
    const from = map.hexes.filter((n) => hexSteps(map, n.index, at) === 1 && hexShown(map, view, n.index)).sort((a, b) => wood(a) - wood(b) || hexSteps(map, m.position, a.index) - hexSteps(map, m.position, b.index) || a.index - b.index)[0];
    if (from) return { hex: from.index, doing, target: at };
  }
  // Any other order naming a hidden hex is refused by the simulation; should one come, the member stays.
  return { hex: m.position, doing: 'stay', target: -1 };
}

/** The kinds of work that can be shown at a hex, each with its key (the same for every plan). */
function kindsAt(map: GameMap, view: GroundView, hex: number): Want[] {
  const h = map.hexes[hex];
  if (!h) return [];
  const out: Want[] = [];
  const add = (doing: Doing, target = -1): void => {
    out.push({ hex, doing, target });
  };
  if (onFootprint(map, hex)) {
    for (const d of ['hew', 'join', 'coat', 'boil_tar'] as const) add(d);
    add('stay');
    // The building ground is explored land too: an explorer may look across from it.
    for (const n of map.hexes) if (hexSteps(map, n.index, hex) === 1 && !hexShown(map, view, n.index)) add('explore', n.index);
  } else {
    // At home the carrier's stretch comes first: the yard is small, and a member at home stands on
    // their own stretch. At a settlement the warning's place comes first, apart at the edge, and a
    // member there stands at it (`planTable`).
    if (hex === map.home) add('store');
    if (h.terrain === 'settlement') add('warn');
    add('stay');
    if (h.terrain === 'forest') add('fell');
    if (h.terrain === 'forest' || h.terrain === 'tarpit') add('haul');
    if (h.terrain === 'tarpit') add('gather_tar');
    if (h.terrain === 'field') add('farm');
    if (map.smiths.includes(hex)) add('visit_smith');
    add('explore');
    // Looking across at each hidden neighbour, for whoever explores it from here.
    for (const n of map.hexes) if (hexSteps(map, n.index, hex) === 1 && !hexShown(map, view, n.index)) add('explore', n.index);
  }
  return out;
}

const keyOf = (w: Want): string => `${w.doing}>${w.target}`;

/**
 * With a plan: each member's place at hex `hex` for every kind of work shown there, member by member
 * in the view's order, each clear of every place of the members before. It depends on the map, the
 * view and the hex alone, so the places are the same whoever has which order, and no two members'
 * places (or a carrier's stretch) meet.
 */
function planTable(env: Env, hex: number, only: readonly Doing[] | null = null): Map<string, FigurePlace>[] {
  const taken: Taken = { placed: [], walked: [], routes: [] };
  // Every member's place at the building ground's work is fixed (art/ark.ts): nobody else stands there.
  if (onFootprint(env.map, hex)) for (const p of env.site.spots) if (!p.legacy) taken.placed.push({ x: p.x, y: p.y });
  const kinds = only ? only.map((doing): Want => ({ hex, doing, target: -1 })) : kindsAt(env.map, env.view, hex);
  return env.members.map((id, mi) => {
    const mine = new Map<string, FigurePlace>();
    const own: Point[] = [];
    const ownWalk: Point[] = [];
    kinds.forEach((w, k) => {
      // Exploring a hex already explored is standing about it: the member's own place there.
      const stay = w.doing === 'explore' && w.target < 0 ? mine.get(keyOf({ hex, doing: 'stay', target: -1 })) : undefined;
      // At home, standing is on the middle of one's own stretch, facing along it.
      const store = w.doing === 'stay' && hex === env.map.home ? mine.get(keyOf({ hex, doing: 'store', target: -1 })) : undefined;
      const warn = w.doing === 'stay' && env.map.hexes[hex]?.terrain === 'settlement' ? mine.get(keyOf({ hex, doing: 'warn', target: -1 })) : undefined;
      const p = stay ? { ...stay, doing: 'explore' as const } : store && store.route ? { ...store, doing: 'stay' as const, move: 'stand' as const, route: null } : warn ? { ...warn, doing: 'stay' as const } : placeOne(env, mi, id, w, k + 1, taken);
      if (!p) return;
      mine.set(keyOf(w), p);
      own.push({ x: p.x, y: p.y });
      if (p.route) ownWalk.push(...along(p.route));
    });
    taken.placed.push(...own);
    taken.walked.push(...ownWalk);
    return mine;
  });
}

/** The building ground's gear for a view and a plan: with the stations someone works at (render/ark.ts draws it so). */
export function siteFor(map: GameMap, view: PlayerView, plan: PlannedOrders | null): SiteWork {
  const bare = siteWork(map, view);
  return plan ? siteWork(map, view, siteBusy(map, view, plan, bare.spots.some((p) => p.doing === 'join' && p.slot >= 0))) : bare;
}

/** Which stations of the building ground someone works at under the plan (two places at each, by member: art/ark.ts). */
function siteBusy(map: GameMap, view: PlayerView, plan: PlannedOrders, joinPlaces: boolean): SiteBusy {
  const hew = new Array<boolean>(STATIONS).fill(false);
  const boil = new Array<boolean>(STATIONS).fill(false);
  view.members.forEach((m, mi) => {
    const w = wantOf(map, view, plan, m);
    if (!onFootprint(map, w.hex)) return;
    const station = Math.floor(mi / 2);
    if (station >= STATIONS) return;
    if (w.doing === 'hew' || (w.doing === 'join' && !joinPlaces)) hew[station] = true;
    if (w.doing === 'boil_tar') boil[station] = true;
  });
  return { hew, boil };
}

/**
 * The places of `planTable` for one map and one view (with or without the mist's rule), kept while
 * the view object lives: they depend on nothing else, so a change of plan reuses them, and a new
 * view (the next season, another year) gets its own.
 */
const tableCache = new WeakMap<GameMap, WeakMap<PlayerView, Map<string, Map<number, Map<string, FigurePlace>[]>>>>();
function tablesFor(map: GameMap, view: PlayerView, mist: boolean): Map<number, Map<string, FigurePlace>[]> {
  let byView = tableCache.get(map);
  if (!byView) tableCache.set(map, (byView = new WeakMap()));
  let byMist = byView.get(view);
  if (!byMist) byView.set(view, (byMist = new Map()));
  const key = mist ? 'mist' : 'all';
  let tables = byMist.get(key);
  if (!tables) byMist.set(key, (tables = new Map()));
  return tables;
}

/**
 * Where the family stands and what it does, for a view and, if given, the season's plan (the orders
 * given so far). Without a plan, the view's last report says what is shown, as before plans reached
 * the map.
 */
export function familyLayout(map: GameMap, view: PlayerView, phase: Phase = 'auto', plan: PlannedOrders | null = null, options: LayoutOptions = {}): FigurePlace[] {
  const evening = phase === 'evening' || (phase === 'auto' && eveningShown(map, view, plan));
  const atHome = evening ? view.members.filter((m) => m.position === map.home) : [];
  showPlots(map, (h) => hexShown(map, view, h));
  // With a plan the places are worked out on the ground as it is with no station in use: every
  // station's room is kept clear anyway, so the places are the same whoever works where.
  const site = siteWork(map, view);
  const env: Env = { map, view, members: view.members.map((m) => m.id), site, siteRounds: siteRoundThings(map, site, plan !== null), shown: options.shown, planned: plan !== null, model: groundModel(map), sample: newSample() };
  const out: FigurePlace[] = [];
  const seat = (m: PlayerView['members'][number], mi: number): FigurePlace | null => {
    if (!evening || m.position !== map.home) return null;
    const k = atHome.findIndex((a) => a.id === m.id);
    return seatOf(map, m.id, mi, k, atHome.length);
  };
  if (!plan) {
    // As before plans reached the map: member by member, each clear of those placed before.
    const did = doings(view);
    const taken: Taken = { placed: [], walked: [], routes: [] };
    view.members.forEach((m, mi) => {
      const p = seat(m, mi) ?? placeOne(env, mi, m.id, { hex: m.position, doing: did.get(m.id) ?? 'stay', target: -1 }, 0, taken);
      if (!p) return;
      taken.placed.push({ x: p.x, y: p.y });
      if (p.route) taken.routes.push(p.route);
      out.push(p);
    });
    return out;
  }
  const tables = tablesFor(map, view, options.shown !== undefined);
  view.members.forEach((m, mi) => {
    const sat = seat(m, mi);
    if (sat) {
      out.push(sat);
      return;
    }
    const w = wantOf(map, view, plan, m);
    let table = tables.get(w.hex);
    if (!table) tables.set(w.hex, (table = planTable(env, w.hex)));
    // Every kind a member can show at a hex is in its table (`kindsAt`); should one ever be missing, it
    // is placed clear of every other member's places there all the same.
    const others = (): Taken => {
      const placed: Point[] = [];
      const walked: Point[] = [];
      table.forEach((t, i) => {
        if (i === mi) return;
        for (const q of t.values()) {
          placed.push({ x: q.x, y: q.y });
          if (q.route) walked.push(...along(q.route));
        }
      });
      return { placed, walked, routes: [] };
    };
    const p = table[mi]?.get(keyOf(w)) ?? placeOne(env, mi, m.id, w, 99, others());
    // The tables are kept per hex; a member staying or farming may stand near the edge of the hex (a
    // field's piece reaches a little past it), so that place is checked against every member placed
    // so far, and placed again clear of them all where it comes closer than APART.
    if (p && (w.doing === 'stay' || w.doing === 'farm') && out.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < APART)) {
      const all = others();
      const again = placeOne(env, mi, m.id, w, 99, { placed: [...all.placed, ...out.map((q) => ({ x: q.x, y: q.y }))], walked: all.walked, routes: [] });
      // Where no clear place is found the member stands where the table had them: nobody is left out of the picture.
      out.push(again ?? p);
      return;
    }
    if (p) out.push(p);
  });
  return out;
}

/** The round things of the building ground that a head must not stand in front of: the tar pot, the heap of raw tar. */
function siteRoundThings(map: GameMap, site: SiteWork, rooms = false): RoundThing[] {
  const out: RoundThing[] = [];
  for (const g of site.gear) if (g.kind === 'tarPot') out.push(groundThing(map, g.x, g.y, 0.6, 0.55));
  // With a plan, every pot's room counts, whether or not its pot stands, so that nobody's place depends on who boils tar.
  if (rooms) for (const q of site.stations) if (q.kind === 'tarPot') out.push(groundThing(map, q.x, q.y, 0.6, 0.55));
  if (site.tar) out.push(groundThing(map, site.tar.x, site.tar.y, 0.3 * site.tar.size, 1.1 * site.tar.size));
  return out;
}

/** A stretch of a worn path inside a hex, about 2 × ROUTE_HALF long, chosen by `pick`; null if no path crosses it. */
function pathStretch(map: GameMap, hex: number, pick: number, at = 0.5, scale = 1): Point[] | null {
  const h = map.hexes[hex];
  if (!h) return null;
  const c = worldCentre(h.col, h.row);
  const f = features(map);
  const runs: Point[][] = [];
  for (const ci of f.pathNear[hex] ?? []) {
    const curve = f.paths[ci];
    if (!curve) continue;
    let run: Point[] = [];
    for (let i = 0; i < curve.xs.length; i++) {
      const p = { x: curve.xs[i] as number, y: curve.ys[i] as number };
      const inside = hexDistance(p.x - c.x, p.y - c.y) < 0.42 && Math.hypot(p.x - c.x, p.y - c.y) > 0.08;
      if (inside) run.push(p);
      else if (run.length > 0) {
        runs.push(run);
        run = [];
      }
    }
    if (run.length > 0) runs.push(run);
  }
  const half = ROUTE_HALF * scale;
  const usable = runs.filter((r) => length(r) > half * 1.2);
  if (usable.length === 0) return null;
  const run = usable[Math.floor(pick * usable.length) % usable.length] as Point[];
  // The middle of the run (or the point `at` along it), half a stretch either way.
  const total = length(run);
  const centre = Math.min(total - half, Math.max(half, total * at));
  const from = Math.max(0, centre - half);
  const to = Math.min(total, centre + half);
  const out: Point[] = [];
  let s = 0;
  for (let i = 0; i < run.length; i++) {
    if (i > 0) s += Math.hypot((run[i] as Point).x - (run[i - 1] as Point).x, (run[i] as Point).y - (run[i - 1] as Point).y);
    if (s >= from && s <= to) out.push(run[i] as Point);
  }
  return out.length >= 2 ? out : null;
}

function length(run: readonly Point[]): number {
  let s = 0;
  for (let i = 1; i < run.length; i++) s += Math.hypot((run[i] as Point).x - (run[i - 1] as Point).x, (run[i] as Point).y - (run[i - 1] as Point).y);
  return s;
}

// ----- The game in real time (step 25b) -----

/**
 * The game in real time: each member's own place at `hex` for each kind of work in `kinds`, by the
 * same rules and with the same spots as `planTable` (member by member in the household's order, each
 * clear of every place of the members before, the building ground's places from art/ark.ts). It
 * depends on the map, the ground, the members' order, the kinds asked for and the mist's rule only,
 * never on who works where, so that one member's change never moves another. Keyed by the kind
 * (`Doing`); a kind that has no place at this hex is missing.
 */
export function placesAt(map: GameMap, ground: GroundView, members: readonly MemberId[], hex: number, kinds: readonly Doing[], shown?: (x: number, y: number) => boolean): Map<Doing, FigurePlace>[] {
  const site = siteWork(map, ground);
  const env: Env = { map, view: ground, members, site, siteRounds: siteRoundThings(map, site, true), shown, planned: true, model: groundModel(map), sample: newSample() };
  return planTable(env, hex, kinds).map((table) => {
    const out = new Map<Doing, FigurePlace>();
    for (const d of kinds) {
      const p = table.get(keyOf({ hex, doing: d, target: -1 }));
      if (p) out.set(d, p);
    }
    return out;
  });
}

/**
 * The seat of a member at home among `n` sitting together in the yard (the evening's ring, south of
 * the house): `seat` is the member's place among them, in the household's order.
 */
export function homeSeat(map: GameMap, member: MemberId, mi: number, seat: number, n: number): FigurePlace {
  return seatOf(map, member, mi, seat, n);
}

/**
 * Everything a figure keeps clear of on a hex (houses, tents, the smithy, the pen, the building
 * ground's gear, logs and tar), as rounds in world units: what `placeOne` keeps its places clear of.
 */
export function figureBlocks(map: GameMap, hex: number, site: SiteWork): readonly { readonly x: number; readonly y: number; readonly r: number }[] {
  return blocks(map, hex, site);
}
