import { RT_WORK_FACTOR } from '../../../../src/sim/data/rt.ts';
import type { MemberId, PracticeGroup, SkillId, TaskId } from '../../../../src/sim/ids.ts';
import { newGame } from '../../../../src/sim/newgame.ts';
import { doWork } from '../../../../src/sim/resolve.ts';
import { centreOf } from '../../../../src/sim/rt/geometry.ts';
import { membersTick } from '../../../../src/sim/rt/members.ts';
import type { RtMember, RtState } from '../../../../src/sim/rt/types.ts';
import type { GameState, Order, SeasonPlan } from '../../../../src/sim/types.ts';
import { travelFactor } from '../../../../src/sim/work.ts';
import { allExplored, at, fedGame, patchRt, withMembers } from './helpers.ts';

/*
 * Rules section 9: a whole season of work in ticks is held against tier 1's `doWork` for one season,
 * with the same practice, unity, skills and tools, and the travel and plan factors set aside.
 */

export const ZERO: Record<PracticeGroup, number> = { fell: 0, haul: 0, hew: 0, join: 0, tar: 0, farm: 0, store: 0 };
export const NO_PLAN: SeasonPlan = { worship: 'none', prepareTopic: null, rest: false, talk: false, comfort: false, focusSkill: null, orders: {} };

export interface Setting {
  readonly practice: Partial<Record<PracticeGroup, number>>;
  readonly unity: number;
  readonly learned: SkillId[];
  readonly tools: { felling: number; shaping: number };
}

/** Three sets of factors. Each keeps every tools' word over a season of wear, and no practice crosses a level. */
export const SETTINGS: readonly Setting[] = [
  { practice: {}, unity: 95, learned: [], tools: { felling: 100, shaping: 100 } },
  { practice: { fell: 13, hew: 5, tar: 29, join: 13, store: 5 }, unity: 70, learned: ['felling_craft', 'carpentry'], tools: { felling: 50, shaping: 20 } },
  { practice: { fell: 30, hew: 28, tar: 4, join: 29, store: 30 }, unity: 30, learned: [], tools: { felling: 10, shaping: 59 } },
];

/** A state in real time and one of tier 1 with the same factors and stocks; everything explored. */
export function pair(setting: Setting, extra: Partial<RtState> = {}, gameExtra: Partial<GameState> = {}): { rt: RtState; game: GameState } {
  const practice = { ...ZERO, ...setting.practice };
  const base = allExplored(fedGame(11, 1000));
  const rt = patchRt(base, {
    unity: setting.unity,
    learned: setting.learned,
    tools: setting.tools,
    members: base.members.map((m) => ({ ...m, practice })),
    stock: { ...base.stock, logs: 500, rawTar: 500 },
    ...extra,
  });
  const g = newGame(11);
  const game: GameState = {
    ...g,
    unity: setting.unity,
    learned: rt.learned,
    tools: setting.tools,
    members: g.members.map((m) => ({ ...m, practice })),
    explored: rt.explored,
    timber: rt.timber,
    stock: rt.stock,
    design: rt.design,
    built: rt.built,
    passed: rt.passed,
    fields: rt.fields.map((f) => ({ hex: f.hex, sown: f.sown, tended: f.tended })),
    ...gameExtra,
  };
  return { rt, game };
}

/**
 * What tier 1 gives these members for a season with these orders, with the travel and plan factors set
 * aside, times the tick engine's own factor for each task (RT_WORK_FACTOR, the lead's balance of step
 * 22b; a hauler's load has none): what a season of work in ticks gives.
 */
export function tier1(game: GameState, orders: Partial<Record<MemberId, Order>>): number {
  const result = doWork(game, { ...NO_PLAN, orders });
  let sum = 0;
  for (const [m, o] of Object.entries(orders)) {
    const out = result.outputs.find((x) => x.member === m && x.task === (o.task as TaskId));
    const e = result.effective[m as MemberId];
    if (e.order.task !== o.task) throw new Error(`tier 1 refused ${o.task}: ${JSON.stringify(result.report.find((r) => r.id === 'order_refused'))}`);
    sum += o.task === 'haul' ? (out?.amount ?? 0) : ((out?.amount ?? 0) * RT_WORK_FACTOR[o.task as TaskId]) / travelFactor(e.cost);
  }
  return sum;
}

/** Members standing at a hex in a role, with a zone at its centre where the role has one. */
export function standing(state: RtState, hex: number, role: RtMember['role'], ids: MemberId[], zone = true): RtState {
  return withMembers(state, Object.fromEntries(ids.map((id) => [id, { where: at(hex), role, zone: zone ? centreOf(hex) : null }])));
}

/** The pile on a hex (an empty one where there is none). */
export const pileOf = (s: RtState, hex: number) => s.piles.find((p) => p.hex === hex) ?? { hex, logs: 0, rawTar: 0 };

/** Only the members' part of `count` ticks: no season's end (no eating, spoilage, regrowth or clearing), the tick not advanced. */
export function membersOnly(state: RtState, count: number): RtState {
  let s = state;
  for (let i = 0; i < count; i++) s = membersTick(s);
  return s;
}
