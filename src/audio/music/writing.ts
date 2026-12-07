import type { Bar, PartId } from './score.ts';

/**
 * What the pieces share when they are written down: the harp's chords and figures, and a short way to write a
 * bar.
 *
 * Every piece keeps to the same seven notes, G A Bb C D E F, which a harp plays without retuning a string. They
 * differ in which of the seven is home: G for the title theme, the seasons, the opening, not yet, the finished
 * ark, mourning, the frame and the stores; F for the worship evening and the compartments; D for the warning and
 * the coating; A for danger; C for the market, the clearing and the window; B flat for the decks. That, the
 * instruments and the room are what makes them one score. Each piece has a tune of its own that moves in its own way; the title theme is the main theme,
 * and a bar of it is heard once, in passing, in most of the others.
 */

/** Six harp strings per chord, from low to high. The `Open` chords have no third. */
export const CHORDS = {
  Gm: ['G3', 'Bb3', 'D4', 'G4', 'Bb4', 'D5'],
  Am: ['A3', 'C4', 'E4', 'A4', 'C5', 'E5'],
  Bb: ['F3', 'Bb3', 'D4', 'F4', 'Bb4', 'D5'],
  C: ['G3', 'C4', 'E4', 'G4', 'C5', 'E5'],
  Dm: ['F3', 'A3', 'D4', 'F4', 'A4', 'D5'],
  F: ['F3', 'A3', 'C4', 'F4', 'A4', 'C5'],
  Open: ['G3', 'D4', 'D4', 'G4', 'D5', 'G5'],
  OpenD: ['A3', 'D4', 'D4', 'A4', 'D5', 'A5'],
} as const;

export type Chord = keyof typeof CHORDS;

/**
 * The harp's figures: which of the chord's six strings sounds on each eighth of the bar. `!` is an accent and
 * `.` lets the strings ring. A figure has two signs for every beat of the bar it is written for.
 */
export const FIGURES = {
  /** Sparse, in quarters. */
  walk: '0 . 2 . 3 . 2 .',
  /** Rising in quarters. */
  rise: '0 . 1 . 2 . 3 .',
  /** A quiet rocking figure that stays under the pipe. */
  rock: '0 2 3 2 4 2 3 2',
  /** The flowing figure with accents on 3 + 3 + 2. */
  wave: '0! 2 3 4! 3 2 5! 3',
  /** Turns round one string that sounds on every second eighth, evenly, like a wheel. */
  wheel: '0! 3 2 3 1 3 2 3',
  /** Between the steps of a walking bass. */
  step: '. 2 . 3 . 2 . 4',
  /** Up and down again in three beats. */
  cradle: '0 2 3 4 3 2',
  /** Three beats felt as two: twice three eighths, each with a weight on its first. */
  lilt: '0! 2 3 4! 3 2',
  /** Three beats, a string to each: laid down one after the other. */
  lay: '0 . 2 . 3 .',
  /** Three beats, straight up through the chord. */
  climb: '0 1 2 3 4 5',
} as const;

export type Figure = keyof typeof FIGURES;

/** A harp voice: the figure played on the chord, a little under the bar's level. */
export function figure(chord: Chord, shape: Figure, share = 0.8): string {
  const strings = CHORDS[chord];
  const tokens = FIGURES[shape].split(' ').map((sign) => {
    if (sign === '.') return '-:.5';
    const name = strings[Number(sign[0])];
    return `${name}:.5${sign.endsWith('!') ? '!' : ''}`;
  });
  return `*${share} ${tokens.join(' ')}`;
}

export interface Written {
  readonly chord: Chord;
  /** The harp's bass voice. */
  readonly bass: string;
  /** The harp's middle voice: one of the figures, played on the chord, or a line written out. */
  readonly shape: Figure | string;
  /** More harp voices: a fill, a run, a rolled chord. */
  readonly more?: readonly string[];
  readonly pipe?: string;
  readonly strings?: readonly string[];
  readonly horns?: readonly string[];
  readonly men?: readonly string[];
  readonly women?: readonly string[];
  readonly drum?: string;
  readonly level: Readonly<Partial<Record<PartId, number>>>;
  readonly pace?: number;
}

export function bar(section: string, w: Written): Bar {
  const middle = w.shape in FIGURES ? figure(w.chord, w.shape as Figure) : w.shape;
  return {
    section,
    level: w.level,
    harp: [w.bass, middle, ...(w.more ?? [])],
    ...(w.pipe === undefined ? {} : { pipe: w.pipe }),
    ...(w.strings === undefined ? {} : { strings: w.strings }),
    ...(w.horns === undefined ? {} : { horns: w.horns }),
    ...(w.men === undefined && w.women === undefined ? {} : { voices: { ...(w.men ? { men: w.men } : {}), ...(w.women ? { women: w.women } : {}) } }),
    ...(w.drum === undefined ? {} : { drum: w.drum }),
    ...(w.pace === undefined ? {} : { pace: w.pace }),
  };
}
