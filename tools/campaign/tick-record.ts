import type { MaterialId, RtDoingId, RtEvent, RtMember, RtState, StageId, TaskId } from '../../src/sim/index.ts';
import { emptyProduced, emptyRoles, emptyTasks, emptyTime } from './stats.ts';
import { STOCK_KEYS } from './types.ts';
import type { ProductKey, RoleKey, Stocks, TickUnit, TimeKey } from './types.ts';

/*
 * What the harness records of the engine in ticks, tick by tick, from the state before and after each tick. This is
 * the harness's bookkeeping, not the player's: it reads the state (the policy never does). It calls no function of
 * the engine; the driver hands it the states and the events.
 *
 * Production is read from what the state keeps, by the materials' balances, which hold exactly on every tick: logs are
 * made only by felling and used only by hewing; beams made by hewing and used by joining; raw tar made by gathering
 * and used by boiling; pitch made by boiling and used by coating; a load reaches the site or home whole. So per tick:
 * joined and coated are what the stages gained; hewn = Δ beams + joined; felled = Δ (logs at the site, on piles and
 * carried) + hewn; boiled and gathered likewise. What a tick made of a kind is shared equally among the members who
 * did that work in it: exact whenever they share a role (felling, joining, gathering, boiling, coating, reaping have
 * one role each), an equal split where hewing is shared by hewers, joiners and farmers. Food stored is read from the
 * stores on every tick but a season's last, where eating and spoilage move the stores in the same tick: at most one
 * tick in a season of storing goes unrecorded.
 */

const WORK: ReadonlySet<RtDoingId> = new Set(['fell', 'hew', 'join', 'gather_tar', 'boil_tar', 'coat', 'sow', 'tend', 'reap', 'store']);
const WALK: ReadonlySet<RtDoingId> = new Set(['walk_home', 'walk_to_work', 'walk_to_pile', 'carry', 'walk_to_errand']);

/** The task of each role's first work (for the shared record's member-seasons by task). */
const ROLE_TASK: Readonly<Record<RoleKey, TaskId>> = {
  feller: 'fell',
  hauler: 'haul',
  hewer: 'hew',
  joiner: 'join',
  tar_gatherer: 'gather_tar',
  pitch_worker: 'boil_tar',
  farmer: 'farm',
  storekeeper: 'store',
  none: 'stay',
};

/** Where a member's tick went (see TIME_KEYS). */
export function timeKeyOf(m: RtMember): TimeKey {
  if (m.order !== null && m.order.stage !== 'waiting') return 'errand';
  const d = m.doing;
  if (d === 'worship' || d === 'rest') return 'at_home';
  if (d === 'talk' || d === 'comfort') return d;
  if (d === 'warn') return 'errand';
  if (WALK.has(d)) return m.load !== null ? 'walk_loaded' : d === 'walk_home' ? 'walk_home' : 'walk_out';
  if (WORK.has(d)) return d as TimeKey;
  return m.why === null ? 'idle_none' : (`idle_${m.why}` as TimeKey);
}

/**
 * The tier 1 task nearest to what a member did in a tick, for the shared record's member-seasons by task: the work's
 * task (sowing, tending and reaping are `farm`); a walk for a load is `haul` (`farm` for the crop); an errand is its
 * order's kind; a walk to work counts for the role's task; a walk with food for the ark's stores is `store`; everything at
 * home, idle or on the way home is `stay`.
 */
export function taskOf(m: RtMember): TaskId {
  if (m.order !== null && m.order.stage !== 'waiting') return m.order.order.kind;
  const d = m.doing;
  switch (d) {
    case 'fell':
    case 'hew':
    case 'join':
    case 'gather_tar':
    case 'boil_tar':
    case 'coat':
    case 'store':
      return d;
    case 'sow':
    case 'tend':
    case 'reap':
      return 'farm';
    case 'walk_to_pile':
    case 'carry':
      // Decision 203: food taken from the larder for the ark's stores (a load of food that names no field) is storing.
      if (m.role === 'storekeeper' || (m.load?.cargo === 'food' && m.job.field < 0)) return 'store';
      return m.load?.cargo === 'food' || m.role === 'farmer' ? 'farm' : 'haul';
    case 'walk_to_work':
      return ROLE_TASK[m.role ?? 'none'];
    default:
      return 'stay';
  }
}

export function stocksOf(state: RtState): Stocks {
  return {
    logsPiles: state.piles.reduce((sum, p) => sum + p.logs, 0),
    logsSite: state.stock.logs,
    beams: state.stock.beams,
    rawTarPiles: state.piles.reduce((sum, p) => sum + p.rawTar, 0),
    rawTarSite: state.stock.rawTar,
    pitch: state.stock.pitch,
    larder: state.stock.larder,
    stores: state.stock.stores,
  };
}

const carried = (s: RtState, cargo: 'logs' | 'raw_tar'): number => s.members.reduce((sum, m) => sum + (m.load?.cargo === cargo ? m.load.amount : 0), 0);
const allLogs = (s: RtState): number => s.stock.logs + s.piles.reduce((sum, p) => sum + p.logs, 0) + carried(s, 'logs');
const allRawTar = (s: RtState): number => s.stock.rawTar + s.piles.reduce((sum, p) => sum + p.rawTar, 0) + carried(s, 'raw_tar');
const reapedOf = (s: RtState): readonly number[] => s.fields.map((f) => f.reaped);

/** Below this an amount is rounding, not work (the engine's PRODUCED_MIN). */
const NOTHING = 1e-9;

/** One season's record of the engine in ticks, filled tick by tick. */
export class UnitRecorder {
  private ticks = 0;
  private readonly time = emptyTime();
  private readonly roleTicks = emptyRoles();
  private readonly produced = emptyProduced();
  private readonly tasks = emptyTasks();
  private readonly low = Object.fromEntries(STOCK_KEYS.map((k) => [k, Infinity])) as Stocks;
  private alerts = 0;
  private alertsListing = 0;
  private recalled = 0;
  private readonly materialOf: (stage: StageId) => MaterialId;
  private readonly places: { readonly home: number; readonly site: number };

  /** `materialOf` names what a stage is built of; `places` are the hexes of home and of the building ground. */
  constructor(materialOf: (stage: StageId) => MaterialId, places: { readonly home: number; readonly site: number }) {
    this.materialOf = materialOf;
    this.places = places;
  }

  /** Records one tick: `before` is the state it started from, `after` the state it gave, `ends` whether it ended a season. */
  record(before: RtState, after: RtState, events: readonly RtEvent[], ends: boolean): void {
    this.ticks += 1;
    for (const m of after.members) {
      if (m.recall !== null) this.recalled += 1;
      this.time[timeKeyOf(m)] += 1;
      this.roleTicks[m.role ?? 'none'] += 1;
      this.tasks[taskOf(m)] += 1;
    }
    const stocks = stocksOf(after);
    for (const k of STOCK_KEYS) this.low[k] = Math.min(this.low[k], stocks[k]);
    for (const e of events) {
      if (e.id !== 'region_threatened') continue;
      this.alerts += 1;
      if (e.params.concerns === true) this.alertsListing += 1;
    }
    this.production(before, after, ends);
  }

  private production(before: RtState, after: RtState, ends: boolean): void {
    let joined = 0;
    let coated = 0;
    for (const [stage, built] of Object.entries(after.built) as [StageId, number][]) {
      const gain = built - (before.built[stage] ?? 0);
      if (this.materialOf(stage) === 'pitch') coated += gain;
      else joined += gain;
    }
    const hewn = after.stock.beams - before.stock.beams + joined;
    const boiled = after.stock.pitch - before.stock.pitch + coated;
    const felled = allLogs(after) - allLogs(before) + hewn;
    const gathered = allRawTar(after) - allRawTar(before) + boiled;
    const was = reapedOf(before);
    const reaped = reapedOf(after).reduce((sum, r, k) => sum + Math.max(0, r - (was[k] ?? 0)), 0);
    const stored = ends ? 0 : after.stock.stores - before.stock.stores;
    this.share(after, 'fell', 'logs_felled', felled);
    this.share(after, 'hew', 'beams_hewn', hewn);
    this.share(after, 'join', 'beams_joined', joined);
    this.share(after, 'gather_tar', 'raw_tar_gathered', gathered);
    this.share(after, 'boil_tar', 'pitch_boiled', boiled);
    this.share(after, 'coat', 'pitch_coated', coated);
    this.share(after, 'reap', 'food_reaped', reaped);
    this.share(after, 'store', 'food_stored', stored);
    // A load that reached the site or home whole, by the member who carried it.
    after.members.forEach((m, k) => {
      const load = before.members[k]?.load;
      if (!load || m.load !== null) return;
      // The member stands at the place, or has already set off from it in the same tick (a way from it, not begun).
      const at = m.where.kind === 'place' ? m.where.hex : m.where.kind === 'way' && m.where.mm === 0 ? m.where.from : null;
      // A load laid down on a pile elsewhere (a new task, an errand) is not brought in.
      if (at !== (load.cargo === 'food' ? this.places.home : this.places.site)) return;
      const product: ProductKey = load.cargo === 'food' ? 'food_carried' : load.cargo === 'logs' ? 'logs_hauled' : 'raw_tar_hauled';
      this.produced[m.role ?? 'none'][product] += load.amount;
    });
  }

  /** What a tick made of one kind, shared equally among the members who did that work in it (by their role); `none` if nobody did. */
  private share(after: RtState, doing: RtDoingId, product: ProductKey, amount: number): void {
    if (amount <= NOTHING) return;
    const doers = after.members.filter((m) => m.doing === doing);
    if (doers.length === 0) {
      this.produced.none[product] += amount;
      return;
    }
    for (const m of doers) this.produced[m.role ?? 'none'][product] += amount / doers.length;
  }

  /** The season's own part, and its member-seasons by task (member-ticks ÷ the ticks of a season). */
  finish(seasonTicks: number): { readonly unit: TickUnit; readonly tasks: Record<TaskId, number> } {
    const low = { ...this.low };
    for (const k of STOCK_KEYS) if (low[k] === Infinity) low[k] = 0;
    const tasks = emptyTasks();
    for (const t of Object.keys(tasks) as TaskId[]) tasks[t] = this.tasks[t] / seasonTicks;
    return { unit: { ticks: this.ticks, time: { ...this.time }, roleTicks: { ...this.roleTicks }, produced: structuredClone(this.produced), low, alerts: this.alerts, alertsListing: this.alertsListing, recalled: this.recalled }, tasks };
  }
}
