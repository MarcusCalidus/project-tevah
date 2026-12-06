import { frequencyOf } from '../pitch.ts';

/**
 * The two kinds of ensemble, strings and horns, as numbers: who plays, how a note is begun and let go, how
 * bright it is, and what that makes of one written note. `ensemble.ts` builds the sound from them. Nothing here
 * touches the Web Audio API.
 */

/** One of the fixed filters of an instrument's body. */
export interface BodyFilter {
  readonly type: 'highpass' | 'lowpass' | 'peaking';
  readonly frequency: number;
  readonly Q: number;
  /** For a peaking filter: decibels. */
  readonly gain?: number;
}

export interface Player {
  /** Cents off the note. */
  readonly cents: number;
  /** Place to the left (-) or right (+) of where the note sits. */
  readonly place: number;
  /** Vibrato in Hz, and its depth in cents. */
  readonly rate: number;
  readonly depth: number;
  /** Seconds this player tends to come in after the beat. */
  readonly late: number;
}

export interface Kind {
  /** Partial k of a player's wave has the strength 1 / k^tilt. */
  readonly tilt: number;
  readonly partials: number;
  readonly players: readonly Player[];
  /** How much the players' pitch drifts. */
  readonly drift: number;
  /** Where a note sits between left (-1) and right (1), by its pitch. */
  seat(midi: number): number;
  /** How much louder a low note is played than a high one: the level goes with (330 Hz / pitch) to this power. */
  readonly even: number;
  /** Hz up to which a note's partials come through, by its pitch and its loudness. */
  bright(frequency: number, velocity: number): number;
  readonly resonance: number;
  /** How far past that a note opens for an instant as it starts; 1 is not at all. */
  readonly bite: number;
  /** Seconds a note takes to speak: the shortest, the longest, and the share of the note's length. */
  readonly attack: readonly [number, number, number];
  readonly release: readonly [number, number, number];
  /** A note shorter than this many seconds is played short, and sounds for this share of its time. */
  readonly detached: readonly [number, number];
  /** Cents below the note at which it starts. */
  readonly scoop: number;
  /** The body of the instrument: fixed filters that every note passes, in this order. */
  readonly body: readonly BodyFilter[];
  readonly level: number;
}

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));

/** How a kind plays one written note, in numbers. */
export interface Shape {
  /** The note's pitch in Hz. */
  readonly frequency: number;
  /** Seconds until the note is let go: its written length, or less for a short note, which is played detached. */
  readonly duration: number;
  /** The loudness of each player. */
  readonly level: number;
  /** Seconds the note takes to speak, and to die away once it is let go. */
  readonly attack: number;
  readonly release: number;
  /** Hz up to which each player's partials come through. */
  readonly open: number;
  /** Where the note sits between left (-1) and right (1), before each player's own place. */
  readonly seat: number;
}

export function shapeOf(kind: Kind, note: { readonly midi: number; readonly duration: number; readonly velocity: number; readonly accent: boolean }): Shape {
  const frequency = frequencyOf(note.midi);
  const duration = note.duration < kind.detached[0] ? note.duration * kind.detached[1] : note.duration;
  return {
    frequency,
    duration,
    // High notes carry further than low ones; even that out a little. More players are not louder, only fuller.
    level: (kind.level * note.velocity ** 1.5 * clamp((330 / frequency) ** kind.even, 0.75, 1.25)) / Math.sqrt(kind.players.length),
    attack: clamp(duration * kind.attack[2], kind.attack[0], kind.attack[1]) * (note.accent ? 0.5 : 1),
    release: clamp(duration * kind.release[2], kind.release[0], kind.release[1]),
    open: kind.bright(frequency, note.velocity),
    seat: kind.seat(note.midi),
  };
}

/** A string section. High strings sit to the left and low strings to the right, as in an orchestra. */
export const STRINGS: Kind = {
  tilt: 1.2,
  partials: 48,
  players: [
    { cents: -9, place: -0.3, rate: 5.4, depth: 12, late: 0.012 },
    { cents: -3, place: -0.1, rate: 6, depth: 14, late: 0 },
    { cents: 4, place: 0.12, rate: 5.7, depth: 11, late: 0.026 },
    { cents: 10, place: 0.3, rate: 5.2, depth: 13, late: 0.018 },
  ],
  drift: 600,
  seat: (midi) => clamp((60 - midi) / 40, -0.35, 0.3),
  even: 0.1,
  bright: (frequency, velocity) => Math.min(8000, 600 + 3 * frequency + 4600 * velocity ** 1.5),
  resonance: 0.6,
  bite: 1,
  attack: [0.03, 0.26, 0.3],
  release: [0.07, 0.4, 0.3],
  detached: [0.45, 0.62],
  scoop: 0,
  body: [
    { type: 'highpass', frequency: 55, Q: 0.7 },
    { type: 'peaking', frequency: 250, Q: 1.4, gain: 2.5 },
    { type: 'peaking', frequency: 520, Q: 2, gain: 2 },
    { type: 'peaking', frequency: 1100, Q: 1.2, gain: -3 },
    { type: 'peaking', frequency: 2700, Q: 1.2, gain: 2.5 },
    { type: 'lowpass', frequency: 9000, Q: 0.5 },
  ],
  level: 0.4,
};

/** Horns: round and dark when soft, brassy when loud. Three to a note, set apart, with almost no vibrato. */
export const HORNS: Kind = {
  tilt: 1.15,
  partials: 28,
  players: [
    { cents: -5, place: -0.32, rate: 4.6, depth: 3.5, late: 0 },
    { cents: 0.5, place: 0.02, rate: 5, depth: 3, late: 0.028 },
    { cents: 6, place: 0.3, rate: 5.3, depth: 4, late: 0.015 },
  ],
  drift: 300,
  seat: () => 0,
  even: 0.2,
  bright: (frequency, velocity) => Math.min(4200, 250 + frequency * (1.6 + 6.5 * velocity ** 2)),
  resonance: 1.1,
  bite: 1.35,
  attack: [0.04, 0.09, 0.2],
  release: [0.08, 0.3, 0.25],
  detached: [0.3, 0.8],
  scoop: 14,
  body: [
    { type: 'highpass', frequency: 70, Q: 0.7 },
    { type: 'peaking', frequency: 460, Q: 1.1, gain: 4 },
    { type: 'peaking', frequency: 1400, Q: 1, gain: -2 },
    { type: 'lowpass', frequency: 5000, Q: 0.5 },
  ],
  level: 0.3,
};
