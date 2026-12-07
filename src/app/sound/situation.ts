import { contentItems } from '../../content/index.ts';
import type { BuildState } from './stages.ts';

/**
 * What the interface tells the sound about the screen, as ids and no text (decisions 92 and 93). The interface knows which
 * screen is open and which texts stand on it; `cueOf` turns that into what is heard. Nothing in here looks at a word.
 */
export interface SoundSituation {
  /** The title is up (also its notes view, and the title that comes first over a stored game): no game has been entered yet. */
  readonly title: boolean;
  /** The play screen's map is in view: not covered by another screen. */
  readonly map: boolean;
  /**
   * The content ids (`src/content/items.ts`) of the texts that stand on the screen now: the commission, an event, the
   * response to a warning, a worship evening, an instruction panel.
   */
  readonly texts: readonly string[];
  /** The ids of the report's lines that stand on the screen now (`ReportEntry.id`). */
  readonly lines: readonly string[];
  /** Where the campaign stands when it is not simply being played: a season has failed (`not yet`), or the ark is finished (the closing). */
  readonly phase?: 'failed' | 'complete';
  /** The stage of the ark under way (an id, never text), for the stage piece that takes turns with the building music. Left out where there is no game. */
  readonly build?: BuildState;
  /** The turn of the game: it names the season whose report is up, so that a report is dealt with once however often it is opened. */
  readonly season?: number;
  /** The notes view is open: it shows the instruction panels' texts in full, so the sound is held (decision 93). */
  readonly notes?: boolean;
}

/** The held-sound name of the notes view (not a content id). */
export const NOTES_PANEL = 'notes';

/** The pieces of music of the game that the wiring places (`src/audio/catalog.ts`). */
export const PIECES = {
  title: 'music.title_theme',
  /** The long intro plays nowhere now: it is kept, registered, for the later intro scene with narration (decision 97). */
  intro: 'music.intro',
  /** Under a new game's first text, once. */
  opening: 'music.opening',
  /** At a failed season, once. */
  notYet: 'music.not_yet',
  /** In the closing, once, from when its last panel has been read. */
  finishedArk: 'music.finished_ark',
  building: 'music.seasons',
  worship: 'music.worship_evening',
  warning: 'music.warning',
  market: 'music.market',
  danger: 'music.danger',
  mourning: 'music.mourning',
  /** The cue for a stage finished and checked: an interlude of its own. */
  stageChecked: 'sound.stage_checked',
} as const;

export type Piece = (typeof PIECES)[keyof typeof PIECES];
/** The pieces that play in between (looped, but the mourning, which plays once) while a screen or a text is up. */
export type Interlude = typeof PIECES.worship | typeof PIECES.warning | typeof PIECES.market | typeof PIECES.danger | typeof PIECES.mourning;

/** The line of the report that tells a stage is finished (and its check passed), where the cue sounds. */
export const STAGE_LINE = 'stage_finished';

/** The short sounds, one id for each happening (the interface asks for them through `SoundPort.sound`). */
export const SHORT_SOUNDS = ['sound.order_given', 'sound.panel_open', 'sound.panel_close', 'sound.skill_learned', 'sound.season_end'] as const;
export type ShortSound = (typeof SHORT_SOUNDS)[number];

/** The closing's last instruction panel (Genesis 6:22): when it has been read, the finished ark begins. */
export const CLOSING_PANEL = 'instruction.did_so';

/** The commission's opening text: the opening plays under it. */
export const COMMISSION_TEXT = 'event.commission';

export interface Cue {
  /** What plays as the music of the moment: the title's, the opening's, the building music, `not yet` at a failed season; at the closing the finished ark, which the controller begins only when the last panel has been read. */
  readonly base: typeof PIECES.title | typeof PIECES.opening | typeof PIECES.building | typeof PIECES.notYet | typeof PIECES.finishedArk;
  /** A piece in between that plays over it, looped, while its screen or text is up. */
  readonly interlude: Interlude | null;
  /** The content id of the instruction panel that is up, which holds the sound; null if there is none. */
  readonly instruction: string | null;
  /** The map is in view: the scene is passed on. */
  readonly map: boolean;
}

const kindOf = new Map(contentItems.map((item) => [item.id, item.kind]));
const isInstruction = (id: string): boolean => kindOf.get(id) === 'instruction';
const isNephilim = (id: string): boolean => id.startsWith('event.nephilim_event_');

/** Lines of the report that tell of danger, of a warning, and of the smith. */
const DANGER_LINES: ReadonlySet<string> = new Set(['region_threatened', 'region_unsafe']);
const WARNING_LINES: ReadonlySet<string> = new Set(['warned']);
const MARKET_LINES: ReadonlySet<string> = new Set(['tools_repaired', 'tools_unpaid']);

/** The piece in between for what is on the screen, if any: danger, then the warning, then the worship evening, then the market. */
function interludeOf(texts: readonly string[], lines: readonly string[]): Interlude | null {
  const text = (test: (id: string) => boolean): boolean => texts.some(test);
  const line = (set: ReadonlySet<string>): boolean => lines.some((id) => set.has(id));
  // Mourning outranks every other piece in between: "under that event's text" (decision 146) and "mourning only" (decision 150), also where a
  // region turned threatened or unsafe in the same season (docs/development.md, "Decided" and "Readings" 12).
  if (text((id) => id === 'event.lamech_death')) return PIECES.mourning;
  if (text(isNephilim) || line(DANGER_LINES)) return PIECES.danger;
  if (text((id) => kindOf.get(id) === 'response') || line(WARNING_LINES)) return PIECES.warning;
  if (text((id) => kindOf.get(id) === 'worship')) return PIECES.worship;
  if (text((id) => id === 'event.smith_offer') || line(MARKET_LINES)) return PIECES.market;
  return null;
}

export function cueOf(situation: SoundSituation): Cue {
  const instruction = situation.notes === true ? NOTES_PANEL : (situation.texts.find(isInstruction) ?? null);
  if (situation.title) return { base: PIECES.title, interlude: null, instruction, map: false };
  // A failed season has its piece, the closing its own; neither has a piece in between.
  if (situation.phase === 'failed') return { base: PIECES.notYet, interlude: null, instruction, map: situation.map };
  if (situation.phase === 'complete') return { base: PIECES.finishedArk, interlude: null, instruction, map: situation.map };
  const intro = situation.texts.includes(COMMISSION_TEXT);
  return {
    base: intro ? PIECES.opening : PIECES.building,
    interlude: intro ? null : interludeOf(situation.texts, situation.lines),
    instruction,
    map: situation.map,
  };
}
