import { describe, expect, it } from 'vitest';
import { STORE_RESERVE } from '../../../src/sim/data/rt.ts';
import { STORES_TARGET } from '../../../src/sim/data/food.ts';
import { stageAmount } from '../../../src/sim/design.ts';
import type { MemberId, StageId } from '../../../src/sim/ids.ts';
import { getMap } from '../../../src/sim/mapgen.ts';
import { newGame } from '../../../src/sim/newgame.ts';
import { centreOf } from '../../../src/sim/rt/geometry.ts';
import { tick } from '../../../src/sim/rt/tick.ts';
import type { RtState } from '../../../src/sim/rt/types.ts';
import { view } from '../../../src/sim/rt/view.ts';
import { fittingLand } from '../../../src/sim/rt/zones.ts';
import { atStage } from '../sim/helpers.ts';
import { acting, allExplored, fedGame, patchRt } from '../sim/rt/helpers.ts';

/*
 * Step 22c, the review's F2: where several members draw on one thing in a season (the larder beyond its
 * reserve and the stores' room, what is left of a stage, the timber of the same pieces of wood, a pile,
 * the fields' room), what they are told together is never more than there is, nor more than the engine
 * then makes. Households of several members, on seeds 1 to 3: at a season's start (after the members
 * have walked out to their work, where the outlook leaves that walk out), the sum of what the view says
 * the members give, for every resource and stage, against what was there and what the engine made in
 * the season (the woods and fields chosen by the seed). The tolerance is the bench's for work with
 * walks (rt-outlook.test.ts): 1 % of the amount, or 0.1.
 */

const S = 600;
const WALKING = 0.01;
const WALKING_ABS = 0.1;
const map = getMap();
const sum = (xs: readonly number[]) => xs.reduce((a, b) => a + b, 0);
const by = (from: { x: number; y: number }) => (a: number, b: number) => Math.hypot(centreOf(a).x - from.x, centreOf(a).y - from.y) - Math.hypot(centreOf(b).x - from.x, centreOf(b).y - from.y);
const woods = [...map.forests].sort(by(centreOf(map.home)));
/** The woods nearest the building ground first. */
const nearSite = [...map.forests].sort(by(centreOf(map.ark)));

/** A state at `stage` with `left` of it still to build, the skills learned, and the stocks given. */
function late(seed: number, stage: StageId, left: number, stock: Partial<RtState['stock']>): RtState {
  const g = atStage(newGame(1), stage);
  const s0 = allExplored(fedGame(seed, 1e5));
  return patchRt(s0, {
    design: g.design,
    built: { ...g.built, [stage]: (stageAmount(g.design, stage) ?? 0) - left },
    passed: g.passed,
    learned: ['carpentry', 'tar_boiling', 'hull_coating', 'field_care', 'food_drying'],
    stock: { ...s0.stock, beams: 500, pitch: 500, logs: 500, ...stock },
  });
}

interface Household {
  readonly name: string;
  readonly members: readonly MemberId[];
  /** The household with its roles given. */
  build(seed: number): RtState;
  /** Whether to let the members walk out to their work first (to the next season's start after each has worked). */
  readonly warm: boolean;
  /** Changes made at the measured season's start, after the walk out. */
  atStart?(s: RtState, seed: number): Partial<RtState>;
  /** What there is at the season's start of what the members draw on, by resource. */
  there(s: RtState, seed: number): Partial<Record<string, number>>;
}

const WORK = ['fell', 'hew', 'join', 'gather_tar', 'boil_tar', 'coat', 'sow', 'tend', 'reap', 'store', 'carry'];

function step(s: RtState): RtState {
  const r = tick(s);
  if (!r.ok) throw new Error(`failed at ${s.tick}: ${r.failure.id}`);
  return r.state;
}

/** The season measured: what the view says the members give together, and what the engine made in it, by resource (`stage:<id>` for stages). */
function measure(h: Household, seed: number): { said: Record<string, number>; made: Record<string, number>; there: Partial<Record<string, number>> } {
  let s = h.build(seed);
  if (h.warm) {
    const worked = new Set<MemberId>();
    for (let guard = 0; worked.size < h.members.length && guard < 6000; guard++) {
      s = step(s);
      for (const m of s.members) if (h.members.includes(m.id) && WORK.includes(m.doing)) worked.add(m.id);
    }
    while (s.tick % S !== 0) s = step(s);
  }
  if (h.atStart) s = patchRt(s, h.atStart(s, seed));
  const said: Record<string, number> = {};
  for (const m of view(s).members) {
    if (!h.members.includes(m.id)) continue;
    for (const a of m.brings?.gives ?? []) {
      const key = a.resource === 'stage' ? `stage:${a.stage}` : a.resource;
      said[key] = (said[key] ?? 0) + a.amount;
    }
  }
  const start = s;
  const made: Record<string, number> = {};
  const add = (k: string, x: number) => (made[k] = (made[k] ?? 0) + x);
  // As on the bench (rt-outlook.test.ts), every arrival in the season counts, also of a load carried at
  // its start: the load still on its way at the season's end makes up for it.
  for (let i = 0; i < S; i++) {
    const n = step(s);
    s.members.forEach((m, k) => {
      const after = n.members[k];
      // Food carried for the stores (decision 203) is not an arrival at the larder: it is measured as it goes into the stores.
      if (m.load && !after?.load && !(m.load.cargo === 'food' && m.job.field < 0)) add(m.load.cargo === 'food' ? 'larder' : m.load.cargo, m.load.amount);
    });
    add('pile_logs', sum(s.timber.map((t, h) => Math.max(0, t - (n.timber[h] ?? 0)))));
    // The season's end eats and spoils: the stores and the fields are measured by the ticks before it.
    if (i < S - 1) {
      add('stores', n.stock.stores - s.stock.stores);
      add('sown', sum(n.fields.map((f, k) => Math.max(0, f.sown - (s.fields[k]?.sown ?? 0)))));
      add('tended', sum(n.fields.map((f, k) => Math.max(0, f.tended - (s.fields[k]?.tended ?? 0)))));
    }
    for (const id of Object.keys(n.built) as StageId[]) if (n.built[id] > s.built[id]) add(`stage:${id}`, n.built[id] - s.built[id]);
    s = n;
  }
  return { said, made, there: h.there(start, seed) };
}

/**
 * Decision 203 (step 22g): food a member took from the larder for the ark's stores and carries (a load of
 * food that names no field; the crop names its field). A storekeeper takes a load as the role is given,
 * so what there is to store at the season's start is the larder beyond its reserve with these loads in.
 */
function foodForTheStores(s: RtState): number {
  return sum(s.members.map((m) => (m.load?.cargo === 'food' && m.job.field < 0 ? m.load.amount : 0)));
}

/** What there is to store: the larder beyond its reserve, food on its way to the stores counted in, within the stores' room. */
function toStore(s: RtState): number {
  return Math.min(s.stock.larder + foodForTheStores(s) - STORE_RESERVE, STORES_TARGET - s.stock.stores);
}

const HOUSEHOLDS: readonly Household[] = [
  {
    name: 'a storekeeper and a farmer who stores, in fallow, the larder 10 beyond its reserve',
    members: ['noah', 'shem'],
    warm: false,
    build: (seed) => acting(patchRt(late(seed, 'coating', 400, { larder: STORE_RESERVE + 10, stores: 0 }), { tick: 3 * S }), { type: 'set_role', member: 'noah', role: 'storekeeper' }, { type: 'set_role', member: 'shem', role: 'farmer' }),
    there: (s) => ({ stores: toStore(s) }),
  },
  {
    name: 'two storekeepers, the stores 6 short of their target',
    members: ['noah', 'noah_wife'],
    warm: false,
    build: (seed) => acting(late(seed, 'coating', 400, { larder: 1e5, stores: STORES_TARGET - 6 }), { type: 'set_role', member: 'noah', role: 'storekeeper' }, { type: 'set_role', member: 'noah_wife', role: 'storekeeper' }),
    there: (s) => ({ stores: toStore(s) }),
  },
  {
    name: 'three joiners, 5 left of the frame',
    members: ['shem', 'ham', 'japheth'],
    warm: false,
    build: (seed) =>
      acting(late(seed, 'frame', 5, {}), { type: 'set_role', member: 'shem', role: 'joiner' }, { type: 'set_role', member: 'ham', role: 'joiner' }, { type: 'set_role', member: 'japheth', role: 'joiner' }),
    there: () => ({ 'stage:frame': 5 }),
  },
  {
    name: 'two fellers whose zones lie 1 m apart, 3 logs left a piece',
    members: ['shem', 'ham'],
    warm: true,
    build: (seed) => {
      const c = centreOf(woods[2 + seed] as number);
      return acting(allExplored(fedGame(seed, 1e5)), { type: 'set_role', member: 'shem', role: 'feller', zone: c }, { type: 'set_role', member: 'ham', role: 'feller', zone: { x: c.x + 1000, y: c.y } });
    },
    atStart: (s) => ({ timber: s.timber.map((t) => (t > 0 ? Math.min(t, 3) : t)) }),
    there: (s, seed) => {
      const c = centreOf(woods[2 + seed] as number);
      const land = new Set([...fittingLand(s, 'wood', c), ...fittingLand(s, 'wood', { x: c.x + 1000, y: c.y })]);
      return { pile_logs: sum([...land].map((h) => s.timber[h] ?? 0)) };
    },
  },
  {
    name: 'three haulers and a pile of 40 logs nobody adds to',
    members: ['ham', 'japheth', 'noah'],
    warm: false,
    build: (seed) => {
      const s = allExplored(fedGame(seed, 1e5));
      const wood = woods[2] as number;
      return acting(
        patchRt(s, { piles: [{ hex: wood, logs: 40, rawTar: 0 }] }),
        { type: 'set_role', member: 'ham', role: 'hauler' },
        { type: 'set_role', member: 'japheth', role: 'hauler' },
        { type: 'set_role', member: 'noah', role: 'hauler', zone: centreOf(wood) },
      );
    },
    there: (s) => ({ logs: sum(s.piles.map((p) => p.logs)) }),
  },
  {
    name: 'four fellers and a hauler of their zone, 30 logs on the pile they fell onto at the start',
    members: ['shem', 'japheth', 'noah', 'noah_wife', 'ham'],
    warm: true,
    build: (seed) => {
      const c = centreOf(nearSite[seed - 1] as number);
      return acting(
        allExplored(fedGame(seed, 1e5)),
        { type: 'set_role', member: 'shem', role: 'feller', zone: c },
        { type: 'set_role', member: 'japheth', role: 'feller', zone: c },
        { type: 'set_role', member: 'noah', role: 'feller', zone: c },
        { type: 'set_role', member: 'noah_wife', role: 'feller', zone: c },
        { type: 'set_role', member: 'ham', role: 'hauler', zone: c },
      );
    },
    // The fellers' pile with 30 logs: a load (45) fills while they fell, and the hauler fetches it.
    atStart: (s) => {
      const at = s.members.find((m) => m.id === 'shem')?.where;
      return { piles: at?.kind === 'place' ? [{ hex: at.hex, logs: 30, rawTar: 0 }] : [] };
    },
    there: (s, seed) => ({ logs: sum(s.piles.map((p) => p.logs)) + sum(fittingLand(s, 'wood', centreOf(nearSite[seed - 1] as number)).map((h) => s.timber[h] ?? 0)) }),
  },
  {
    name: 'farmers of two zones that share fields, in growing',
    members: ['shem', 'ham', 'noah_wife'],
    warm: true,
    build: (seed) => {
      const field = map.householdFields[seed] as number;
      const c = centreOf(field);
      return acting(
        allExplored(fedGame(seed, 1e5)),
        { type: 'set_role', member: 'shem', role: 'farmer', zone: c },
        { type: 'set_role', member: 'ham', role: 'farmer', zone: { x: c.x + 1000, y: c.y } },
        { type: 'set_role', member: 'noah_wife', role: 'farmer' },
      );
    },
    there: (s) => ({ tended: sum(s.fields.filter((f) => map.householdFields.includes(f.hex)).map((f) => f.sown - f.tended)) }),
  },
];

describe('step 22c: what members are told together is never more than there is, nor than the engine makes (F2)', () => {
  it.each([1, 2, 3])('seed %i: every household, every resource and stage', { timeout: 120_000 }, (seed) => {
    for (const h of HOUSEHOLDS) {
      const { said, made, there } = measure(h, seed);
      expect(Object.keys(said).length, h.name).toBeGreaterThan(0);
      for (const [key, amount] of Object.entries(said)) {
        if (key === 'crop') continue;
        const got = made[key] ?? 0;
        expect(amount, `${h.name}: ${key} said ${amount}, made ${got}`).toBeLessThanOrEqual(got + Math.max(WALKING * amount, WALKING_ABS));
        const limit = there[key];
        if (limit !== undefined) expect(amount, `${h.name}: ${key} said ${amount}, there ${limit}`).toBeLessThanOrEqual(limit + 1e-9);
      }
      for (const key of Object.keys(there)) expect(said[key] ?? 0, `${h.name}: ${key} told`).toBeGreaterThan(0);
    }
  });
});
