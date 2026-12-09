import { MEMBERS, getMap, rt, rtEngine } from '../../src/sim/index.ts';
import type { MemberId, RtAction, RtField, RtMember, RtPoint, RtRoleId, RtState, SkillId, StageId } from '../../src/sim/index.ts';
import { RULES, seasonWork } from './rt-rules.ts';
import { internals } from './rt-policy.ts';

/*
 * The bench: what members can do at best in the engine in ticks with today's values, without a policy. Each case is a
 * crew with fixed roles and zones, scripted by hand on a new game, that nobody changes. The world is held still at
 * every season's start, as the engine's own tests build their states: every region safe (and violence 0, so none turns),
 * the tools sharp, unity at its best, the larder full (food is measured as it comes in, never eaten from the crop),
 * and practice held where a new game has it, so that every rate is at the practice multiplier 1 and compares with tier
 * 1's ten work a member-season. The routine is the careful player's: the worship rotation arranged at tick 0 (the
 * evening is held at once) and rest days on, so the family comes home in `fallow` of every third year.
 *
 * It reads and patches the whole state: it is the harness's measuring tool, never a player.
 */

const SEASON = rt.SEASON_TICKS;
const map = getMap();
/** The ticks of a walk across a 20 m hex of grass at the walking pace (RULES.WALK_MM_PER_TICK). */
const HEX_TICKS = Math.round(20_000 / RULES.WALK_MM_PER_TICK);

export interface CrewEntry {
  readonly member: MemberId;
  readonly role: RtRoleId;
  readonly zone?: RtPoint | null;
}

export interface BenchCase {
  readonly name: string;
  /** What the case measures, for the table: farming, timber, joining, tar. */
  readonly kind: 'farming' | 'timber' | 'joining' | 'tar';
  readonly seasons: number;
  readonly crew: readonly CrewEntry[];
  readonly learned?: readonly SkillId[];
  /** Keep only these of the household's fields, so that each zone takes in its field alone. */
  readonly onlyFields?: readonly number[];
  /** Stocks held at least at these amounts at every season's start (a supply that never runs dry). */
  readonly stockAtLeast?: Partial<Record<'logs' | 'beams' | 'rawTar' | 'pitch', number>>;
  /** A pile held at this amount at every season's start. */
  readonly pile?: { readonly hex: number; readonly logs: number; readonly rawTar: number };
  /** Hold the routine off (no evening, no rest, no coming home), to see what the routine costs. */
  readonly noRoutine?: boolean;
}

/** A year of farming on the case's fields. */
export interface FarmYear {
  readonly year: number;
  readonly sown: number;
  readonly tended: number;
  /** The crop the fields would give for what was sown and tended. */
  readonly crop: number;
  readonly reaped: number;
  /** Food carried home in the year (arrivals at home with a crop load). */
  readonly home: number;
  /** The crop nobody reaped, lost when the fields were cleared at the end of `fallow`. */
  readonly lost: number;
  /** Each farmer: where they stood when `sowing` began, and the ticks before they first added work in it (null: never). */
  readonly starts: readonly { readonly member: MemberId; readonly where: string; readonly firstWork: number | null }[];
}

export interface BenchResult {
  readonly name: string;
  readonly kind: BenchCase['kind'];
  readonly ticks: number;
  /** Each crew member's ticks by what they did (`idle:<why>` for idle and waiting). */
  readonly time: Readonly<Record<string, Readonly<Record<string, number>>>>;
  /** Over the whole run, in units of the material. */
  readonly made: { felled: number; hewn: number; joined: number; gathered: number; boiled: number; coated: number; reaped: number; foodHome: number };
  /** Loads brought in, by cargo: the number of trips and what they carried. */
  readonly trips: Readonly<Record<'logs' | 'raw_tar' | 'food', { readonly trips: number; readonly amount: number }>>;
  readonly years: readonly FarmYear[];
  /** Tier 1's food a year for the same farmers on the same fields (0 without farmers). */
  readonly tier1Food: number;
}

/** Tier 1's food a year for a case's farmers, field by field (the field of a zone is the hex of its point). */
function tier1FoodOf(c: BenchCase): number {
  const byField = new Map<number, number>();
  for (const e of c.crew) {
    if (e.role !== 'farmer' || !e.zone) continue;
    const hex = rt.hexAt(e.zone);
    if (hex === null || hex === undefined) continue;
    byField.set(hex, (byField.get(hex) ?? 0) + 1);
  }
  return [...byField].reduce((sum, [hex, n]) => sum + tier1Farming(n, fertility(hex)).reaped, 0);
}

/** The commanded design, the careful player's routine, and the crew's roles, from a new game held still. */
export function benchState(c: BenchCase, seed = 1): RtState {
  let s = rtEngine.newRtGame(seed);
  s = { ...s, explored: s.explored.map(() => 1), learned: [...new Set([...s.learned, ...(c.learned ?? [])])] };
  const only = c.onlyFields;
  if (only !== undefined) s = { ...s, fields: s.fields.filter((f) => !map.householdFields.includes(f.hex) || only.includes(f.hex)) };
  const practice = new Map(s.members.map((m) => [m.id, m.practice]));
  s = hold(s, c, practice);
  const routine: RtAction[] = c.noRoutine
    ? [{ type: 'set_rest', on: false }]
    : [
        {
          type: 'set_worship',
          rotation: [
            { format: 'account', topic: null },
            { format: 'retell', topic: null },
            { format: 'prayer', topic: null },
            { format: 'prepare', topic: 'ridicule' },
          ],
        },
      ];
  const actions: RtAction[] = [
    ...internals.planDesign(rtEngine.view(s)),
    ...routine,
    ...c.crew.map((e): RtAction => ({ type: 'set_role', member: e.member, role: e.role, ...(e.zone === undefined ? {} : { zone: e.zone }) })),
  ];
  for (const a of actions) {
    const r = rtEngine.act(s, a);
    if (!r.ok) throw new Error(`bench ${c.name}: ${a.type} refused: ${r.reason}`);
    s = r.state;
  }
  return s;
}

export function hold(s: RtState, c: BenchCase, practice: ReadonlyMap<MemberId, RtMember['practice']>): RtState {
  const stock = { ...s.stock, larder: Math.max(s.stock.larder, 500) };
  for (const [k, v] of Object.entries(c.stockAtLeast ?? {}) as [keyof typeof stock, number][]) stock[k] = Math.max(stock[k], v);
  let piles = s.piles;
  if (c.pile) {
    const p = c.pile;
    piles = [...s.piles.filter((x) => x.hex !== p.hex), { hex: p.hex, logs: p.logs, rawTar: p.rawTar }].sort((a, b) => a.hex - b.hex);
  }
  let routine = s.routine;
  if (c.noRoutine) routine = { ...routine, dueSeason: 1_000_000, worshipKept: true };
  return {
    ...s,
    stock,
    piles,
    routine,
    violence: 0,
    unity: 100,
    tools: Object.fromEntries(Object.keys(s.tools).map((k) => [k, 100])) as RtState['tools'],
    regions: s.regions.map((r) => ({ ...r, status: 'safe' as const, changeAt: -1, named: false })),
    members: s.members.map((m) => ({ ...m, practice: practice.get(m.id) ?? m.practice })),
  };
}

const fertility = (hex: number): number => map.hexes[hex]?.fertility ?? 0;
export const cropOf = (f: RtField, care: boolean): number => (f.sown <= 0 ? 0 : f.sown * (1 + f.tended / f.sown) * fertility(f.hex) * (care ? RULES.FIELD_CARE_FACTOR : 1));
const carried = (s: RtState, cargo: 'logs' | 'raw_tar'): number => s.members.reduce((n, m) => n + (m.load?.cargo === cargo ? m.load.amount : 0), 0);
const allRawTar = (s: RtState): number => s.stock.rawTar + s.piles.reduce((n, p) => n + p.rawTar, 0) + carried(s, 'raw_tar');
/**
 * The stages of each material in build order, by design: what the view lists as `stages` (stageStatus), read
 * once for a design instead of in a whole view twice a tick (the view also works out every member's outlook).
 */
const stagesOf = new Map<string, Record<'beams' | 'pitch', readonly StageId[]>>();
const builtOf = (s: RtState, material: 'beams' | 'pitch'): number => {
  const key = JSON.stringify(s.design);
  let of = stagesOf.get(key);
  if (!of) {
    const stages = rtEngine.view(s).stages;
    of = { beams: stages.filter((st) => st.material === 'beams').map((st) => st.stage), pitch: stages.filter((st) => st.material === 'pitch').map((st) => st.stage) };
    stagesOf.set(key, of);
  }
  // The view's built of a stage is the state's (stageStatus); summed in the same order, from 0.
  return of[material].reduce((n, stage) => n + s.built[stage], 0);
};

/** Where a member stands, in words for the table. */
export function whereOf(m: RtMember): string {
  const name = (hex: number) => (hex === map.home ? 'home' : hex === map.ark ? 'site' : map.householdFields.includes(hex) ? `field ${hex}` : `hex ${hex}`);
  if (m.where.kind === 'off_line') return `off the way ${name(m.where.lineFrom)} to ${name(m.where.lineTo)}`;
  return m.where.kind === 'place' ? name(m.where.hex) : `on the way ${name(m.where.from)} to ${name(m.where.to)}`;
}

/** Plays one case and measures it. */
export function runBench(c: BenchCase, seed = 1, observe?: (before: RtState, after: RtState) => void): BenchResult {
  let s = benchState(c, seed);
  const practice = new Map(rtEngine.newRtGame(seed).members.map((m) => [m.id, m.practice]));
  const crew = c.crew.map((e) => e.member);
  const time: Record<string, Record<string, number>> = Object.fromEntries(crew.map((m) => [m, {}]));
  const made = { felled: 0, hewn: 0, joined: 0, gathered: 0, boiled: 0, coated: 0, reaped: 0, foodHome: 0 };
  const trips = { logs: { trips: 0, amount: 0 }, raw_tar: { trips: 0, amount: 0 }, food: { trips: 0, amount: 0 } };
  const years: FarmYear[] = [];
  const farmers = c.crew.filter((e) => e.role === 'farmer').map((e) => e.member);
  let year = { sown: 0, tended: 0, crop: 0, reaped: 0, home: 0, lost: 0 };
  let starts: { member: MemberId; where: string; firstWork: number | null }[] = [];
  const end = c.seasons * SEASON;
  while (s.tick < end) {
    if (s.tick % SEASON === 0) {
      s = hold(s, c, practice);
      if (rt.seasonOfTick(s.tick) === 'sowing') starts = farmers.map((id) => ({ member: id, where: whereOf(member(s, id)), firstWork: null }));
    }
    const result = rtEngine.tick(s);
    if (!result.ok) throw new Error(`bench ${c.name}: ${result.failure.id} at tick ${s.tick}`);
    const before = s;
    const after = result.state;
    observe?.(before, after);
    const ends = rt.endsSeason(before.tick);
    const season = rt.seasonOfTick(before.tick);
    for (const m of after.members) {
      if (!crew.includes(m.id)) continue;
      const key = m.doing === 'idle' ? `idle:${m.why ?? 'none'}` : m.doing;
      const t = time[m.id] as Record<string, number>;
      t[key] = (t[key] ?? 0) + 1;
      if (season === 'sowing' && m.doing === 'sow') {
        const st = starts.find((x) => x.member === m.id);
        if (st && st.firstWork === null) st.firstWork = rt.ticksIntoSeason(before.tick);
      }
    }
    // Balances, as the recorder keeps them (tick-record.ts).
    const joined = builtOf(after, 'beams') - builtOf(before, 'beams');
    const coated = builtOf(after, 'pitch') - builtOf(before, 'pitch');
    const hewn = after.stock.beams - before.stock.beams + joined;
    const boiled = after.stock.pitch - before.stock.pitch + coated;
    made.joined += joined;
    made.coated += coated;
    made.hewn += hewn;
    made.boiled += boiled;
    made.felled += before.timber.reduce((n, t, h) => n + Math.max(0, t - (after.timber[h] ?? 0)), 0);
    made.gathered += allRawTar(after) - allRawTar(before) + boiled;
    after.members.forEach((m, k) => {
      const load = before.members[k]?.load;
      if (!load || m.load !== null) return;
      const at = m.where.kind === 'place' ? m.where.hex : m.where.kind === 'way' && m.where.mm === 0 ? m.where.from : null;
      if (at !== (load.cargo === 'food' ? map.home : map.ark)) return;
      trips[load.cargo].trips += 1;
      trips[load.cargo].amount += load.amount;
      if (load.cargo === 'food') {
        made.foodHome += load.amount;
        year.home += load.amount;
      }
    });
    const reaped = after.fields.reduce((n, f, k) => n + Math.max(0, f.reaped - (before.fields[k]?.reaped ?? 0)), 0);
    made.reaped += reaped;
    year.reaped += reaped;
    if (ends) {
      const care = before.learned.includes('field_care');
      const own = before.fields.filter((f) => map.householdFields.includes(f.hex));
      if (season === 'sowing') year.sown = own.reduce((n, f) => n + f.sown, 0);
      if (season === 'growing') year.tended = own.reduce((n, f) => n + f.tended, 0);
      if (season === 'fallow') {
        year.crop = own.reduce((n, f) => n + cropOf(f, care), 0);
        year.lost = own.reduce((n, f) => n + Math.max(0, cropOf(f, care) - f.reaped), 0);
        if (farmers.length > 0) years.push({ year: rt.yearOfTick(before.tick), ...year, starts });
        year = { sown: 0, tended: 0, crop: 0, reaped: 0, home: 0, lost: 0 };
      }
    }
    s = after;
  }
  return { name: c.name, kind: c.kind, ticks: s.tick, time, made, trips, years, tier1Food: tier1FoodOf(c) };
}

function member(s: RtState, id: MemberId): RtMember {
  const m = s.members.find((x) => x.id === id);
  if (!m) throw new Error(id);
  return m;
}

/* ------------------------------------------------------------------------------------------------------------------
 * The cases
 * ------------------------------------------------------------------------------------------------------------------ */

/** Ticks of the way between two hexes with everything explored and safe. */
export function waysAllOpen(seed = 1): (a: number, b: number) => number | null {
  const s = rtEngine.newRtGame(seed);
  const net = rt.buildNetwork(
    s.explored.map(() => 1),
    s.regions.map((r) => ({ ...r, status: 'safe' as const })),
  );
  return (a, b) => {
    const way = rt.wayBetween(net, a, b);
    return way ? rt.wayTicks(way) : null;
  };
}

/** The household's nearest and farthest field from home, and woods near, middle and far from the site, and the nearest tar pit. */
export function benchPlaces(seed = 1) {
  const ticks = waysAllOpen(seed);
  const byHome = [...map.householdFields].sort((a, b) => (ticks(map.home, a) ?? 1e9) - (ticks(map.home, b) ?? 1e9) || a - b);
  const woods = map.forests
    .map((h) => ({ hex: h, ticks: ticks(map.ark, h) }))
    .filter((w): w is { hex: number; ticks: number } => w.ticks !== null)
    .sort((a, b) => a.ticks - b.ticks || a.hex - b.hex);
  const pick = (aim: number) => woods.reduce((best, w) => (Math.abs(w.ticks - aim) < Math.abs(best.ticks - aim) ? w : best));
  const pits = map.tarpits
    .map((h) => ({ hex: h, ticks: ticks(map.ark, h) }))
    .filter((w): w is { hex: number; ticks: number } => w.ticks !== null)
    .sort((a, b) => a.ticks - b.ticks || a.hex - b.hex);
  // The most fertile fields no farther than 100 ticks from home (a farmer's walk of two hexes).
  const bestFields = map.householdFields
    .filter((h) => (ticks(map.home, h) ?? 1e9) <= 100)
    .sort((a, b) => fertility(b) - fertility(a) || a - b);
  return {
    ticks,
    bestFields,
    nearField: byHome[0] as number,
    farField: byHome[byHome.length - 1] as number,
    woods: { near: woods[0] as { hex: number; ticks: number }, middle: pick(300), far: pick(600) },
    pit: pits[0] as { hex: number; ticks: number },
  };
}

const CREW: readonly MemberId[] = ['shem', 'ham', 'japheth', 'noah'];

/** The cases of the bench. `seasons` per case; the farming cases run whole years. */
export function benchCases(seasons = { farming: 16, timber: 16 }, seed = 1): BenchCase[] {
  const p = benchPlaces(seed);
  const out: BenchCase[] = [];
  for (const [label, field] of [
    ['nearest', p.nearField],
    ['farthest', p.farField],
  ] as const) {
    for (let n = 1; n <= 4; n++) {
      out.push({
        name: `farming: ${n} on the ${label} field (${field})`,
        kind: 'farming',
        seasons: seasons.farming,
        onlyFields: [field],
        crew: CREW.slice(0, n).map((member) => ({ member, role: 'farmer', zone: rt.centreOf(field) })),
      });
    }
  }
  // The best fields within 100 ticks of home, and the household's food from three farmers on two of them, with logs at
  // the site so that a farmer hews when the fields need nothing (the loop's last line), as in a campaign.
  const best = p.bestFields;
  for (let n = 1; n <= 2; n++) {
    out.push({
      name: `farming: ${n} on the best near field (${best[0]})`,
      kind: 'farming',
      seasons: seasons.farming,
      onlyFields: [best[0] as number],
      crew: CREW.slice(0, n).map((member) => ({ member, role: 'farmer', zone: rt.centreOf(best[0] as number) })),
    });
  }
  out.push({
    name: `farming: 4 on two fields, 2 on ${best[0]} and 2 on ${best[1]}, logs at the site (${best[0]})`,
    kind: 'farming',
    seasons: seasons.farming,
    onlyFields: [best[0] as number, best[1] as number],
    stockAtLeast: { logs: 1000 },
    crew: [
      { member: 'shem', role: 'farmer', zone: rt.centreOf(best[0] as number) },
      { member: 'ham', role: 'farmer', zone: rt.centreOf(best[0] as number) },
      { member: 'japheth', role: 'farmer', zone: rt.centreOf(best[1] as number) },
      { member: 'noah', role: 'farmer', zone: rt.centreOf(best[1] as number) },
    ],
  });
  out.push({
    name: `farming: 3 on two fields, 2 on ${best[0]} and 1 on ${best[1]}, logs at the site (${best[0]})`,
    kind: 'farming',
    seasons: seasons.farming,
    onlyFields: [best[0] as number, best[1] as number],
    stockAtLeast: { logs: 1000 },
    crew: [
      { member: 'shem', role: 'farmer', zone: rt.centreOf(best[0] as number) },
      { member: 'ham', role: 'farmer', zone: rt.centreOf(best[0] as number) },
      { member: 'japheth', role: 'farmer', zone: rt.centreOf(best[1] as number) },
    ],
  });
  for (const [label, wood] of Object.entries(p.woods)) {
    out.push({
      name: `timber: feller, hauler, hewer, ${label} wood (${wood.hex})`,
      kind: 'timber',
      seasons: seasons.timber,
      crew: [
        { member: 'shem', role: 'feller', zone: rt.centreOf(wood.hex) },
        { member: 'ham', role: 'hauler' },
        { member: 'japheth', role: 'hewer' },
      ],
    });
    out.push({
      name: `timber: a hauler alone, a full pile at the ${label} wood (${wood.hex})`,
      kind: 'timber',
      seasons: seasons.timber,
      pile: { hex: wood.hex, logs: 1000, rawTar: 0 },
      crew: [{ member: 'ham', role: 'hauler' }],
    });
  }
  out.push({ name: 'timber: a hewer alone, logs at the site', kind: 'timber', seasons: seasons.timber, stockAtLeast: { logs: 1000 }, crew: [{ member: 'japheth', role: 'hewer' }] });
  out.push({
    name: 'joining: a joiner alone, beams at the site',
    kind: 'joining',
    seasons: seasons.timber,
    learned: ['carpentry'],
    stockAtLeast: { beams: 1000 },
    crew: [{ member: 'japheth', role: 'joiner' }],
  });
  out.push({
    name: `tar: gatherer, hauler, pitch worker, nearest pit (${p.pit.hex})`,
    kind: 'tar',
    seasons: seasons.timber,
    learned: ['tar_boiling'],
    crew: [
      { member: 'shem', role: 'tar_gatherer', zone: rt.centreOf(p.pit.hex) },
      { member: 'ham', role: 'hauler' },
      { member: 'japheth', role: 'pitch_worker' },
    ],
  });
  out.push({
    name: `tar: a hauler alone, a full pile at the pit (${p.pit.hex})`,
    kind: 'tar',
    seasons: seasons.timber,
    learned: ['tar_boiling'],
    pile: { hex: p.pit.hex, logs: 0, rawTar: 1000 },
    crew: [{ member: 'ham', role: 'hauler' }],
  });
  out.push({
    name: 'tar: a pitch worker alone, raw tar at the site',
    kind: 'tar',
    seasons: seasons.timber,
    learned: ['tar_boiling'],
    stockAtLeast: { rawTar: 1000 },
    crew: [{ member: 'japheth', role: 'pitch_worker' }],
  });
  return out;
}

/* ------------------------------------------------------------------------------------------------------------------
 * Tier 1's figures for the same member-seasons
 * ------------------------------------------------------------------------------------------------------------------ */

/** Tier 1 section 5: the team factor. */
const team = (n: number): number => Math.min(1.3, 1 + 0.1 * (n - 1));

/**
 * Tier 1's food a year from `n` farmers on one field of `fert` (no field care, practice 1, unity and tools at their
 * best): they sow in `sowing` and tend in `growing` (10 work each a member-season, with the team factor, up to
 * SOWN_MAX and up to what is sown), and reap in `harvest` (3 × work, up to the crop). Their `fallow` is free.
 */
export function tier1Farming(n: number, fert: number): { sown: number; tended: number; crop: number; reaped: number } {
  const w = RULES.BASE_WORK * RULES.FARM_FACTOR * n * team(n);
  const sown = Math.min(RULES.SOWN_MAX, w);
  const tended = Math.min(sown, w);
  const crop = sown <= 0 ? 0 : sown * (1 + tended / sown) * fert;
  return { sown, tended, crop, reaped: Math.min(crop, 3 * w) };
}

/** Tier 1 section 5: a haul's capacity a member-season over a path cost of `cost` hexes. */
export const tier1Haul = (cost: number): number => 30 / (1 + 0.25 * cost);

/** Tier 1 section 5: the travel factor for work `cost` hexes from home (not for hauling). */
export const tier1Travel = (cost: number): number => Math.max(0.5, 1 - 0.02 * cost);

/* ------------------------------------------------------------------------------------------------------------------
 * The table
 * ------------------------------------------------------------------------------------------------------------------ */

const r1 = (n: number): string => (Math.round(n * 10) / 10).toFixed(1);
const pct = (n: number, d: number): string => (d === 0 ? '-' : `${Math.round((n / d) * 100)}%`);

/** Ticks by what members did, as shares, the largest first. */
function timeLine(t: Readonly<Record<string, number>>): string {
  const total = Object.values(t).reduce((a, b) => a + b, 0);
  return Object.entries(t)
    .sort((a, b) => b[1] - a[1])
    .filter(([, n]) => n / total >= 0.01)
    .map(([k, n]) => `${k} ${pct(n, total)}`)
    .join(', ');
}

/** The bench's report as Markdown. */
export function benchMarkdown(results: readonly BenchResult[], seed = 1): string {
  const p = benchPlaces(seed);
  const hexCost = (ticks: number) => ticks / 50;
  const out: string[] = [
    '# Bench: the engine in ticks at best, with today values',
    '',
    `Seed ${seed}. Practice held at a new game's (multiplier 1), tools sharp, unity close, regions safe, larder full; the careful player's routine (the evening at tick 0, rest days on, the family home in \`fallow\` of year 3). Ways: home to the nearest field ${p.ticks(map.home, p.nearField)} ticks, to the farthest ${p.ticks(map.home, p.farField)}; the site to the woods ${p.woods.near.ticks}, ${p.woods.middle.ticks}, ${p.woods.far.ticks}, to the nearest tar pit ${p.pit.ticks}; home to the site ${p.ticks(map.home, map.ark)}. A season is ${SEASON} ticks; a member walks a 20 m hex of grass in ${HEX_TICKS}.`,
    '',
    "Tier 1's figures are for the same member-seasons: 10 work a member-season times the task's factor (src/sim/data/work.ts), with the team factor; tier 1's own loss to distance (its travel factor, and the haul's 30 ÷ (1 + 0.25 × cost)) is given apart, with the cost as ticks ÷ 50.",
    '',
    '## Farming, by year',
    '',
    '| case | year | sown | tended | crop | reaped | home | lost at clearing | food home per farmer | tier 1 per farmer | farmers at sowing start (ticks to first work) |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |',
  ];
  for (const r of results.filter((x) => x.kind === 'farming')) {
    const n = Object.keys(r.time).length;
    const t1 = { reaped: r.tier1Food };
    for (const y of r.years) {
      const starts = y.starts.map((s) => `${s.where} (${s.firstWork ?? 'never'})`).join('; ');
      out.push(`| ${r.name} | ${y.year} | ${r1(y.sown)} | ${r1(y.tended)} | ${r1(y.crop)} | ${r1(y.reaped)} | ${r1(y.home)} | ${r1(y.lost)} | ${r1(y.home / n)} | ${r1(t1.reaped / n)} | ${starts} |`);
    }
  }
  out.push(
    '',
    '### Food home per farmer-year',
    '',
    'Year 1 starts with the evening at tick 0 and the farmers at home; year 2 is a plain year; year 3 ends with the coming home in `fallow`; year 4 starts from it.',
    '',
    '| case | year 1 | year 2 | year 3 | year 4 | mean of years 2 to 4 | tier 1 |',
    '| --- | ---: | ---: | ---: | ---: | ---: | ---: |',
  );
  for (const r of results.filter((x) => x.kind === 'farming')) {
    const n = Object.keys(r.time).length;
    const per = r.years.map((y) => y.home / n);
    const later = per.slice(1);
    out.push(`| ${r.name} | ${per.map(r1).join(' | ')} | ${r1(later.reduce((a, b) => a + b, 0) / Math.max(1, later.length))} | ${r1(r.tier1Food / n)} |`);
  }
  out.push('', '### Farmers’ time over the whole run', '', '| case | member | ticks by what they did |', '| --- | --- | --- |');
  for (const r of results.filter((x) => x.kind === 'farming')) for (const [m, t] of Object.entries(r.time)) out.push(`| ${r.name} | ${m} | ${timeLine(t)} |`);
  out.push(
    '',
    '## Timber, joining, tar: per member-season',
    '',
    `Rates are per member-season of the member doing that work over the whole run (the run’s ticks ÷ ${SEASON}), including walks, waits and the routine.`,
    '',
    '| case | role | made per member-season | tier 1 at the place | tier 1 without distance | trips per season | per trip | ticks by what they did |',
    '| --- | --- | ---: | ---: | ---: | ---: | ---: | --- |',
  );
  for (const r of results.filter((x) => x.kind !== 'farming')) {
    const seasons = r.ticks / SEASON;
    const wood = /wood \((\d+)\)/.exec(r.name)?.[1];
    const woodTicks = wood === undefined ? 0 : (p.ticks(map.ark, Number(wood)) ?? 0);
    const pitTicks = p.pit.ticks;
    for (const [m, t] of Object.entries(r.time)) {
      const role = r.name.includes('hauler alone') || (r.name.includes('hauler') && m === 'ham') ? 'hauler' : roleIn(r, m as MemberId);
      let made = 0;
      let t1 = 0;
      let t1Far = 0;
      let trips = '-';
      let per = '-';
      if (role === 'feller') {
        made = r.made.felled;
        t1 = RULES.BASE_WORK * RULES.FELL_FACTOR;
        t1Far = t1 * tier1Travel(hexCost(woodTicks + (p.ticks(map.home, map.ark) ?? 0)));
      } else if (role === 'hauler') {
        const cargo = r.kind === 'tar' ? 'raw_tar' : 'logs';
        made = r.trips[cargo].amount;
        const cost = hexCost(r.kind === 'tar' ? pitTicks : woodTicks);
        t1 = 30;
        t1Far = tier1Haul(cost);
        trips = r1(r.trips[cargo].trips / seasons);
        per = r.trips[cargo].trips === 0 ? '-' : r1(r.trips[cargo].amount / r.trips[cargo].trips);
      } else if (role === 'hewer') {
        made = r.made.hewn;
        t1 = t1Far = RULES.BASE_WORK * RULES.HEW_FACTOR;
      } else if (role === 'joiner') {
        made = r.made.joined;
        t1 = t1Far = RULES.BASE_WORK * RULES.JOIN_FACTOR;
      } else if (role === 'tar_gatherer') {
        made = r.made.gathered;
        t1 = RULES.BASE_WORK * RULES.GATHER_FACTOR;
        t1Far = t1 * tier1Travel(hexCost(pitTicks));
      } else if (role === 'pitch_worker') {
        made = r.made.boiled;
        t1 = t1Far = RULES.BASE_WORK * RULES.BOIL_FACTOR;
      }
      out.push(`| ${r.name} | ${role} | ${r1(made / seasons)} | ${r1(t1Far)} | ${r1(t1)} | ${trips} | ${per} | ${timeLine(t)} |`);
    }
  }
  // How many haulers and hewers one feller needs at each distance: the feller's logs a season over their rates.
  const hew = rateOf(results, 'hewer alone', 'hewn');
  out.push(
    '',
    '## The mix that wastes least',
    '',
    `Haulers per feller: the feller's logs a member-season over a hauler's capacity there (the hauler alone at a full pile). Hewers per feller: over a hewer's rate alone (${r1(hew)}).`,
    '',
    '| wood | ticks from the site | feller: logs per member-season | hauler alone: logs per member-season | haulers per feller | hewers per feller |',
    '| --- | ---: | ---: | ---: | ---: | ---: |',
  );
  for (const [label, wood] of Object.entries(p.woods)) {
    const chain = results.find((r) => r.name.startsWith(`timber: feller, hauler, hewer, ${label} wood`));
    const alone = results.find((r) => r.name.startsWith(`timber: a hauler alone, a full pile at the ${label} wood`));
    if (!chain || !alone) continue;
    const fell = chain.made.felled / (chain.ticks / SEASON);
    const haul = alone.trips.logs.amount / (alone.ticks / SEASON);
    out.push(`| ${label} (${wood.hex}) | ${wood.ticks} | ${r1(fell)} | ${r1(haul)} | ${r2(fell / haul)} | ${r2(fell / hew)} |`);
  }
  return out.join('\n');
}

const r2 = (n: number): string => (Math.round(n * 100) / 100).toFixed(2);

function rateOf(results: readonly BenchResult[], name: string, what: keyof BenchResult['made']): number {
  const r = results.find((x) => x.name.includes(name));
  return r ? r.made[what] / (r.ticks / SEASON) : 0;
}

function roleIn(r: BenchResult, m: MemberId): string {
  if (r.kind === 'joining') return 'joiner';
  if (r.name.includes('hewer alone')) return 'hewer';
  if (r.name.includes('pitch worker alone')) return 'pitch_worker';
  const order: Record<string, readonly string[]> = { timber: ['feller', 'hauler', 'hewer'], tar: ['tar_gatherer', 'hauler', 'pitch_worker'] };
  const k = ['shem', 'ham', 'japheth'].indexOf(m);
  return order[r.kind]?.[k] ?? 'none';
}

export const BENCH_MEMBERS = MEMBERS;

/* ------------------------------------------------------------------------------------------------------------------
 * The best case with today's values
 * ------------------------------------------------------------------------------------------------------------------ */

/** The food the household must bring home in a harvest so that the larder lasts to the next one (eating 8 at each season's end, spoiling as the rules say). */
export function foodNeedPerYear(): number {
  // Backwards from the last meal before the next harvest: before each meal the larder must hold FOOD_PER_SEASON.
  let need = RULES.FOOD_PER_SEASON;
  for (let k = 0; k < 3; k++) need = RULES.FOOD_PER_SEASON + need / (1 - RULES.LARDER_SPOILAGE);
  return need;
}

/** Interpolates a rate measured at three distances (ticks from the site), flat beyond the ends. */
function at(points: readonly (readonly [number, number])[], d: number): number {
  const ps = [...points].sort((a, b) => a[0] - b[0]);
  const first = ps[0] as readonly [number, number];
  const last = ps[ps.length - 1] as readonly [number, number];
  if (d <= first[0]) return first[1];
  if (d >= last[0]) return last[1];
  for (let i = 1; i < ps.length; i++) {
    const [d0, r0] = ps[i - 1] as readonly [number, number];
    const [d1, r1v] = ps[i] as readonly [number, number];
    if (d <= d1) return r0 + ((r1v - r0) * (d - d0)) / (d1 - d0);
  }
  return last[1];
}

export interface BestCase {
  readonly need: number;
  readonly withMargin: number;
  readonly farmingRows: readonly { readonly name: string; readonly farmers: number; readonly food: number; readonly tier1: number; readonly hewnPerYear: number }[];
  /** Member-seasons for the beams (felling and hauling by the woods' distances, hewing, joining) and for the pitch. */
  readonly beamSeasons: number;
  readonly pitchSeasons: number;
  readonly woods: { readonly farthest: number; readonly meanTicks: number };
  readonly rows: readonly { readonly label: string; readonly farmers: number; readonly builders: number; readonly years: number; readonly yearsSkilled: number }[];
}

/** The ark's material (tier 1 with the commanded design) and the share of a member's time on errands (smith, warning, exploring), from the policy's runs. */
const BEAMS = 2076;
const PITCH = 480;
const ERRANDS = 0.5;

export function bestCase(results: readonly BenchResult[], seed = 1): BestCase {
  const p = benchPlaces(seed);
  const s0 = rtEngine.newRtGame(seed);
  const need = foodNeedPerYear();
  const withMargin = need * RULES.REFERENCE_FOOD_MARGIN;
  const per = (r: BenchResult) => {
    const later = r.years.slice(1);
    return later.reduce((n, y) => n + y.home, 0) / Math.max(1, later.length);
  };
  const farmingRows = results
    .filter((r) => r.kind === 'farming')
    .map((r) => ({ name: r.name, farmers: Object.keys(r.time).length, food: per(r), tier1: r.tier1Food, hewnPerYear: r.made.hewn / (r.ticks / SEASON / 4) }));
  const rate = (name: string, what: keyof BenchResult['made'] | 'logs' | 'raw_tar'): number => {
    const r = results.find((x) => x.name.includes(name));
    if (!r) return 0;
    const v = what === 'logs' || what === 'raw_tar' ? r.trips[what].amount : r.made[what];
    return v / (r.ticks / SEASON);
  };
  const woods = Object.entries(p.woods);
  const fellPts = woods.map(([label, w]) => [w.ticks, rate(`feller, hauler, hewer, ${label} wood`, 'felled')] as const);
  const haulPts = woods.map(([label, w]) => [w.ticks, rate(`hauler alone, a full pile at the ${label} wood`, 'logs')] as const);
  const hew = rate('hewer alone', 'hewn');
  const join = rate('joiner alone', 'joined');
  const gather = rate('tar: gatherer, hauler, pitch worker', 'gathered');
  const haulTar = rate('tar: a hauler alone', 'raw_tar');
  const boil = rate('pitch worker alone', 'boiled');
  // Coating is not on the bench (it needs every stage before it built): the joiner's share of a season's work at the
  // site, applied to a season's work at `coat` (each with the tick engine's own factor by task, RT_WORK_FACTOR).
  const coat = seasonWork('coat') * RULES.COAT_FACTOR * (join / (seasonWork('join') * RULES.JOIN_FACTOR));
  // The woods nearest the site first, each with its standing timber and one regrowth to half its full amount.
  const forests = map.forests
    .map((h) => ({ d: p.ticks(map.ark, h), logs: (s0.timber[h] ?? 0) + 0.5 * (map.hexes[h]?.fullTimber ?? 0) }))
    .filter((w): w is { d: number; logs: number } => w.d !== null)
    .sort((a, b) => a.d - b.d);
  let left = BEAMS;
  let felling = 0;
  let hauling = 0;
  let farthest = 0;
  let weighted = 0;
  for (const w of forests) {
    if (left <= 0) break;
    const take = Math.min(left, w.logs);
    felling += take / at(fellPts, w.d);
    hauling += take / at(haulPts, w.d);
    weighted += take * w.d;
    farthest = w.d;
    left -= take;
  }
  const beamSeasons = felling + hauling + BEAMS * (1 / hew + 1 / join);
  const pitchSeasons = PITCH * (1 / gather + 1 / haulTar + 1 / boil + 1 / coat);
  // With practice at its top (×1.45 on every task) and the skills that multiply a task (src/sim/work.ts skillFactor):
  // felling craft ×1.25 on felling, log sledges ×1.4 on a load, joinery ×1.2 and scaffolding ×1.15 on joining, hull
  // coating ×1.25 on coating. An upper bound: practice comes with the years.
  const P = 1.45;
  const skilled =
    felling / P / 1.25 + hauling / P / 1.4 + BEAMS * (1 / hew / P + 1 / join / P / (1.2 * 1.15)) + PITCH * (1 / gather / P + 1 / haulTar / P / 1.4 + 1 / boil / P + 1 / coat / P / 1.25);
  const rows: { label: string; farmers: number; builders: number; years: number; yearsSkilled: number }[] = [];
  for (const [label, farmers] of [
    ['today\u2019s loops: 4 farmers on two fields', 4],
    ['today\u2019s loops: 3 farmers on two fields', 3],
    ['farming as tier 1 (loops cured): 2 farmers on the two best fields', 2],
  ] as const) {
    const builders = 8 - farmers - ERRANDS;
    rows.push({ label, farmers, builders, years: (beamSeasons + pitchSeasons) / builders / 4, yearsSkilled: skilled / builders / 4 });
  }
  return { need, withMargin, farmingRows, beamSeasons, pitchSeasons, woods: { farthest, meanTicks: weighted / (BEAMS - Math.max(0, left)) }, rows };
}

export function bestCaseMarkdown(b: BestCase): string {
  const out = [
    '## The best case with today\u2019s values',
    '',
    `Food: the household must bring home ${r1(b.need)} in a harvest so that the larder lasts to the next (8 a season, 10 % of the larder spoiling a season); with the careful player\u2019s margin of ${RULES.REFERENCE_FOOD_MARGIN}: ${r1(b.withMargin)}.`,
    '',
    '| farming case | farmers | food home a year (mean of years 2 to 4) | tier 1 | beams the farmers hewed a year |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...b.farmingRows.map((r) => `| ${r.name} | ${r.farmers} | ${r1(r.food)} | ${r1(r.tier1)} | ${r1(r.hewnPerYear)} |`),
    '',
    `The ark: ${BEAMS} beams and ${PITCH} pitch (the commanded design). The logs come from the woods nearest the site first, each with its standing timber and one regrowth to half its full amount: the farthest wood used lies ${b.woods.farthest} ticks from the site, the logs\u2019 mean way ${r1(b.woods.meanTicks)} ticks. At the bench\u2019s rates (practice 1, with the routine\u2019s stays), felling and hauling interpolated by distance: ${r1(b.beamSeasons)} member-seasons for the beams and ${r1(b.pitchSeasons)} for the pitch. Builders: the members left after the farmers, less ${ERRANDS} for errands.`,
    '',
    '| crew | farmers | builders | years at practice 1 | years at practice ×1.45 with the skills |',
    '| --- | ---: | ---: | ---: | ---: |',
    ...b.rows.map((r) => `| ${r.label} | ${r.farmers} | ${r1(r.builders)} | ${r1(r.years)} | ${r1(r.yearsSkilled)} |`),
  ];
  return out.join('\n');
}
