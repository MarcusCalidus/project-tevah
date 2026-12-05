/** Note names, MIDI numbers and frequencies. Middle C is `C4`, MIDI 60; `A4` is 440 Hz. */

const STEPS: Readonly<Record<string, number>> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };

/** The MIDI number of a note written as a letter, an optional `b` or `#`, and an octave: `G4`, `Bb3`, `F#5`. */
export function midiOf(name: string): number {
  const match = /^([A-G])([b#]?)(\d)$/.exec(name);
  const step = match ? STEPS[match[1] ?? ''] : undefined;
  if (!match || step === undefined) throw new Error(`bad_note:${name}`);
  const shift = match[2] === 'b' ? -1 : match[2] === '#' ? 1 : 0;
  return 12 * (Number(match[3]) + 1) + step + shift;
}

export function frequencyOf(midi: number): number {
  return 440 * 2 ** ((midi - 69) / 12);
}

/** Pitch classes (0 = C) of the Dorian mode on G: G A Bb C D E F. A harp tuned to it needs no other string. */
export const G_DORIAN: readonly number[] = [7, 9, 10, 0, 2, 4, 5];

export function inScale(midi: number, scale: readonly number[]): boolean {
  return scale.includes(((midi % 12) + 12) % 12);
}
