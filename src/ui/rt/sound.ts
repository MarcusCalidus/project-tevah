/**
 * What the interface of the game in real time tells the sound (step 30), worked out without the DOM: which screen stands, which texts stand
 * on it (content ids), the stage being built, and the happenings, taken from the controller's events and from nothing else. Ids only, never
 * words. What is heard for them is the sound's to decide (`src/app/sound/realtime.ts`).
 */
import type { Happening, HappeningId, HeldFailure, RtController, RtControllerAction, RtSoundSituation, ShortSound, TickedEvent } from '../../app/rt-interface.ts';
import type { EventId, RtEvent, RtEventId, RtOrder, RtView, RtViewOrder } from '../../sim/index.ts';
import { contentIdOfEvent } from '../play/logic.ts';
import { START_INSTRUCTIONS, instructionBlock } from '../play/places.ts';
import { isTextEvent } from './logic.ts';
import type { RtScreenName } from './shell-logic.ts';

/**
 * The happening each event of the simulation is, where it is one. A region that comes under threat is one only when its alert concerns a
 * member; a region that becomes unsafe is none (its alert has sounded for whoever it concerned; a member caught there is a failure).
 */
const HAPPENING_OF: Readonly<Partial<Record<EventId | RtEventId, HappeningId>>> = {
  stage_finished: 'stage_finished',
  region_threatened: 'alert',
  worship: 'evening',
  warn_response: 'warned',
  tools_repaired: 'smith',
  tools_unpaid: 'smith',
  lamech_death: 'lamech_death',
  skill_learned: 'skill_learned',
};

/** The happenings among the events, in the order they came, each with its tick (the sound hears each once). */
export function happeningsOf(events: readonly TickedEvent[]): readonly Happening[] {
  const out: Happening[] = [];
  for (const { tick, event } of events) {
    const id = (HAPPENING_OF as Readonly<Record<string, HappeningId | undefined>>)[event.id];
    if (id === undefined) continue;
    // An alert that concerns nobody has no piece (it is a notice at the edge only).
    if (id === 'alert' && event.params['concerns'] !== true) continue;
    out.push(id === 'stage_finished' ? { id, tick, stage: String(event.params['stage'] ?? '') } : { id, tick });
  }
  return out;
}

export interface SoundInputs {
  /** The title stands: no game, or a game loaded and not yet continued. */
  readonly title: boolean;
  /** The screen the shell shows. */
  readonly shown: RtScreenName;
  /** A failure is held, or the ark is complete. */
  readonly status: 'no_campaign' | 'playing' | 'failed' | 'complete';
  /** The content ids of what the play screen shows now (its panel), read only while it is in view. */
  readonly playTexts: readonly string[];
  /** The content id of the text a screen over the game shows (the design's instruction panel, the closing's page), or null. */
  readonly sideText: string | null;
  readonly view: Pick<RtView, 'tick' | 'currentStage' | 'stages'> | null;
  /** The events of the season that just ended and of the running one, in order (`seasonEvents()`). */
  readonly events: readonly TickedEvent[];
}

/** The situation for the sound (`RtSoundSituation`), from what the shell knows. */
export function rtSoundSituation(inputs: SoundInputs): RtSoundSituation {
  const { title, shown, view } = inputs;
  const onPlay = shown === 'play' || shown === 'complete';
  const texts = title ? [] : shown === 'play' ? inputs.playTexts : inputs.sideText !== null && (shown === 'design' || shown === 'complete') ? [inputs.sideText] : [];
  return {
    screen: title ? 'title' : onPlay ? 'play' : 'cover',
    texts,
    ...(shown === 'notes' ? { notes: true } : {}),
    ...(inputs.status === 'failed' || inputs.status === 'complete' ? { phase: inputs.status } : {}),
    ...(view ? { build: { id: view.currentStage, stages: view.stages.map((stage) => ({ built: stage.built, finished: stage.finished })) }, tick: view.tick } : {}),
    happenings: happeningsOf(inputs.events),
  };
}

/** What the shell knows of the screen: the rest is read from the controller. */
export interface ShellSight {
  readonly title: boolean;
  readonly shown: RtScreenName;
  readonly playTexts: readonly string[];
  readonly sideText: string | null;
}

/** The situation for the sound from the controller (its status, view and events, never the state; not its speed) and what the shell shows. */
export function situationOf(controller: Pick<RtController, 'status' | 'seasonEvents' | 'view'>, sight: ShellSight): RtSoundSituation {
  const events = controller.seasonEvents();
  return rtSoundSituation({ ...sight, status: controller.status().kind, view: controller.view(), events: [...events.ended, ...events.running] });
}

/** Whether the order a member carries out (as the view shows it) is the one given (the same kind, place and sets). */
function sameOrder(now: RtViewOrder | null | undefined, given: RtOrder): boolean {
  if (!now || now.kind !== given.kind) return false;
  switch (given.kind) {
    case 'warn':
      return now.settlement === given.settlement;
    case 'visit_smith':
      return now.settlement === given.settlement && [...now.sets].sort().join() === [...given.sets].sort().join();
    case 'explore':
      return now.point?.x === given.x && now.point.y === given.y;
  }
}

/**
 * Whether an action that was taken gives the stroke for an order (reading 9 of the guide, in real time): a role, a work zone or a
 * direct order that is new, and a recall (a direct order of rules section 6) of somebody not recalled already. None for the same role,
 * zone or order given again, for an order taken back, for a recall of members who are all recalled already, or for anything else.
 */
export function orderStroke(action: RtControllerAction, before: Pick<RtView, 'members' | 'alerts'> | null): boolean {
  const member = 'member' in action && typeof action.member === 'string' ? before?.members.find((m) => m.id === action.member) : undefined;
  const sameZone = (zone: { readonly x: number; readonly y: number } | null | undefined): boolean =>
    zone === undefined || (zone === null ? member?.zone === null : member?.zone?.x === zone.x && member.zone.y === zone.y);
  switch (action.type) {
    case 'set_role':
      return !(member && member.role === action.role && sameZone(action.zone) && member.order === null);
    case 'set_zone':
      return !(member && sameZone(action.zone));
    case 'order':
      return action.order !== null && !sameOrder(member?.order, action.order);
    case 'recall': {
      // Those it reaches: the members named, or those of the region's alert (everybody in danger from it).
      const named = action.members ?? before?.alerts.find((alert) => alert.region === action.region)?.members;
      if (!before || !named) return true;
      return named.some((id) => before.members.find((m) => m.id === id)?.recalled !== true);
    }
    default:
      return false;
  }
}

/** What `panelTexts` reads of a panel of the play screen (`Panel` in `panels.ts`). */
export type PanelShown =
  | { readonly kind: 'commission' }
  | { readonly kind: 'event'; readonly event: RtEvent }
  | { readonly kind: 'reading'; readonly event: TickedEvent }
  | { readonly kind: 'failure'; readonly held: HeldFailure }
  | { readonly kind: 'question' | 'season' };

/** The content ids of the commission's pages in their order, as `commissionSteps` in `panels.ts` shows them: its opening text, then the instruction panels. */
export function commissionTexts(): readonly string[] {
  return [contentIdOfEvent({ id: 'commission', params: {} }), ...START_INSTRUCTIONS.filter((id) => instructionBlock(id) !== null)];
}

/** The content ids of the texts a panel of the play screen shows: the commission's page that stands, an event's text, a text a notice opened, a failure. */
export function panelTexts(panel: PanelShown | null, commissionStep: number): readonly string[] {
  if (!panel) return [];
  switch (panel.kind) {
    case 'commission': {
      const steps = commissionTexts();
      const id = steps[Math.min(commissionStep, steps.length - 1)];
      return id ? [id] : [];
    }
    case 'event':
      return isTextEvent(panel.event) ? [contentIdOfEvent(panel.event)] : [];
    case 'reading':
      return isTextEvent(panel.event.event) ? [contentIdOfEvent(panel.event.event)] : [];
    case 'failure':
      return [`failure.${panel.held.failure.id}`];
    default:
      return [];
  }
}

/** The screens over the game that open and close with a short sound, as on the turn-based page. */
const PANEL_SCREENS: ReadonlySet<RtScreenName> = new Set(['skills', 'menu', 'restore']);

/**
 * The short sound for a change of screen: `sound.panel_open` when the skills, the menu or the earlier years are opened from the play
 * screen, `sound.panel_close` when one of them closes back to it. None over the title, none from one of them to another (the menu to the
 * options), and none for any other screen (the options, the design, the notes, the closing).
 */
export function panelSound(from: RtScreenName, to: RtScreenName, title: boolean): ShortSound | null {
  if (title) return null;
  if (from === 'play' && PANEL_SCREENS.has(to)) return 'sound.panel_open';
  if (PANEL_SCREENS.has(from) && to === 'play') return 'sound.panel_close';
  return null;
}
