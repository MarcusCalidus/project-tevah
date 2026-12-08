/**
 * What the interface of the game in real time tells the sound (step 30), worked out without the DOM: which screen stands, which texts stand
 * on it (content ids), the stage being built, and the happenings, taken from the controller's events and from nothing else. Ids only, never
 * words. What is heard for them is the sound's to decide (`src/app/sound/realtime.ts`).
 */
import type { Happening, HappeningId, HeldFailure, RtController, RtControllerAction, RtSoundSituation, Speed, TickedEvent } from '../../app/rt-interface.ts';
import type { EventId, RtEvent, RtEventId, RtView } from '../../sim/index.ts';
import { contentIdOfEvent } from '../play/logic.ts';
import { START_INSTRUCTIONS, instructionBlock } from '../play/places.ts';
import { isTextEvent } from './logic.ts';
import type { RtScreenName } from './shell-logic.ts';

/** The happening each event of the simulation is, where it is one. A region that comes under threat is one only when its alert concerns a member. */
const HAPPENING_OF: Readonly<Partial<Record<EventId | RtEventId, HappeningId>>> = {
  stage_finished: 'stage_finished',
  region_threatened: 'alert',
  region_unsafe: 'region_unsafe',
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
  readonly speed: Speed;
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
    speed: inputs.speed,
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

/** The situation for the sound from the controller (its status, view, clock and events, never the state) and what the shell shows. */
export function situationOf(controller: Pick<RtController, 'status' | 'seasonEvents' | 'view' | 'clock'>, sight: ShellSight): RtSoundSituation {
  const events = controller.seasonEvents();
  return rtSoundSituation({ ...sight, status: controller.status().kind, view: controller.view(), speed: controller.clock().speed, events: [...events.ended, ...events.running] });
}

/**
 * Whether an action that was taken gives the stroke for an order (reading 9 of the guide, in real time): a role, a work zone or a
 * direct order that is new, and a recall (a direct order of rules section 6). None for the same role and zone given again, for an order
 * taken back, or for anything else.
 */
export function orderStroke(action: RtControllerAction, before: Pick<RtView, 'members'> | null): boolean {
  const member = 'member' in action && typeof action.member === 'string' ? before?.members.find((m) => m.id === action.member) : undefined;
  const sameZone = (zone: { readonly x: number; readonly y: number } | null | undefined): boolean =>
    zone === undefined || (zone === null ? member?.zone === null : member?.zone?.x === zone.x && member.zone.y === zone.y);
  switch (action.type) {
    case 'set_role':
      return !(member && member.role === action.role && sameZone(action.zone) && member.order === null);
    case 'set_zone':
      return !(member && sameZone(action.zone));
    case 'order':
      return action.order !== null;
    case 'recall':
      return true;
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
