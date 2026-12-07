import type { Bar, Piece } from './score.ts';

/**
 * The short sounds of the game, written as tiny pieces and played on the instruments and in the room of the
 * music, so that they belong to it.
 *
 * The small ones are heard over whatever music is playing (`playSound`). So they keep to G and D, the two notes
 * that sit well on every home the pieces have, or to a stroke of the hand drum, which has no pitch; and they are
 * quiet and short, because the player hears them hundreds of times. How loud each is beside the music was chosen
 * by ear from three levels (2026-12-07): the stroke for an order is played 12 dB louder than it is written, the
 * four on the harp 6 dB louder (`lift`).
 *
 * The one for a stage of the ark that is finished and checked is larger: the main theme's opening, risen to the
 * octave. It has a pace and a home of its own and is meant to be played in between (`playInterlude`), with the
 * music waiting for it.
 */
const cue = (id: string, tempo: number, meter: number, bars: readonly Bar[], tail: number, seed: number): Piece => ({ id, tempo, meter, bars, tail, seed });
/** A small one, with the decibels it is played louder than written. */
const small = (lift: number, piece: Piece): Piece => ({ ...piece, lift });
/** The harp's four, and the one stroke of the drum, which is the shortest and driest and needs the most. */
const HARP_LIFT = 6;
const STROKE_LIFT = 12;

/** A turn of the year is over: a fifth falls to rest. */
export const SEASON_END = small(HARP_LIFT, cue('sound.season_end', 72, 2, [{ section: 'cue', level: { harp: 0.42 }, harp: ['G3:2', 'D5:1 G4:1'] }], 2.5, 5101));

/** A skill is learned: the open fifth, upward to the octave. */
export const SKILL_LEARNED = small(HARP_LIFT, cue('sound.skill_learned', 96, 2, [{ section: 'cue', level: { harp: 0.44 }, harp: ['G3:2', 'G4:.5 D5:.5 G5:1'] }], 2.5, 5102));

/** An order is given: one stroke at the edge of the hand drum, short and dry. */
export const ORDER_GIVEN = small(STROKE_LIFT, cue('sound.order_given', 120, 1, [{ section: 'cue', level: { drum: 0.45 }, drum: 'T.......' }], 0.4, 5103));

/**
 * A panel opens, and closes: two strings of the harp, upward, and the same two downward. Not for an instruction
 * panel: those are read in silence (decision 93).
 */
export const PANEL_OPEN = small(HARP_LIFT, cue('sound.panel_open', 120, 1, [{ section: 'cue', level: { harp: 0.36 }, harp: ['-:1', 'D5:.5 G5:.5'] }], 1.5, 5104));
export const PANEL_CLOSE = small(HARP_LIFT, cue('sound.panel_close', 120, 1, [{ section: 'cue', level: { harp: 0.36 }, harp: ['-:1', 'G5:.5 D5:.5'] }], 1.5, 5105));

/** A stage of the ark is finished and checked: the main theme's opening, and the octave above it. */
export const STAGE_CHECKED = cue(
  'sound.stage_checked',
  84,
  4,
  [
    {
      section: 'cue',
      level: { harp: 0.6, pipe: 0.66, horns: 0.4, strings: 0.4, drum: 0.4 },
      harp: ['[G2+D3+G3]:4', '-:2 D5:1 G5:1'],
      pipe: 'G4:1.5~ Bb4:.5~ D5:2',
      horns: ['[G3+D4]:4<'],
      strings: ['[G2+D3]:4'],
      drum: 'B.......',
    },
    {
      section: 'cue',
      level: { harp: 0.62, pipe: 0.66, horns: 0.42, strings: 0.44, drum: 0.4 },
      harp: ['[G2+D3+G3+D4]:4', '-:1 [G4+D5+G5]:3'],
      pipe: 'G5:3 -:1',
      horns: ['[G3+D4]:3 -:1'],
      strings: ['[G2+D3]:3 -:1', '*0.85 [D4+G4]:3 -:1'],
      drum: 'B.......',
      pace: 0.85,
    },
  ],
  4,
  5106,
);

/** The small ones, heard over the music. */
export const SOUNDS: readonly Piece[] = [SEASON_END, SKILL_LEARNED, ORDER_GIVEN, PANEL_OPEN, PANEL_CLOSE];
/** The larger ones, played in between, with the music waiting. */
export const CUES: readonly Piece[] = [STAGE_CHECKED];
