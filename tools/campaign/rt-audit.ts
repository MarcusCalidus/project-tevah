import { getMap, rt } from '../../src/sim/index.ts';
import type { MemberId, RtAction, RtMember, RtState } from '../../src/sim/index.ts';
import { cropOf } from './rt-bench.ts';
import { playRun } from './run.ts';
import { tickRunDriver } from './tick-driver.ts';
import type { TickObserver } from './tick-driver.ts';
import type { PolicyDef } from './rt-policy.ts';
import type { RunRecord } from './types.ts';

/*
 * The audit: where a policy loses time against the bench (rt-bench.ts). It watches a run from outside (TickObserver)
 * and counts, per five-year band: role and zone changes, the ticks walked after a change before the first work, the
 * ticks walked home to stand idle there and out again, and for farming, per season, how many farmers worked each
 * field, what each field held at the season's end, what was reaped and what was lost when the fields were cleared.
 * It reads the whole state, as the recorder does; the policy never does.
 */

const SEASON = rt.SEASON_TICKS;
const YEAR = 4 * SEASON;
const BAND_TICKS = 5 * YEAR;
const map = getMap();
const WORK = new Set(['fell', 'hew', 'join', 'gather_tar', 'boil_tar', 'coat', 'sow', 'tend', 'reap', 'store']);
const WALK = new Set(['walk_home', 'walk_to_work', 'walk_to_pile', 'carry', 'walk_to_errand']);
type FarmSeason = 'sowing' | 'growing' | 'harvest';

export interface AuditBand {
  band: number;
  memberTicks: number;
  roleChanges: number;
  zoneChanges: number;
  /** A role given and the old one given back in the same tick, so that the member turns at the stretch's end. */
  turns: number;
  /** Ticks walked after a role or zone change, before the member's first work. */
  walkAfterChange: number;
  /** Ticks walked home without a load (no errand, no family time) to stand idle there, and walked out again after. */
  walkHomeToIdle: number;
  walkOutFromIdle: number;
  /** Farming: field-seasons worked, and farmers summed over them, by season. */
  fieldSeasons: Record<FarmSeason, number>;
  farmerFieldSeasons: Record<FarmSeason, number>;
  years: number;
  sown: number;
  tended: number;
  crop: number;
  reaped: number;
  lost: number;
  foodHome: number;
}

export interface FieldYear {
  readonly year: number;
  /** Per field: farmers who worked it in sowing, growing, harvest; sown and tended at the season's end; reaped; lost at clearing. */
  readonly fields: readonly {
    readonly hex: number;
    readonly farmers: Record<FarmSeason, number>;
    readonly sown: number;
    readonly tended: number;
    readonly reaped: number;
    readonly lost: number;
  }[];
  readonly foodHome: number;
}

export interface Audit {
  readonly seed: number;
  readonly record: RunRecord;
  readonly bands: readonly AuditBand[];
  readonly years: readonly FieldYear[];
}

function emptyBand(band: number): AuditBand {
  const z = { sowing: 0, growing: 0, harvest: 0 };
  return {
    band,
    memberTicks: 0,
    roleChanges: 0,
    zoneChanges: 0,
    turns: 0,
    walkAfterChange: 0,
    walkHomeToIdle: 0,
    walkOutFromIdle: 0,
    fieldSeasons: { ...z },
    farmerFieldSeasons: { ...z },
    years: 0,
    sown: 0,
    tended: 0,
    crop: 0,
    reaped: 0,
    lost: 0,
    foodHome: 0,
  };
}

const samePoint = (a: RtMember['zone'], b: RtMember['zone']): boolean => (a === null || b === null ? a === b : a.x === b.x && a.y === b.y);

/** An observer that keeps the audit of one run. */
export function auditObserver(): { observer: TickObserver; bands: AuditBand[]; years: FieldYear[] } {
  const bands: AuditBand[] = [];
  const years: FieldYear[] = [];
  const bandAt = (tick: number): AuditBand => {
    const k = Math.floor(tick / BAND_TICKS);
    while (bands.length <= k) bands.push(emptyBand(bands.length));
    return bands[k] as AuditBand;
  };
  const changed = new Set<MemberId>();
  const pendingHome = new Map<MemberId, number>();
  const outFromIdle = new Set<MemberId>();
  let workers = new Map<number, Set<MemberId>>();
  let year = new Map<number, { farmers: Record<FarmSeason, number>; sown: number; tended: number; reaped: number; lost: number }>();
  let foodHome = 0;
  const fieldOf = (hex: number) => {
    let f = year.get(hex);
    if (!f) {
      f = { farmers: { sowing: 0, growing: 0, harvest: 0 }, sown: 0, tended: 0, reaped: 0, lost: 0 };
      year.set(hex, f);
    }
    return f;
  };
  // Role and zone as they stood at the end of the last tick, and the members the player gave a role or zone since:
  // a change is counted once per tick, by what it came to, so that a role given and taken back in one go (the careful
  // player's turn back to the field) counts as a turn, not as two changes.
  let settled = new Map<MemberId, { role: RtState['members'][number]['role']; zone: RtState['members'][number]['zone'] }>();
  const touched = new Set<MemberId>();
  const observer: TickObserver = {
    acted(_before: RtState, _after: RtState, action: RtAction) {
      if (action.type === 'set_role' || action.type === 'set_zone') touched.add(action.member);
    },
    tick(before: RtState, after: RtState) {
      const b = bandAt(before.tick);
      b.memberTicks += after.members.length;
      for (const m of before.members) {
        const was = settled.get(m.id);
        if (!was || !touched.has(m.id)) continue;
        if (was.role !== m.role) b.roleChanges += 1;
        else if (!samePoint(was.zone, m.zone)) b.zoneChanges += 1;
        else {
          b.turns += 1;
          continue;
        }
        changed.add(m.id);
      }
      touched.clear();
      settled = new Map(after.members.map((m) => [m.id, { role: m.role, zone: m.zone }]));
      const family = after.routine.stay !== 'none' || after.talk !== null || after.comfort !== null;
      for (const m of after.members) {
        // After a change: walks until the first work.
        if (changed.has(m.id)) {
          if (WORK.has(m.doing)) changed.delete(m.id);
          else if (WALK.has(m.doing)) b.walkAfterChange += 1;
        }
        // Home to stand idle, and out again.
        const atHome = m.where.kind === 'place' && m.where.hex === map.home;
        if (m.order !== null || family) {
          pendingHome.delete(m.id);
          outFromIdle.delete(m.id);
        } else if (m.doing === 'walk_home' && m.load === null) {
          pendingHome.set(m.id, (pendingHome.get(m.id) ?? 0) + 1);
        } else if (m.doing === 'idle' && atHome) {
          b.walkHomeToIdle += pendingHome.get(m.id) ?? 0;
          pendingHome.delete(m.id);
          outFromIdle.add(m.id);
        } else if ((m.doing === 'walk_to_work' || m.doing === 'walk_to_pile') && outFromIdle.has(m.id)) {
          b.walkOutFromIdle += 1;
        } else {
          pendingHome.delete(m.id);
          outFromIdle.delete(m.id);
        }
        // Farming: who worked which field.
        if ((m.doing === 'sow' || m.doing === 'tend' || m.doing === 'reap') && m.where.kind === 'place') {
          const set = workers.get(m.where.hex) ?? new Set<MemberId>();
          set.add(m.id);
          workers.set(m.where.hex, set);
        }
        // Food home: a crop load that arrived.
        const was = before.members.find((x) => x.id === m.id);
        if (was?.load?.cargo === 'food' && m.load === null) {
          const at = m.where.kind === 'place' ? m.where.hex : m.where.kind === 'way' && m.where.mm === 0 ? m.where.from : null;
          if (at === map.home) {
            foodHome += was.load.amount;
            b.foodHome += was.load.amount;
          }
        }
      }
      for (const f of after.fields) {
        const was = before.fields.find((x) => x.hex === f.hex);
        const d = f.reaped - (was?.reaped ?? 0);
        if (d > 0) {
          fieldOf(f.hex).reaped += d;
          b.reaped += d;
        }
      }
      if (!rt.endsSeason(before.tick)) return;
      const season = rt.seasonOfTick(before.tick);
      const care = before.learned.includes('field_care');
      if (season !== 'fallow') {
        for (const [hex, set] of workers) {
          if (!map.householdFields.includes(hex)) continue;
          fieldOf(hex).farmers[season] = set.size;
          b.fieldSeasons[season] += 1;
          b.farmerFieldSeasons[season] += set.size;
        }
        for (const f of before.fields) {
          if (!map.householdFields.includes(f.hex) || f.sown <= 0) continue;
          if (season === 'sowing') fieldOf(f.hex).sown = f.sown;
          if (season === 'growing') fieldOf(f.hex).tended = f.tended;
        }
      } else {
        for (const f of before.fields) {
          if (!map.householdFields.includes(f.hex) || f.sown <= 0) continue;
          const lost = Math.max(0, cropOf(f, care) - f.reaped);
          fieldOf(f.hex).lost = lost;
          b.crop += cropOf(f, care);
          b.sown += f.sown;
          b.tended += f.tended;
          b.lost += lost;
        }
        b.years += 1;
        years.push({
          year: rt.yearOfTick(before.tick),
          fields: [...year.entries()].sort((x, y) => x[0] - y[0]).map(([hex, f]) => ({ hex, ...f })),
          foodHome,
        });
        year = new Map();
        foodHome = 0;
      }
      workers = new Map();
    },
  };
  return { observer, bands, years };
}

/** Plays a policy on a seed and audits it. */
export function auditRun(policy: PolicyDef, seed: number, turnLimit: number): Audit {
  let made: ReturnType<typeof auditObserver> | null = null;
  const driver = tickRunDriver(policy, () => {
    made = auditObserver();
    return made.observer;
  });
  const { record } = playRun(driver, seed, turnLimit);
  const m = made as ReturnType<typeof auditObserver> | null;
  return { seed, record, bands: m?.bands ?? [], years: m?.years ?? [] };
}

/** Bench rates a member-season (from the bench's own table) to compare a policy's roles with. */
export interface BenchRates {
  readonly feller: number;
  readonly hauler: number;
  readonly hewer: number;
  readonly joiner: number;
  readonly tar_gatherer: number;
  readonly pitch_worker: number;
  /** Food brought home per farmer-member-season (all four seasons counted). */
  readonly farmer: number;
}

const r1 = (n: number): string => (Math.round(n * 10) / 10).toFixed(1);
const r2 = (n: number): string => (Math.round(n * 100) / 100).toFixed(2);
const pct = (n: number, d: number): string => (d === 0 ? '-' : `${Math.round((n / d) * 100)}%`);

const ROLE_PRODUCT = {
  feller: 'logs_felled',
  hauler: 'logs_hauled',
  hewer: 'beams_hewn',
  joiner: 'beams_joined',
  tar_gatherer: 'raw_tar_gathered',
  pitch_worker: 'pitch_boiled',
  farmer: 'food_carried',
} as const;

/** The audit of several seeds as Markdown. */
export function auditMarkdown(audits: readonly Audit[], bench: BenchRates, title: string): string {
  const out: string[] = [`# ${title}`, ''];
  out.push(
    `Seeds ${audits.map((a) => a.seed).join(', ')}. ${audits.map((a) => `seed ${a.seed}: ${a.record.stopReason}${a.record.stuck ? ` (${a.record.stuck.kind}, season ${a.record.stuck.turn})` : ''}, frame ${a.record.rt?.stageYears.frame ?? '-'}`).join('; ')}.`,
    '',
    '## Roles against the bench, per five-year band',
    '',
    'Member-seasons with the role over the seeds, and what one member-season made, against the bench at practice 1 (the policy’s members gain practice, up to ×1.45, and skills; the bench holds practice at 1). Farmer: food carried home.',
    '',
  );
  const roles = Object.keys(ROLE_PRODUCT) as (keyof typeof ROLE_PRODUCT)[];
  out.push(`| band | ${roles.map((r) => `${r} m-s | ${r} rate (bench ${r1(bench[r])})`).join(' | ')} |`, `| ---: | ${roles.map(() => '---: | ---:').join(' | ')} |`);
  const count = Math.max(...audits.map((a) => a.record.bands.length));
  for (let i = 0; i < count; i++) {
    const cells: string[] = [];
    for (const role of roles) {
      let ticks = 0;
      let made = 0;
      for (const a of audits) {
        const b = a.record.bands[i]?.rt;
        if (!b) continue;
        ticks += b.roleTicks[role];
        made += b.produced[role][ROLE_PRODUCT[role]];
      }
      const ms = ticks / SEASON;
      cells.push(`${r1(ms)} | ${ms === 0 ? '-' : `${r1(made / ms)} (${pct(made / ms, bench[role])})`}`);
    }
    out.push(`| ${i} | ${cells.join(' | ')} |`);
  }
  out.push(
    '',
    '## Changes and walks, per five-year band',
    '',
    'Per member-year (eight members a year). A change is counted once per tick by what it came to; a turn back is a role given and the old one given back in the same tick, so that the member turns at the end of its stretch. Walk after change: ticks walked after a role or zone change before the first work. Home to idle and out: ticks walked home without a load to stand idle there, and walked out again after; both as a share of all member-ticks.',
    '',
    '| band | role changes / member-year | zone changes / member-year | turns back / member-year | walk after change | per change (ticks) | walked home to idle | walked out from idle |',
    '| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  );
  for (let i = 0; i < count; i++) {
    const bs = audits.map((a) => a.bands[i]).filter((b): b is AuditBand => b !== undefined);
    const sum = (f: (b: AuditBand) => number) => bs.reduce((n, b) => n + f(b), 0);
    const mt = sum((b) => b.memberTicks);
    const my = mt / YEAR;
    const changes = sum((b) => b.roleChanges + b.zoneChanges);
    out.push(
      `| ${i} | ${r2(sum((b) => b.roleChanges) / my)} | ${r2(sum((b) => b.zoneChanges) / my)} | ${r2(sum((b) => b.turns) / my)} | ${pct(sum((b) => b.walkAfterChange), mt)} | ${changes === 0 ? '-' : r1(sum((b) => b.walkAfterChange) / changes)} | ${pct(sum((b) => b.walkHomeToIdle), mt)} | ${pct(sum((b) => b.walkOutFromIdle), mt)} |`,
    );
  }
  out.push(
    '',
    '## Farming, per five-year band',
    '',
    'Per year over the seeds: farmers per worked field in each season, sown and tended (at the season’s end), the crop, reaped, lost at clearing, and food carried home.',
    '',
    '| band | years | farmers per field: sowing | growing | harvest | fields worked: sowing | sown / year | tended / year | crop / year | reaped / year | lost / year | home / year |',
    '| ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: | ---: |',
  );
  for (let i = 0; i < count; i++) {
    const bs = audits.map((a) => a.bands[i]).filter((b): b is AuditBand => b !== undefined);
    const sum = (f: (b: AuditBand) => number) => bs.reduce((n, b) => n + f(b), 0);
    const yrs = sum((b) => b.years);
    if (yrs === 0) continue;
    const per = (s: FarmSeason) => {
      const fs = sum((b) => b.fieldSeasons[s]);
      return fs === 0 ? '-' : r1(sum((b) => b.farmerFieldSeasons[s]) / fs);
    };
    out.push(
      `| ${i} | ${yrs} | ${per('sowing')} | ${per('growing')} | ${per('harvest')} | ${r1(sum((b) => b.fieldSeasons.sowing) / yrs)} | ${r1(sum((b) => b.sown) / yrs)} | ${r1(sum((b) => b.tended) / yrs)} | ${r1(sum((b) => b.crop) / yrs)} | ${r1(sum((b) => b.reaped) / yrs)} | ${r1(sum((b) => b.lost) / yrs)} | ${r1(sum((b) => b.foodHome) / yrs)} |`,
    );
  }
  const first = audits[0];
  if (first) {
    out.push(
      '',
      `## Fields year by year, seed ${first.seed}`,
      '',
      'Per field: farmers in sowing/growing/harvest; sown, tended; reaped; lost at clearing.',
      '',
      '| year | fields | home |',
      '| ---: | --- | ---: |',
    );
    for (const y of first.years) {
      const fields = y.fields
        .filter((f) => f.sown > 0 || f.reaped > 0)
        .map((f) => `${f.hex}: ${f.farmers.sowing}/${f.farmers.growing}/${f.farmers.harvest} s${r1(f.sown)} t${r1(f.tended)} r${r1(f.reaped)} l${r1(f.lost)}`)
        .join('; ');
      out.push(`| ${y.year} | ${fields} | ${r1(y.foodHome)} |`);
    }
  }
  return out.join('\n');
}
