import { changeDesign, endSeason } from './campaign.ts';
import type { Campaign, EndSeasonResult } from './campaign.ts';
import { DESIGN_PARAMETERS } from './data/design.ts';
import {
  FOOD_PER_SEASON,
  HARVEST_FACTOR,
  LARDER_SPOILAGE,
  LARDER_SPOILAGE_KEPT,
  SOWN_MAX,
  STORES_SPOILAGE,
  STORES_SPOILAGE_KEPT,
  STORES_TARGET,
} from './data/food.ts';
import { EXPLORE_RADIUS } from './data/map.ts';
import { FIELD_CARE_FACTOR, SKILL_DEFS } from './data/skills.ts';
import { STAGE_DEFS } from './data/stages.ts';
import {
  REFERENCE_EXPLORE_REACH,
  REFERENCE_EXPLORE_WEIGHTS,
  REFERENCE_FARMERS_PER_FIELD,
  REFERENCE_FOOD_MARGIN,
  REFERENCE_MAX_FIELDS,
  REFERENCE_MAX_HARVESTERS,
  REFERENCE_MAX_STORERS,
  REFERENCE_MIN_BATCH,
  REFERENCE_SKILL_PRIORITY,
  REFERENCE_STORES_MARGIN,
  REFERENCE_TAR_WORKERS,
  REFERENCE_TIMBER_KNOWN_MIN,
  REFERENCE_TIMBER_WORKERS_LATE,
  REFERENCE_WARN_TAKE_FROM,
  REFERENCE_WORSHIP_CYCLE,
} from './data/strategy.ts';
import { BASE_WORK, BOIL_FACTOR, COAT_FACTOR, HAUL_BASE, HAUL_DISTANCE, JOIN_FACTOR, STORE_FACTOR, TASK_GROUP } from './data/work.ts';
import { SEASONS_PER_YEAR } from './data/time.ts';
import { SMITH_PRICE } from './data/tools.ts';
import { commandedDesign, currentStage, sectionIsSet, setDesign, stageAmount, stageList } from './design.ts';
import type { SectionValues } from './design.ts';
import type { DesignOption } from './data/design.ts';
import { distance, neighbours } from './hex.ts';
import { MEMBERS, SEASONS, TOOL_CONDITIONS, TOOL_SETS } from './ids.ts';
import type { MemberId, SectionId, SkillId, TaskId, ToolSet } from './ids.ts';
import { getMap } from './mapgen.ts';
import { checkOrder, storeAllowed } from './orders.ts';
import type { DesignValues, GameState, Order, SeasonPlan } from './types.ts';
import {
  comfortPossible,
  canFocus,
  normalizePlan,
  planFactor,
  practiceMultiplier,
  skillFactor,
  teamFactor,
  toolFactor,
  toolWordOf,
  travelFactor,
  unityFactorOfWord,
  unityWordOf,
} from './work.ts';
import { deepFreeze, hasSkill, hexStatus, isProtected, owned, seasonOf } from './world.ts';

/** A design change: parameters of one section. */
export interface DesignChange {
  readonly section: SectionId;
  readonly values: SectionValues;
}

/**
 * Options of the reference strategy, so that a harness can play weaker or different players
 * without changing the state. The defaults (REFERENCE_DEFAULTS) are the careful player.
 */
export interface ReferenceOptions {
  /** Keep a worship evening every season (formats in turn). */
  readonly worship: boolean;
  /** Keep rest days every season. */
  readonly rest: boolean;
  /** Warning visits: never, about once a year, or whenever a settlement can be reached. */
  readonly warn: 'never' | 'yearly' | 'every_season';
  /**
   * Section 13 (decision 48): who warns. Noah (default), or the member with the least useful work
   * that season: one who would otherwise stay, else one taken from the largest team on timber or
   * tar work (REFERENCE_WARN_TAKE_FROM), the one with the least practice in it.
   */
  readonly warner: 'noah' | 'least_useful';
  /**
   * Section 13 (decisions 48 and 60): how many members warn in a season when a warning is due
   * (default 1). The first is chosen by `warner`; every further one as `least_useful` chooses, each
   * at the nearest settlement that can be reached (by default not in a threatened region).
   */
  readonly warners: number;
  /** Never give an order into a threatened region. */
  readonly avoidThreatened: boolean;
  /** Give orders into protected regions only. */
  readonly protectedOnly: boolean;
  /**
   * When food is stored for the ark: from the coating on (default), as soon as it is allowed
   * (`from_start`: once `food_drying` is learned and the compartments are built, section 9 and
   * decision 51), or only after the last build stage. Nothing is stored before. The coating follows
   * the compartments directly, so `from_start` and the default store from the same season on.
   */
  readonly storeFood: 'final_phase' | 'from_start' | 'after_build';
  /**
   * Most farmers per field: one fewer (1), the same (2), or one more (3); at harvest 3, 4 or 5.
   * Members are added only while the field can still take their work.
   */
  readonly farmers: -1 | 0 | 1;
  /** Choose a skill to learn each season. */
  readonly learnSkills: boolean;
  /** Set each design section as commanded, or to its cheapest options. */
  readonly design: 'commanded' | 'cheapest';
  /**
   * Section 22: send a member to a smith when a set of tools is `worn` or `blunt`, a smith can be
   * reached in a region that is neither `unsafe` nor `threatened`, and the larder can spare the
   * price (default); or never.
   */
  readonly smith: 'when_worn' | 'never';
}

/** The careful player. */
export const REFERENCE_DEFAULTS: ReferenceOptions = deepFreeze({
  worship: true,
  rest: true,
  warn: 'yearly',
  warner: 'noah',
  warners: 1,
  avoidThreatened: true,
  protectedOnly: false,
  storeFood: 'final_phase',
  farmers: 0,
  learnSkills: true,
  design: 'commanded',
  smith: 'when_worn',
});

/** What the reference strategy does in a season: design changes first, then the plan. */
export interface ReferenceTurn {
  readonly design: readonly DesignChange[];
  readonly plan: SeasonPlan;
}

function commandedValues(section: SectionId): SectionValues {
  return Object.fromEntries(DESIGN_PARAMETERS.filter((p) => p.section === section).map((p) => [p.id, p.commanded]));
}

/** The options of a section with the smallest amounts, each parameter judged with the others as commanded. */
function cheapestValues(section: SectionId): SectionValues {
  const commanded = commandedDesign();
  const total = (design: DesignValues) =>
    stageList(design).reduce((sum, stage) => sum + (stageAmount(design, stage) ?? 0), 0);
  const values: Record<string, DesignOption> = {};
  for (const param of DESIGN_PARAMETERS.filter((d) => d.section === section)) {
    let best = param.options[0] as DesignOption;
    let bestTotal = Infinity;
    for (const option of param.options) {
      const t = total({ ...commanded, [param.id]: option });
      if (t < bestTotal) {
        bestTotal = t;
        best = option;
      }
    }
    values[param.id] = best;
  }
  return values;
}

/** Design changes the reference strategy makes before planning: the current stage's section (and the hull). */
function designChanges(state: GameState, options: ReferenceOptions): DesignChange[] {
  const valuesFor = options.design === 'cheapest' ? cheapestValues : commandedValues;
  const changes: DesignChange[] = [];
  const stage = currentStage(state);
  if (!stage) return changes;
  for (const section of ['hull', STAGE_DEFS[stage].section] as const) {
    if (!sectionIsSet(state.design, section) && !changes.some((c) => c.section === section)) {
      changes.push({ section, values: valuesFor(section) });
    }
  }
  return changes;
}

class Planner {
  readonly map = getMap();
  readonly orders: Partial<Record<MemberId, Order>> = {};
  free: MemberId[] = [...MEMBERS];
  readonly settings: SeasonPlan;
  readonly state: GameState;
  readonly options: ReferenceOptions;
  /** Food from the larder set aside this season for the smith (storing leaves it in the larder). */
  reserved = 0;

  constructor(state: GameState, settings: SeasonPlan, options: ReferenceOptions) {
    this.state = state;
    this.settings = normalizePlan(state, settings);
    this.options = options;
  }

  /** Path cost if the order is possible and allowed by the options (by default: not into a threatened region), else null. */
  cost(member: MemberId, order: Order): number | null {
    if (order.task !== 'stay') {
      if (this.options.avoidThreatened && hexStatus(this.state, order.hex) !== 'safe') return null;
      if (this.options.protectedOnly && !isProtected(this.map.hexes[order.hex]?.region ?? 'home_valley')) return null;
    }
    const check = checkOrder(this.state, member, order);
    return check.ok ? check.cost : null;
  }

  assign(member: MemberId, order: Order): void {
    this.orders[member] = order;
    this.free = this.free.filter((m) => m !== member);
  }

  /** Takes an order back: the member is free again, in the order of MEMBERS. */
  unassign(member: MemberId): void {
    delete this.orders[member];
    this.free = MEMBERS.filter((m) => m === member || this.free.includes(m));
  }

  /** Work a member is expected to do alone on a task at path cost d (without team). */
  work(member: MemberId, task: TaskId, d: number): number {
    const group = TASK_GROUP[task];
    const points = group ? (this.state.members.find((m) => m.id === member)?.practice[group] ?? 0) : 0;
    const base =
      practiceMultiplier(points) * unityFactorOfWord(unityWordOf(this.state.unity)) * planFactor(this.state, this.settings, member) * skillFactor(this.state, task);
    if (task === 'haul') return (HAUL_BASE * base) / (1 + HAUL_DISTANCE * d);
    return BASE_WORK * base * travelFactor(d) * toolFactor(this.state, task);
  }

  /** Practice points of a member in a task's group. */
  practice(member: MemberId, task: TaskId): number {
    const group = TASK_GROUP[task];
    return group ? (this.state.members.find((m) => m.id === member)?.practice[group] ?? 0) : 0;
  }

  /**
   * Picks members from `pool` for one order until their output covers `target` (at most `max`).
   * `factor` turns work into output. Returns the members picked (none if the order is impossible).
   */
  team(pool: readonly MemberId[], order: Order, task: TaskId, factor: number, target: number, max: number): MemberId[] {
    const candidates = pool
      .filter((m) => this.free.includes(m) && this.cost(m, order) !== null)
      .sort(
        (a, b) =>
          Number(a === 'noah') - Number(b === 'noah') ||
          this.practice(b, task) - this.practice(a, task) ||
          MEMBERS.indexOf(a) - MEMBERS.indexOf(b),
      );
    // Members already given this very order (by an earlier call this season) count towards the target.
    const key = JSON.stringify(order);
    const already = MEMBERS.filter((m) => !this.free.includes(m) && JSON.stringify(this.orders[m]) === key);
    const picked: MemberId[] = [];
    const output = (m: MemberId) => factor * this.work(m, task, this.cost(m, order) ?? 0);
    const totalOf = (members: readonly MemberId[]) => members.reduce((sum, p) => sum + output(p), 0) * teamFactor(members.length);
    let total = already.length > 0 ? totalOf(already) : 0;
    for (const m of candidates) {
      if (picked.length >= max || total >= target) break;
      // Nobody is added for a remainder smaller than a batch worth a member's season.
      if (picked.length + already.length > 0 && target - total < REFERENCE_MIN_BATCH) break;
      picked.push(m);
      total = totalOf([...already, ...picked]);
    }
    // Nobody is sent whose work the target could not take: work is done in member order, so if the
    // others (with the team factor of the whole team) leave less than a batch of the target, the
    // weakest would produce little or nothing and stays free.
    while (picked.length > 0 && picked.length + already.length > 1) {
      const weakest = picked.reduce((a, b) => (output(b) < output(a) ? b : a));
      const others = [...already, ...picked.filter((m) => m !== weakest)];
      if (others.reduce((sum, p) => sum + output(p), 0) * teamFactor(others.length + 1) < target - REFERENCE_MIN_BATCH) break;
      picked.splice(picked.indexOf(weakest), 1);
    }
    for (const m of picked) this.assign(m, order);
    return picked;
  }

  /** Members still free, Noah last (he is kept for the warning and for exploring). */
  pool(): MemberId[] {
    return [...this.free.filter((m) => m !== 'noah'), ...this.free.filter((m) => m === 'noah')];
  }
}

function settingsFor(state: GameState, options: ReferenceOptions): SeasonPlan {
  const worship = options.worship ? (REFERENCE_WORSHIP_CYCLE[state.turn % REFERENCE_WORSHIP_CYCLE.length] ?? 'account') : 'none';
  // What the player sees: prepare for violence while any region is threatened or unsafe, else for ridicule.
  const danger = state.regions.some((r) => r.status !== 'safe');
  return {
    worship,
    prepareTopic: worship === 'prepare' ? (danger ? 'violence' : 'ridicule') : null,
    rest: options.rest,
    talk: state.disagreement !== null,
    comfort: comfortPossible(state),
    focusSkill: null,
    orders: {},
  };
}

/** Is the build in its last part (coating or later)? Then the ark stores are filled too. */
function finalPhase(state: GameState): boolean {
  const stage = currentStage(state);
  return stage === null || stageList(state.design).indexOf(stage) >= stageList(state.design).indexOf('coating');
}

/**
 * Whether the reference strategy stores food for the ark now (the option `storeFood`). Never before
 * it is allowed: section 9 (decision 51) lets food into the ark once the compartments are built.
 */
function storingPhase(state: GameState, options: ReferenceOptions): boolean {
  if (!storeAllowed(state)) return false;
  if (options.storeFood === 'from_start') return true;
  if (options.storeFood === 'after_build') return currentStage(state) === null;
  return finalPhase(state);
}

/** The ark stores the reference strategy aims for while it stores food. */
const STORES_AIM = STORES_TARGET + REFERENCE_STORES_MARGIN;

/**
 * Section 9: the food the larder must hold right after a harvest so that the household eats until
 * the next harvest brings food in: four season ends, the larder spoiling after each.
 */
function yearNeed(state: GameState): number {
  const keep = 1 - (hasSkill(state, 'store_keeping') ? LARDER_SPOILAGE_KEPT : LARDER_SPOILAGE);
  let sum = 0;
  for (let k = 0; k < SEASONS_PER_YEAR; k++) sum += keep ** k;
  return (FOOD_PER_SEASON * sum) / keep ** (SEASONS_PER_YEAR - 1);
}

/** Larder and ark stores after `seasons` season ends of eating and spoiling (sections 9 and 16), as the player can work it out. */
function foodAfter(state: GameState, seasons: number): number {
  const kept = hasSkill(state, 'store_keeping');
  let larder = state.stock.larder;
  let stores = state.stock.stores;
  for (let k = 0; k < seasons; k++) {
    const fromLarder = Math.min(FOOD_PER_SEASON, larder);
    larder -= fromLarder;
    stores = Math.max(0, stores - (FOOD_PER_SEASON - fromLarder));
    larder *= 1 - (kept ? LARDER_SPOILAGE_KEPT : LARDER_SPOILAGE);
    stores *= 1 - (kept ? STORES_SPOILAGE_KEPT : STORES_SPOILAGE);
  }
  return larder + stores;
}

/**
 * Food planning (section 9). At sowing the household aims for a harvest that feeds it until the
 * next one with a margin (REFERENCE_FOOD_MARGIN), less the food that will be left when the crop
 * comes in; while it stores food for the ark, the gap to full ark stores is added. Each field is
 * reckoned with the crop its own team is expected to give, so a smaller team plans more fields.
 * No field is given more work than it can take: sowers and tenders stop at the field's room, and
 * harvesters at its crop. The option `farmers` changes the most farmers per field.
 */
function planFood(p: Planner): void {
  const { state, map } = p;
  const season = seasonOf(state.turn);
  const care = hasSkill(state, 'field_care') ? FIELD_CARE_FACTOR : 1;
  const usable = state.fields.filter((f) => p.cost('shem', { task: 'farm', hex: f.hex }) !== null);
  const fertility = (hex: number) => map.hexes[hex]?.fertility ?? 0;
  const perField = Math.max(1, REFERENCE_FARMERS_PER_FIELD + p.options.farmers);
  const harvesters = Math.max(1, REFERENCE_MAX_HARVESTERS + p.options.farmers);

  if (season === 'sowing') {
    // Two season ends (sowing, growing) pass before the crop comes in.
    const left = foodAfter(state, 2);
    const aim = yearNeed(state) * REFERENCE_FOOD_MARGIN + (storingPhase(state, p.options) ? STORES_AIM : 0);
    const target = aim - left;
    const guarded = (hex: number) => (isProtected(map.hexes[hex]?.region ?? 'home_valley') ? 0 : 1);
    const ranked = [...usable].sort((a, b) => guarded(a.hex) - guarded(b.hex) || fertility(b.hex) - fertility(a.hex) || a.hex - b.hex);
    let expected = 0;
    let fields = 0;
    for (const f of ranked) {
      if (expected >= target || fields >= REFERENCE_MAX_FIELDS) break;
      const room = SOWN_MAX - f.sown;
      if (room <= 0.5) continue;
      const order: Order = { task: 'farm', hex: f.hex };
      const picked = p.team(p.pool(), order, 'farm', 1, room, perField);
      if (picked.length === 0) continue;
      const sown = Math.min(room, picked.reduce((sum, m) => sum + p.work(m, 'farm', p.cost(m, order) ?? 0), 0) * teamFactor(picked.length));
      // The same team tends in the growing season: tended reaches sown.
      expected += 2 * sown * fertility(f.hex) * care;
      fields++;
    }
  } else if (season === 'growing') {
    for (const f of usable) {
      if (f.sown - f.tended > 0.5) p.team(p.pool(), { task: 'farm', hex: f.hex }, 'farm', 1, f.sown - f.tended, perField);
    }
  } else if (season === 'harvest') {
    for (const f of usable) {
      if (f.sown <= 0) continue;
      const crop = f.sown * (1 + f.tended / f.sown) * fertility(f.hex) * care;
      p.team(p.pool(), { task: 'farm', hex: f.hex }, 'farm', HARVEST_FACTOR, crop, harvesters);
    }
  }
}

function expectedHarvest(p: Planner): number {
  let food = 0;
  for (const [member, order] of Object.entries(p.orders) as [MemberId, Order][]) {
    if (order.task === 'farm' && seasonOf(p.state.turn) === 'harvest') food += HARVEST_FACTOR * p.work(member, 'farm', p.cost(member, order) ?? 0);
  }
  return food;
}

/**
 * Storing food for the ark: only when it is allowed (the compartments are built) and in the phase
 * the option `storeFood` names (by default from the coating on), and only up to the ark stores it
 * aims for. The household eats from the ark stores
 * when the larder is empty, so the whole larder may go in.
 */
function planStore(p: Planner): void {
  if (!hasSkill(p.state, 'food_drying') || !storingPhase(p.state, p.options)) return;
  const storable = Math.min(p.state.stock.larder + expectedHarvest(p) - p.reserved, STORES_AIM - p.state.stock.stores);
  if (storable < REFERENCE_MIN_BATCH) return;
  const order: Order = { task: 'store', hex: p.map.home };
  const picked = p.team(p.pool(), order, 'store', STORE_FACTOR, storable, REFERENCE_MAX_STORERS);
  if (p.reserved <= 0) return;
  // A store order moves all that its members can, not a set amount (section 5). With a visit to the
  // smith planned, storers whose work would reach into the food kept back for the price and the meal
  // stay free, the last picked first.
  const moved = (members: readonly MemberId[]) =>
    members.reduce((sum, m) => sum + STORE_FACTOR * p.work(m, 'store', p.cost(m, order) ?? 0), 0) * teamFactor(members.length);
  while (picked.length > 0 && moved(picked) > storable + 1e-9) p.unassign(picked.pop() as MemberId);
}

/** Season ends, counting this one, before the next harvest brings food in (sowing 2, growing 1, harvest 4, fallow 3). */
function seasonsToHarvest(state: GameState): number {
  const season = SEASONS.indexOf(seasonOf(state.turn));
  return ((SEASONS.indexOf('harvest') - season + SEASONS.length - 1) % SEASONS.length) + 1;
}

/** Whether the household eats at every season end until the next harvest brings food in, with `larder` after this season's work and the ark stores (section 9). */
function lastsToHarvest(state: GameState, larder: number): boolean {
  const s = { ...state, stock: { ...state.stock, larder } };
  return foodAfter(s, seasonsToHarvest(state) - 1) >= FOOD_PER_SEASON - 1e-9;
}

/**
 * Section 22: a member goes to the nearest smith when a set is `worn` or `blunt`, the smith's
 * region is `safe` (neither `unsafe` nor `threatened`), and the larder can spare the price: after
 * paying, it still holds this season's meal and the household eats until the next harvest. Only
 * the sets that are worn or blunt are named; if the larder can spare one price only, the worse set
 * by its word (blunt before worn; on the same word, the felling tools). The member sent is the one
 * with the least practice in the timber work the tools serve.
 */
function planSmith(p: Planner): void {
  const { state, map } = p;
  if (p.options.smith === 'never') return;
  // Section 22: only the words the player sees, never the number behind them. Blunt before worn;
  // between two sets with the same word, the felling tools (the order of TOOL_SETS).
  const word = (set: ToolSet) => TOOL_CONDITIONS.indexOf(toolWordOf(state.tools[set]));
  const due = TOOL_SETS.filter((set) => toolWordOf(state.tools[set]) !== 'sharp').sort(
    (a, b) => word(b) - word(a) || TOOL_SETS.indexOf(a) - TOOL_SETS.indexOf(b),
  );
  if (due.length === 0) return;
  // Food in the larder when the smith is paid: after this season's harvest (the visit is resolved
  // last). The meal comes first, so the price must be left over after it.
  const larder = state.stock.larder + expectedHarvest(p);
  let sets: ToolSet[] = [];
  for (let n = due.length; n > 0; n--) {
    const after = larder - n * SMITH_PRICE;
    if (after >= FOOD_PER_SEASON && lastsToHarvest(state, after)) {
      sets = due.slice(0, n);
      break;
    }
  }
  if (sets.length === 0) return;
  const practice = (m: MemberId) => p.practice(m, 'fell') + p.practice(m, 'hew') + p.practice(m, 'join');
  const members = [...p.free].sort((a, b) => practice(a) - practice(b) || MEMBERS.indexOf(a) - MEMBERS.indexOf(b));
  let best: { member: MemberId; hex: number; cost: number } | null = null;
  for (const hex of map.smiths) {
    if (hexStatus(state, hex) !== 'safe') continue;
    const order: Order = { task: 'visit_smith', hex, sets };
    for (const member of members) {
      const cost = p.cost(member, order);
      if (cost !== null && (!best || cost < best.cost)) best = { member, hex, cost };
      if (cost !== null) break;
    }
  }
  if (!best) return;
  p.assign(best.member, { task: 'visit_smith', hex: best.hex, sets });
  // Storing leaves the price and this season's meal in the larder, so that the smith can be paid.
  p.reserved = sets.length * SMITH_PRICE + FOOD_PER_SEASON;
}

/**
 * Whether the reference strategy warns this season (the option `warn`): one visit in each calendar
 * year, as early in the year as a settlement can be reached, or every season. `lastWarnTurn`
 * stands for the player's own memory of the last visit; the view does not show it.
 */
function warnDue(p: Planner): boolean {
  if (p.options.warn === 'never') return false;
  const yearStart = p.state.turn - (p.state.turn % SEASONS_PER_YEAR);
  return p.options.warn !== 'yearly' || p.state.lastWarnTurn < yearStart;
}

/** The nearest settlement a member can be sent to warn, or null. */
function warnTarget(p: Planner, member: MemberId): number | null {
  let best: { hex: number; cost: number } | null = null;
  for (const hex of p.map.settlements) {
    const cost = p.cost(member, { task: 'warn', hex });
    if (cost !== null && (!best || cost < best.cost)) best = { hex, cost };
  }
  return best ? best.hex : null;
}

/** Section 13: Noah warns (the option `warner: 'noah'`). Planned first, so that he is kept for it. */
function planWarn(p: Planner): void {
  if (p.options.warner !== 'noah' || !p.free.includes('noah') || !warnDue(p)) return;
  const hex = warnTarget(p, 'noah');
  if (hex !== null) p.assign('noah', { task: 'warn', hex });
}

/**
 * Section 13 (decision 48), the option `warner: 'least_useful'`: planned last. A member who would
 * otherwise stay warns; if nobody is free, a member is taken from the largest team on timber or tar
 * work (REFERENCE_WARN_TAKE_FROM), the one with the least practice in that task. Farming, storing,
 * exploring and the smith are never given up for it. The option `warners` repeats the choice for
 * every further warner (also after Noah, with `warner: 'noah'`, if he warns).
 */
function planWarnLeastUseful(p: Planner): void {
  if (!warnDue(p)) return;
  const already = MEMBERS.filter((m) => p.orders[m]?.task === 'warn').length;
  if (p.options.warner === 'noah' && already === 0) return;
  for (let k = already; k < p.options.warners; k++) {
    if (!warnOneLeastUseful(p)) return;
  }
}

/** One more warner chosen as `least_useful` chooses. False if nobody can be sent. */
function warnOneLeastUseful(p: Planner): boolean {
  const key = (m: MemberId) => JSON.stringify(p.orders[m] ?? null);
  const teamSize = (m: MemberId) => MEMBERS.filter((o) => key(o) === key(m)).length;
  const taskOf = (m: MemberId): TaskId => p.orders[m]?.task ?? 'stay';
  const free = MEMBERS.filter((m) => p.free.includes(m));
  const taken = MEMBERS.filter((m) => !p.free.includes(m) && REFERENCE_WARN_TAKE_FROM.includes(taskOf(m))).sort(
    (a, b) =>
      teamSize(b) - teamSize(a) || p.practice(a, taskOf(a)) - p.practice(b, taskOf(b)) || MEMBERS.indexOf(a) - MEMBERS.indexOf(b),
  );
  for (const member of [...free, ...taken]) {
    const hex = warnTarget(p, member);
    if (hex === null) continue;
    p.assign(member, { task: 'warn', hex });
    return true;
  }
  return false;
}

/** Known timber that can be felled now (explored, reachable, safe). */
function knownTimber(p: Planner): number {
  return p.map.forests.reduce((sum, hex) => (p.cost('shem', { task: 'fell', hex }) !== null ? sum + (p.state.timber[hex] ?? 0) : sum), 0);
}

function planExplore(p: Planner): void {
  const { state, map } = p;
  if (!p.free.includes('noah')) return;
  const known = (list: readonly number[]) => list.filter((h) => state.explored[h] === 1).length;
  const weights = {
    settlement: known(map.settlements) < map.settlements.length ? REFERENCE_EXPLORE_WEIGHTS.settlement : 0,
    tarpit: known(map.tarpits) < map.tarpits.length ? REFERENCE_EXPLORE_WEIGHTS.tarpit : 0,
    forest: knownTimber(p) < REFERENCE_TIMBER_KNOWN_MIN ? REFERENCE_EXPLORE_WEIGHTS.forest : 0,
  };
  if (weights.settlement + weights.tarpit + weights.forest === 0) return;
  const targets: { hex: number; weight: number }[] = [];
  for (const h of map.hexes) {
    if (state.explored[h.index] === 1) continue;
    if (h.terrain === 'settlement' || h.terrain === 'tarpit' || h.terrain === 'forest') {
      if (weights[h.terrain] > 0) targets.push({ hex: h.index, weight: weights[h.terrain] });
    }
  }
  let best: { hex: number; score: number } | null = null;
  for (let hex = 0; hex < map.hexes.length; hex++) {
    if (state.explored[hex] === 1 || !neighbours(hex).some((n) => state.explored[n] === 1)) continue;
    const cost = p.cost('noah', { task: 'explore', hex });
    if (cost === null) continue;
    let score = 0;
    for (const t of targets) {
      const d = distance(hex, t.hex);
      score += t.weight * Math.max(0, 1 - Math.max(0, d - EXPLORE_RADIUS) / REFERENCE_EXPLORE_REACH);
    }
    score -= 0.05 * cost;
    if (score >= 1 && (!best || score > best.score)) best = { hex, score };
  }
  if (best) p.assign('noah', { task: 'explore', hex: best.hex });
}

/** Beams still to be built into every timber stage. */
function beamsNeeded(state: GameState): number {
  const commanded = commandedDesign();
  // The reference player knows the commission: it plans for the commanded design where a section is not set yet.
  const planned = Object.fromEntries(DESIGN_PARAMETERS.map((p) => [p.id, state.design[p.id] ?? p.commanded])) as DesignValues;
  let need = 0;
  for (const stage of stageList(planned)) {
    if (STAGE_DEFS[stage].material !== 'beams') continue;
    const amount = stageAmount(state.design, stage) ?? stageAmount(commanded, stage) ?? 0;
    need += Math.max(0, amount - state.built[stage]);
  }
  return need;
}

/** Beams still needed by every timber stage after the stocks and piles are used. */
function timberShort(state: GameState): number {
  const need = beamsNeeded(state);
  const piles = state.piles.reduce((sum, pile) => sum + (pile.logs >= REFERENCE_MIN_BATCH ? pile.logs : 0), 0);
  return need - state.stock.beams - state.stock.logs - piles;
}

/** Pitch still needed by the coating after the stocks and piles are used. */
function pitchShort(state: GameState): number {
  const amount = stageAmount(state.design, 'coating') ?? stageAmount(commandedDesign(), 'coating') ?? 0;
  const piles = state.piles.reduce((sum, pile) => sum + (pile.rawTar >= REFERENCE_MIN_BATCH ? pile.rawTar : 0), 0);
  return amount - state.built.coating - state.stock.pitch - state.stock.rawTar - piles;
}

/** Timber work, downstream first: join, hew, haul, fell. Uses members from `pool`. */
function planTimber(p: Planner, pool: MemberId[]): void {
  const { state, map } = p;
  const ark = map.ark;
  const stage = currentStage(state);
  const stillNeeded = (stage && STAGE_DEFS[stage].material === 'beams' ? (stageAmount(state.design, stage) ?? 0) - state.built[stage] : 0);
  if (state.stock.beams >= Math.min(REFERENCE_MIN_BATCH, stillNeeded) && state.stock.beams > 0 && stillNeeded > 0) {
    p.team(pool, { task: 'join', hex: ark }, 'join', JOIN_FACTOR, Math.min(state.stock.beams, stillNeeded), pool.length);
  }
  const short = timberShort(state);
  const beamsWanted = beamsNeeded(state) - state.stock.beams;
  if (beamsWanted > 0 && state.stock.logs > 0 && state.stock.logs >= Math.min(REFERENCE_MIN_BATCH, beamsWanted)) {
    p.team(pool, { task: 'hew', hex: ark }, 'hew', 1, Math.min(state.stock.logs, beamsWanted), pool.length);
  }
  const piles = state.piles.filter((pile) => pile.logs >= REFERENCE_MIN_BATCH).sort((a, b) => b.logs - a.logs || a.hex - b.hex);
  for (const pile of piles) {
    p.team(pool, { task: 'haul', hex: pile.hex, cargo: 'logs' }, 'haul', 1, pile.logs, pool.length);
  }
  // Felling already planned this season (by an earlier call) counts towards what is short.
  const planned = (Object.entries(p.orders) as [MemberId, Order][]).reduce(
    (sum, [m, o]) => (o.task === 'fell' ? sum + Math.min(p.work(m, 'fell', p.cost(m, o) ?? 0), state.timber[o.hex] ?? 0) : sum),
    0,
  );
  let toFell = short - planned;
  if (toFell <= 0) return;
  // Section 10 (decision 54): a felled hex grows back slowly and only to half, so the near forest
  // is soon spent. A hex is worth a trip only while it holds at least one member's season of
  // felling there (or all that is still short); otherwise the felling moves outward, nearest first.
  const worker = pool.find((m) => p.free.includes(m));
  if (!worker) return;
  const forests = map.forests
    .map((hex) => ({ hex, cost: p.cost(worker, { task: 'fell', hex }), logs: state.timber[hex] ?? 0 }))
    .filter((f): f is { hex: number; cost: number; logs: number } => {
      if (f.cost === null || f.logs < REFERENCE_MIN_BATCH * 2) return false;
      return f.logs >= Math.min(p.work(worker, 'fell', f.cost), toFell);
    })
    .sort((a, b) => a.cost - b.cost || b.logs - a.logs || a.hex - b.hex);
  for (const f of forests) {
    if (toFell <= 0 || !pool.some((m) => p.free.includes(m))) break;
    const picked = p.team(pool, { task: 'fell', hex: f.hex }, 'fell', 1, Math.min(f.logs, toFell), pool.length);
    if (picked.length > 0) toFell -= f.logs;
  }
}

/** Tar work, downstream first: coat, boil, haul raw tar, gather. Uses members from `pool`. */
function planTar(p: Planner, pool: MemberId[]): void {
  const { state, map } = p;
  const ark = map.ark;
  const remaining = (stageAmount(state.design, 'coating') ?? 0) - state.built.coating;
  if (currentStage(state) === 'coating' && state.stock.pitch >= Math.min(REFERENCE_MIN_BATCH, remaining) && state.stock.pitch > 0) {
    p.team(pool, { task: 'coat', hex: ark }, 'coat', COAT_FACTOR, Math.min(state.stock.pitch, remaining), pool.length);
  }
  if (state.stock.rawTar >= Math.min(REFERENCE_MIN_BATCH, remaining - state.stock.pitch) && state.stock.rawTar > 0) {
    p.team(pool, { task: 'boil_tar', hex: ark }, 'boil_tar', BOIL_FACTOR, state.stock.rawTar, pool.length);
  }
  const piles = state.piles.filter((pile) => pile.rawTar >= REFERENCE_MIN_BATCH).sort((a, b) => b.rawTar - a.rawTar || a.hex - b.hex);
  for (const pile of piles) {
    p.team(pool, { task: 'haul', hex: pile.hex, cargo: 'raw_tar' }, 'haul', 1, pile.rawTar, pool.length);
  }
  if (pitchShort(state) <= 0) return;
  const pits = map.tarpits
    .map((hex) => ({ hex, cost: p.cost('shem', { task: 'gather_tar', hex }) }))
    .filter((t): t is { hex: number; cost: number } => t.cost !== null)
    .sort((a, b) => a.cost - b.cost || a.hex - b.hex);
  const pit = pits[0];
  if (pit) p.team(pool, { task: 'gather_tar', hex: pit.hex }, 'gather_tar', 1, Infinity, pool.length);
}

function chooseFocus(p: Planner): SkillId | null {
  if (!p.options.learnSkills) return null;
  const tasks = Object.values(p.orders).map((o) => o.task);
  for (const skill of REFERENCE_SKILL_PRIORITY) {
    if (!canFocus(p.state, skill)) continue;
    if (tasks.some((t) => SKILL_DEFS[skill].practiceTasks.includes(t))) return skill;
  }
  return null;
}

/**
 * The reference strategy: the season of a careful player for a state. Keeps worship with varied
 * formats and rest, never sends anyone into a threatened region, sets every design section as
 * commanded, keeps the household fed, learns skills in a sensible order, fills the ark stores
 * from the coating on, has worn tools repaired at a smith's and sends Noah (or, with the option
 * `warner`, the member with the least useful work) to warn about once a year. Design changes apply before the plan. Pure.
 */
export function referenceTurn(input: GameState, options: Partial<ReferenceOptions> = {}): ReferenceTurn {
  const state = owned(input);
  const opts: ReferenceOptions = { ...REFERENCE_DEFAULTS, ...options };
  const design = designChanges(state, opts);
  let s = state;
  for (const change of design) {
    const result = setDesign(s, change.section, change.values);
    if (result.ok) s = result.state;
  }
  const p = new Planner(s, settingsFor(s, opts), opts);
  planWarn(p);
  planExplore(p);
  planFood(p);
  planSmith(p);
  planStore(p);

  const stage = currentStage(s);
  const tarNeeded = pitchShort(s) > 0 || s.stock.rawTar >= REFERENCE_MIN_BATCH || s.piles.some((x) => x.rawTar >= REFERENCE_MIN_BATCH);
  if (stage === 'coating') {
    const timberPool = timberShort(s) > 0 || s.stock.logs > 0 ? p.pool().slice(0, REFERENCE_TIMBER_WORKERS_LATE) : [];
    planTar(p, p.pool().filter((m) => !timberPool.includes(m)));
    planTimber(p, p.pool());
  } else if (stage !== null) {
    const tarPool = s.passed.includes('hull') && tarNeeded ? p.pool().slice(-REFERENCE_TAR_WORKERS) : [];
    planTar(p, tarPool);
    planTimber(p, p.pool().filter((m) => !tarPool.includes(m)));
    planTar(p, p.pool());
    planTimber(p, p.pool());
  }
  planWarnLeastUseful(p);
  const plan: SeasonPlan = { ...p.settings, focusSkill: chooseFocus(p), orders: { ...p.orders } };
  return deepFreeze({ design, plan });
}

/** Plays one season of the reference strategy on a campaign: its design changes, then `endSeason`. */
export function referenceSeason(campaign: Campaign, options: Partial<ReferenceOptions> = {}): EndSeasonResult {
  const turn = referenceTurn(campaign.current, options);
  let c = campaign;
  for (const change of turn.design) {
    const result = changeDesign(c, change.section, change.values);
    if (result.ok) c = result.campaign;
  }
  return endSeason(c, turn.plan);
}
