import { midiOf } from '../pitch.ts';

/**
 * How a piece of music is written down here: bar by bar, each part as a short line of text.
 *
 * A line for the pipe or the harp is a row of tokens with spaces between them:
 *
 *   `G4:1.5`      the note G4 for one and a half beats
 *   `-:1`         a rest of one beat
 *   `D5:.5~`      a note that is slurred into the next one (the pipe does not tongue the next note)
 *   `G3:.5!`      an accented note
 *   `G3:4<`       a note that swells: it starts at half its loudness and grows to the end (voices, strings, horns)
 *   `(A5)G5:1`    a quick grace note A5 before G5; it takes its time from the G5
 *   `[G2+D3+G3]:4`  a chord: rolled upward string by string on the harp, sounded together by voices, strings and horns
 *   `*0.8`        at the start of a line: this voice plays at 0.8 of the bar's level
 *
 * A line for the drum has 8 or 16 signs, which divide the bar evenly: in a bar of four beats one per eighth or
 * sixteenth. In another meter it may also have two or four signs to the beat (6 or 12 in a bar of three), so that
 * a stroke can fall on every beat:
 *
 *   `B`           the big low drum
 *   `D` and `d`   the low open stroke of the hand drum, firm and light
 *   `T` and `t`   the bright stroke at the edge, firm and light
 *   `k`           a light tap
 *   `.`           nothing
 *
 * Every line must fill its bar exactly; `buildTimeline` refuses a piece in which one does not.
 */
export type PartId = 'harp' | 'pipe' | 'strings' | 'horns' | 'voices' | 'drum';

export const PARTS: readonly PartId[] = ['harp', 'pipe', 'strings', 'horns', 'voices', 'drum'];

/** The parts whose notes are held by a group of players. */
export type EnsembleId = 'strings' | 'horns';

/** The voices sing without words, in two groups. */
export type VoiceSection = 'men' | 'women';

export interface Bar {
  /** The section this bar belongs to, for example `intro` or `a`. */
  readonly section: string;
  /** Speed of this bar as a part of the piece's tempo: 1 as written, less for a bar that slows down. */
  readonly pace?: number;
  /** How loud each part plays in this bar, from 0 to 1. */
  readonly level?: Readonly<Partial<Record<PartId, number>>>;
  readonly pipe?: string;
  /** The harp's voices. The first is the bass: a new bass note stops the one before. */
  readonly harp?: readonly string[];
  /** The strings: any number of lines, high and low. An accented note is begun firmly; short notes are driven. */
  readonly strings?: readonly string[];
  readonly horns?: readonly string[];
  /** The voices: any number of lines for each group. A line may hold chords; they are sung together, not rolled. */
  readonly voices?: Readonly<Partial<Record<VoiceSection, readonly string[]>>>;
  readonly drum?: string;
}

export interface Piece {
  readonly id: string;
  /** Beats per minute. */
  readonly tempo: number;
  /** Beats in a bar. */
  readonly meter: number;
  readonly bars: readonly Bar[];
  /** Seconds the last notes ring after the last bar when the piece is not looped. */
  readonly tail: number;
  /** Seed of the small unevenness in timing and loudness that makes the parts sound played. */
  readonly seed: number;
  /**
   * Decibels by which the whole of it is played louder than it is written, in its room as well. No note is struck
   * differently for it. It is for the short sounds, whose loudness beside the music was chosen by ear. Without
   * it, as written.
   */
  readonly lift?: number;
}

export interface Token {
  readonly beats: number;
  /** MIDI numbers; empty for a rest, more than one for a rolled chord. */
  readonly pitches: readonly number[];
  readonly grace?: number;
  readonly slur: boolean;
  readonly accent: boolean;
  readonly swell: boolean;
}

export interface Line {
  /** The voice's share of the bar's level. */
  readonly share: number;
  readonly tokens: readonly Token[];
}

const TOKEN = /^(?:\(([A-G][b#]?\d)\))?(\[[^\]]+\]|[A-G][b#]?\d|-):(\d*\.?\d+)([~!<]*)$/;

export function parseLine(line: string): Line {
  let share = 1;
  const tokens: Token[] = [];
  for (const word of line.trim().split(/\s+/)) {
    if (word.startsWith('*')) {
      share = Number(word.slice(1));
      if (!(share > 0) || tokens.length > 0) throw new Error(`bad_share:${word}`);
      continue;
    }
    const match = TOKEN.exec(word);
    if (!match) throw new Error(`bad_token:${word}`);
    const [, grace, body = '', beats, marks = ''] = match;
    const pitches = body === '-' ? [] : body.startsWith('[') ? body.slice(1, -1).split('+').map(midiOf) : [midiOf(body)];
    if (grace !== undefined && pitches.length !== 1) throw new Error(`bad_grace:${word}`);
    tokens.push({
      beats: Number(beats),
      pitches,
      ...(grace === undefined ? {} : { grace: midiOf(grace) }),
      slur: marks.includes('~'),
      accent: marks.includes('!'),
      swell: marks.includes('<'),
    });
  }
  return { share, tokens };
}

export function beatsOf(line: Line): number {
  return line.tokens.reduce((sum, token) => sum + token.beats, 0);
}
