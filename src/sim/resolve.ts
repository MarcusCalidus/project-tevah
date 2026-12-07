import { FOOD_PER_SEASON, HARVEST_FACTOR, LARDER_SPOILAGE, LARDER_SPOILAGE_KEPT, SOWN_MAX, STORES_SPOILAGE, STORES_SPOILAGE_KEPT, STORES_TARGET } from './data/food.ts';
import { FOREST_REGROWTH, FOREST_REGROWTH_CAP } from './data/forest.ts';
import { PRACTICE_PER_SEASON, PRODUCED_MIN } from './data/household.ts';
import { EXPLORE_RADIUS, NAMED_EVENT_REGIONS, REGION_DEFS, SEASON_EXPLORED_RADIUS } from './data/map.ts';
import { FIELD_CARE_FACTOR, LEARNING_PER_MEMBER, SKILL_DEFS } from './data/skills.ts';
import { STAGE_DEFS } from './data/stages.ts';
import { SEASONS_PER_YEAR } from './data/time.ts';
import { SMITH_PRICE, TOOL_DECIMALS, TOOL_FULL, TOOL_OF_TASK, TOOL_WEAR } from './data/tools.ts';
import {
  COMFORT_GAIN,
  DISAGREEMENT_CHANCE,
  DISAGREEMENT_LOSS,
  LAMECH_DEATH_LOSS,
  NAMED_EVENT_LOSS,
  NEIGHBOUR_UNSAFE_LOSS,
  PREPARED_FACTOR,
  PREPARED_SEASONS,
  REST_GAIN,
  REST_NEGLECT,
  SETTLEMENT_RIDICULE_FACTOR,
  SETTLEMENT_RIDICULE_LOSS,
  SETTLEMENT_RIDICULE_RADIUS,
  TALK_GAIN,
  UNITY_LOST_AT,
  UNITY_MAX,
  WARN_RIDICULE_LOSS,
  WORSHIP_GAIN,
  WORSHIP_NEGLECT,
  WORSHIP_VARIETY_GAIN,
} from './data/unity.ts';
import {
  NAMED_EVENT_LEVELS,
  NAMED_UNSAFE_MAX_SEASONS,
  NAMED_UNSAFE_MIN_SEASONS,
  THREAT_FACTOR,
  UNSAFE_MAX_SEASONS,
  UNSAFE_MIN_SEASONS,
  VIOLENCE_MAX,
  VIOLENCE_RISE,
  VIOLENCE_START,
} from './data/violence.ts';
import { WARN_REMINDER_SEASONS, WARN_RIDICULE_CHANCE } from './data/warning.ts';
import {
  BASE_WORK,
  BOIL_FACTOR,
  COAT_FACTOR,
  FARM_FACTOR,
  FELL_FACTOR,
  GATHER_FACTOR,
  HAUL_BASE,
  HAUL_DISTANCE,
  HEW_FACTOR,
  JOIN_FACTOR,
  STORE_FACTOR,
  TASK_GROUP,
  TASK_ORDER,
} from './data/work.ts';
import { currentStage, sectionMatches, sectionStages, stageAmount, stageFinished, stageList, stageReady } from './design.ts';
import { distance, hexesWithin } from './hex.ts';
import { DESIGN_SECTIONS, HUSBANDS, MEMBERS, TOOL_SETS, VARIANT_COUNT, WORSHIP_TOPICS } from './ids.ts';
import type { EventId, FailureId, HusbandId, MemberId, OutlookLimit, OutlookResource, PracticeGroup, PrepareTopic, RegionId, SkillId, TaskId, ToolSet } from './ids.ts';
import { getMap } from './mapgen.ts';
import { checkOrder, normalizeOrder } from './orders.ts';
import { draw, drawInt } from './random.ts';
import type { GameEvent, GameState, Order, Params, Pile, ReportEntry, SeasonPlan, SeasonResult } from './types.ts';
import type { OutlookAmount } from './outlook.ts';
import {
  normalizePlan,
  orderedSets,
  planFactor,
  practiceMultiplier,
  skillFactor,
  teamFactor,
  toolFactor,
  toolWordOf,
  travelFactor,
  unityFactorOf,
  unityWordOf,
} from './work.ts';
import { clone, deepFreeze, hasSkill, owned, seasonOf } from './world.ts';
import type { Draft } from './world.ts';

/** Rounds a number for a report parameter (one decimal). */
const r1 = (x: number): number => Math.round(x * 10) / 10;

/** An order as it is carried out: after step 1, with its path cost and the member's position. */
export interface EffectiveOrder {
  readonly member: MemberId;
  readonly order: Order;
  readonly cost: number;
  readonly position: number;
}

/** What one member's order produced (or is expected to produce). */
export interface Output {
  readonly member: MemberId;
  readonly task: TaskId;
  /** Unit of `amount`: logs, raw_tar, beams, pitch, food, sown, tended, hexes, sets (of tools repaired), or none. */
  readonly unit: 'logs' | 'raw_tar' | 'beams' | 'pitch' | 'food' | 'sown' | 'tended' | 'hexes' | 'sets' | 'none';
  readonly amount: number;
}

/**
 * Section 20 (decision 104): what one member's order gave and took in step 2, written where the
 * work is done, so that the outlook of an order is the resolution's own arithmetic.
 */
export interface Ledger {
  readonly gives: OutlookAmount[];
  readonly takes: OutlookAmount[];
  /** What cut the yield below the member's work, or null. */
  limit: OutlookLimit | null;
  /** Section 22: the set of tools the work wore, or null. */
  wears: ToolSet | null;
}

interface WorkOutcome {
  readonly draft: Draft<GameState>;
  readonly effective: Readonly<Record<MemberId, EffectiveOrder>>;
  readonly report: ReportEntry[];
  readonly outputs: Output[];
  /** Section 20 (decision 104): each member's gives and takes. */
  readonly ledgers: Readonly<Record<MemberId, Ledger>>;
  /** Material built into stages this season. */
  readonly built: number;
}

/** Steps 1 and 2 of section 16: orders that are not possible become `stay`; work is done. Expects a normalized plan. */
export function doWork(state: GameState, plan: SeasonPlan): WorkOutcome {
  const map = getMap();
  const s = clone(state);
  const report: ReportEntry[] = [];
  const outputs: Output[] = [];
  const season = seasonOf(state.turn);

  // Step 1.
  const effective = {} as Record<MemberId, EffectiveOrder>;
  for (const member of MEMBERS) {
    // Decision 79: an order on the ark's footprint is the order at its place (orders.ts).
    const order: Order = normalizeOrder(plan.orders[member] ?? { task: 'stay' });
    const check = checkOrder(state, member, order);
    if (check.ok) {
      effective[member] = { member, order, cost: check.cost, position: order.task === 'stay' ? map.home : order.hex };
    } else {
      report.push({ id: 'order_refused', params: { member, task: order.task, reason: check.reason } });
      effective[member] = { member, order: { task: 'stay' }, cost: 0, position: map.home };
    }
  }

  const teams = new Map<string, number>();
  const teamKey = (e: EffectiveOrder) => `${e.order.task}@${e.position}`;
  for (const e of Object.values(effective)) teams.set(teamKey(e), (teams.get(teamKey(e)) ?? 0) + 1);

  const unity = unityFactorOf(state.unity);
  const memberState = (id: MemberId) => state.members.find((m) => m.id === id);
  const common = (e: EffectiveOrder): number => {
    const group = TASK_GROUP[e.order.task];
    const points = group ? (memberState(e.member)?.practice[group] ?? 0) : 0;
    return practiceMultiplier(points) * teamFactor(teams.get(teamKey(e)) ?? 1) * unity * planFactor(state, plan, e.member) * skillFactor(state, e.order.task);
  };
  // Section 5: the `tools` factor is that of the tools as they are at the season's start (section 22).
  const work = (e: EffectiveOrder): number => BASE_WORK * common(e) * travelFactor(e.cost) * toolFactor(state, e.order.task);
  const ledgers = Object.fromEntries(MEMBERS.map((m) => [m, { gives: [], takes: [], limit: null, wears: null } as Ledger])) as Record<MemberId, Ledger>;
  /** Section 20: an amount the member's order gives or takes. Step 2 makes no random draw, so every amount is exact. */
  const entry = (resource: OutlookResource, amount: number, where: Partial<Pick<OutlookAmount, 'hex' | 'stage' | 'skill' | 'set'>> = {}): OutlookAmount => ({
    resource,
    amount,
    exact: true,
    hex: where.hex ?? null,
    stage: where.stage ?? null,
    skill: where.skill ?? null,
    set: where.set ?? null,
  });
  const gives = (member: MemberId, ...amounts: OutlookAmount[]) => ledgers[member].gives.push(...amounts);
  const takes = (member: MemberId, ...amounts: OutlookAmount[]) => ledgers[member].takes.push(...amounts);
  /** The limit that cut `got` below `wanted`, if any. */
  const cut = (member: MemberId, wanted: number, got: number, limit: OutlookLimit) => {
    if (got < wanted - 1e-9 && ledgers[member].limit === null) ledgers[member].limit = limit;
  };
  /** Section 22: one member-season of work that produced something wears the set its task uses. */
  const wear = (member: MemberId, task: TaskId, produced: number) => {
    const set = TOOL_OF_TASK[task];
    if (!set || produced <= PRODUCED_MIN) return;
    const scale = 10 ** TOOL_DECIMALS;
    s.tools[set] = Math.max(0, Math.round((s.tools[set] - TOOL_WEAR[set]) * scale) / scale);
    ledgers[member].wears = set;
  };

  const pileAt = (hex: number): Draft<Pile> => {
    let pile = s.piles.find((p) => p.hex === hex);
    if (!pile) {
      pile = { hex, logs: 0, rawTar: 0 };
      s.piles.push(pile);
    }
    return pile;
  };

  const crops = new Map<number, number>();
  const cropOf = (hex: number): number => {
    let crop = crops.get(hex);
    if (crop === undefined) {
      const field = s.fields.find((f) => f.hex === hex);
      const fertility = map.hexes[hex]?.fertility ?? 0;
      crop = field && field.sown > 0 ? field.sown * (1 + field.tended / field.sown) * fertility : 0;
      if (hasSkill(state, 'field_care')) crop *= FIELD_CARE_FACTOR;
    }
    return crop;
  };

  let builtThisSeason = 0;
  const seasonStage = currentStage(state);
  const out = (member: MemberId, task: TaskId, unit: Output['unit'], amount: number) => outputs.push({ member, task, unit, amount });

  // Step 2, in the order of section 16.
  for (const task of TASK_ORDER) {
    for (const member of MEMBERS) {
      const e = effective[member];
      if (e.order.task !== task || e.order.task === 'stay') continue;
      const hex = e.order.hex;
      switch (e.order.task) {
        case 'explore': {
          let count = 0;
          for (const h of hexesWithin(hex, EXPLORE_RADIUS)) {
            if (s.explored[h] !== 1) count++;
            s.explored[h] = 1;
          }
          report.push({ id: 'explored', params: { member, hexes: count } });
          out(member, task, 'hexes', count);
          gives(member, entry('explored', count, { hex }));
          break;
        }
        case 'fell': {
          const wanted = FELL_FACTOR * work(e);
          const logs = Math.min(wanted, s.timber[hex] ?? 0);
          s.timber[hex] = (s.timber[hex] ?? 0) - logs;
          pileAt(hex).logs += logs;
          report.push({ id: 'felled', params: { member, hex, logs: r1(logs) } });
          out(member, task, 'logs', logs);
          gives(member, entry('pile_logs', logs, { hex }));
          takes(member, entry('timber', logs, { hex }));
          cut(member, wanted, logs, 'timber');
          wear(member, task, logs);
          break;
        }
        case 'gather_tar': {
          const tar = GATHER_FACTOR * work(e);
          pileAt(hex).rawTar += tar;
          report.push({ id: 'gathered_tar', params: { member, hex, raw_tar: r1(tar) } });
          out(member, task, 'raw_tar', tar);
          gives(member, entry('pile_raw_tar', tar, { hex }));
          break;
        }
        case 'haul': {
          const capacity = (HAUL_BASE * common(e)) / (1 + HAUL_DISTANCE * e.cost);
          const pile = pileAt(hex);
          const cargo = e.order.cargo;
          const amount = Math.min(capacity, cargo === 'logs' ? pile.logs : pile.rawTar);
          if (cargo === 'logs') {
            pile.logs -= amount;
            s.stock.logs += amount;
          } else {
            pile.rawTar -= amount;
            s.stock.rawTar += amount;
          }
          report.push({ id: 'hauled', params: { member, hex, cargo, amount: r1(amount) } });
          out(member, task, cargo, amount);
          gives(member, entry(cargo, amount));
          takes(member, entry(cargo === 'logs' ? 'pile_logs' : 'pile_raw_tar', amount, { hex }));
          cut(member, capacity, amount, 'pile');
          break;
        }
        case 'hew': {
          const wanted = HEW_FACTOR * work(e);
          const beams = Math.min(wanted, s.stock.logs);
          s.stock.logs -= beams;
          s.stock.beams += beams;
          report.push({ id: 'hewn', params: { member, beams: r1(beams) } });
          out(member, task, 'beams', beams);
          gives(member, entry('beams', beams));
          takes(member, entry('logs', beams));
          cut(member, wanted, beams, 'stock');
          wear(member, task, beams);
          break;
        }
        case 'boil_tar': {
          const wanted = BOIL_FACTOR * work(e);
          const pitch = Math.min(wanted, s.stock.rawTar);
          s.stock.rawTar -= pitch;
          s.stock.pitch += pitch;
          report.push({ id: 'boiled_tar', params: { member, pitch: r1(pitch) } });
          out(member, task, 'pitch', pitch);
          gives(member, entry('pitch', pitch));
          takes(member, entry('raw_tar', pitch));
          cut(member, wanted, pitch, 'stock');
          break;
        }
        case 'join':
        case 'coat': {
          // Section 5: only the stage that was current at the season's start is worked on.
          const stage = seasonStage;
          // Section 8: nothing is built into a stage while a section it waits for is not set (decision 91).
          const amount = stage && stageReady(s.design, stage) ? stageAmount(s.design, stage) : null;
          if (!stage || amount === null) break;
          const material = STAGE_DEFS[stage].material;
          const stock = material === 'beams' ? s.stock.beams : s.stock.pitch;
          const factor = task === 'join' ? JOIN_FACTOR : COAT_FACTOR;
          const wanted = factor * work(e);
          const room = amount - s.built[stage];
          const n = Math.max(0, Math.min(wanted, stock, room));
          gives(member, entry('stage', n, { stage }));
          takes(member, entry(material, n));
          cut(member, wanted, n, stock <= room ? 'stock' : 'stage');
          s.built[stage] += n;
          if (material === 'beams') s.stock.beams -= n;
          else s.stock.pitch -= n;
          builtThisSeason += n;
          if (task === 'join') report.push({ id: 'joined', params: { member, stage, beams: r1(n) } });
          else report.push({ id: 'coated', params: { member, pitch: r1(n) } });
          out(member, task, material, n);
          wear(member, task, n);
          break;
        }
        case 'farm': {
          const field = s.fields.find((f) => f.hex === hex);
          if (!field) break;
          const w = FARM_FACTOR * work(e);
          if (season === 'sowing') {
            const n = Math.max(0, Math.min(w, SOWN_MAX - field.sown));
            field.sown += n;
            report.push({ id: 'sown', params: { member, hex, amount: r1(n) } });
            out(member, task, 'sown', n);
            gives(member, entry('sown', n, { hex }));
            cut(member, w, n, 'field');
          } else if (season === 'growing') {
            const n = Math.max(0, Math.min(w, field.sown - field.tended));
            field.tended += n;
            report.push({ id: 'tended', params: { member, hex, amount: r1(n) } });
            out(member, task, 'tended', n);
            gives(member, entry('tended', n, { hex }));
            cut(member, w, n, 'field');
          } else if (season === 'harvest') {
            const crop = cropOf(hex);
            const food = Math.min(HARVEST_FACTOR * w, crop);
            crops.set(hex, crop - food);
            s.stock.larder += food;
            report.push({ id: 'harvested', params: { member, hex, food: r1(food) } });
            out(member, task, 'food', food);
            gives(member, entry('larder', food));
            takes(member, entry('crop', food, { hex }));
            cut(member, HARVEST_FACTOR * w, food, 'field');
          }
          break;
        }
        case 'store': {
          const wanted = STORE_FACTOR * work(e);
          const food = Math.min(wanted, s.stock.larder);
          s.stock.larder -= food;
          s.stock.stores += food;
          report.push({ id: 'stored', params: { member, food: r1(food) } });
          out(member, task, 'food', food);
          gives(member, entry('stores', food));
          takes(member, entry('larder', food));
          cut(member, wanted, food, 'stock');
          break;
        }
        case 'warn':
          report.push({ id: 'warned', params: { member, hex } });
          out(member, task, 'none', 0);
          break;
        case 'visit_smith': {
          // Section 22: resolved last in step 2. The household's meal comes first: a named set below
          // full condition is repaired only if the larder holds its price beyond what the household
          // eats this season; otherwise it stays as it is and nothing is paid for it. The set in the
          // worse condition is paid for first; on a tie, the felling tools (the order of TOOL_SETS).
          let repaired = 0;
          const due = orderedSets(e.order.sets)
            .filter((set) => s.tools[set] < TOOL_FULL)
            .sort((a, b) => s.tools[a] - s.tools[b] || TOOL_SETS.indexOf(a) - TOOL_SETS.indexOf(b));
          for (const set of due) {
            if (s.stock.larder - FOOD_PER_SEASON < SMITH_PRICE - 1e-9) {
              report.push({ id: 'tools_unpaid', params: { member, set, price: SMITH_PRICE } });
              cut(member, 1, 0, 'price');
              continue;
            }
            s.stock.larder -= SMITH_PRICE;
            s.tools[set] = TOOL_FULL;
            report.push({ id: 'tools_repaired', params: { member, set, food: SMITH_PRICE } });
            gives(member, entry('tools_repaired', 1, { set }));
            takes(member, entry('larder', SMITH_PRICE, { set }));
            repaired++;
          }
          out(member, task, 'sets', repaired);
          break;
        }
      }
    }
  }
  for (const member of MEMBERS) {
    if (effective[member].order.task === 'stay') {
      report.push({ id: 'stayed', params: { member } });
      out(member, 'stay', 'none', 0);
    }
  }
  for (const set of TOOL_SETS) {
    const word = toolWordOf(s.tools[set]);
    if (word !== 'sharp' && word !== toolWordOf(state.tools[set])) report.push({ id: 'tools_worn', params: { set, condition: word } });
  }
  s.piles = s.piles.filter((p) => p.logs > 1e-9 || p.rawTar > 1e-9).sort((a, b) => a.hex - b.hex);
  return { draft: s, effective, report, outputs, ledgers, built: builtThisSeason };
}

/**
 * Sections 3 and 6: whether a member's season produced something, which is what earns practice
 * and learning points. Every task with a material output counts when that output is above
 * PRODUCED_MIN; `explore`, `warn`, `visit_smith` and `stay` never count (they teach nothing anyway).
 */
export function producedSomething(output: Output): boolean {
  if (output.task === 'explore' || output.task === 'warn' || output.task === 'visit_smith' || output.task === 'stay') return false;
  return output.amount > PRODUCED_MIN;
}

/**
 * Sections 3 and 6: what one member's season earns in step 4, when its work produced something:
 * a practice point in the task's group, and learning points for the focus skill if the task is one
 * of its practice tasks. Step 4 and the outlook of an order (decision 104) both read it here.
 */
export function seasonCredit(task: TaskId, produced: boolean, focus: SkillId | null): { readonly practice: PracticeGroup | null; readonly learning: number } {
  return {
    practice: produced ? TASK_GROUP[task] : null,
    learning: produced && focus !== null && SKILL_DEFS[focus].practiceTasks.includes(task) ? LEARNING_PER_MEMBER : 0,
  };
}

function fail(id: FailureId, params: Params = {}): SeasonResult {
  return { ok: false, failure: { id, params } };
}

/** The six pairs of couples, named by the husbands. */
const COUPLE_PAIRS: readonly (readonly [HusbandId, HusbandId])[] = HUSBANDS.flatMap((a, i) =>
  HUSBANDS.slice(i + 1).map((b) => [a, b] as const),
);

/**
 * Resolves one season (section 16). Pure: never changes `state`. Returns the next state with the
 * season's report and events, or a failure (and no state). Throws if the campaign is complete.
 */
export function resolveSeason(state: GameState, plan: SeasonPlan): SeasonResult {
  if (state.complete) throw new Error('campaign_complete');
  return deepFreeze(resolve(owned(state), plan));
}

function resolve(state: GameState, plan: SeasonPlan): SeasonResult {
  const map = getMap();
  const seed = state.seed;
  const turn = state.turn;
  const season = seasonOf(turn);
  const settings = normalizePlan(state, plan);

  // Steps 1 and 2.
  const w = doWork(state, settings);
  const s = w.draft;
  const report = w.report;
  const events: GameEvent[] = [];
  const effective = Object.values(w.effective);

  // Step 3: stages that are finished are closed; finished design sections are checked.
  for (const stage of stageList(s.design)) {
    if (stageFinished(s, stage) && !stageFinished(state, stage)) report.push({ id: 'stage_finished', params: { stage } });
  }
  for (const section of DESIGN_SECTIONS) {
    if (s.passed.includes(section)) continue;
    const stages = sectionStages(s.design, section);
    if (stages.length === 0 || !stages.every((st) => stageFinished(s, st))) continue;
    if (!sectionMatches(s.design, section)) return fail('design_mismatch', { section });
    s.passed.push(section);
    report.push({ id: 'section_passed', params: { section } });
  }
  s.recentBuilt = [...state.recentBuilt, w.built].slice(-SEASONS_PER_YEAR);

  // Step 4: practice and learning points, only for work that produced something.
  const productive = new Set(w.outputs.filter(producedSomething).map((o) => o.member));
  const focus = settings.focusSkill;
  const credits = MEMBERS.map((m) => seasonCredit(w.effective[m].order.task, productive.has(m), focus));
  for (const m of s.members) {
    const group = credits[MEMBERS.indexOf(m.id)]?.practice ?? null;
    if (group) m.practice[group] += PRACTICE_PER_SEASON;
  }
  if (focus) {
    const def = SKILL_DEFS[focus];
    const points = credits.reduce((sum, c) => sum + c.learning, 0);
    s.skillPoints[focus] += points;
    if (s.skillPoints[focus] >= def.cost) {
      s.learned.push(focus);
      report.push({ id: 'skill_learned', params: { skill: focus } });
    } else if (points > 0) {
      report.push({ id: 'skill_progress', params: { skill: focus, points: s.skillPoints[focus], cost: def.cost } });
    }
  }

  // Step 5: events. Unity changes are collected and applied in step 6.
  /** Section 12: a drop from a topic the household is prepared for is halved, rounded towards zero. */
  const drop = (loss: number, topic: PrepareTopic): number =>
    state.preparedUntil[topic] >= turn ? Math.trunc(loss * PREPARED_FACTOR) : loss;
  let delta = 0;

  if (settings.worship !== 'none') {
    if (settings.worship === 'account' || settings.worship === 'retell') {
      events.push({ id: 'worship', params: { format: settings.worship, topic: WORSHIP_TOPICS[s.nextTopic % WORSHIP_TOPICS.length] as string } });
      s.nextTopic = (s.nextTopic + 1) % WORSHIP_TOPICS.length;
    } else if (settings.worship === 'prepare' && settings.prepareTopic) {
      events.push({ id: 'worship', params: { format: 'prepare', topic: settings.prepareTopic } });
    } else {
      events.push({ id: 'worship', params: { format: settings.worship } });
    }
  }

  // Section 13 (decision 48): any member may warn; each visit has its own response. The draws use
  // the member's fixed position in MEMBERS as index (section 18), so they do not depend on how many
  // members warn or in which order the plan lists them. Noah's index is 0.
  let ridiculed = false;
  for (const warner of effective.filter((e) => e.order.task === 'warn')) {
    const index = MEMBERS.indexOf(warner.member);
    const kind = draw(seed, turn, 'warn_kind', index) < WARN_RIDICULE_CHANCE ? 'ridicule' : 'indifference';
    const variant = drawInt(seed, turn, 'warn_variant', index, 0, VARIANT_COUNT - 1);
    events.push({ id: 'warn_response', params: { kind, variant, hex: warner.position, member: warner.member } });
    if (kind === 'ridicule') ridiculed = true;
    s.lastWarnTurn = turn;
  }
  // Section 12 (decision 60): ridicule after warning weighs once in a season, however many of the
  // season's visits met it; halved once when the household is prepared for ridicule.
  if (ridiculed) delta -= drop(WARN_RIDICULE_LOSS, 'ridicule');

  // Section 12: a member who warns has the response above and does not count here as well.
  const nearSettlement = effective.some(
    (e) => e.order.task !== 'stay' && e.order.task !== 'warn' && map.settlements.some((h) => distance(h, e.position) <= SETTLEMENT_RIDICULE_RADIUS),
  );
  if (nearSettlement && draw(seed, turn, 'settlement_ridicule', 0) < (state.violence / 100) * SETTLEMENT_RIDICULE_FACTOR) {
    events.push({ id: 'settlement_ridicule', params: { variant: drawInt(seed, turn, 'settlement_ridicule_variant', 0, 0, VARIANT_COUNT - 1) } });
    delta -= drop(SETTLEMENT_RIDICULE_LOSS, 'ridicule');
  }

  let newDisagreement = false;
  if (state.disagreement === null && draw(seed, turn, 'disagreement', 0) < DISAGREEMENT_CHANCE) {
    const pair = COUPLE_PAIRS[drawInt(seed, turn, 'disagreement_pair', 0, 0, COUPLE_PAIRS.length - 1)] ?? COUPLE_PAIRS[0];
    const variant = drawInt(seed, turn, 'disagreement_variant', 0, 0, VARIANT_COUNT - 1);
    if (pair) {
      s.disagreement = { a: pair[0], b: pair[1], variant };
      events.push({ id: 'disagreement', params: { variant, couple_a: pair[0], couple_b: pair[1] } });
      newDisagreement = true;
    }
  }

  let namedRegion: RegionId | null = null;
  const nextLevel = NAMED_EVENT_LEVELS[state.namedEvents];
  if (nextLevel !== undefined && state.violence >= nextLevel) {
    namedRegion = namedEventRegion(state.namedEvents);
    events.push({ id: `nephilim_event_${state.namedEvents + 1}` as EventId, params: { region: namedRegion } });
    s.namedEvents = state.namedEvents + 1;
    delta -= drop(NAMED_EVENT_LOSS, 'violence');
  }

  // Section 22 (decision 46): the smith's offer, told once, on the first visit that is carried out. No effect.
  if (!state.smithOfferTold && effective.some((e) => e.order.task === 'visit_smith')) {
    events.push({ id: 'smith_offer', params: {} });
    s.smithOfferTold = true;
  }

  if (state.lamechDeathTurn < 0 && currentStage(s) === 'coating') {
    events.push({ id: 'lamech_death', params: {} });
    s.lamechDeathTurn = turn;
    delta -= LAMECH_DEATH_LOSS;
  }

  // Step 6: unity.
  if (settings.worship !== 'none') {
    // Section 12: "different" is judged against the last evening that was held, not last season's setting.
    delta += WORSHIP_GAIN + (settings.worship !== state.lastWorship ? WORSHIP_VARIETY_GAIN : 0);
    s.worshipNeglect = 0;
    s.lastWorship = settings.worship;
  } else {
    delta -= WORSHIP_NEGLECT[Math.min(state.worshipNeglect, WORSHIP_NEGLECT.length - 1)] ?? 0;
    s.worshipNeglect = state.worshipNeglect + 1;
  }
  if (settings.rest) {
    delta += REST_GAIN;
    s.restNeglect = 0;
  } else {
    delta -= REST_NEGLECT[Math.min(state.restNeglect, REST_NEGLECT.length - 1)] ?? 0;
    s.restNeglect = state.restNeglect + 1;
  }
  if (state.disagreement) {
    if (settings.talk) {
      events.push({ id: 'disagreement_resolved', params: { couple_a: state.disagreement.a, couple_b: state.disagreement.b } });
      s.disagreement = null;
      delta += TALK_GAIN;
    } else {
      delta -= DISAGREEMENT_LOSS;
    }
  }
  if (newDisagreement) delta -= DISAGREEMENT_LOSS;
  if (settings.comfort) delta += COMFORT_GAIN;
  if (settings.worship === 'prepare' && settings.prepareTopic) s.preparedUntil[settings.prepareTopic] = turn + PREPARED_SEASONS;
  s.unity = Math.min(UNITY_MAX, Math.max(0, state.unity + delta));
  if (s.unity <= UNITY_LOST_AT) return fail('unity_lost');

  // Step 7: eating, spoilage, clearing the fields.
  const available = s.stock.larder + s.stock.stores;
  if (available < FOOD_PER_SEASON - 1e-9) return fail('food_out', { needed: FOOD_PER_SEASON, available: r1(available) });
  const fromLarder = Math.min(FOOD_PER_SEASON, s.stock.larder);
  const fromStores = FOOD_PER_SEASON - fromLarder;
  s.stock.larder -= fromLarder;
  s.stock.stores = Math.max(0, s.stock.stores - fromStores);
  report.push({ id: 'food_eaten', params: { larder: r1(fromLarder), stores: r1(fromStores) } });
  const kept = s.learned.includes('store_keeping');
  const larderLoss = s.stock.larder * (kept ? LARDER_SPOILAGE_KEPT : LARDER_SPOILAGE);
  const storesLoss = s.stock.stores * (kept ? STORES_SPOILAGE_KEPT : STORES_SPOILAGE);
  s.stock.larder -= larderLoss;
  s.stock.stores -= storesLoss;
  report.push({ id: 'food_spoiled', params: { larder: r1(larderLoss), stores: r1(storesLoss) } });
  if (season === 'fallow') {
    for (const f of s.fields) {
      f.sown = 0;
      f.tended = 0;
    }
    report.push({ id: 'fields_cleared', params: {} });
  }

  // Step 8: regions change; the safety check; the violence level rises.
  let neighbourLoss = 0;
  const homeNeighbours = map.regionNeighbours[map.hexes[map.home]?.region ?? 'home_valley'];
  s.regions = state.regions.map((r, k) => {
    const def = REGION_DEFS[r.id];
    if (def.protected) return { id: r.id, status: 'safe', safeAfter: -1, named: false };
    const named = namedRegion === r.id;
    if (r.status === 'safe') {
      const chance = (state.violence / 100) * def.weight * THREAT_FACTOR;
      const threatened = draw(seed, turn, 'region_threat', k) < chance;
      if (!named && !threatened) return { ...r };
      report.push({ id: 'region_threatened', params: { region: r.id } });
      return { id: r.id, status: 'threatened', safeAfter: -1, named };
    }
    if (r.status === 'threatened') {
      const long = r.named || named;
      const seasons = long
        ? drawInt(seed, turn, 'named_unsafe', k, NAMED_UNSAFE_MIN_SEASONS, NAMED_UNSAFE_MAX_SEASONS)
        : drawInt(seed, turn, 'unsafe_duration', k, UNSAFE_MIN_SEASONS, UNSAFE_MAX_SEASONS);
      report.push({ id: 'region_unsafe', params: { region: r.id } });
      if (homeNeighbours.includes(r.id)) neighbourLoss += drop(NEIGHBOUR_UNSAFE_LOSS, 'violence');
      return { id: r.id, status: 'unsafe', safeAfter: turn + seasons, named: false };
    }
    if (named) {
      const seasons = drawInt(seed, turn, 'named_unsafe', k, NAMED_UNSAFE_MIN_SEASONS, NAMED_UNSAFE_MAX_SEASONS);
      return { ...r, safeAfter: turn + seasons };
    }
    if (turn >= r.safeAfter) {
      report.push({ id: 'region_safe', params: { region: r.id } });
      return { id: r.id, status: 'safe', safeAfter: -1, named: false };
    }
    return { ...r };
  });
  if (neighbourLoss > 0) {
    s.unity = Math.max(0, s.unity - neighbourLoss);
    if (s.unity <= UNITY_LOST_AT) return fail('unity_lost');
  }
  const inDanger = effective.filter((e) => {
    const region = map.hexes[e.position]?.region;
    return region !== undefined && s.regions.find((r) => r.id === region)?.status === 'unsafe';
  });
  const first = inDanger[0];
  if (first) {
    return fail('member_in_danger', {
      member: first.member,
      region: map.hexes[first.position]?.region ?? '',
      count: inDanger.length,
    });
  }
  s.violence = Math.round(Math.min(VIOLENCE_MAX, VIOLENCE_START + VIOLENCE_RISE * (turn + 1)) * 100) / 100;

  // Step 9: fog lifts round the members; forests grow.
  for (const m of s.members) {
    m.position = w.effective[m.id].position;
    for (const h of hexesWithin(m.position, SEASON_EXPLORED_RADIUS)) s.explored[h] = 1;
  }
  for (const h of map.forests) {
    const full = map.hexes[h]?.fullTimber ?? 0;
    // Section 10 (decision 54): regrowth stops at half of the full amount; above it, none.
    const cap = FOREST_REGROWTH_CAP * full;
    const standing = s.timber[h] ?? 0;
    if (standing < cap) s.timber[h] = Math.min(cap, standing + FOREST_REGROWTH * full);
  }

  // Step 10: completion; the turn number rises; the reminder at the start of a year.
  if (unityWordOf(state.unity) !== unityWordOf(s.unity)) report.push({ id: 'unity_word', params: { word: unityWordOf(s.unity) } });
  if (DESIGN_SECTIONS.every((sec) => s.passed.includes(sec)) && s.stock.stores >= STORES_TARGET) {
    s.complete = true;
    events.push({ id: 'complete', params: {} });
  }
  s.turn = turn + 1;
  if (!s.complete && s.turn % SEASONS_PER_YEAR === 0 && s.turn - 1 - s.lastWarnTurn >= WARN_REMINDER_SEASONS) {
    // Section 13: nobody of the household has warned for four seasons or more. The text can differ
    // for a household that has never warned; the season stays hidden.
    events.push({ id: 'warn_reminder', params: { ever_warned: s.lastWarnTurn >= 0 } });
  }
  s.lastReport = clone(report);
  s.lastEvents = clone(events);
  const next: GameState = s;
  return { ok: true, state: next, report, events };
}

function namedEventRegion(index: number): RegionId {
  return NAMED_EVENT_REGIONS[index] ?? 'eastern_plain';
}
