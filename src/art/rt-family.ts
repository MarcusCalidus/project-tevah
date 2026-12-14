/**
 * The game in real time (step 25b): what the map shows for each thing a member can be doing
 * (`DoingId`, src/sim/ids.ts `MEMBER_DOINGS`), as a picture made of what the figures already have:
 * the movements of `figure_moves.glb` and the places of the layout (art/family.ts). Pure data and pure
 * functions of the view; nothing is drawn here (src/render/rt-poses.ts places the figures).
 *
 * The record is over every `DoingId`, so that an id added to the simulation without a picture is a
 * type error.
 */

import type { GameMap, MemberId, RtDoingId, RtLoadCargo, RtView, RtViewMember } from '../sim/index.ts';
import type { Doing, Move } from './family.ts';

/**
 * How a member is shown at a place: at the place's work (the layout's own spot for that kind of work,
 * `Doing`), or sitting together in the yard at home (`seat`: the evening's ring, `ring` naming who sits
 * in it), or sitting at one's own place in the yard (`rest`).
 */
export type PlacePicture =
  | { readonly kind: 'work'; readonly show: Doing; readonly move: Move }
  | { readonly kind: 'seat'; readonly ring: 'evening' | 'talk' | 'comfort' }
  | { readonly kind: 'rest' };

/**
 * What a member's doing looks like. `way`: walking (with the carrying of the load, `loadMove`); a
 * member the view puts at a place with such a doing (the tick a walk ends, or one that has not begun)
 * stands at the place as `idle` does. `place`: the picture at the place.
 */
export interface DoingPicture {
  readonly way: boolean;
  readonly place: PlacePicture;
}

const STAND: PlacePicture = { kind: 'work', show: 'stay', move: 'stand' };
const walking: DoingPicture = { way: true, place: STAND };
const work = (show: Doing, move: Move): DoingPicture => ({ way: false, place: { kind: 'work', show, move } });

/**
 * Every doing with its picture (CONTRIBUTING section 4: a movement says something, and what it says is
 * true; nothing new is invented here, so a doing with no movement of its own stands):
 * - the walks (`walk_home`, `walk_to_work`, `walk_to_pile`, `carry`, `walk_to_errand`, `hurry_home`):
 *   walking, with the load's carrying (`loadMove`); hurrying is the same walk at the view's pace;
 * - `idle`: standing, at home in the yard and elsewhere at the place's own spot clear of the work;
 * - the work at a place: as the layout of the turn-based game shows that work (`fell`, `hew`; joining
 *   with the adze; gathering and boiling tar and coating bent over the work; sowing, tending and
 *   reaping bent over at the field's piece; storing as the carrier's to and fro at home with the
 *   sack; warning standing apart at the settlement's edge);
 * - `worship`: the evening, the family seated in the yard; `comfort`: the family seated together in
 *   the same ring; `talk`: the two couples seated near each other in a smaller ring; `rest`: seated,
 *   each at their own place in the yard.
 */
export const DOING_PICTURES: Readonly<Record<RtDoingId, DoingPicture>> = {
  idle: { way: false, place: STAND },
  walk_home: walking,
  walk_to_work: walking,
  walk_to_pile: walking,
  carry: walking,
  walk_to_errand: walking,
  hurry_home: walking,
  fell: work('fell', 'fell'),
  hew: work('hew', 'hew'),
  join: work('join', 'hew'),
  gather_tar: work('gather_tar', 'stoop'),
  boil_tar: work('boil_tar', 'stoop'),
  coat: work('coat', 'stoop'),
  sow: work('farm', 'stoop'),
  tend: work('farm', 'stoop'),
  reap: work('farm', 'stoop'),
  store: work('store', 'carry'),
  warn: work('warn', 'stand'),
  worship: { way: false, place: { kind: 'seat', ring: 'evening' } },
  rest: { way: false, place: { kind: 'rest' } },
  talk: { way: false, place: { kind: 'seat', ring: 'talk' } },
  comfort: { way: false, place: { kind: 'seat', ring: 'comfort' } },
};

/** The movements of a walk: plain, with a sack on one shoulder (`carry`), or pulling on a rope (`drag`, step 25c). */
export type WalkMove = 'walk' | 'carry' | 'drag';

/**
 * The movement of a walk with a load (CONTRIBUTING section 4, decision 130): the crop and raw tar
 * carried as the carrier of the turn-based map carries (`carry`, the sack on one shoulder); logs
 * pulled on a rope over the right shoulder (`drag`, made in code from the walk: render/figures.ts
 * `dragFromWalk`), a log trailing behind on the ground, or with log sledges learned the logs on a
 * sledge (`timberShown`; render/rt-loads.ts draws them).
 */
export const LOAD_MOVES: Readonly<Record<RtLoadCargo, WalkMove>> = {
  food: 'carry',
  raw_tar: 'carry',
  logs: 'drag',
};

export function loadMove(load: RtViewMember['load']): WalkMove {
  return load ? LOAD_MOVES[load.cargo] : 'walk';
}

/** What a member pulls on the rope: one log on the ground, or a sledge. */
export type TimberProp = 'log' | 'sledge';

/**
 * What of timber moved by hand a member shows (step 25c, decision 130): the thing pulled (`prop`), and
 * whether logs lie on it (`laden`: a log always is; a sledge only with a load).
 */
export interface TimberShown {
  readonly prop: TimberProp | null;
  readonly laden: boolean;
}

const NO_TIMBER: TimberShown = { prop: null, laden: false };
const LOG: TimberShown = { prop: 'log', laden: true };
const SLEDGE_LADEN: TimberShown = { prop: 'sledge', laden: true };
const SLEDGE_EMPTY: TimberShown = { prop: 'sledge', laden: false };

/** Whether the household has learned log sledges, as the player's view tells it (its skills: `learned`). */
export function sledgesLearned(view: Pick<RtView, 'skills'>): boolean {
  return view.skills.some((s) => s.skill === 'log_sledges' && s.learned);
}

/**
 * Whether the view makes it certain that an empty-handed member walks out to fetch logs (step 25c, "the
 * way out"): on the way to a pile (`walk_to_pile`) with nothing in hand, as a feller or a hauler, while
 * tar boiling is not learned: until then only logs lie in a pile those two go to. Once it is learned,
 * raw tar can lie there too (a load laid down on a forest hex, which a feller is then sent for), the
 * view does not tell which of the two is fetched, and the member walks out plainly; the sledge comes
 * with the load. A farmer's and a storer's walks to a pile are for food.
 */
export function fetchesLogs(m: Pick<RtViewMember, 'doing' | 'load' | 'role'>, view: Pick<RtView, 'skills'>): boolean {
  if (m.doing !== 'walk_to_pile' || m.load !== null) return false;
  if (m.role !== 'feller' && m.role !== 'hauler') return false;
  return !view.skills.some((s) => s.skill === 'tar_boiling' && s.learned);
}

/**
 * What a member pulls, from the view alone: a load of logs is one log dragged on the ground, or with
 * log sledges learned a laden sledge; with sledges learned, a member who goes to fetch logs pulls the
 * empty sledge out (`fetchesLogs`); everyone else pulls nothing (the crop and raw tar are carried).
 */
export function timberShown(m: Pick<RtViewMember, 'doing' | 'load' | 'role'>, view: Pick<RtView, 'skills'>): TimberShown {
  const sledges = sledgesLearned(view);
  if (m.load?.cargo === 'logs') return sledges ? SLEDGE_LADEN : LOG;
  if (m.load === null && sledges && fetchesLogs(m, view)) return SLEDGE_EMPTY;
  return NO_TIMBER;
}

/** The movement of a member's walk: pulling wherever something is pulled (`timberShown`), else as the load is carried. */
export function walkMoveOf(m: Pick<RtViewMember, 'doing' | 'load' | 'role'>, view: Pick<RtView, 'skills'>): WalkMove {
  return timberShown(m, view).prop !== null ? 'drag' : loadMove(m.load);
}

/**
 * The kinds of work whose places the layout works out at a hex in real time, in the order of the
 * turn-based layout's `kindsAt` (art/family.ts), so that each kind keeps the spot that order gives it
 * there (the kinds it asks for after these, exploring and looking across, are not shown in real time).
 */
export function rtKindsAt(map: GameMap, hex: number): readonly Doing[] {
  const h = map.hexes[hex];
  if (!h) return [];
  if (hex === map.ark || (map.arkFootprint ?? []).includes(hex)) return ['hew', 'join', 'coat', 'boil_tar', 'stay'];
  const out: Doing[] = [];
  if (hex === map.home) out.push('store');
  if (h.terrain === 'settlement') out.push('warn');
  out.push('stay');
  if (h.terrain === 'forest') out.push('fell');
  if (h.terrain === 'forest' || h.terrain === 'tarpit') out.push('haul');
  if (h.terrain === 'tarpit') out.push('gather_tar');
  if (h.terrain === 'field') out.push('farm');
  return out;
}

/** Who sits in a ring at home, in the household's order: the eight, or the two couples of a disagreement. */
export function ringOf(ring: 'evening' | 'talk' | 'comfort', members: readonly MemberId[], couples: readonly MemberId[] | null): readonly MemberId[] {
  if (ring !== 'talk' || !couples) return members;
  return members.filter((m) => couples.includes(m));
}
