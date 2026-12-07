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
 * With a plan, nobody plays a working movement without the work's place: a feller with no tree in
 * reach, a hewer with no free end of a trestle, a coater with no wall to coat, stands by instead.
 *
 * The evening (`phase` 'evening', or 'auto' by the rule in `eveningShown`) seats everyone who is at
 * home in a loose group in the yard, south of the house, alternating the two ways of sitting.
 *
 * Rules kept here (CONTRIBUTING sections 3 and 4): nobody stands on a field's rows, in a house, in the
 * river or on another figure; a member at work on the building ground stands at the end of a trestle,
 * never in front of or behind its level beam (a body across a level beam makes a cross).
 */

import type { GameMap, MemberId, PlayerView, TaskId } from '../sim/index.ts';
import { features } from './features.ts';
import { buildingGround, FIELD_EDGE, onBuildingGround, groundModel, hexDistance, MAT, newSample, plotDistance, sampleGround, SEEP } from './ground.ts';
import { hashInts, SALT, Variation } from './hash.ts';
import { hexAtWorld, worldCentre } from './hex.ts';
import type { Point } from './hex.ts';
import { hexSteps, villageLayout } from './people.ts';
import { homeLayout, settlementLayout, standAt, timberLevel } from './placement.ts';
import { gearBlocks, siteWork } from './ark.ts';
import { cattleAt } from './cattle.ts';
import { bodyRadius } from './herds.ts';
import { groundThing, roundBehindHead, roundThingsAt } from './rounds.ts';
import type { RoundThing } from './rounds.ts';
import type { SiteWork } from './ark.ts';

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

/**
 * One member's order this season, as far as the map needs it: the task and the hex it names (none
 * for `stay`). A sim `Order` is one; the plan's orders can be passed as they are.
 */
export interface PlannedOrder {
  readonly task: TaskId;
  readonly hex?: number;
}
export type PlannedOrders = Readonly<Partial<Record<MemberId, PlannedOrder>>>;

/** Only the task and the hex of each order (what the layout reads), in the members' order. */
export function plannedOrders(orders: PlannedOrders): PlannedOrders {
  const out: Partial<Record<MemberId, PlannedOrder>> = {};
  for (const [member, o] of Object.entries(orders) as [MemberId, PlannedOrder | undefined][]) {
    if (o) out[member] = o.hex === undefined ? { task: o.task } : { task: o.task, hex: o.hex };
  }
  return out;
}

/** The site's tasks, whose place is the building ground whichever hex of the footprint they name. */
const SITE_TASKS: ReadonlySet<TaskId> = new Set(['hew', 'join', 'boil_tar', 'coat']);

/**
 * The hex where a member does an order: the order's hex, read as the simulation reads it (tier1-rules
 * section 2, decision 79: the footprint is one place for orders): a site task given on any hex of the
 * footprint is done on the building ground (`map.ark`), `store` given there is done at home. Null for
 * `stay` and for an order without a hex.
 */
export function orderPlace(map: GameMap, order: PlannedOrder | undefined): number | null {
  if (!order || order.task === 'stay' || order.hex === undefined) return null;
  if ((map.arkFootprint ?? []).includes(order.hex)) {
    if (SITE_TASKS.has(order.task)) return map.ark;
    if (order.task === 'store') return map.home;
  }
  return order.hex;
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
function hexShown(map: GameMap, view: PlayerView, hex: number): boolean {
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
function blocks(map: GameMap, hex: number, site: SiteWork): Block[] {
  const h = map.hexes[hex];
  if (!h) return [];
  const out: Block[] = [];
  if (hex === map.home) {
    for (const b of homeLayout(map).buildings) out.push({ x: b.x, y: b.y, r: Math.max(b.width, b.depth) * 0.75 });
  }
  if (hex === map.ark || (map.arkFootprint ?? []).includes(hex)) {
    out.push(...gearBlocks(site));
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

/**
 * Where the family stands and what it does, for a view and, if given, the season's plan (the orders
 * given so far). Without a plan, the view's last report says what is shown, as before plans reached
 * the map.
 */
export function familyLayout(map: GameMap, view: PlayerView, phase: Phase = 'auto', plan: PlannedOrders | null = null, options: LayoutOptions = {}): FigurePlace[] {
  const evening = phase === 'evening' || (phase === 'auto' && eveningShown(map, view, plan));
  const did = plan ? new Map<string, Doing>() : doings(view);
  const shown = options.shown;
  const model = groundModel(map);
  const sample = newSample();
  const placed: Point[] = [];
  /** With a plan: points along the stretches carriers walk, where nobody else stands. */
  const walked: Point[] = [];
  const out: FigurePlace[] = [];
  // Members at home in the evening sit in a ring; seats are handed out in the members' order.
  const atHome = evening ? view.members.filter((m) => m.position === map.home) : [];
  const homeHex = map.hexes[map.home];
  const hc = homeHex ? worldCentre(homeHex.col, homeHex.row) : { x: 0, y: 0 };
  const ring = { x: hc.x + 0.07, y: hc.y + 0.36, r: 0.075 };

  const site = siteWork(map, view);
  const siteRounds = siteRoundThings(map, site);
  view.members.forEach((m, mi) => {
    // With a plan: the order's place and its work; `stay` and no order: where the view puts the member.
    const order = plan ? plan[m.id] : undefined;
    let hex = orderPlace(map, order) ?? m.position;
    let doing: Doing = plan ? (orderPlace(map, order) !== null ? ((order as PlannedOrder).task as Doing) : 'stay') : (did.get(m.id) ?? 'stay');
    // Exploring a hex still under the mist: at the edge of the explored neighbour nearest the member, looking towards it (nothing stands on a hidden hex).
    let lookTo: Point | null = null;
    if (plan && doing !== 'explore' && !hexShown(map, view, hex)) {
      // No order but exploring names a hidden hex (the simulation refuses one); should one come, the member stays where the view puts them.
      hex = m.position;
      doing = 'stay';
    } else if (plan && doing === 'explore' && !hexShown(map, view, hex)) {
      const target = map.hexes[hex];
      const from = map.hexes.filter((n) => hexSteps(map, n.index, hex) === 1 && hexShown(map, view, n.index)).sort((a, b) => hexSteps(map, m.position, a.index) - hexSteps(map, m.position, b.index) || a.index - b.index)[0];
      if (target && from) {
        lookTo = worldCentre(target.col, target.row);
        hex = from.index;
      } else {
        hex = m.position;
        doing = 'stay';
      }
    }
    const h = map.hexes[hex];
    if (!h) return;
    const c = worldCentre(h.col, h.row);
    const v = new Variation(hashInts(mi, hex, SALT.family));
    const phaseOf = v.next();
    const block = blocks(map, hex, site);
    const onSite = hex === map.ark || (map.arkFootprint ?? []).includes(hex);
    const rounds = onSite ? [...roundThingsAt(map, hex), ...siteRounds] : roundThingsAt(map, hex);
    const ground = buildingGround(map);
    const hull = site.hull;
    const clear = (x: number, y: number, keep = APART): boolean => {
      // The footprint is one place (tier1-rules section 2): a member there may stand anywhere on the building ground, never inside the hull.
      if (onSite && ground) {
        if (!onBuildingGround(ground, x, y)) return false;
        if (hull && x > hull.x0 - 0.02 && x < hull.x1 + 0.02 && y > hull.y0 - 0.02 && y < hull.y1 + 0.02) return false;
      } else if (hexDistance(x - c.x, y - c.y) > 0.46) return false;
      if (shown && !shown(x, y)) return false;
      sampleGround(model, x, y, 64, sample);
      if (sample.mat === MAT.soil || sample.mat === MAT.bank || sample.mat === MAT.bed || sample.mat === MAT.wet || sample.mat === MAT.tar) return false;
      if (block.some((b) => Math.hypot(x - b.x, y - b.y) < b.r)) return false;
      // No jar, pot or ring just behind the member's head (rounds.ts).
      if (rounds.length > 0 && roundBehindHead(map, x, y, 1.62, rounds)) return false;
      if (keep > 0 && walked.some((p) => Math.hypot(x - p.x, y - p.y) < keep)) return false;
      return !placed.some((p) => Math.hypot(x - p.x, y - p.y) < keep);
    };
    const put = (doing: Doing, move: Move, x: number, y: number, rotation: number, route: readonly Point[] | null = null): void => {
      placed.push({ x, y });
      if (plan && route) {
        for (let i = 0; i + 1 < route.length; i++) {
          const a = route[i] as Point;
          const b = route[i + 1] as Point;
          const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.01));
          for (let k = 0; k <= n; k++) walked.push({ x: a.x + ((b.x - a.x) * k) / n, y: a.y + ((b.y - a.y) * k) / n });
        }
      }
      out.push({ member: m.id, hex, doing, move, x, y, rotation, route, phase: phaseOf });
    };
    const face = (x: number, y: number, tx: number, ty: number): number => Math.atan2(tx - x, ty - y);
    /** A clear spot on a ring round (cx, cy), by the member's hash; the first that is clear. */
    const around = (cx: number, cy: number, r0: number, r1: number, south = false): Point | null => {
      for (let k = 0; k < 32; k++) {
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
      // With a plan, on the building ground: anywhere on it, south of the hull first (the hex's middle lies in the hull).
      if (plan && onSite && ground) {
        const nx = 41;
        const ny = 13;
        for (let j = ny - 1; j >= 0; j--) {
          for (let i = 0; i < nx; i++) {
            const x = ground.x0 + 0.05 + ((ground.x1 - ground.x0 - 0.1) * i) / (nx - 1);
            const y = ground.y0 + 0.05 + ((ground.y1 - ground.y0 - 0.1) * j) / (ny - 1);
            if (clear(x, y)) return { x, y };
          }
        }
      }
      return { x: c.x, y: c.y };
    };
    const standAround = (doing: Doing, cx: number, cy: number, r0: number, r1: number): void => {
      const p = around(cx, cy, r0, r1, true) ?? around(c.x, c.y, 0.1, 0.42) ?? anywhere();
      // Walking needs a route; without one the member stands. With a plan nobody works at nothing:
      // whoever ends up here, away from the work's own place, stands by.
      const move = plan || MOVE_OF[doing] === 'carry' || MOVE_OF[doing] === 'walk' ? 'stand' : MOVE_OF[doing];
      put(doing, move, p.x, p.y, face(p.x, p.y, cx, cy));
    };

    if (evening && hex === map.home) {
      const seat = atHome.findIndex((a) => a.id === m.id);
      const n = Math.max(1, atHome.length);
      const a = (seat / n) * Math.PI * 2 + 0.35;
      const r = ring.r * (0.9 + 0.2 * v.next());
      const x = ring.x + Math.cos(a) * r * 1.15;
      const y = ring.y + Math.sin(a) * r * 0.85;
      put('evening', seat % 2 === 0 ? 'sit_a' : 'sit_b', x, y, face(x, y, ring.x, ring.y));
      return;
    }

    switch (doing) {
      case 'explore': {
        if (lookTo) {
          // Towards the hidden hex, a little way in from the shared border, looking across it.
          const to = lookTo;
          const p = around(c.x + (to.x - c.x) * 0.28, c.y + (to.y - c.y) * 0.28, 0, 0.1) ?? around(c.x, c.y, 0.05, 0.3) ?? anywhere();
          put('explore', 'stand', p.x, p.y, face(p.x, p.y, to.x, to.y));
          return;
        }
        standAround('explore', c.x, c.y, h.terrain === 'settlement' ? 0.22 : 0.12, h.terrain === 'settlement' ? 0.34 : 0.3);
        return;
      }
      case 'visit_smith': {
        // With a plan: beside the smithy, on its south side, looking at it (the smith goes on at his anvil).
        const smithy = plan && h.terrain === 'settlement' ? settlementLayout(map, hex).smithy : null;
        const p = smithy ? around(smithy.x, smithy.y, 0.26 * smithy.scale, 0.34 * smithy.scale, true) : null;
        if (smithy && p) {
          put('visit_smith', 'stand', p.x, p.y, face(p.x, p.y, smithy.x, smithy.y));
          return;
        }
        standAround('visit_smith', c.x, c.y, h.terrain === 'settlement' ? 0.22 : 0.12, h.terrain === 'settlement' ? 0.34 : 0.3);
        return;
      }
      case 'fell': {
        // Beside a standing tree, side-on to the view, so the swing is seen from the side.
        const logs = view.timber.find((t) => t.hex === hex)?.logs ?? 0;
        const trees = h.terrain === 'forest' ? standAt(map, hex, timberLevel(logs / (h.fullTimber || 1))).trees : [];
        const order = trees.map((t, i) => ({ t, k: hashInts(i, mi, SALT.family) })).sort((a, b) => a.k - b.k);
        for (const { t } of order) {
          for (const side of [1, -1]) {
            const x = t.x + side * 0.035;
            const y = t.y + 0.006;
            // Clear of every other trunk, not only of the one being felled.
            if (!clear(x, y) || trees.some((o) => o !== t && Math.hypot(o.x - x, o.y - y) < 0.03)) continue;
            put('fell', 'fell', x, y, side > 0 ? -Math.PI / 2 : Math.PI / 2);
            return;
          }
        }
        standAround('fell', c.x, c.y, 0.15, 0.35);
        return;
      }
      case 'hew':
      case 'join':
      case 'coat':
      case 'boil_tar': {
        if (onSite) {
          // At the bay under work (art/ark.ts): hewers at a trestle's ends looking along its log,
          // joiners and coaters at the wall's foot past the staging, tar boilers by the pot.
          const fits = (d: string): boolean => d === doing || (doing === 'join' && d === 'hew') || (doing === 'hew' && d === 'join');
          const mine = site.spots.filter((p) => fits(p.doing));
          const others = doing === 'join' ? site.spots.filter((p) => p.doing === 'join') : [];
          const order = [...mine.filter((p) => p.doing === doing), ...mine.filter((p) => p.doing !== doing), ...others];
          for (const p of order) {
            if (placed.some((q) => Math.hypot(p.x - q.x, p.y - q.y) < APART)) continue;
            put(doing, MOVE_OF[doing], p.x, p.y, p.rotation);
            return;
          }
          // With a plan, whoever finds no free place at the work stands by near it (never in the hull,
          // which covers the hex's middle).
          const near = order[0] ?? site.gear.find((q) => q.kind !== 'scaffold');
          if (plan && near) {
            standAround(doing, near.x, near.y + 0.04, 0.06, 0.2);
            return;
          }
        }
        standAround(doing, c.x, c.y, 0.15, 0.35);
        return;
      }
      case 'farm': {
        // On the plot's edge, facing in: never on its rows.
        const plot = features(map).plots[hex];
        if (plot) {
          for (let k = 0; k < 24; k++) {
            const a = v.range(0, Math.PI * 2);
            let lo = 0;
            let hi = 0.5;
            for (let i = 0; i < 20; i++) {
              const mid = (lo + hi) / 2;
              if (plotDistance(Math.cos(a) * mid, Math.sin(a) * mid, plot) < FIELD_EDGE + 0.06) lo = mid;
              else hi = mid;
            }
            const x = c.x + Math.cos(a) * lo;
            const y = c.y + Math.sin(a) * lo;
            if (!clear(x, y)) continue;
            put('farm', 'stoop', x, y, face(x, y, c.x, c.y));
            return;
          }
        }
        standAround('farm', c.x, c.y, 0.38, 0.44);
        return;
      }
      case 'gather_tar': {
        if (h.terrain === 'tarpit') {
          const sx = c.x + SEEP.x;
          const sy = c.y + SEEP.y;
          for (let k = 0; k < 24; k++) {
            const a = v.range(0, Math.PI * 2);
            const x = sx + Math.cos(a) * SEEP.rx * 1.25;
            const y = sy + Math.sin(a) * SEEP.ry * 1.35;
            if (!clear(x, y)) continue;
            put('gather_tar', 'stoop', x, y, face(x, y, sx, sy));
            return;
          }
        }
        standAround('gather_tar', c.x, c.y, 0.15, 0.35);
        return;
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
          // With a plan, the whole stretch keeps clear of everyone already standing.
          if (plan) {
            for (let i = 0; i + 1 < r.length; i++) {
              const a = r[i] as Point;
              const b = r[i + 1] as Point;
              const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / 0.01));
              for (let k = 0; k <= n; k++) {
                const x = a.x + ((b.x - a.x) * k) / n;
                const y = a.y + ((b.y - a.y) * k) / n;
                // Clear of everyone standing, and of every other carrier's stretch (two carriers never walk through each other).
                if (placed.some((p) => Math.hypot(x - p.x, y - p.y) < APART) || walked.some((p) => Math.hypot(x - p.x, y - p.y) < APART)) return false;
              }
            }
          }
          return !out.some((o) => o.route && Math.hypot((o.route[0] as Point).x + (o.route[o.route.length - 1] as Point).x - 2 * mid.x, (o.route[0] as Point).y + (o.route[o.route.length - 1] as Point).y - 2 * mid.y) < 2 * APART * 2) && !placed.some((p) => Math.hypot(p.x - mid.x, p.y - mid.y) < APART);
        };
        let route: Point[] | null = null;
        for (let k = 0; k < 6 && !own(route); k++) route = pathStretch(map, hex, v.next());
        // With a plan, more tries and then a shorter stretch, so that a carrier at a crowded home still carries.
        const tries = plan ? [24, 48, 48] : [24];
        tries.forEach((n, pass) => {
          const half = pass === 2 ? ROUTE_HALF * 0.6 : ROUTE_HALF;
          for (let k = 0; k < n && !own(route); k++) {
            const a = v.range(0, Math.PI);
            const ox = c.x + v.range(-0.25, 0.25);
            const oy = c.y + v.range(-0.25, 0.25);
            route = [
              { x: ox - Math.cos(a) * half, y: oy - Math.sin(a) * half },
              { x: ox + Math.cos(a) * half, y: oy + Math.sin(a) * half },
            ];
          }
        });
        if (!route || !own(route)) {
          standAround(doing, c.x, c.y, 0.12, 0.35);
          return;
        }
        const first = route[0] as Point;
        const last = route[route.length - 1] as Point;
        const mid = { x: (first.x + last.x) / 2, y: (first.y + last.y) / 2 };
        put(doing, 'carry', mid.x, mid.y, face(first.x, first.y, last.x, last.y), route);
        return;
      }
      case 'warn': {
        // At the place: by the yard of a settlement, or about the hex explored.
        standAround(doing, c.x, c.y, h.terrain === 'settlement' ? 0.22 : 0.12, h.terrain === 'settlement' ? 0.34 : 0.3);
        return;
      }
      default: {
        // At home: in the yard, south of the house; elsewhere about the hex.
        if (hex === map.home) standAround('stay', c.x, c.y + 0.12, 0.12, 0.26);
        else standAround('stay', c.x, c.y, 0.12, 0.3);
      }
    }
  });
  return out;
}

/** The round things of the building ground that a head must not stand in front of: the tar pot, the heap of raw tar. */
function siteRoundThings(map: GameMap, site: SiteWork): RoundThing[] {
  const out: RoundThing[] = [];
  for (const g of site.gear) if (g.kind === 'tarPot') out.push(groundThing(map, g.x, g.y, 0.6, 0.55));
  if (site.tar) out.push(groundThing(map, site.tar.x, site.tar.y, 0.3 * site.tar.size, 1.1 * site.tar.size));
  return out;
}

/** A stretch of a worn path inside a hex, about 2 × ROUTE_HALF long, chosen by `pick`; null if no path crosses it. */
function pathStretch(map: GameMap, hex: number, pick: number): Point[] | null {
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
  const usable = runs.filter((r) => length(r) > ROUTE_HALF * 1.2);
  if (usable.length === 0) return null;
  const run = usable[Math.floor(pick * usable.length) % usable.length] as Point[];
  // The middle of the run, ROUTE_HALF either way.
  const total = length(run);
  const from = Math.max(0, total / 2 - ROUTE_HALF);
  const to = Math.min(total, total / 2 + ROUTE_HALF);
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
