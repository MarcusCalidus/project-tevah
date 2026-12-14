import { entryOf } from '../../audio/catalog.ts';
import { buildTimeline } from '../../audio/music/timeline.ts';
import { rt } from '../../sim/index.ts';
import type { BuildState } from './stages.ts';
import { PIECES, cueOf } from './situation.ts';
import type { SoundSituation } from './situation.ts';

/*
 * What the game in real time tells the sound (docs/rtwp-plan.md section 6, step 30), and the rules that are its own. The game in real
 * time has no season's report: the pieces in between follow happenings, each an id with the tick it came at, which the interface takes
 * from the controller's events and nothing else (`src/ui/rt/sound.ts`). Everything that holds as in the turn-based game (the title, the
 * opening, the stage's rotation, a failure, the closing, the silence under instruction panels, the design screen and the notes view) is
 * passed on to the turn-based rules (`situation.ts`, `cueOf`) as a `SoundSituation`, so that those rules have one place.
 */

/**
 * The happenings that the sound hears, in ids (never words):
 * - `stage_finished`: a stage of the ark was finished (a stage that failed its check tells no event: the game fails instead), with `stage`;
 * - `alert`: a region came under threat and its alert concerns a member of the family (the event's `concerns`);
 * - `evening`: the family has come together and its worship evening begins (the event `worship`);
 * - `warned`: the response to a warning was told;
 * - `smith`: a visit to the smith was carried out (a set repaired, or not paid for);
 * - `lamech_death`: Lamech's death was told;
 * - `skill_learned`: the skill in focus was learned (a short sound, not a piece).
 */
export const HAPPENINGS = ['stage_finished', 'alert', 'evening', 'warned', 'smith', 'lamech_death', 'skill_learned'] as const;
export type HappeningId = (typeof HAPPENINGS)[number];

export interface Happening {
  readonly id: HappeningId;
  /** The tick it came at: with the id, it names the happening (the same happening is never played twice). */
  readonly tick: number;
  /** For `stage_finished`: the stage (an id). */
  readonly stage?: string;
}

/** What the interface of the game in real time reports to the sound on every change: ids only. */
export interface RtSoundSituation {
  /**
   * `title`: no game has been entered yet (also the title over a game loaded and not yet continued); `play`: the play screen is in view,
   * or the closing over it; `cover`: another screen covers the game (the menu, the options, the skills, the design, the notes, the earlier
   * years).
   */
  readonly screen: 'title' | 'play' | 'cover';
  /** The content ids of the texts that stand on the screen now: the commission, an instruction panel, an event's text, a failure, the closing's pages. */
  readonly texts: readonly string[];
  /** The notes view is open: it shows the instruction panels in full, so the sound is held (decision 150). */
  readonly notes?: boolean;
  /** A failure is held (`music.not_yet`), or the ark is complete (the closing). */
  readonly phase?: 'failed' | 'complete';
  /** The stage under way and what each stage holds, as the view says (as `SoundSituation.build`). */
  readonly build?: BuildState;
  /** The tick now: only to know how far back a happening lies, and that the game went back. It does not touch the sound's own clock. */
  readonly tick?: number;
  /** The happenings of the running season and of the one that just ended, in the order they came. */
  readonly happenings: readonly Happening[];
}

/** The text under which mourning plays (decision 146: "under that event's text"). */
export const MOURNING_TEXT = 'event.lamech_death';

/**
 * The pieces in between that happenings ask for, in the order in which they outrank one another where several come in the same moment:
 * danger, the warning, the worship evening, the market (as the turn-based game ranks them). Danger is for an alert that concerns a member
 * of the family and for nothing else: a region that becomes unsafe has no piece (the lead's decision in the cure of step 30; a member
 * caught there is a failure, which has its own). Two stand above them all and are not in this list: mourning, under its text, and the
 * cue for a finished stage (decision 150: heard at every stage's end but the compartments'), which takes the place of any of these.
 */
export const HAPPENING_PIECES: readonly (readonly [HappeningId, string])[] = [
  ['alert', PIECES.danger],
  ['warned', PIECES.warning],
  ['evening', PIECES.worship],
  ['smith', PIECES.market],
];

/**
 * How long the danger piece rests after it was asked for, on the sound's own clock (it runs only while the sound can be heard): an alert
 * in that time has no piece, dropped and not kept for later, so that tension never becomes a held drone (CONTRIBUTING section 4). The
 * other pieces in between are not held back by it.
 */
export const DANGER_REST_MS = 5 * 60_000;

/** The stage at whose end only mourning is heard and the cue is left out (decision 150): Lamech's death falls at its end. */
export const MOURNING_STAGE = 'compartments';

/**
 * How far back a happening may lie and still be heard, in ticks of the game (three seconds of the game at 1×; the speed is not read): no
 * burst after a run of many ticks at once (the test hook's step, a long stalled frame). The interface reports on every frame, so at any
 * speed a happening is first reported a tick or two after it came.
 */
export const FRESH_TICKS = 3 * rt.TICKS_PER_SECOND;
/** Seconds added to a piece in between's own length before another may begin: the engine's fades and a hold's return to its bar line. */
export const ASIDE_MARGIN_S = 3;

/** A happening's own name: its id and its tick. */
export const happeningKey = (happening: Happening): string => `${happening.id}:${happening.tick}`;

/** Whether a happening lies no further back than `FRESH_TICKS` from the tick of the report (without a tick, it counts as new). */
export function isFresh(happening: Happening, tick: number | undefined): boolean {
  if (tick === undefined) return true;
  return tick - happening.tick <= FRESH_TICKS;
}

/**
 * The piece in between for the happenings that came in one moment, or null: the first of `HAPPENING_PIECES` among them, leaving out
 * danger while it rests.
 */
export function asideOf(happenings: readonly Happening[], dangerRests = false): string | null {
  for (const [id, piece] of HAPPENING_PIECES) {
    if (dangerRests && piece === PIECES.danger) continue;
    if (happenings.some((h) => h.id === id)) return piece;
  }
  return null;
}

/** Whether the happenings hold a finished stage that has the cue: every stage's end but the compartments' (decision 150). */
export const cueDue = (happenings: readonly Happening[]): boolean => happenings.some((h) => h.id === 'stage_finished' && h.stage !== MOURNING_STAGE);

const lengths = new Map<string, number>();
/** How long a piece in between sounds, in milliseconds: its bars and its ring, from its score (the engine plays it at its own pace). */
export function pieceMs(id: string): number {
  const known = lengths.get(id);
  if (known !== undefined) return known;
  const entry = entryOf(id);
  const ms = entry ? Math.ceil((buildTimeline(entry.piece).length + entry.piece.tail) * 1000) : 0;
  lengths.set(id, ms);
  return ms;
}

/**
 * The turn-based situation that carries what holds as in the turn-based game: the title, the map, the texts that hold the sound or have
 * a piece of their own as music (the commission's opening, the instruction panels, the closing), a failure, the closing, the stage, the
 * notes. A text that has a piece in between in the turn-based game (an event of danger, a response, a worship evening, the smith's
 * offer, Lamech's death) is left out: in real time those pieces follow the happenings, and mourning is placed by `realTime` itself.
 * No report line and no season: there is no report.
 */
export function turnSituationOf(situation: RtSoundSituation): SoundSituation {
  const texts = situation.texts.filter((id) => cueOf({ title: false, map: true, texts: [id], lines: [] }).interlude === null);
  return {
    title: situation.screen === 'title',
    map: situation.screen === 'play',
    texts,
    lines: [],
    ...(situation.phase ? { phase: situation.phase } : {}),
    ...(situation.build ? { build: situation.build } : {}),
    ...(situation.notes === true ? { notes: true } : {}),
  };
}
