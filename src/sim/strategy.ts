import { changeDesign, endSeason } from './campaign.ts';
import type { Campaign, EndSeasonResult } from './campaign.ts';
import { DESIGN_PARAMETERS } from './data/design.ts';
import { HARVEST_FACTOR, SOWN_MAX, STORES_TARGET } from './data/food.ts';
import { EXPLORE_RADIUS } from './data/map.ts';
import { FIELD_CARE_FACTOR, SKILL_DEFS } from './data/skills.ts';
import { STAGE_DEFS } from './data/stages.ts';
import {
  REFERENCE_EXPLORE_REACH,
  REFERENCE_EXPLORE_WEIGHTS,
  REFERENCE_FARMERS_PER_FIELD,
  REFERENCE_HARVEST_MIN,
  REFERENCE_HARVEST_TARGET,
  REFERENCE_LARDER_KEEP,
  REFERENCE_MAX_FIELDS,
  REFERENCE_MAX_HARVESTERS,
  REFERENCE_MAX_STORERS,
  REFERENCE_MIN_BATCH,
  REFERENCE_SKILL_PRIORITY,
  REFERENCE_STORES_MARGIN,
  REFERENCE_TAR_WORKERS,
  REFERENCE_TIMBER_KNOWN_MIN,
  REFERENCE_TIMBER_WORKERS_LATE,
  REFERENCE_WORSHIP_CYCLE,
} from './data/strategy.ts';
import { NAMED_EVENT_LEVELS, VIOLENCE_RISE } from './data/violence.ts';
import { BASE_WORK, BOIL_FACTOR, COAT_FACTOR, HAUL_BASE, HAUL_DISTANCE, JOIN_FACTOR, STORE_FACTOR, TASK_GROUP } from './data/work.ts';
import { SEASONS_PER_YEAR } from './data/time.ts';
import { commandedDesign, currentStage, sectionIsSet, setDesign, stageAmount, stageList } from './design.ts';
import type { SectionValues } from './design.ts';
import { distance, neighbours } from './hex.ts';
import { MEMBERS } from './ids.ts';
import type { MemberId, SectionId, SkillId, TaskId } from './ids.ts';
import { getMap } from './mapgen.ts';
import { checkOrder } from './orders.ts';
import type { GameState, Order, SeasonPlan } from './types.ts';
import { comfortPossible, canFocus, normalizePlan, planFactor, practiceMultiplier, skillFactor, teamFactor, travelFactor, unityFactorOf } from './work.ts';
import { hasSkill, hexStatus, isProtected, seasonOf } from './world.ts';

/** A design change: parameters of one section. */
export interface DesignChange {
  readonly section: SectionId;
  readonly values: SectionValues;
}

/** What the reference strategy does in a season: design changes first, then the plan. */
export interface ReferenceTurn {
  readonly design: readonly DesignChange[];
  readonly plan: SeasonPlan;
}

function commandedValues(section: SectionId): SectionValues {
  return Object.fromEntries(DESIGN_PARAMETERS.filter((p) => p.section === section).map((p) => [p.id, p.commanded]));
}

/** Design changes the reference strategy makes before planning: the current stage's section, as commanded. */
function designChanges(state: GameState): DesignChange[] {
  const changes: DesignChange[] = [];
  const stage = currentStage(state);
  if (!stage) return changes;
  for (const section of ['hull', STAGE_DEFS[stage].section] as const) {
    if (!sectionIsSet(state.design, section) && !changes.some((c) => c.section === section)) {
      changes.push({ section, values: commandedValues(section) });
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

  constructor(state: GameState, settings: SeasonPlan) {
    this.state = state;
    this.settings = normalizePlan(state, settings);
  }

  /** Path cost if the order is possible and its target is not in a threatened region, else null. */
  cost(member: MemberId, order: Order): number | null {
    if (order.task !== 'stay' && hexStatus(this.state, order.hex) !== 'safe') return null;
    const check = checkOrder(this.state, member, order);
    return check.ok ? check.cost : null;
  }

  assign(member: MemberId, order: Order): void {
    this.orders[member] = order;
    this.free = this.free.filter((m) => m !== member);
  }

  /** Work a member is expected to do alone on a task at path cost d (without team). */
  work(member: MemberId, task: TaskId, d: number): number {
    const group = TASK_GROUP[task];
    const points = group ? (this.state.members.find((m) => m.id === member)?.practice[group] ?? 0) : 0;
    const base =
      practiceMultiplier(points) * unityFactorOf(this.state.unity) * planFactor(this.state, this.settings, member) * skillFactor(this.state, task);
    if (task === 'haul') return (HAUL_BASE * base) / (1 + HAUL_DISTANCE * d);
    return BASE_WORK * base * travelFactor(d);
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
    const picked: MemberId[] = [];
    let total = 0;
    for (const m of candidates) {
      if (picked.length >= max || total >= target) break;
      const d = this.cost(m, order) ?? 0;
      picked.push(m);
      total = picked.reduce((sum, p) => sum + factor * this.work(p, task, d), 0) * teamFactor(picked.length);
    }
    for (const m of picked) this.assign(m, order);
    return picked;
  }

  /** Members still free, Noah last (he is kept for the warning and for exploring). */
  pool(): MemberId[] {
    return [...this.free.filter((m) => m !== 'noah'), ...this.free.filter((m) => m === 'noah')];
  }
}

function settingsFor(state: GameState): SeasonPlan {
  const worship = REFERENCE_WORSHIP_CYCLE[state.turn % REFERENCE_WORSHIP_CYCLE.length] ?? 'account';
  const nextLevel = NAMED_EVENT_LEVELS[state.namedEvents];
  const violenceSoon = nextLevel !== undefined && nextLevel - state.violence <= VIOLENCE_RISE * SEASONS_PER_YEAR;
  const yearly = Math.floor(state.turn / SEASONS_PER_YEAR) % 2 === 0 ? 'ridicule' : 'violence';
  return {
    worship,
    prepareTopic: worship === 'prepare' ? (violenceSoon ? 'violence' : yearly) : null,
    rest: true,
    talk: state.disagreement !== null,
    comfort: comfortPossible(state),
    focusSkill: null,
    orders: {},
  };
}

/** Is the build in its last part (coating or later)? Then the voyage stores are filled too. */
function finalPhase(state: GameState): boolean {
  const stage = currentStage(state);
  return stage === null || stageList(state.design).indexOf(stage) >= stageList(state.design).indexOf('coating');
}

function planFood(p: Planner): void {
  const { state, map } = p;
  const season = seasonOf(state.turn);
  const care = hasSkill(state, 'field_care') ? FIELD_CARE_FACTOR : 1;
  const usable = state.fields.filter((f) => p.cost('shem', { task: 'farm', hex: f.hex }) !== null || season === 'fallow');
  const fertility = (hex: number) => map.hexes[hex]?.fertility ?? 0;

  if (season === 'sowing') {
    const target = finalPhase(state)
      ? REFERENCE_HARVEST_TARGET + Math.max(0, STORES_TARGET + REFERENCE_STORES_MARGIN - state.stock.stores)
      : Math.max(REFERENCE_HARVEST_MIN, REFERENCE_HARVEST_TARGET - state.stock.stores / 2);
    const guarded = (hex: number) => (isProtected(map.hexes[hex]?.region ?? 'home_valley') ? 0 : 1);
    const ranked = [...usable].sort((a, b) => guarded(a.hex) - guarded(b.hex) || fertility(b.hex) - fertility(a.hex) || a.hex - b.hex);
    let expected = 0;
    let fields = 0;
    for (const f of ranked) {
      if (expected >= target || fields >= REFERENCE_MAX_FIELDS) break;
      const picked = p.team(p.pool(), { task: 'farm', hex: f.hex }, 'farm', 1, SOWN_MAX - f.sown, REFERENCE_FARMERS_PER_FIELD);
      if (picked.length === 0) continue;
      expected += 2 * SOWN_MAX * fertility(f.hex) * care;
      fields++;
    }
  } else if (season === 'growing') {
    for (const f of usable) {
      if (f.sown - f.tended > 0.5) p.team(p.pool(), { task: 'farm', hex: f.hex }, 'farm', 1, f.sown - f.tended, REFERENCE_FARMERS_PER_FIELD);
    }
  } else if (season === 'harvest') {
    for (const f of usable) {
      if (f.sown <= 0) continue;
      const crop = f.sown * (1 + f.tended / f.sown) * fertility(f.hex) * care;
      p.team(p.pool(), { task: 'farm', hex: f.hex }, 'farm', HARVEST_FACTOR, crop, REFERENCE_MAX_HARVESTERS);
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

function planStore(p: Planner): void {
  if (!hasSkill(p.state, 'food_drying')) return;
  const storable = p.state.stock.larder + expectedHarvest(p) - (finalPhase(p.state) ? 0 : REFERENCE_LARDER_KEEP);
  if (storable < REFERENCE_MIN_BATCH) return;
  p.team(p.pool(), { task: 'store', hex: p.map.home }, 'store', STORE_FACTOR, storable, REFERENCE_MAX_STORERS);
}

function planWarn(p: Planner): void {
  const { state, map } = p;
  if (!p.free.includes('noah')) return;
  // One visit in each calendar year, as early in the year as a settlement can be reached.
  const yearStart = state.turn - (state.turn % SEASONS_PER_YEAR);
  if (state.lastWarnTurn >= yearStart) return;
  let best: { hex: number; cost: number } | null = null;
  for (const hex of map.settlements) {
    const cost = p.cost('noah', { task: 'warn', hex });
    if (cost !== null && (!best || cost < best.cost)) best = { hex, cost };
  }
  if (best) p.assign('noah', { task: 'warn', hex: best.hex });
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
  let need = 0;
  for (const stage of stageList(state.design)) {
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
  if (short <= 0) return;
  let toFell = short;
  const forests = map.forests
    .map((hex) => ({ hex, cost: p.cost('shem', { task: 'fell', hex }), logs: state.timber[hex] ?? 0 }))
    .filter((f): f is { hex: number; cost: number; logs: number } => f.cost !== null && f.logs >= REFERENCE_MIN_BATCH * 2)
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
 * commanded, keeps the household fed, learns skills in a sensible order, fills the voyage stores
 * at the end and sends Noah to warn about once a year. Design changes apply before the plan. Pure.
 */
export function referenceTurn(state: GameState): ReferenceTurn {
  const design = designChanges(state);
  let s = state;
  for (const change of design) {
    const result = setDesign(s, change.section, change.values);
    if (result.ok) s = result.state;
  }
  const p = new Planner(s, settingsFor(s));
  planWarn(p);
  planExplore(p);
  planFood(p);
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
  const plan: SeasonPlan = { ...p.settings, focusSkill: chooseFocus(p), orders: { ...p.orders } };
  return { design, plan };
}

/** Plays one season of the reference strategy on a campaign: its design changes, then `endSeason`. */
export function referenceSeason(campaign: Campaign): EndSeasonResult {
  const turn = referenceTurn(campaign.current);
  let c = campaign;
  for (const change of turn.design) {
    const result = changeDesign(c, change.section, change.values);
    if (result.ok) c = result.campaign;
  }
  return endSeason(c, turn.plan);
}
