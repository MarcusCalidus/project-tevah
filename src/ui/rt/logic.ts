/**
 * What the play screen of the game in real time says, without the DOM: each part of the screen asks here for its lines as keys (`Said`),
 * so that a unit test reads them for a given view and clock. Nothing here works out a rule of the game: every fact comes from the player's
 * view, the clock, the events or the controller's answers, and is only put into words.
 */
import type { ClockView, Pause, TickedEvent } from '../../app/rt-interface.ts';
import { FAILURE_HEADLINE_KEY, memberKey, regionInKey, sectionKey, seasonKey, skillKey, stageKey, toolConditionKey, toolSetKey, unityKey } from '../../i18n/keys.ts';
import { rtCargoKey, rtDoingKey, rtEventTitleKey, rtRoleKey, rtWhyKey } from '../../i18n/rt-keys.ts';
import { EVENT_IDS } from '../../sim/index.ts';
import type { EventId, MemberId, RegionId, RtEvent, RtEventId, RtView, RtViewMember, SeasonId, SectionId, SkillId, StageId, ToolCondition, ToolSet, UnityWord } from '../../sim/index.ts';
import { activityOf } from './activity.ts';
import type { ActivityId } from './activity.ts';
import { pauseKey, said } from './keys.ts';
import type { Said } from './keys.ts';

/** A parameter of an event, as a string (the simulation's parameters are ids and numbers). */
const param = (event: RtEvent, name: string): string => String(event.params[name] ?? '');

/** Whether an event is one of the season engine's, whose texts are content items (`describeEvent`). */
export const isTextEvent = (event: RtEvent): event is RtEvent & { readonly id: EventId } => (EVENT_IDS as readonly string[]).includes(event.id);

// ---------------------------------------------------------------- Why the game is paused

/** Why the game stopped, for one cause: the event's heading, the alert's region, the failure's headline where the cause has one. */
export function pauseLine(pause: Pause): Said {
  const key = pauseKey(pause.cause);
  switch (pause.cause) {
    case 'event':
      return said(key, { title: said(pause.event ? rtEventTitleKey(pause.event.id) : 'ui.rt.event.design_needed') });
    case 'alert':
      return said(key, { region_in: said(regionInKey((pause.event ? param(pause.event, 'region') : 'home_valley') as RegionId)) });
    case 'failure':
      return said(key, { headline: said(FAILURE_HEADLINE_KEY) });
    default:
      return said(key);
  }
}

/** What stopped the game last (the list keeps them in order), or null while it runs. */
export function latestPause(clock: ClockView): Pause | null {
  return clock.running ? null : (clock.pausedBy[clock.pausedBy.length - 1] ?? null);
}

// ---------------------------------------------------------------- The time bar

export type SeasonPart = 'early' | 'middle' | 'late';

export interface TimeModel {
  readonly running: boolean;
  readonly speed: 1 | 2 | 4;
  /** Why it is paused, or null while it runs (the bar never says that time passes). */
  readonly paused: Said | null;
  readonly season: SeasonId;
  readonly year: number;
  /** How far the season has run, from the view: 0 to 1. */
  readonly share: number;
  readonly part: SeasonPart;
  /** The season, the year and how far the season has run, in one line (for the medal's name). */
  readonly calendar: Said;
}

const PART_KEYS = { early: 'ui.rt.time.season_early', middle: 'ui.rt.time.season_middle', late: 'ui.rt.time.season_late' } as const;

export function timeModel(view: Pick<RtView, 'season' | 'year' | 'seasonTicks' | 'seasonLength'>, clock: ClockView): TimeModel {
  const share = view.seasonLength > 0 ? Math.min(1, Math.max(0, view.seasonTicks / view.seasonLength)) : 0;
  const part: SeasonPart = share < 1 / 3 ? 'early' : share < 2 / 3 ? 'middle' : 'late';
  const last = latestPause(clock);
  return {
    running: clock.running,
    speed: clock.speed,
    paused: last ? pauseLine(last) : null,
    season: view.season,
    year: view.year,
    share,
    part,
    calendar: said('ui.rt.time.calendar', { year: view.year, season: said(seasonKey(view.season)), progress: said(PART_KEYS[part]) }),
  };
}

// ---------------------------------------------------------------- A member's tile

export type MarkId = 'carrying' | 'recalled' | 'cut_off' | 'alert';

export interface Mark {
  readonly id: MarkId;
  readonly line: Said;
}

export interface TileModel {
  readonly name: Said;
  readonly role: Said;
  /** What the member is doing. */
  readonly doing: Said;
  /** Why, where they wait, go home or have nothing to do; null when the doing says it all. */
  readonly why: Said | null;
  /** The symbol beside the portrait: chosen from the same doing and role as the words above (activity.ts). */
  readonly activity: ActivityId;
  readonly marks: readonly Mark[];
}

/** The open alerts that name this member (rules section 11: one list for the notice, the pause and the recall). */
export function alertsNaming(view: Pick<RtView, 'alerts'>, member: MemberId): readonly RegionId[] {
  return view.alerts.filter((alert) => alert.members.includes(member)).map((alert) => alert.region);
}

export const doingLine = (member: Pick<RtViewMember, 'doing'>): Said => said(rtDoingKey(member.doing));

export const whyLine = (member: Pick<RtViewMember, 'why'>): Said | null => (member.why ? said(rtWhyKey(member.why)) : null);

export function tileModel(member: RtViewMember, view: Pick<RtView, 'alerts'>): TileModel {
  const marks: Mark[] = [];
  if (member.load) marks.push({ id: 'carrying', line: said('ui.rt.mark.carrying', { cargo: said(rtCargoKey(member.load.cargo)) }) });
  if (member.recalled) marks.push({ id: 'recalled', line: said('ui.rt.mark.recalled') });
  if (member.cutOff) marks.push({ id: 'cut_off', line: said('ui.rt.mark.cut_off') });
  const region = alertsNaming(view, member.id)[0];
  if (region !== undefined) marks.push({ id: 'alert', line: said('ui.rt.mark.in_danger', { region_in: said(regionInKey(region)) }) });
  return { name: said(memberKey(member.id)), role: said(rtRoleKey(member.role)), doing: doingLine(member), why: whyLine(member), activity: activityOf(member), marks };
}

// ---------------------------------------------------------------- An event in one line

/** One event as a line of a notice or of the season's panel, and what it is about (so that each kind is said once), or null: not told so. */
export interface EventLine {
  /** The kind and what it is about: two events with the same `kind` are said once. */
  readonly kind: string;
  readonly line: Said;
  /** The line is the event's heading (the event has no line of its own): a notice shows it once, as its heading. */
  readonly titleOnly?: true;
}

type Builder = (event: RtEvent) => EventLine | null;

const titled =
  (id: EventId | RtEventId): Builder =>
  () => ({ kind: id, line: said(rtEventTitleKey(id)), titleOnly: true });
const fixed =
  (id: string, key: Said['key']): Builder =>
  () => ({ kind: id, line: said(key) });
const region =
  (id: string, key: Said['key']): Builder =>
  (event) => ({ kind: `${id}:${param(event, 'region')}`, line: said(key, { region_in: said(regionInKey(param(event, 'region') as RegionId)) }) });

/**
 * Every event of either engine. Several responses to a warning in one season are one line, and nothing is counted (CONTRIBUTING
 * section 2): no line carries how many visits, evenings, prayers or places there were.
 */
const EVENT_LINES: Readonly<Record<EventId | RtEventId, Builder>> = {
  // The commission is read at the start, in its own panel.
  commission: () => null,
  worship: fixed('worship', 'ui.rt.season.worship'),
  warn_response: fixed('warn_response', 'ui.rt.season.warned'),
  settlement_ridicule: fixed('settlement_ridicule', 'ui.rt.season.settlement_ridicule'),
  disagreement: fixed('disagreement', 'ui.rt.season.disagreement'),
  disagreement_resolved: fixed('disagreement_resolved', 'ui.rt.season.disagreement_resolved'),
  nephilim_event_1: titled('nephilim_event_1'),
  nephilim_event_2: titled('nephilim_event_2'),
  nephilim_event_3: titled('nephilim_event_3'),
  nephilim_event_4: titled('nephilim_event_4'),
  lamech_death: titled('lamech_death'),
  warn_reminder: titled('warn_reminder'),
  smith_offer: titled('smith_offer'),
  complete: titled('complete'),
  region_threatened: region('region_threatened', 'ui.report.region_threatened'),
  region_unsafe: region('region_unsafe', 'ui.report.region_unsafe'),
  region_safe: region('region_safe', 'ui.report.region_safe'),
  stage_finished: (event) => ({ kind: `stage_finished:${param(event, 'stage')}`, line: said('ui.report.stage_finished', { stage: said(stageKey(param(event, 'stage') as StageId)) }) }),
  section_passed: (event) => ({ kind: `section_passed:${param(event, 'section')}`, line: said('ui.report.section_passed', { section: said(sectionKey(param(event, 'section') as SectionId)) }) }),
  design_needed: (event) => ({ kind: `design_needed:${param(event, 'section')}`, line: said('ui.plan.design_needed', { section: said(sectionKey(param(event, 'section') as SectionId)) }) }),
  skill_learned: (event) => ({ kind: `skill_learned:${param(event, 'skill')}`, line: said('ui.report.skill_learned', { skill: said(skillKey(param(event, 'skill') as SkillId)) }) }),
  tools_worn: (event) => ({
    kind: `tools_worn:${param(event, 'set')}`,
    line: said('ui.report.tools_worn', { set: said(toolSetKey(param(event, 'set') as ToolSet)), condition: said(toolConditionKey(param(event, 'condition') as ToolCondition)) }),
  }),
  tools_repaired: (event) => ({ kind: `tools_repaired:${param(event, 'set')}`, line: said('ui.rt.season.tools_repaired', { set: said(toolSetKey(param(event, 'set') as ToolSet)) }) }),
  tools_unpaid: (event) => ({ kind: `tools_unpaid:${param(event, 'set')}`, line: said('ui.rt.season.tools_unpaid', { set: said(toolSetKey(param(event, 'set') as ToolSet)) }) }),
  explored: fixed('explored', 'ui.rt.season.explored'),
  unity_word: (event) => ({ kind: 'unity_word', line: said('ui.report.unity_word', { word: said(unityKey(param(event, 'word') as UnityWord)) }) }),
};

/** One event in a line, or null when it is not told in a line (an unknown id from a newer engine, the commission). */
export function eventLine(event: RtEvent): EventLine | null {
  const build = (EVENT_LINES as Readonly<Record<string, Builder>>)[event.id];
  return build ? build(event) : null;
}

/**
 * The season in a few lines (decision 201): what the season that just ended told, each kind once, in the order the kinds came. Where a
 * kind was told more than once (two words of unity), the last is the one that holds.
 */
export function seasonLines(events: readonly TickedEvent[]): readonly Said[] {
  const lines = new Map<string, Said>();
  for (const { event } of events) {
    const found = eventLine(event);
    // A kind keeps the place where it was first told, and the words it was told last.
    if (found) lines.set(found.kind, found.line);
  }
  return [...lines.values()];
}
