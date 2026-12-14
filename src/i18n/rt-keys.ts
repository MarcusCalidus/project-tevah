/**
 * From the ids of the engine in real time (docs/rtwp-rules.md) to translation keys, in the typed-table pattern of `keys.ts`: every
 * table is a `Record` over an id list of the simulation, so an id added there without a line here is a type error, and
 * `npm run strings` finds every key. The controller's own ids (pause causes, its refusals, the saving status) are in
 * `src/ui/rt/keys.ts`, since this layer may not import the controller's interface.
 */
import type {
  DesignRefusal,
  EventId,
  RtDoingId,
  RtEventId,
  RtFocusRefusal,
  RtGatheringStage,
  RtLoadCargo,
  RtOrderKind,
  RtOrderRefusal,
  RtOrderStage,
  RtOrderWait,
  RtRecallRefusal,
  RtRoleId,
  RtRoleRefusal,
  RtRoutineRefusal,
  RtStayStage,
  RtWhyId,
  OutlookResource,
  TaskId,
} from '../sim/index.ts';
import { designRefusalKey, orderKey } from './keys.ts';
import type { TextKey } from './index.ts';

/** Ids that only a programming error can cause share one plain line (as in `src/ui/controller-keys.ts`). */
const INTERNAL: TextKey = 'ui.controller_refusal.internal';

// ---------------------------------------------------------------- Roles

const ROLE_KEYS: Readonly<Record<RtRoleId, TextKey>> = {
  feller: 'ui.rt.role.feller',
  hauler: 'ui.rt.role.hauler',
  hewer: 'ui.rt.role.hewer',
  joiner: 'ui.rt.role.joiner',
  tar_gatherer: 'ui.rt.role.tar_gatherer',
  pitch_worker: 'ui.rt.role.pitch_worker',
  farmer: 'ui.rt.role.farmer',
  storekeeper: 'ui.rt.role.storekeeper',
};
/** A role in a word; `null` (no role: the member stays at home) has a word too. */
export const rtRoleKey = (role: RtRoleId | null): TextKey => (role === null ? 'ui.rt.role.none' : ROLE_KEYS[role]);

const ROLE_HINT_KEYS: Readonly<Record<RtRoleId, TextKey>> = {
  feller: 'ui.rt.role_hint.feller',
  hauler: 'ui.rt.role_hint.hauler',
  hewer: 'ui.rt.role_hint.hewer',
  joiner: 'ui.rt.role_hint.joiner',
  tar_gatherer: 'ui.rt.role_hint.tar_gatherer',
  pitch_worker: 'ui.rt.role_hint.pitch_worker',
  farmer: 'ui.rt.role_hint.farmer',
  storekeeper: 'ui.rt.role_hint.storekeeper',
};
/** What a role does, in one short line. */
export const rtRoleHintKey = (role: RtRoleId | null): TextKey => (role === null ? 'ui.rt.role_hint.none' : ROLE_HINT_KEYS[role]);

// ---------------------------------------------------------------- What a member is doing, and why

const DOING_KEYS: Readonly<Record<RtDoingId, TextKey>> = {
  idle: 'ui.rt.doing.idle',
  walk_home: 'ui.rt.doing.walk_home',
  walk_to_work: 'ui.rt.doing.walk_to_work',
  walk_to_pile: 'ui.rt.doing.walk_to_pile',
  carry: 'ui.rt.doing.carry',
  fell: 'ui.rt.doing.fell',
  hew: 'ui.rt.doing.hew',
  join: 'ui.rt.doing.join',
  gather_tar: 'ui.rt.doing.gather_tar',
  boil_tar: 'ui.rt.doing.boil_tar',
  coat: 'ui.rt.doing.coat',
  sow: 'ui.rt.doing.sow',
  tend: 'ui.rt.doing.tend',
  reap: 'ui.rt.doing.reap',
  store: 'ui.rt.doing.store',
  walk_to_errand: 'ui.rt.doing.walk_to_errand',
  warn: 'ui.rt.doing.warn',
  worship: 'ui.rt.doing.worship',
  rest: 'ui.rt.doing.rest',
  talk: 'ui.rt.doing.talk',
  comfort: 'ui.rt.doing.comfort',
  hurry_home: 'ui.rt.doing.hurry_home',
};
export const rtDoingKey = (doing: RtDoingId): TextKey => DOING_KEYS[doing];

const WHY_KEYS: Readonly<Record<RtWhyId, TextKey>> = {
  no_role: 'ui.rt.why.no_role',
  no_way: 'ui.rt.why.no_way',
  zone_unsafe: 'ui.rt.why.zone_unsafe',
  zone_threatened: 'ui.rt.why.zone_threatened',
  no_timber: 'ui.rt.why.no_timber',
  no_pile: 'ui.rt.why.no_pile',
  no_logs: 'ui.rt.why.no_logs',
  no_beams: 'ui.rt.why.no_beams',
  no_raw_tar: 'ui.rt.why.no_raw_tar',
  no_pitch: 'ui.rt.why.no_pitch',
  design_not_set: 'ui.rt.why.design_not_set',
  skill_missing: 'ui.rt.why.skill_missing',
  not_timber_stage: 'ui.rt.why.not_timber_stage',
  not_coating_stage: 'ui.rt.why.not_coating_stage',
  fields_need_nothing: 'ui.rt.why.fields_need_nothing',
  fields_out_of_reach: 'ui.rt.why.fields_out_of_reach',
  stores_full: 'ui.rt.why.stores_full',
  larder_low: 'ui.rt.why.larder_low',
  called_home: 'ui.rt.why.called_home',
  talk_called: 'ui.rt.why.talk_called',
  comfort_called: 'ui.rt.why.comfort_called',
  cut_off: 'ui.rt.why.cut_off',
  recalled: 'ui.rt.why.recalled',
};
export const rtWhyKey = (why: RtWhyId): TextKey => WHY_KEYS[why];

const CARGO_KEYS: Readonly<Record<RtLoadCargo, TextKey>> = {
  logs: 'ui.rt.cargo.logs',
  raw_tar: 'ui.rt.cargo.raw_tar',
  food: 'ui.rt.cargo.food',
};
/** What a member carries, as it stands in "Carrying {cargo}". */
export const rtCargoKey = (cargo: RtLoadCargo): TextKey => CARGO_KEYS[cargo];

// ---------------------------------------------------------------- Direct orders

const ORDER_KIND_KEYS: Readonly<Record<RtOrderKind, TextKey>> = {
  warn: 'ui.order.warn',
  visit_smith: 'ui.order.visit_smith',
  explore: 'ui.order.explore',
};
export const rtOrderKindKey = (kind: RtOrderKind): TextKey => ORDER_KIND_KEYS[kind];

const ORDER_STAGE_KEYS: Readonly<Record<RtOrderStage, TextKey>> = {
  waiting: 'ui.rt.order_stage.waiting',
  going: 'ui.rt.order_stage.going',
  there: 'ui.rt.order_stage.there',
  returning: 'ui.rt.order_stage.returning',
};
export const rtOrderStageKey = (stage: RtOrderStage): TextKey => ORDER_STAGE_KEYS[stage];

const ORDER_WAIT_KEYS: Readonly<Record<RtOrderWait, TextKey>> = {
  family_home: 'ui.rt.order_wait.family_home',
  back_too_late: 'ui.rt.order_wait.back_too_late',
  no_way: 'ui.rt.order_wait.no_way',
};
export const rtOrderWaitKey = (wait: RtOrderWait): TextKey => ORDER_WAIT_KEYS[wait];

// ---------------------------------------------------------------- Refusals

const ROLE_REFUSAL_KEYS: Readonly<Record<RtRoleRefusal, TextKey>> = {
  invalid_value: INTERNAL,
  skill_missing: 'ui.refusal.skill_missing',
  compartments_not_built: 'ui.refusal.compartments_not_built',
  // The interface offers a zone only to a member with a role.
  no_role: INTERNAL,
  zone_needed: 'ui.rt.role_refusal.zone_needed',
  // The interface offers no zone for a role that works at the ark site or at home.
  zone_not_used: INTERNAL,
  zone_empty: 'ui.rt.role_refusal.zone_empty',
  unexplored: 'ui.refusal.unexplored',
  region_unsafe: 'ui.refusal.region_unsafe',
  region_threatened: 'ui.rt.refusal.region_threatened',
};
/** Why a role or a zone is refused (`checkRole`, `set_role`, `set_zone`). */
export const rtRoleRefusalKey = (reason: RtRoleRefusal): TextKey => ROLE_REFUSAL_KEYS[reason];

const ORDER_REFUSAL_KEYS: Readonly<Record<RtOrderRefusal, TextKey>> = {
  invalid_value: INTERNAL,
  // The interface offers only settlements for a warning and a visit to the smith.
  not_a_settlement: INTERNAL,
  no_smith: 'ui.refusal.no_smith',
  nothing_to_repair: 'ui.refusal.nothing_to_repair',
  set_on_its_way: 'ui.rt.refusal.set_on_its_way',
  water: 'ui.rt.refusal.water',
  deep_unexplored: 'ui.rt.refusal.deep_unexplored',
  unexplored: 'ui.refusal.unexplored',
  region_unsafe: 'ui.refusal.region_unsafe',
  region_threatened: 'ui.rt.refusal.region_threatened',
  no_way: 'ui.refusal.path_blocked',
};
/** Why a direct order is refused (`checkOrder`, `order`). */
export const rtOrderRefusalKey = (reason: RtOrderRefusal): TextKey => ORDER_REFUSAL_KEYS[reason];

const RECALL_REFUSAL_KEYS: Readonly<Record<RtRecallRefusal, TextKey>> = {
  invalid_value: INTERNAL,
  no_alert: 'ui.rt.refusal.no_alert',
  at_home: 'ui.rt.refusal.at_home',
};
export const rtRecallRefusalKey = (reason: RtRecallRefusal): TextKey => RECALL_REFUSAL_KEYS[reason];

const ROUTINE_REFUSAL_KEYS: Readonly<Record<RtRoutineRefusal, TextKey>> = {
  invalid_value: INTERNAL,
  no_disagreement: 'ui.controller_refusal.talk_not_possible',
  talk_under_way: 'ui.rt.refusal.talk_under_way',
  comfort_not_possible: 'ui.controller_refusal.comfort_not_possible',
};
export const rtRoutineRefusalKey = (reason: RtRoutineRefusal): TextKey => ROUTINE_REFUSAL_KEYS[reason];

const FOCUS_REFUSAL_KEYS: Readonly<Record<RtFocusRefusal, TextKey>> = {
  invalid_value: INTERNAL,
  already_learned: 'ui.rt.refusal.already_learned',
  earlier_skill_missing: 'ui.controller_refusal.skill_not_focusable',
};
export const rtFocusRefusalKey = (reason: RtFocusRefusal): TextKey => FOCUS_REFUSAL_KEYS[reason];

/** The simulation's actions, by which table their refusal is read (several tables share an id such as `invalid_value`). */
export type RtRefusalTable = 'role' | 'order' | 'recall' | 'routine' | 'focus' | 'design';

/** Why one of the simulation's actions was refused, read in the table of that action. */
export function rtActRefusalKey(table: RtRefusalTable, reason: string): TextKey {
  const pick = <T extends string>(record: Readonly<Record<T, TextKey>>): TextKey => (record as Readonly<Record<string, TextKey>>)[reason] ?? INTERNAL;
  switch (table) {
    case 'role':
      return pick(ROLE_REFUSAL_KEYS);
    case 'order':
      return pick(ORDER_REFUSAL_KEYS);
    case 'recall':
      return pick(RECALL_REFUSAL_KEYS);
    case 'routine':
      return pick(ROUTINE_REFUSAL_KEYS);
    case 'focus':
      return pick(FOCUS_REFUSAL_KEYS);
    case 'design':
      return reason === 'section_locked' || reason === 'invalid_value' ? designRefusalKey(reason as DesignRefusal) : INTERNAL;
  }
}

// ---------------------------------------------------------------- The routine

const STAY_KEYS: Readonly<Record<RtStayStage, TextKey | null>> = {
  none: null,
  called: 'ui.rt.stay.called',
  gathered: 'ui.rt.stay.gathered',
  put_off: 'ui.rt.stay.put_off',
  evening: 'ui.rt.stay.evening',
  rest: 'ui.rt.stay.rest',
};
/** Where the family's coming home stands, or null while nothing is under way. */
export const rtStayKey = (stage: RtStayStage): TextKey | null => STAY_KEYS[stage];

const TALK_KEYS: Readonly<Record<RtGatheringStage, TextKey | null>> = {
  called: 'ui.rt.gathering.talk_called',
  together: 'ui.rt.gathering.talk_together',
  // Talking ends when it is done; the view then has no talk.
  done: null,
  put_off: 'ui.rt.gathering.talk_put_off',
};
const COMFORT_KEYS: Readonly<Record<RtGatheringStage, TextKey | null>> = {
  called: 'ui.rt.gathering.comfort_called',
  together: 'ui.rt.gathering.comfort_together',
  done: null,
  put_off: 'ui.rt.gathering.comfort_put_off',
};
/** Where talking a disagreement through, or comforting one another, stands; null when there is nothing to say. */
export const rtGatheringKey = (kind: 'talk' | 'comfort', stage: RtGatheringStage): TextKey | null => (kind === 'talk' ? TALK_KEYS : COMFORT_KEYS)[stage];

// ---------------------------------------------------------------- Events

/**
 * The heading of every event of either engine, as a notice or a panel names it. The season engine's events keep the titles of their
 * texts (content items); the events of the engine in real time get a short heading of the interface.
 */
const EVENT_TITLE_KEYS: Readonly<Record<EventId | RtEventId, TextKey>> = {
  commission: 'event.commission.title',
  worship: 'worship.title',
  warn_response: 'ui.event.warn_response.title',
  settlement_ridicule: 'event.settlement_ridicule.title',
  disagreement: 'event.disagreement.title',
  disagreement_resolved: 'event.disagreement_resolved.title',
  nephilim_event_1: 'event.nephilim_event_1.title',
  nephilim_event_2: 'event.nephilim_event_2.title',
  nephilim_event_3: 'event.nephilim_event_3.title',
  nephilim_event_4: 'event.nephilim_event_4.title',
  lamech_death: 'event.lamech_death.title',
  warn_reminder: 'event.warn_reminder.title',
  smith_offer: 'event.smith_offer.title',
  complete: 'event.complete.title',
  region_threatened: 'ui.rt.event.region_threatened',
  region_unsafe: 'ui.rt.event.region_unsafe',
  region_safe: 'ui.rt.event.region_safe',
  stage_finished: 'ui.rt.event.stage_finished',
  section_passed: 'ui.rt.event.section_passed',
  design_needed: 'ui.rt.event.design_needed',
  skill_learned: 'ui.rt.event.skill_learned',
  tools_worn: 'ui.rt.event.tools',
  tools_repaired: 'ui.rt.event.tools',
  tools_unpaid: 'ui.rt.event.tools',
  explored: 'ui.rt.event.explored',
  unity_word: 'ui.rt.event.unity',
};
export const rtEventTitleKey = (id: EventId | RtEventId): TextKey => EVENT_TITLE_KEYS[id];

// ---------------------------------------------------------------- What a role brings in a season (step 29d)

/**
 * The tasks that are the work a role is named for, as the names of the two stand to each other: a pitch worker's own work is boiling and
 * coating, a joiner's joining. It decides only whether the line of a role's season names its tasks: where the season's work holds a task that
 * is not among these (a joiner who hews, a feller who hauls, a farmer who stores), the line says what the work is. A naming of the interface,
 * no rule of the game; the simulation does not tell it (reported at step 29d).
 */
const ROLE_OWN_TASKS: Readonly<Record<RtRoleId, readonly TaskId[]>> = {
  feller: ['fell'],
  hauler: ['haul'],
  hewer: ['hew'],
  joiner: ['join'],
  tar_gatherer: ['gather_tar'],
  pitch_worker: ['boil_tar', 'coat'],
  farmer: ['farm'],
  storekeeper: ['store'],
};
export const rtRoleOwnTasks = (role: RtRoleId): readonly TaskId[] => ROLE_OWN_TASKS[role];

/** A task's name in the line of a role's season: the names of the orders, which stand without an article. */
export const rtBringsTaskKey = (task: TaskId): TextKey => orderKey(task);

/**
 * One amount of a season's work in words ("{amount} beams"), by what it is and whether the season gives it or takes it: the crop is
 * "expected" where a season gives it (sowing and tending add to what the fields will bring) and plainly "crop" where the harvest takes it from
 * the field. `null`: nothing of the roles' work names it (an order's explored land, a set repaired, a skill's points).
 */
const GIVEN_KEYS: Readonly<Record<OutlookResource, TextKey | null>> = {
  logs: 'ui.rt.brings.res.logs',
  beams: 'ui.rt.brings.res.beams',
  raw_tar: 'ui.rt.brings.res.raw_tar',
  pitch: 'ui.rt.brings.res.pitch',
  larder: 'ui.rt.brings.res.larder',
  stores: 'ui.rt.brings.res.stores',
  pile_logs: 'ui.rt.brings.res.pile_logs',
  pile_raw_tar: 'ui.rt.brings.res.pile_raw_tar',
  timber: 'ui.rt.brings.res.timber',
  sown: 'ui.rt.brings.res.sown',
  tended: 'ui.rt.brings.res.tended',
  crop: 'ui.rt.brings.res.crop_expected',
  explored: null,
  stage: 'ui.rt.brings.res.stage',
  tools_repaired: null,
  skill_points: null,
};
export const rtBringsGivenKey = (resource: OutlookResource): TextKey | null => GIVEN_KEYS[resource];
export const rtBringsTakenKey = (resource: OutlookResource): TextKey | null => (resource === 'crop' ? 'ui.rt.brings.res.crop' : GIVEN_KEYS[resource]);
