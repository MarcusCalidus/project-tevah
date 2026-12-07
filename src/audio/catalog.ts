import { CLEARING } from './music/clearing.ts';
import { COATING } from './music/coating.ts';
import { COMPARTMENTS } from './music/compartments.ts';
import { CUES, SOUNDS } from './music/cues.ts';
import { DANGER } from './music/danger.ts';
import { DECKS } from './music/decks.ts';
import { FINISHED_ARK } from './music/finished-ark.ts';
import { FRAME } from './music/frame.ts';
import { INTRO } from './music/intro.ts';
import { MARKET } from './music/market.ts';
import { MOURNING } from './music/mourning.ts';
import { NOT_YET } from './music/not-yet.ts';
import { OPENING } from './music/opening.ts';
import type { Piece } from './music/score.ts';
import { SEASONS } from './music/seasons.ts';
import { STORES } from './music/stores.ts';
import { TITLE_THEME } from './music/title-theme.ts';
import { WARNING } from './music/warning.ts';
import { WINDOW } from './music/window.ts';
import { WORSHIP_EVENING } from './music/worship-evening.ts';

/**
 * Everything the game can play, by id. The ids are not text for the player; the interface names a track through
 * the translation files if it ever shows one.
 */
export interface CatalogEntry {
  readonly id: string;
  /**
   * `music` is a piece that plays as the music or in between. A `cue` is a short piece with a tune and a home of
   * its own, played in between while the music waits. A `sound` is short and is heard over the music.
   */
  readonly kind: 'music' | 'cue' | 'sound';
  readonly piece: Piece;
  /**
   * The piece as an orchestra of recorded instruments plays it, where that is more than the piece as written:
   * doubled lines, added strings and horns. It has the id of the piece and keeps its time bar for bar, and every
   * rule for a piece holds for it. The synthesized instruments never play it.
   */
  readonly fuller?: Piece;
  /** For a piece to plan and build to: the phase of the build in which it is played. */
  readonly phase?: BuildPhase;
}

/**
 * The phases of the build that the pieces to plan and build to follow, in the order of the build. Which stage of
 * the ark belongs to which phase is the controller's to say; the catalog only says which piece goes with which.
 */
export const BUILD_PHASES = ['before_frame', 'frame', 'decks', 'compartments', 'coating', 'window', 'stores'] as const;
export type BuildPhase = (typeof BUILD_PHASES)[number];

const MUSIC: readonly Piece[] = [TITLE_THEME, INTRO, OPENING, SEASONS, WORSHIP_EVENING, WARNING, MARKET, DANGER, MOURNING, NOT_YET, FINISHED_ARK];

/** The pieces to plan and build to, each two to four minutes long and played once, with pauses between them. */
const PLAY: readonly (readonly [BuildPhase, Piece])[] = [
  ['before_frame', CLEARING],
  ['frame', FRAME],
  ['decks', DECKS],
  ['compartments', COMPARTMENTS],
  ['coating', COATING],
  ['window', WINDOW],
  ['stores', STORES],
];

export const CATALOG: readonly CatalogEntry[] = [
  ...MUSIC.map((piece): CatalogEntry => ({ id: piece.id, kind: 'music', piece })),
  ...PLAY.map(([phase, piece]): CatalogEntry => ({ id: piece.id, kind: 'music', piece, phase })),
  ...CUES.map((piece): CatalogEntry => ({ id: piece.id, kind: 'cue', piece })),
  ...SOUNDS.map((piece): CatalogEntry => ({ id: piece.id, kind: 'sound', piece })),
];

export function entryOf(id: string): CatalogEntry | undefined {
  return CATALOG.find((entry) => entry.id === id);
}
