/**
 * What the title screen and the menu offer and ask, as pure functions of what the controller reports
 * (`docs/development.md`, "The save slot"). No DOM here, so that a unit test can walk every state.
 *
 * The rule behind it: nothing is deleted or replaced without a plain question in the screen itself, and
 * an action that writes over stored text carries the token of exactly that text.
 */
import type { RaisedNoticeId, SavingStatus, Stored } from '../../app/controller-interface.ts';
import { seasonOf } from '../../sim/index.ts';
import type { SeasonId } from '../../sim/index.ts';

/** Where a game stands, in words: its year and season. */
export interface Spot {
  readonly year: number;
  readonly season: SeasonId;
}

/** The actions the title screen can send (a subset of the controller's `Action`; the seed is added by whoever wires it). */
export type TitleAction =
  | { readonly type: 'new_campaign'; readonly seed?: number; readonly replace?: boolean; readonly token?: string | undefined }
  | { readonly type: 'load_save'; readonly replace?: boolean }
  | { readonly type: 'keep_this_game'; readonly token?: string | undefined };

export interface TitleInputs {
  /** The game being played, or null. */
  readonly current: Spot | null;
  readonly stored: Stored;
  readonly notice: { readonly id: RaisedNoticeId; readonly token: string } | null;
  readonly saving: SavingStatus;
}

/** What is in the save slot, as the screen tells it. */
export type StoredLine =
  | { readonly kind: 'unreachable' }
  | { readonly kind: 'none' }
  | { readonly kind: 'game'; readonly spot: Spot | null; readonly ours: boolean }
  | { readonly kind: 'unreadable' }
  | { readonly kind: 'newer' };

export function spotOf(turn: number | undefined, year: number | undefined): Spot | null {
  if (turn === undefined || year === undefined) return null;
  return { year, season: seasonOf(turn) };
}

export function storedLine(stored: Stored): StoredLine {
  if (stored.state === 'unknown') return { kind: 'unreachable' };
  if (stored.state === 'empty') return { kind: 'none' };
  if (stored.kind === 'unreadable') return { kind: 'unreadable' };
  if (stored.kind === 'newer') return { kind: 'newer' };
  return { kind: 'game', spot: spotOf(stored.turn, stored.year), ours: stored.kind === 'ours' };
}

export interface Conflict {
  readonly token: string;
  readonly stored: StoredLine;
  /** Whether the stored game can be played instead (only a readable one). */
  readonly canTakeStored: boolean;
}

export interface TitleModel {
  readonly stored: StoredLine;
  readonly canContinue: boolean;
  /** The two games in words, when the game being played and the stored text are not the same. */
  readonly conflict: Conflict | null;
}

/** The token of the stored text, or undefined while nothing is known to be stored. */
function storedToken(inputs: TitleInputs): string | undefined {
  return inputs.stored.state === 'present' ? inputs.stored.token : undefined;
}

export function titleModel(inputs: TitleInputs): TitleModel {
  const { stored, current } = inputs;
  const line = storedLine(stored);
  const other = stored.state === 'present' && stored.kind !== 'ours';
  const token = storedToken(inputs);
  // The controller says the same in `saving()` (conflict) and `notice()` (save_conflict, save_unreadable, save_newer):
  // a game is played and another text is stored. The stored text itself decides here, so that the two never disagree.
  const conflict: Conflict | null =
    current !== null && token !== undefined && other
      ? { token, stored: line, canTakeStored: stored.state === 'present' && stored.kind === 'readable' }
      : null;
  // Continue is for a game that is not being played: a readable one, or one that the controller will try to read.
  const canContinue = current === null && (stored.state === 'unknown' || (stored.state === 'present' && stored.kind === 'readable'));
  return { stored: line, canContinue, conflict };
}

export type NewGameStep =
  | { readonly step: 'go'; readonly action: TitleAction }
  | { readonly step: 'ask'; readonly question: NewGameQuestion; readonly action: TitleAction };

/** What the plain question names: the game that would be dropped and the stored text that would be replaced. */
export interface NewGameQuestion {
  readonly dropsCurrent: Spot | null;
  readonly replacesStored: StoredLine | null;
}

export function newGameStep(inputs: TitleInputs): NewGameStep {
  const { current } = inputs;
  const token = storedToken(inputs);
  const line = storedLine(inputs.stored);
  const replaceFlag = current !== null ? { replace: true } : {};
  if (token !== undefined) {
    const ours = line.kind === 'game' && line.ours;
    return {
      step: 'ask',
      question: { dropsCurrent: current, replacesStored: ours ? null : line },
      action: { type: 'new_campaign', ...replaceFlag, token },
    };
  }
  if (current !== null) {
    return { step: 'ask', question: { dropsCurrent: current, replacesStored: null }, action: { type: 'new_campaign', replace: true } };
  }
  return { step: 'go', action: { type: 'new_campaign' } };
}

/** "Continue": plays the stored game. Null when no game may be offered for it. */
export function continueAction(inputs: TitleInputs): TitleAction | null {
  return titleModel(inputs).canContinue ? { type: 'load_save' } : null;
}

/** The two ways out of a conflict, each as the action with its token. */
export function keepThisAction(conflict: Conflict): TitleAction {
  return { type: 'keep_this_game', token: conflict.token };
}
export function takeStoredAction(conflict: Conflict): TitleAction | null {
  return conflict.canTakeStored ? { type: 'load_save', replace: true } : null;
}
