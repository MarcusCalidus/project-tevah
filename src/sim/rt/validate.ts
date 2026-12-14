import { DESIGN_PARAMETERS } from '../data/design.ts';
import { STORES_TARGET } from '../data/food.ts';
import { REGION_DEFS } from '../data/map.ts';
import { COMFORT_STAY_SEASONS, COMING_HOME_SEASONS, EVENING_TICKS, LINE_MAX_MM, REST_TICKS, RT_TICK_LIMIT, SEASON_TICKS, TALK_TICKS, THREAT_WINDOW_SEASONS, WARN_TICKS, WOOD_ZONE_REACH_MM } from '../data/rt.ts';
import { TOOL_FULL } from '../data/tools.ts';
import { STAGE_EPSILON } from '../data/stages.ts';
import { NAMED_UNSAFE_MAX_SEASONS, UNSAFE_MAX_SEASONS } from '../data/violence.ts';
import { NAMED_EVENT_LEVELS } from '../data/violence.ts';
import { HEX_COUNT, neighbours } from '../hex.ts';
import {
  CARGOS,
  DESIGN_SECTIONS,
  EVENT_IDS,
  GATHERING_STAGES,
  HUSBANDS,
  IDLE_REASONS,
  LOAD_CARGOS,
  MEMBER_DOINGS,
  MEMBERS,
  ORDER_STAGES,
  ORDER_WAITS,
  PRACTICE_GROUPS,
  PREPARE_TOPICS,
  REGION_STATUSES,
  REGIONS,
  ROLES,
  RT_EVENT_IDS,
  SKILLS,
  STAGES,
  STAY_STAGES,
  TOOL_SETS,
  VARIANT_COUNT,
  WORSHIP_FORMATS,
  WORSHIP_TOPICS,
} from '../ids.ts';
import { getMap } from '../mapgen.ts';
import { hexAt } from './geometry.ts';
import { lineHexAt, lineHexes, lineLength, offLength } from './line.ts';
import { isZonePoint, stretchLength } from './zones.ts';

/*
 * Step 21, rules section 18: the strict check of a state in real time read from a saved game, field by
 * field, so that a broken or hand-edited save is refused when it is read instead of failing later.
 * Each check returns the path of the first field that is wrong (a field the state does not have
 * included), or null. The season engine's check (validate.ts) is left as it is.
 *
 * Since the review of step 21: every hex the state names that someone stands on or walks to is land
 * (a place, both ends of a way, a route, a pile, a claim, an errand's target); the point an `explore`
 * order explores is a hex of the map, which may be water (step 22c);
 * the tick is at most RT_TICK_LIMIT; and a state that is well formed but cannot come about in play is
 * refused too (`impossible`): a talk with no disagreement, a stay or a time together that ends further
 * ahead than it lasts, a call due after the date it belongs to, a date further ahead than the calendar
 * sets one, an order whose stage and fields do not agree, a route that is not a walk from hex to
 * neighbouring hex, a region whose change is behind it or further ahead than its window or its unsafe
 * time lasts, an alert for a region that is not threatened, a season of the past that lies ahead, a
 * campaign complete before every section has passed and the stores are in (ark.ts).
 * A zone's point may lie over water: only the land it takes in counts.
 */

type Rec = Record<string, unknown>;
type Check = (v: unknown, path: string) => string | null;

const isRec = (v: unknown): v is Rec => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isInt = (v: unknown): v is number => Number.isInteger(v);
const isAmount = (v: unknown): boolean => isNum(v) && v >= 0;
const isHex = (v: unknown): v is number => isInt(v) && v >= 0 && v < HEX_COUNT;
/** A hex that can be walked: on the map and not water. */
const isLand = (v: unknown): v is number => isHex(v) && getMap().hexes[v]?.terrain !== 'water';
const isIndex = (v: unknown): boolean => isInt(v) && v >= -1;
const isBool = (v: unknown): boolean => typeof v === 'boolean';
const oneOf =
  (list: readonly unknown[]) =>
  (v: unknown): boolean =>
    list.includes(v);
const orNull =
  (ok: (v: unknown) => boolean) =>
  (v: unknown): boolean =>
    v === null || ok(v);

/** A check from a test of the value alone. */
const value =
  (ok: (v: unknown) => boolean): Check =>
  (v, path) =>
    ok(v) ? null : path;

/** A record with exactly the fields of `fields`, each checked by its own check. */
function record(fields: Readonly<Record<string, Check>>): Check {
  return (v, path) => {
    if (!isRec(v)) return path;
    for (const [k, check] of Object.entries(fields)) {
      const bad = check(v[k], `${path}.${k}`);
      if (bad) return bad;
    }
    const extra = Object.keys(v).find((k) => !(k in fields));
    return extra === undefined ? null : `${path}.${extra}`;
  };
}

/** A record keyed by every id of `ids`, and no other, each value accepted by `ok`. */
function keyed(ids: readonly string[], ok: (v: unknown) => boolean): Check {
  return record(Object.fromEntries(ids.map((id) => [id, value(ok)])));
}

/** A list, each entry checked; with `length`, exactly that many. */
function list(entry: Check, length: number | null = null): Check {
  return (v, path) => {
    if (!Array.isArray(v) || (length !== null && v.length !== length)) return path;
    for (let i = 0; i < v.length; i++) {
      const bad = entry(v[i] as unknown, `${path}[${i}]`);
      if (bad) return bad;
    }
    return null;
  };
}

/** A list of ids from `ids`, each once. */
const ids = (from: readonly unknown[]): Check => value((v) => Array.isArray(v) && v.every(oneOf(from)) && new Set(v).size === v.length);

const nullable =
  (check: Check): Check =>
  (v, path) =>
    v === null ? null : check(v, path);

/**
 * Decision 193 (the review of step 22b, point 5): the two ends of a line are pieces of land one zone can
 * take in, as the line's walker (loops.ts `straightLand`, `straightTicks`) has them: two pieces of wood no
 * farther apart than a wood's zone reaches across, two tar pits, or two of the household's fields; never
 * home or the building ground. Whether the walker's present role or zone still takes them in, and
 * whether the land under the line is `unsafe` now, cannot be told from the state: a role or zone given on
 * a line waits for its end, and a region may turn `unsafe` while a member stands on a line beside it.
 */
function oneZone(from: number, to: number): boolean {
  const map = getMap();
  if (from === map.home || to === map.home || from === map.ark || to === map.ark) return false;
  const both = (list: readonly number[]): boolean => list.includes(from) && list.includes(to);
  return (both(map.forests) && lineLength(from, to) <= 2 * WOOD_ZONE_REACH_MM) || both(map.tarpits) || both(map.householdFields);
}

/** A line of a zone (decision 193): two hexes of one zone, no farther apart than a zone reaches, over land. */
const isZoneLine = (from: number, to: number): boolean => from !== to && lineLength(from, to) <= LINE_MAX_MM && lineHexes(from, to).every(isLand) && oneZone(from, to);

const where: Check = (v, path) => {
  if (!isRec(v)) return path;
  if (v.kind === 'place') return record({ kind: value(() => true), hex: value(isLand) })(v, path);
  if (v.kind === 'off_line') {
    // Step 22e: leaving a line of a zone from a point of it, short of the middle of the land under it.
    const bad = record({ kind: value(() => true), lineFrom: value(isLand), lineTo: value(isLand), at: value(isInt), gone: value(isInt) })(v, path);
    if (bad) return bad;
    const [from, to, at, gone] = [v.lineFrom as number, v.lineTo as number, v.at as number, v.gone as number];
    if (!isZoneLine(from, to)) return `${path}.lineTo`;
    if (at < 0 || at >= lineLength(from, to)) return `${path}.at`;
    return gone >= 0 && gone < offLength(from, to, at) ? null : `${path}.gone`;
  }
  if (v.kind !== 'way' && v.kind !== 'line') return `${path}.kind`;
  const bad = record({ kind: value(() => true), from: value(isLand), to: value(isLand), mm: value(isInt) })(v, path);
  if (bad) return bad;
  const from = v.from as number;
  const to = v.to as number;
  if (v.kind === 'way' && !neighbours(from).includes(to)) return `${path}.to`;
  // Decision 193: a line joins two hexes of a zone, no farther apart than a zone reaches, over land.
  if (v.kind === 'line' && !isZoneLine(from, to)) return `${path}.to`;
  return (v.mm as number) >= 0 && (v.mm as number) < stretchLength(from, to) ? null : `${path}.mm`;
};

const order: Check = (v, path) => {
  if (!isRec(v)) return path;
  const settlement = value((x) => isHex(x) && getMap().settlements.includes(x));
  if (v.kind === 'warn') return record({ kind: value(() => true), settlement })(v, path);
  if (v.kind === 'visit_smith') return record({ kind: value(() => true), settlement, sets: value((x) => ids(TOOL_SETS)(x, '') === null && (x as unknown[]).length > 0) })(v, path);
  if (v.kind === 'explore') {
    const bad = record({ kind: value(() => true), x: value(isInt), y: value(isInt) })(v, path);
    // Step 22c: the point of an `explore` order is any hex of the map, water too (an order may be given to
    // land that is not explored, whatever it is); nobody walks to it: the errand's target is land.
    return bad ?? (isHex(hexAt({ x: v.x as number, y: v.y as number })) ? null : `${path}.x`);
  }
  return `${path}.kind`;
};

const member: Check = record({
  id: value(oneOf(MEMBERS)),
  practice: keyed(PRACTICE_GROUPS, isAmount),
  where,
  route: (v, path) => (Array.isArray(v) && v.length > HEX_COUNT ? path : list(value(isLand))(v, path)),
  role: value(orNull(oneOf(ROLES))),
  zone: value(orNull(isZonePoint)),
  doing: value(oneOf(MEMBER_DOINGS)),
  why: value(orNull(oneOf(IDLE_REASONS))),
  load: nullable(record({ cargo: value(oneOf(LOAD_CARGOS)), amount: value(isAmount) })),
  job: record({
    claim: nullable(record({ hex: value(isLand), cargo: value(oneOf(CARGOS)), amount: value(isAmount) })),
    walkTicks: value((x) => isInt(x) && x >= 0),
    field: value((x) => x === -1 || (isHex(x) && getMap().fields.includes(x))),
  }),
  order: nullable(record({ order, stage: value(oneOf(ORDER_STAGES)), waits: value(orNull(oneOf(ORDER_WAITS))), target: value((x) => x === -1 || isLand(x)), until: value(isIndex), consent: ids(REGIONS) })),
  repairs: ids(TOOL_SETS),
  lastWarnSeason: value(isIndex),
  consent: ids(REGIONS),
  recall: nullable(record({ from: ids(REGIONS) })),
});

/** One entry of the rotation: `prepare` with its topic, every other format with none. */
const worship: Check = (v, path) => {
  const bad = record({ format: value(oneOf(WORSHIP_FORMATS)), topic: value(orNull(oneOf(PREPARE_TOPICS))) })(v, path);
  if (bad) return bad;
  const e = v as Rec;
  return (e.format === 'prepare') === (e.topic !== null) ? null : `${path}.topic`;
};

const routine: Check = record({
  rotation: list(worship),
  next: value((x) => isInt(x) && x >= 0),
  topic: value((x) => isInt(x) && x >= 0 && x < WORSHIP_TOPICS.length),
  rest: value(isBool),
  dueSeason: value((x) => isInt(x) && x >= 0),
  stay: value(oneOf(STAY_STAGES)),
  callDue: value(isIndex),
  offCalendar: value(isBool),
  ends: value(isIndex),
  evening: nullable(worship),
  withRest: value(isBool),
  last: nullable(worship),
  lastSeason: value(isIndex),
  different: value(isBool),
  worshipKept: value(isBool),
  restKept: value(orNull(isBool)),
  restAlone: value(isBool),
  atOnce: value(isBool),
});

const gathering: Check = nullable(record({ stage: value(oneOf(GATHERING_STAGES)), ends: value(isIndex) }));

const event: Check = (v, path) => {
  const bad = record({ id: value(oneOf([...EVENT_IDS, ...RT_EVENT_IDS])), params: value(isRec) })(v, path);
  if (bad) return bad;
  const params = (v as Rec).params as Rec;
  return Object.values(params).every((x) => typeof x === 'string' || typeof x === 'boolean' || isNum(x)) ? null : `${path}.params`;
};

const disagreement: Check = nullable((v, path) => {
  const bad = record({ a: value(oneOf(HUSBANDS)), b: value(oneOf(HUSBANDS)), variant: value((x) => isInt(x) && x >= 0 && x < VARIANT_COUNT) })(v, path);
  if (bad) return bad;
  return (v as Rec).a !== (v as Rec).b ? null : `${path}.b`;
});

const design: Check = record(Object.fromEntries(DESIGN_PARAMETERS.map((p) => [p.id, value((x) => x === null || p.options.includes(x as never))])));

/** The fields of a state in real time (types.ts, newgame.ts), each with its check. A state with any other field is refused. */
const STATE: Readonly<Record<string, Check>> = {
  seed: value((x) => isInt(x) && x >= 0 && x <= 0xffffffff),
  tick: value((x) => isInt(x) && x >= 0 && x <= RT_TICK_LIMIT),
  complete: value(isBool),
  members: (v, path) => {
    const bad = list(member, MEMBERS.length)(v, path);
    if (bad) return bad;
    const i = (v as Rec[]).findIndex((m, k) => m.id !== MEMBERS[k]);
    return i < 0 ? null : `${path}[${i}].id`;
  },
  stock: keyed(['logs', 'beams', 'rawTar', 'pitch', 'larder', 'stores'], isAmount),
  tools: keyed(TOOL_SETS, (x) => isAmount(x) && (x as number) <= TOOL_FULL),
  piles: list(record({ hex: value(isLand), logs: value(isAmount), rawTar: value(isAmount) })),
  timber: value((x) => Array.isArray(x) && x.length === HEX_COUNT && x.every(isAmount)),
  fields: (v, path) => {
    const fields = getMap().fields;
    const bad = list(record({ hex: value(isHex), sown: value(isAmount), tended: value(isAmount), reaped: value(isAmount), bundled: value(isAmount) }), fields.length)(v, path);
    if (bad) return bad;
    const i = (v as Rec[]).findIndex((f, k) => f.hex !== fields[k]);
    return i < 0 ? null : `${path}[${i}].hex`;
  },
  explored: value((x) => Array.isArray(x) && x.length === HEX_COUNT && x.every(oneOf([0, 1]))),
  regions: (v, path) => {
    const bad = list(record({ id: value(oneOf(REGIONS)), status: value(oneOf(REGION_STATUSES)), changeAt: value(isIndex), named: value(isBool) }), REGIONS.length)(v, path);
    if (bad) return bad;
    const i = (v as Rec[]).findIndex((r, k) => r.id !== REGIONS[k]);
    return i < 0 ? null : `${path}[${i}].id`;
  },
  alerts: list(record({ region: value(oneOf(REGIONS)), members: ids(MEMBERS) })),
  violence: value(isNum),
  namedEvents: value((x) => isInt(x) && x >= 0 && x <= NAMED_EVENT_LEVELS.length),
  unity: value((x) => isNum(x) && x >= 0 && x <= 100),
  routine,
  worshipNeglect: value((x) => isInt(x) && x >= 0),
  restNeglect: value((x) => isInt(x) && x >= 0),
  preparedUntil: keyed(PREPARE_TOPICS, isInt),
  ridiculed: value(isBool),
  nearSettlement: value(isBool),
  disagreement,
  talk: gathering,
  talked: value(isBool),
  comfort: gathering,
  lamechDeathSeason: value(isIndex),
  smithOfferTold: value(isBool),
  lastWarnSeason: value(isIndex),
  skillPoints: keyed(SKILLS, isAmount),
  learned: ids(SKILLS),
  focus: value(orNull(oneOf(SKILLS))),
  design,
  passed: ids(DESIGN_SECTIONS),
  built: keyed(STAGES, isAmount),
  recentBuilt: value((x) => Array.isArray(x) && x.length <= 4 && x.every(isAmount)),
  seasonBuilt: value(isAmount),
  finishedUntold: ids(STAGES),
  lastEvents: list(event),
};

const state = record(STATE);

/** The shape of a state, as `STATE` checks it. */
type Shaped = {
  readonly tick: number;
  readonly explored: readonly number[];
  readonly members: readonly { readonly where: { readonly kind: string; readonly from?: number; readonly to?: number; readonly lineFrom?: number; readonly lineTo?: number; readonly at?: number }; readonly load: unknown; readonly route: readonly number[]; readonly lastWarnSeason: number; readonly order: { readonly stage: string; readonly waits: string | null; readonly target: number; readonly until: number } | null }[];
  readonly piles: readonly { readonly hex: number }[];
  readonly regions: readonly { readonly id: string; readonly status: string; readonly changeAt: number }[];
  readonly alerts: readonly { readonly region: string }[];
  readonly routine: {
    readonly rotation: readonly { readonly format: string; readonly topic: string | null }[];
    readonly next: number;
    readonly stay: string;
    readonly dueSeason: number;
    readonly callDue: number;
    readonly ends: number;
    readonly lastSeason: number;
  };
  readonly disagreement: unknown;
  readonly talk: { readonly stage: string; readonly ends: number } | null;
  readonly comfort: { readonly stage: string; readonly ends: number } | null;
  readonly lamechDeathSeason: number;
  readonly lastWarnSeason: number;
  readonly complete: boolean;
  readonly passed: readonly string[];
  readonly stock: { readonly stores: number };
};

/**
 * The path of the first field of a well-formed state that cannot come about in play, or null. Each
 * condition holds in every state the engine makes (tested over long random campaigns, validate.test.ts).
 */
function impossible(s: Shaped, path: string): string | null {
  const t = s.tick;
  const season = Math.floor(t / SEASON_TICKS);
  if (s.complete && !(DESIGN_SECTIONS.every((x) => s.passed.includes(x)) && s.stock.stores >= STORES_TARGET - STAGE_EPSILON)) return `${path}.complete`;
  for (const [i, m] of s.members.entries()) {
    const at = `${path}.members[${i}]`;
    if (m.where.kind === 'place' && m.route.length > 0) return `${at}.route`;
    const off = m.where.kind === 'off_line' ? lineHexAt(m.where.lineFrom as number, m.where.lineTo as number, m.where.at as number) : -1;
    const walk = m.where.kind === 'place' ? [] : [off >= 0 ? off : (m.where.to as number), ...m.route];
    // Decision 193: a line is walked only over explored land; step 22e: and is left only from such a line.
    const line = m.where.kind === 'line' ? [m.where.from as number, m.where.to as number] : m.where.kind === 'off_line' ? [m.where.lineFrom as number, m.where.lineTo as number] : null;
    if (line && !lineHexes(line[0] as number, line[1] as number).every((h) => s.explored[h] === 1)) return `${at}.where`;
    // Decision 193: nobody carries on a line. A load is taken up only at a place (on arrival), and a
    // member with a load brings it in first, on the ways (loops.ts, `decide`); the walks that may be
    // lines, to work and to a pile, are never begun with a load. Step 22e: nor off it, since only a
    // recalled member leaves a line, and a recall lays every load down.
    if (line && m.load !== null) return `${at}.load`;
    if (walk.some((h, k) => k > 0 && !neighbours(walk[k - 1] as number).includes(h))) return `${at}.route`;
    if (m.lastWarnSeason > season) return `${at}.lastWarnSeason`;
    const o = m.order;
    if (o === null) continue;
    if (o.stage !== 'waiting' && o.waits !== null) return `${at}.order.waits`;
    if ((o.stage === 'waiting') !== (o.target === -1)) return `${at}.order.target`;
    if (o.stage === 'there' ? o.until < t || o.until > t + WARN_TICKS : o.until !== -1) return `${at}.order.until`;
  }
  const piles = s.piles.map((p) => p.hex);
  const twice = piles.findIndex((h, k) => piles.indexOf(h) !== k);
  if (twice >= 0) return `${path}.piles[${twice}].hex`;
  for (const [k, r] of s.regions.entries()) {
    const at = `${path}.regions[${k}]`;
    if (REGION_DEFS[r.id as keyof typeof REGION_DEFS].protected && r.status !== 'safe') return `${at}.status`;
    // A threatened region turns unsafe at the end of its window, an unsafe one safe at the end of its time (season.ts).
    const longest = r.status === 'threatened' ? THREAT_WINDOW_SEASONS : Math.max(UNSAFE_MAX_SEASONS, NAMED_UNSAFE_MAX_SEASONS);
    if (r.status === 'safe' ? r.changeAt !== -1 : r.changeAt < season || r.changeAt > season - 1 + longest) return `${at}.changeAt`;
    if ((r.status === 'threatened') !== (s.alerts.filter((a) => a.region === r.id).length === 1)) return `${path}.alerts`;
  }
  const alerted = s.alerts.map((a) => a.region);
  if (new Set(alerted).size !== alerted.length) return `${path}.alerts`;
  if (s.talk !== null) {
    if (s.disagreement === null) return `${path}.talk`;
    if (s.talk.stage === 'done') return `${path}.talk.stage`;
    if (s.talk.stage === 'together' ? s.talk.ends < t || s.talk.ends > t + TALK_TICKS : s.talk.ends !== -1) return `${path}.talk.ends`;
  }
  if (s.comfort !== null) {
    if (s.lamechDeathSeason < 0) return `${path}.comfort`;
    const long = COMFORT_STAY_SEASONS * SEASON_TICKS;
    const c = s.comfort;
    if (c.stage === 'together' ? c.ends < t || c.ends > t + long : c.stage === 'done' ? c.ends < 0 || c.ends > t : c.ends !== -1) return `${path}.comfort.ends`;
  }
  if (s.lamechDeathSeason > season) return `${path}.lamechDeathSeason`;
  if (s.lastWarnSeason > season) return `${path}.lastWarnSeason`;
  const r = s.routine;
  const at = `${path}.routine`;
  if (r.lastSeason > season) return `${at}.lastSeason`;
  // The calendar sets a coming home at most two of its cycles ahead (off the calendar, routine.ts `nextDue`).
  if (r.dueSeason > season + 2 * COMING_HOME_SEASONS) return `${at}.dueSeason`;
  const entries = r.rotation.map((e) => `${e.format}:${e.topic}`);
  if (new Set(entries).size !== entries.length) return `${at}.rotation`;
  if (r.rotation.length > 0 ? r.next >= r.rotation.length : r.next !== 0) return `${at}.next`;
  if (r.stay === 'none') {
    if (r.callDue !== -1) return `${at}.callDue`;
    if (r.ends !== -1) return `${at}.ends`;
    return null;
  }
  // A stay belongs to its date: due at it, or before it (called at once); never after it.
  if (r.callDue < 0 || r.callDue > r.dueSeason * SEASON_TICKS) return `${at}.callDue`;
  const lasts = r.stay === 'evening' ? EVENING_TICKS : r.stay === 'rest' ? REST_TICKS : null;
  if (lasts === null ? r.ends !== -1 : r.ends < t || r.ends > t + lasts) return `${at}.ends`;
  return null;
}

/** The path of the first field of `value` that a state in real time cannot have (under `path`), or null if it is one. */
export function invalidRtStateField(input: unknown, path = 'state'): string | null {
  return state(input, path) ?? impossible(input as Shaped, path);
}

/** The fields of a state in real time, in the order the core writes them. */
export const RT_STATE_KEYS: readonly string[] = Object.freeze(Object.keys(STATE));
