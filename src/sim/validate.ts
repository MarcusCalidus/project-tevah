import { DESIGN_PARAMETERS } from './data/design.ts';
import { TOOL_FULL } from './data/tools.ts';
import { NAMED_EVENT_LEVELS } from './data/violence.ts';
import { HEX_COUNT } from './hex.ts';
import {
  DESIGN_SECTIONS,
  EVENT_IDS,
  HUSBANDS,
  MEMBERS,
  PRACTICE_GROUPS,
  REGION_STATUSES,
  REGIONS,
  REPORT_IDS,
  SKILLS,
  STAGES,
  TOOL_SETS,
  VARIANT_COUNT,
  WORSHIP_FORMATS,
  WORSHIP_TOPICS,
} from './ids.ts';
import { getMap } from './mapgen.ts';

/*
 * Checks that loaded data has the shape of a game state, field by field, so that a broken save is
 * refused when it is read instead of crashing the game later. Each check returns the path of the
 * first field that is wrong, or null.
 */

type Rec = Record<string, unknown>;
const isRec = (v: unknown): v is Rec => v !== null && typeof v === 'object' && !Array.isArray(v);
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v);
const isInt = (v: unknown): v is number => Number.isInteger(v);
const isAmount = (v: unknown): boolean => isNum(v) && v >= 0;
const isHex = (v: unknown): boolean => isInt(v) && (v as number) >= 0 && (v as number) < HEX_COUNT;
const oneOf = (list: readonly unknown[]) => (v: unknown) => list.includes(v);

/** The path of the first key of `value` that is not in `keys` (a hand-edited or foreign field), or null. */
function unknownKey(value: Rec, path: string, keys: readonly string[]): string | null {
  const extra = Object.keys(value).find((k) => !keys.includes(k));
  return extra === undefined ? null : `${path}.${extra}`;
}

/** A record with exactly `keys`, each value accepted by `ok`. */
function checkRecord(value: unknown, path: string, keys: readonly string[], ok: (v: unknown) => boolean): string | null {
  if (!isRec(value)) return path;
  for (const k of keys) if (!ok(value[k])) return `${path}.${k}`;
  return unknownKey(value, path, keys);
}

function checkEntries(value: unknown, path: string, ids: readonly string[]): string | null {
  if (!Array.isArray(value)) return path;
  for (let i = 0; i < value.length; i++) {
    const e = value[i] as unknown;
    if (!isRec(e) || !ids.includes(e.id as string) || !isRec(e.params)) return `${path}[${i}]`;
    const extra = unknownKey(e, `${path}[${i}]`, ENTRY_KEYS);
    if (extra) return extra;
    for (const v of Object.values(e.params)) if (typeof v !== 'string' && typeof v !== 'boolean' && !isNum(v)) return `${path}[${i}].params`;
  }
  return null;
}

/** The fields of a game state (types.ts, newgame.ts). A state with any other field is refused. */
export const STATE_KEYS: readonly string[] = Object.freeze([
  'seed',
  'turn',
  'complete',
  'members',
  'stock',
  'tools',
  'piles',
  'timber',
  'fields',
  'explored',
  'regions',
  'violence',
  'namedEvents',
  'unity',
  'worshipNeglect',
  'restNeglect',
  'lastWorship',
  'nextTopic',
  'preparedUntil',
  'disagreement',
  'lamechDeathTurn',
  'lastWarnTurn',
  'smithOfferTold',
  'skillPoints',
  'learned',
  'design',
  'passed',
  'built',
  'recentBuilt',
  'lastReport',
  'lastEvents',
]);
const MEMBER_KEYS = ['id', 'practice', 'position'];
const STOCK_KEYS = ['logs', 'beams', 'rawTar', 'pitch', 'larder', 'stores'];
const PILE_KEYS = ['hex', 'logs', 'rawTar'];
const FIELD_KEYS = ['hex', 'sown', 'tended'];
const REGION_KEYS = ['id', 'status', 'safeAfter', 'named'];
const DISAGREEMENT_KEYS = ['a', 'b', 'variant'];
const ENTRY_KEYS = ['id', 'params'];

/** The path of the first field of `value` that a game state cannot have, or null if it is a valid state. */
export function invalidStateField(value: unknown, path = 'state'): string | null {
  if (!isRec(value)) return path;
  const s = value;
  const map = getMap();
  const at = (k: string) => `${path}.${k}`;
  const checks: (() => string | null)[] = [
    () => unknownKey(s, path, STATE_KEYS),
    () => (isInt(s.seed) && (s.seed as number) >= 0 && (s.seed as number) <= 0xffffffff ? null : at('seed')),
    () => (isInt(s.turn) && (s.turn as number) >= 0 ? null : at('turn')),
    () => (typeof s.complete === 'boolean' ? null : at('complete')),
    () => {
      const m = s.members;
      if (!Array.isArray(m) || m.length !== MEMBERS.length) return at('members');
      for (let i = 0; i < m.length; i++) {
        const member = m[i] as unknown;
        const p = `${at('members')}[${i}]`;
        if (!isRec(member) || member.id !== MEMBERS[i]) return `${p}.id`;
        if (!isHex(member.position)) return `${p}.position`;
        const bad = checkRecord(member.practice, `${p}.practice`, PRACTICE_GROUPS, isAmount) ?? unknownKey(member, p, MEMBER_KEYS);
        if (bad) return bad;
      }
      return null;
    },
    () => checkRecord(s.stock, at('stock'), STOCK_KEYS, isAmount),
    // Section 22: each set of tools from 0 to 100, and no other set.
    () => checkRecord(s.tools, at('tools'), TOOL_SETS, (v) => isAmount(v) && (v as number) <= TOOL_FULL),
    () => {
      if (!Array.isArray(s.piles)) return at('piles');
      const i = s.piles.findIndex(
        (p: unknown) => !isRec(p) || !isHex(p.hex) || !isAmount(p.logs) || !isAmount(p.rawTar) || unknownKey(p, '', PILE_KEYS) !== null,
      );
      return i < 0 ? null : `${at('piles')}[${i}]`;
    },
    () => (Array.isArray(s.timber) && s.timber.length === HEX_COUNT && s.timber.every(isAmount) ? null : at('timber')),
    () => {
      const f = s.fields;
      if (!Array.isArray(f) || f.length !== map.fields.length) return at('fields');
      const i = f.findIndex(
        (x: unknown, k: number) =>
          !isRec(x) || x.hex !== map.fields[k] || !isAmount(x.sown) || !isAmount(x.tended) || unknownKey(x, '', FIELD_KEYS) !== null,
      );
      return i < 0 ? null : `${at('fields')}[${i}]`;
    },
    () => (Array.isArray(s.explored) && s.explored.length === HEX_COUNT && s.explored.every(oneOf([0, 1])) ? null : at('explored')),
    () => {
      const r = s.regions;
      if (!Array.isArray(r) || r.length !== REGIONS.length) return at('regions');
      const i = r.findIndex(
        (x: unknown, k: number) =>
          !isRec(x) ||
          x.id !== REGIONS[k] ||
          !REGION_STATUSES.includes(x.status as never) ||
          !isInt(x.safeAfter) ||
          typeof x.named !== 'boolean' ||
          unknownKey(x, '', REGION_KEYS) !== null,
      );
      return i < 0 ? null : `${at('regions')}[${i}]`;
    },
    () => (isNum(s.violence) ? null : at('violence')),
    () => (isInt(s.namedEvents) && (s.namedEvents as number) >= 0 && (s.namedEvents as number) <= NAMED_EVENT_LEVELS.length ? null : at('namedEvents')),
    () => (isInt(s.unity) && (s.unity as number) >= 0 && (s.unity as number) <= 100 ? null : at('unity')),
    () => (isInt(s.worshipNeglect) && (s.worshipNeglect as number) >= 0 ? null : at('worshipNeglect')),
    () => (isInt(s.restNeglect) && (s.restNeglect as number) >= 0 ? null : at('restNeglect')),
    () => (s.lastWorship === 'none' || WORSHIP_FORMATS.includes(s.lastWorship as never) ? null : at('lastWorship')),
    () => (isInt(s.nextTopic) && (s.nextTopic as number) >= 0 && (s.nextTopic as number) < WORSHIP_TOPICS.length ? null : at('nextTopic')),
    () => checkRecord(s.preparedUntil, at('preparedUntil'), ['ridicule', 'violence'], isInt),
    () => {
      const d = s.disagreement;
      if (d === null) return null;
      const ok =
        isRec(d) &&
        HUSBANDS.includes(d.a as never) &&
        HUSBANDS.includes(d.b as never) &&
        d.a !== d.b &&
        isInt(d.variant) &&
        (d.variant as number) >= 0 &&
        (d.variant as number) < VARIANT_COUNT &&
        unknownKey(d, '', DISAGREEMENT_KEYS) === null;
      return ok ? null : at('disagreement');
    },
    () => (isInt(s.lamechDeathTurn) && (s.lamechDeathTurn as number) >= -1 ? null : at('lamechDeathTurn')),
    () => (isInt(s.lastWarnTurn) && (s.lastWarnTurn as number) >= -1 ? null : at('lastWarnTurn')),
    () => (typeof s.smithOfferTold === 'boolean' ? null : at('smithOfferTold')),
    () => checkRecord(s.skillPoints, at('skillPoints'), SKILLS, isAmount),
    () => {
      const l = s.learned;
      return Array.isArray(l) && l.every(oneOf(SKILLS)) && new Set(l).size === l.length ? null : at('learned');
    },
    () => {
      const d = s.design;
      if (!isRec(d)) return at('design');
      for (const p of DESIGN_PARAMETERS) {
        if (d[p.id] !== null && !p.options.includes(d[p.id] as never)) return `${at('design')}.${p.id}`;
      }
      return unknownKey(d, at('design'), DESIGN_PARAMETERS.map((p) => p.id));
    },
    () => {
      const p = s.passed;
      return Array.isArray(p) && p.every(oneOf(DESIGN_SECTIONS)) && new Set(p).size === p.length ? null : at('passed');
    },
    () => checkRecord(s.built, at('built'), STAGES, isAmount),
    () => (Array.isArray(s.recentBuilt) && s.recentBuilt.length <= 4 && s.recentBuilt.every(isAmount) ? null : at('recentBuilt')),
    () => checkEntries(s.lastReport, at('lastReport'), REPORT_IDS),
    () => checkEntries(s.lastEvents, at('lastEvents'), EVENT_IDS),
  ];
  for (const check of checks) {
    const bad = check();
    if (bad) return bad;
  }
  return null;
}
