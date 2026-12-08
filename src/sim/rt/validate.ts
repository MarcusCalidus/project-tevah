import { DESIGN_PARAMETERS } from '../data/design.ts';
import { TOOL_FULL } from '../data/tools.ts';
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
import { isZonePoint, stretchLength } from './zones.ts';

/*
 * Step 21, rules section 18: the strict check of a state in real time read from a saved game, field by
 * field, so that a broken or hand-edited save is refused when it is read instead of failing later.
 * Each check returns the path of the first field that is wrong (a field the state does not have
 * included), or null. The season engine's check (validate.ts) is left as it is.
 */

type Rec = Record<string, unknown>;
type Check = (v: unknown, path: string) => string | null;

const isRec = (v: unknown): v is Rec => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isInt = (v: unknown): v is number => Number.isInteger(v);
const isAmount = (v: unknown): boolean => isNum(v) && v >= 0;
const isHex = (v: unknown): v is number => isInt(v) && v >= 0 && v < HEX_COUNT;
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

const where: Check = (v, path) => {
  if (!isRec(v)) return path;
  if (v.kind === 'place') return record({ kind: value(() => true), hex: value(isHex) })(v, path);
  if (v.kind !== 'way') return `${path}.kind`;
  const bad = record({ kind: value(() => true), from: value(isHex), to: value(isHex), mm: value(isInt) })(v, path);
  if (bad) return bad;
  const from = v.from as number;
  const to = v.to as number;
  if (!neighbours(from).includes(to)) return `${path}.to`;
  return (v.mm as number) >= 0 && (v.mm as number) < stretchLength(from, to) ? null : `${path}.mm`;
};

const order: Check = (v, path) => {
  if (!isRec(v)) return path;
  const settlement = value((x) => isHex(x) && getMap().settlements.includes(x));
  if (v.kind === 'warn') return record({ kind: value(() => true), settlement })(v, path);
  if (v.kind === 'visit_smith') return record({ kind: value(() => true), settlement, sets: value((x) => ids(TOOL_SETS)(x, '') === null && (x as unknown[]).length > 0) })(v, path);
  if (v.kind === 'explore') return record({ kind: value(() => true), x: value(isInt), y: value(isInt) })(v, path);
  return `${path}.kind`;
};

const member: Check = record({
  id: value(oneOf(MEMBERS)),
  practice: keyed(PRACTICE_GROUPS, isAmount),
  where,
  route: list(value(isHex)),
  role: value(orNull(oneOf(ROLES))),
  zone: value(orNull(isZonePoint)),
  doing: value(oneOf(MEMBER_DOINGS)),
  why: value(orNull(oneOf(IDLE_REASONS))),
  load: nullable(record({ cargo: value(oneOf(LOAD_CARGOS)), amount: value(isAmount) })),
  job: record({ claim: nullable(record({ hex: value(isHex), cargo: value(oneOf(CARGOS)), amount: value(isAmount) })), walkTicks: value((x) => isInt(x) && x >= 0), field: value((x) => x === -1 || isHex(x)) }),
  order: nullable(record({ order, stage: value(oneOf(ORDER_STAGES)), waits: value(orNull(oneOf(ORDER_WAITS))), target: value((x) => x === -1 || isHex(x)), until: value(isIndex), consent: ids(REGIONS) })),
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
  tick: value((x) => isInt(x) && x >= 0),
  complete: value(isBool),
  members: (v, path) => {
    const bad = list(member, MEMBERS.length)(v, path);
    if (bad) return bad;
    const i = (v as Rec[]).findIndex((m, k) => m.id !== MEMBERS[k]);
    return i < 0 ? null : `${path}[${i}].id`;
  },
  stock: keyed(['logs', 'beams', 'rawTar', 'pitch', 'larder', 'stores'], isAmount),
  tools: keyed(TOOL_SETS, (x) => isAmount(x) && (x as number) <= TOOL_FULL),
  piles: list(record({ hex: value(isHex), logs: value(isAmount), rawTar: value(isAmount) })),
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

/** The path of the first field of `value` that a state in real time cannot have (under `path`), or null if it is one. */
export function invalidRtStateField(input: unknown, path = 'state'): string | null {
  return state(input, path);
}

/** The fields of a state in real time, in the order the core writes them. */
export const RT_STATE_KEYS: readonly string[] = Object.freeze(Object.keys(STATE));
