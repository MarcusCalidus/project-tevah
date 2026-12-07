import { DANGER } from './music/danger.ts';
import { FINISHED_ARK } from './music/finished-ark.ts';
import { INTRO } from './music/intro.ts';
import { MARKET } from './music/market.ts';
import { NOT_YET } from './music/not-yet.ts';
import { OPENING } from './music/opening.ts';
import type { Piece } from './music/score.ts';
import { SEASONS } from './music/seasons.ts';
import { TITLE_THEME } from './music/title-theme.ts';
import { WARNING } from './music/warning.ts';
import { WORSHIP_EVENING } from './music/worship-evening.ts';

/**
 * Everything the game can play, by id. The ids are not text for the player; the interface names a track through
 * the translation files if it ever shows one.
 */
export interface CatalogEntry {
  readonly id: string;
  readonly kind: 'music' | 'sound';
  /**
   * The piece as an orchestra of recorded instruments plays it, where that is more than the piece as written:
   * doubled lines, added strings and horns. It has the id of the piece and keeps its time bar for bar, and every
   * rule for a piece holds for it. The synthesized instruments never play it.
   */
  readonly fuller?: Piece;
  readonly piece: Piece;
}

const MUSIC: readonly Piece[] = [TITLE_THEME, INTRO, OPENING, SEASONS, WORSHIP_EVENING, WARNING, MARKET, DANGER, NOT_YET, FINISHED_ARK];

export const CATALOG: readonly CatalogEntry[] = MUSIC.map((piece) => ({ id: piece.id, kind: 'music', piece }));

export function entryOf(id: string): CatalogEntry | undefined {
  return CATALOG.find((entry) => entry.id === id);
}
