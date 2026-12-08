/**
 * The rules of the shell of the game in real time (`shell.ts`), without the DOM, so that a unit test reads them on a stand-in controller:
 * which screen shows for the controller's status and the screen the player opened (as `screenFor` of the turn-based shell), which screen
 * covers the play screen and so pauses the game, which round buttons stand in the strip and which in its "more" card, and the `deps` of the
 * turn-based screens made from the controller of the game in real time (the title and menu, the design, the skills, the earlier years),
 * with what the menu adds here: the options, deleting the saved game, and the kept games of the turn-based version.
 *
 * Nothing here writes over or deletes a game without the token the controller hands out for exactly that text (`stored()`, `kept()`).
 */
import type { RaisedNoticeId, SavingStatus, Stored } from '../../app/controller-interface.ts';
import { RT_CONTROLLER_REFUSALS } from '../../app/rt-interface.ts';
import type { KeptGame, RtController, RtControllerAction, RtControllerRefusal, RtOption, RtRefusal, RtSavingStatus, RtStatus, RtStored } from '../../app/rt-interface.ts';
import { DESIGN_REFUSALS, rt } from '../../sim/index.ts';
import type { DesignRefusal, SeasonId, SkillId, SkillInfo } from '../../sim/index.ts';
import type { DesignHost, DesignView } from '../design/host.ts';
import type { Layout } from '../play/logic.ts';
import type { AnyRefusal } from '../refusal.ts';
import type { Spot, TitleAction } from '../title/flow.ts';

/** The screens of the shell. The failure is the play screen's own panel here, so it is no screen of its own. */
export const RT_SCREENS = ['play', 'design', 'notes', 'skills', 'menu', 'restore', 'complete', 'options'] as const;
export type RtScreenName = (typeof RT_SCREENS)[number];

/** The names that `location.hash` may open on its own. */
const NAMED: readonly RtScreenName[] = ['play', 'design', 'notes', 'skills', 'menu', 'options'];

export function parseRtHash(hash: string): RtScreenName | null {
  const name = hash.replace(/^#/, '');
  return (NAMED as readonly string[]).includes(name) ? (name as RtScreenName) : null;
}

/** The hash a screen is reflected in: the earlier years and the closing stand over the game, so the hash names the game. */
export const hashOf = (screen: RtScreenName): string => (screen === 'restore' || screen === 'complete' ? 'play' : screen);

/**
 * What the controller's status leaves of the player's choice of screen (as `screenFor` of the turn-based shell). No game: the title (or
 * the notes and the options it opens). After a failure only the play screen with the failure's panel, the menu, the notes, the earlier
 * years, the options and (to correct it, rules section 13) the design. The closing only once the ark is complete, and it opens by itself
 * on the play screen until the player has gone on from it (`closingSeen`).
 */
export function rtScreenFor(status: RtStatus['kind'], open: RtScreenName, closingSeen = false): RtScreenName {
  if (status === 'no_campaign') return open === 'notes' || open === 'options' ? open : 'menu';
  if (status === 'failed') return open === 'menu' || open === 'notes' || open === 'restore' || open === 'design' || open === 'options' ? open : 'play';
  if (status === 'complete') return open === 'play' && !closingSeen ? 'complete' : open;
  return open === 'complete' ? 'play' : open;
}

/**
 * The screens that cover the play screen: opening one pauses the game (the lead's reading of rules section 15, which names the instruction
 * panel), and closing one never starts time: the player does, as after every text.
 */
const COVERING: ReadonlySet<RtScreenName> = new Set<RtScreenName>(['design', 'skills', 'notes', 'restore', 'menu', 'options']);
export const covers = (screen: RtScreenName): boolean => COVERING.has(screen);

/** The action that opening a screen sends: `pause` while a game runs and the screen covers it, else none. */
export function actionOnOpen(screen: RtScreenName, status: RtStatus['kind'], running: boolean): RtControllerAction | null {
  return covers(screen) && running && status !== 'no_campaign' ? { type: 'pause' } : null;
}

/** A round button of the strip: the screen it opens, the closing it goes back to, or the "more" card. */
export type StripButton = 'design' | 'skills' | 'notes' | 'years' | 'menu' | 'more' | 'closing';

export interface StripButtons {
  /** The round buttons in the strip, in order. */
  readonly strip: readonly StripButton[];
  /** The rows of the "more" card, in order (empty: there is no "more" button). */
  readonly more: readonly StripButton[];
}

/**
 * Which round buttons stand where, as on the turn-based strip (`top.ts`): the wide layouts have all five (the earlier years once there is
 * one), the phone has the earlier years in the menu, an upright tablet keeps the design, the skills and the notes and puts the rest in the
 * "more" card, a narrow window keeps only the design. After a failure the skills are not offered (only the failure's panel, the design to
 * correct, the notes, the earlier years and the menu are); once the ark is complete and looked at, the way back to the closing, the notes
 * and the menu.
 */
export function stripButtons(layout: Layout, status: RtStatus['kind'], hasYears: boolean): StripButtons {
  if (status === 'complete') return { strip: ['closing', 'notes', 'menu'], more: [] };
  const skills: StripButton[] = status === 'failed' ? [] : ['skills'];
  const years: StripButton[] = hasYears ? ['years'] : [];
  switch (layout) {
    case 'full':
    case 'compact':
      return { strip: ['design', ...skills, 'notes', ...years, 'menu'], more: [] };
    case 'phone':
      return { strip: ['design', ...skills, 'notes', 'menu'], more: [] };
    case 'mid':
      return { strip: ['design', ...skills, 'notes', 'more'], more: [...years, 'menu'] };
    case 'narrow':
      return { strip: ['design', 'more'], more: [...skills, 'notes', ...years, 'menu'] };
  }
}

// ---- Refusals: the turn-based screens say a refusal by the turn-based ids; these tables give each refusal of the controller in real
// time the id whose line says the same (a unit test compares the words). Ids that only a programming error can cause share one line.

const INTERNAL: AnyRefusal = 'invalid_setting';
const RT_REFUSAL_AS_TURN: Readonly<Record<RtControllerRefusal, AnyRefusal>> = {
  unknown_action: INTERNAL,
  no_campaign: 'no_campaign',
  replace_needed: 'replace_needed',
  invalid_seed: 'invalid_seed',
  invalid_speed: INTERNAL,
  invalid_option: INTERNAL,
  campaign_complete: 'campaign_complete',
  no_restore_point: 'no_restore_point',
  nothing_to_dismiss: INTERNAL,
  no_save: 'no_save',
  // The turn-based screens never delete a kept game: the menu's own part says this refusal in its own words.
  no_kept: INTERNAL,
  save_unreachable: 'save_unreachable',
  save_unreadable: 'save_unreadable',
  save_newer: 'save_newer',
  save_conflict: 'save_conflict',
  no_conflict: 'no_conflict',
};

const isIn = <T extends string>(list: readonly T[], id: string): id is T => (list as readonly string[]).includes(id);

/** A refusal of the controller in real time, as the turn-based screens say it; a refusal of a design change by its own id. */
export function asTurnRefusal(reason: RtRefusal): AnyRefusal {
  if (isIn(RT_CONTROLLER_REFUSALS, reason)) return RT_REFUSAL_AS_TURN[reason];
  if (isIn(DESIGN_REFUSALS, reason)) return reason as DesignRefusal;
  return INTERNAL;
}

// ---- The title and the menu.

/** The stored text as the title reads it: the season a game stands at is the turn of the turn-based game (`rt.seasonIndexOf`). */
export function titleStored(stored: RtStored): Stored {
  if (stored.state !== 'present') return stored;
  return {
    state: 'present',
    token: stored.token,
    kind: stored.kind,
    ...(stored.tick !== undefined ? { turn: rt.seasonIndexOf(stored.tick) } : {}),
    ...(stored.year !== undefined ? { year: stored.year } : {}),
  };
}

/** The saving state as the title says it: a copy of the turn-based game that could not be kept means the game is not saved now. */
export function titleSaving(saving: RtSavingStatus): SavingStatus {
  return saving === 'keep_failed' ? 'unavailable' : saving;
}

export type TitleOutcome = { readonly ok: true; readonly notice?: RaisedNoticeId } | { readonly ok: false; readonly refusal: AnyRefusal };

/** What the title reads of the controller and how it acts: the `deps` of `mountTitle` that come from the controller. */
export interface TitleSource {
  current(): Spot | null;
  stored(): Stored;
  notice(): { readonly id: RaisedNoticeId; readonly token: string } | null;
  saving(): SavingStatus;
  subscribe(listener: () => void): () => void;
  /** The title's actions go to the controller as they are: the seed of a new game is the controller's (`?seed=` once, else its source). */
  dispatch(action: TitleAction): Promise<TitleOutcome>;
}

export function titleSource(controller: RtController): TitleSource {
  return {
    current: () => {
      const view = controller.view();
      return view ? { year: view.year, season: view.season } : null;
    },
    stored: () => titleStored(controller.stored()),
    notice: () => controller.notice(),
    saving: () => titleSaving(controller.saving()),
    subscribe: (listener) => controller.subscribe(listener),
    dispatch: async (action) => {
      const result = await controller.dispatch(action);
      return result.ok ? result : { ok: false, refusal: asTurnRefusal(result.reason) };
    },
  };
}

/** A stored text or a kept one, in words: a game with its year and season, or one that cannot be opened. */
export type GameLine = { readonly kind: 'game'; readonly spot: Spot | null } | { readonly kind: 'unreadable' } | { readonly kind: 'newer' };

export interface MenuModel {
  /** The saved game that can be deleted (with its token), and whether that ends the game being played; null: nothing is stored or known. */
  readonly deleteStored: { readonly token: string; readonly line: GameLine; readonly endsGame: boolean } | null;
  /** The kept games of the turn-based version, each with its token; null while they are not known. */
  readonly kept: readonly { readonly token: string; readonly line: GameLine }[] | null;
}

const lineOf = (kind: 'ours' | 'readable' | 'unreadable' | 'newer', spot: Spot | null): GameLine =>
  kind === 'unreadable' ? { kind: 'unreadable' } : kind === 'newer' ? { kind: 'newer' } : { kind: 'game', spot };

/**
 * What the menu adds here. Deleting is offered for a text the controller says is stored (with its token: `delete_save` deletes exactly
 * that text, rules of the save slot); the kept games are listed as `kept()` gives them, each deleted only with its own token.
 */
export function menuModel(stored: RtStored, kept: readonly KeptGame[] | null, playing: boolean): MenuModel {
  const deleteStored =
    stored.state === 'present'
      ? { token: stored.token, line: lineOf(stored.kind, stored.tick !== undefined && stored.year !== undefined ? { year: stored.year, season: rt.seasonOfTick(stored.tick) } : null), endsGame: playing && stored.kind === 'ours' }
      : null;
  return {
    deleteStored,
    kept: kept === null ? null : kept.map((game) => ({ token: game.token, line: lineOf(game.kind, game.year !== undefined && game.season !== undefined ? { year: game.year, season: game.season } : null) })),
  };
}

// ---- The options.

export interface OptionSwitch {
  readonly option: RtOption;
  readonly on: boolean;
}

/** The two switches of the game in real time, as the controller holds them (on when unset: the alert, decision 174; off when unset: a season's end, decision 200). */
export function optionSwitches(options: Readonly<Record<RtOption, boolean>>): readonly OptionSwitch[] {
  return [
    { option: 'pause_on_alert', on: options.pause_on_alert },
    { option: 'pause_at_season_end', on: options.pause_at_season_end },
  ];
}

/** The action a switch sends: the other state, and nothing else. */
export const switchAction = (entry: OptionSwitch): RtControllerAction => ({ type: 'set_option', option: entry.option, on: !entry.on });

// ---- The design, the skills and the earlier years.

export type DesignSource = DesignHost;

/** The design screen's host on the controller in real time: the view (which has every field the screen reads), `set_design`, and changes. */
export function designSource(controller: RtController): DesignSource {
  return {
    view: (): DesignView | null => controller.view(),
    dispatch: async (action) => {
      const result = await controller.dispatch(action);
      return result.ok ? { ok: true } : { ok: false, refusal: asTurnRefusal(result.reason) };
    },
    subscribe: (listener) => controller.subscribe(listener),
  };
}

export interface SkillsSource {
  readonly skills: readonly SkillInfo[];
  readonly focus: SkillId | null;
  onFocus(skill: SkillId | null): void;
  /** The ark is complete: nothing to choose. */
  readonly readOnly: boolean;
}

export function skillsSource(controller: RtController): SkillsSource {
  const view = controller.view();
  return {
    skills: view?.skills ?? [],
    focus: view?.focus ?? null,
    onFocus: (skill) => void controller.dispatch({ type: 'set_focus', skill }),
    readOnly: controller.status().kind === 'complete',
  };
}

export interface RestoreSource {
  /**
   * The start of this season (rules section 13: "the start of this season or of any earlier year"): the controller keeps it for every game
   * (`return_to` with `{ kind: 'season' }`), and the view says which season the game is in. Null without a game.
   */
  readonly season: { readonly year: number; readonly season: SeasonId } | null;
  readonly years: readonly number[];
  /** The token of the stored game while the campaign is complete: the return writes over the completed game, so it carries the consent. */
  readonly token: string | undefined;
  onRestore(year: number, token: string | undefined): Promise<{ readonly ok: true } | { readonly ok: false; readonly refusal: AnyRefusal }>;
  onSeason(token: string | undefined): Promise<{ readonly ok: true } | { readonly ok: false; readonly refusal: AnyRefusal }>;
}

export function restoreSource(controller: RtController): RestoreSource {
  const stored = controller.stored();
  const view = controller.view();
  return {
    season: view ? { year: view.year, season: view.season } : null,
    years: controller.returnYears() ?? [],
    token: controller.view()?.complete === true && stored.state === 'present' ? stored.token : undefined,
    onRestore: async (year, token) => {
      const result = await controller.dispatch({ type: 'return_to', point: { kind: 'year', year }, token });
      return result.ok ? { ok: true } : { ok: false, refusal: asTurnRefusal(result.reason) };
    },
    onSeason: async (token) => {
      const result = await controller.dispatch({ type: 'return_to', point: { kind: 'season' }, token });
      return result.ok ? { ok: true } : { ok: false, refusal: asTurnRefusal(result.reason) };
    },
  };
}
