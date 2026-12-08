import { PRODUCED_MIN } from '../data/household.ts';
import type { Cargo, RegionId, RegionStatus } from '../ids.ts';
import type { Pile } from '../types.ts';
import { isSealed } from '../world.ts';
import { buildNetwork } from './network.ts';
import type { Network } from './network.ts';
import { hexOfMember, regionStatuses } from './zones.ts';
import type { RtEvent, RtField, RtMember, RtState } from './types.ts';

/*
 * The working copy of one tick (or of one action). A tick changes the members on every tick, and the
 * piles, timber, fields and explored land only now and then, so only the members and the small
 * records (stocks, tools, skill points, what is built) are copied at once; every other part is
 * shared with the state handed in (which the core froze) until it is first written, and copied
 * then. The result is frozen again by the caller.
 */

export type Mutable<T> = { -readonly [K in keyof T]: T[K] };
export type WorkingMember = Mutable<RtMember>;

export interface Working {
  /** The state the tick started from; never changed. */
  readonly base: RtState;
  readonly members: WorkingMember[];
  readonly stock: Mutable<RtState['stock']>;
  readonly tools: Mutable<RtState['tools']>;
  readonly skillPoints: Mutable<RtState['skillPoints']>;
  readonly built: Mutable<RtState['built']>;
  seasonBuilt: number;
  explored: readonly number[];
  timber: readonly number[];
  piles: readonly Pile[];
  fields: readonly RtField[];
  /** The state of each region; regions change only at a season's end, never during the members' part of a tick. */
  readonly status: Readonly<Record<RegionId, RegionStatus>>;
  /**
   * Step 20: true in the members' part of a tick, false for an action of the player. An errand
   * arrives only in a tick, so that what it tells is never lost: an action tells nothing.
   */
  ticking: boolean;
  /**
   * Step 20 (rules section 7): while a member's role is decided near a due moment of the coming home,
   * the tick by which a walk begun now must be back home; null otherwise. The hauler's rule then takes
   * only a pile it can fetch from and be home by then (loops.ts).
   */
  backBy: number | null;
  /** Step 20: the events the members' part of a tick tells (an errand that arrived), in the order they happen. */
  readonly events: RtEvent[];
  /** Step 20: the season of the last warning visit, whether one met ridicule this season, whether a member worked near a settlement, whether the smith's offer was told. */
  lastWarnSeason: number;
  ridiculed: boolean;
  nearSettlement: boolean;
  smithOfferTold: boolean;
}

export function working(base: RtState): Working {
  return {
    base,
    members: base.members.map((m) => ({ ...m })),
    stock: { ...base.stock },
    tools: { ...base.tools },
    skillPoints: { ...base.skillPoints },
    built: { ...base.built },
    seasonBuilt: base.seasonBuilt,
    explored: base.explored,
    timber: base.timber,
    piles: base.piles,
    fields: base.fields,
    status: regionStatuses(base.regions),
    ticking: false,
    backBy: null,
    events: [],
    lastWarnSeason: base.lastWarnSeason,
    ridiculed: base.ridiculed,
    nearSettlement: base.nearSettlement,
    smithOfferTold: base.smithOfferTold,
  };
}

/** A record as it was, where none of its values changed, so that it stays the base's own (frozen) object. */
function kept<T extends object>(now: T, was: T): T {
  for (const key of Object.keys(now) as (keyof T)[]) if (now[key] !== was[key]) return now;
  return was;
}

/** The state the working copy stands for. Parts that were not written are the base's own. */
export function stateOf(w: Working): RtState {
  const members = w.members.map((m, i) => kept(m, w.base.members[i] ?? m));
  return {
    ...w.base,
    members: members.every((m, i) => m === w.base.members[i]) ? w.base.members : members,
    stock: kept(w.stock, w.base.stock),
    tools: kept(w.tools, w.base.tools),
    skillPoints: kept(w.skillPoints, w.base.skillPoints),
    built: kept(w.built, w.base.built),
    seasonBuilt: w.seasonBuilt,
    explored: w.explored,
    timber: w.timber,
    piles: w.piles,
    fields: w.fields,
    lastWarnSeason: w.lastWarnSeason,
    ridiculed: w.ridiculed,
    nearSettlement: w.nearSettlement,
    smithOfferTold: w.smithOfferTold,
  };
}

/** Lays a member's load of logs or raw tar on a pile where they stand (rules section 6, "A load is never lost"). The crop is never laid down here. */
export function layDown(w: Working, m: WorkingMember): void {
  const load = m.load;
  if (!load || load.cargo === 'food') return;
  changePile(w, hexOfMember(m), load.cargo, load.amount);
  m.load = null;
}

/** The field on a hex, or undefined. */
export function fieldAt(w: Working, hex: number): RtField | undefined {
  return w.fields.find((f) => f.hex === hex);
}

/** Changes a field's values (copying the fields on the first write). */
export function changeField(w: Working, hex: number, changes: Partial<Omit<RtField, 'hex'>>): void {
  w.fields = w.fields.map((f) => (f.hex === hex ? { ...f, ...changes } : f));
}

/** Marks a hex explored. True if it was not before. */
export function markExplored(w: Working, hex: number): boolean {
  if (w.explored[hex] === 1) return false;
  const next = w.explored === w.base.explored ? [...w.explored] : (w.explored as number[]);
  next[hex] = 1;
  w.explored = next;
  return true;
}

/** Takes up to `amount` standing logs from a hex; returns what was taken. */
export function takeTimber(w: Working, hex: number, amount: number): number {
  const standing = w.timber[hex] ?? 0;
  const taken = Math.min(amount, standing);
  if (taken <= 0) return 0;
  const next = w.timber === w.base.timber ? [...w.timber] : (w.timber as number[]);
  next[hex] = standing - taken;
  w.timber = next;
  return taken;
}

const field = (cargo: Cargo): 'logs' | 'rawTar' => (cargo === 'logs' ? 'logs' : 'rawTar');

/** What a pile on a hex holds of a cargo (0 where there is none). */
export function pileAmount(piles: readonly Pile[], hex: number, cargo: Cargo): number {
  const p = piles.find((x) => x.hex === hex);
  return p ? p[field(cargo)] : 0;
}

/**
 * Adds to (positive) or takes from (negative) the pile on a hex, making it where there is none. A
 * pile that holds nothing any more is removed; the piles stay sorted by hex, as tier 1 keeps them.
 */
export function changePile(w: Working, hex: number, cargo: Cargo, delta: number): void {
  const key = field(cargo);
  const old = w.piles.find((p) => p.hex === hex) ?? { hex, logs: 0, rawTar: 0 };
  const changed: Pile = { ...old, [key]: Math.max(0, old[key] + delta) };
  const others = w.piles.filter((p) => p.hex !== hex);
  const keep = changed.logs > PRODUCED_MIN || changed.rawTar > PRODUCED_MIN;
  w.piles = (keep ? [...others, changed] : others).sort((a, b) => a.hex - b.hex);
}

/** Networks by the identity of the explored land and the regions the core sealed, and by the regions opened. */
const networks = new WeakMap<readonly number[], WeakMap<RtState['regions'], Map<string, Network>>>();

/**
 * Rules sections 3 and 5: the network of ways a member uses, with `open` the threatened regions opened
 * for them. Looked up by identity while the explored land and the regions are sealed (they are, on
 * every tick that explores nothing), so that a tick need not write the explored land out as a key.
 */
export function networkOf(w: Working, open: readonly RegionId[]): Network {
  const regions = w.base.regions;
  if (!isSealed(w.explored) || !isSealed(regions)) return buildNetwork(w.explored, regions, open);
  let byRegions = networks.get(w.explored);
  if (!byRegions) {
    byRegions = new WeakMap();
    networks.set(w.explored, byRegions);
  }
  let byOpen = byRegions.get(regions);
  if (!byOpen) {
    byOpen = new Map();
    byRegions.set(regions, byOpen);
  }
  const key = [...open].sort().join(',');
  let net = byOpen.get(key);
  if (!net) {
    net = buildNetwork(w.explored, regions, open);
    byOpen.set(key, net);
  }
  return net;
}
