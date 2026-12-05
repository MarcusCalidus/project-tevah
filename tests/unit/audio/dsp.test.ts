import { describe, expect, it } from 'vitest';
import { renderStroke } from '../../../src/audio/dsp/drum.ts';
import type { Stroke } from '../../../src/audio/dsp/drum.ts';
import { harpString, renderPluck } from '../../../src/audio/dsp/pluck.ts';
import { HALL, renderImpulse } from '../../../src/audio/dsp/room.ts';
import { frequencyOf, midiOf } from '../../../src/audio/pitch.ts';
import { seededRandom } from '../../../src/audio/rng.ts';
import { brightness, centsOff, decibels, peak, rms } from './measure.ts';

const RATE = 48000;
const finite = (samples: Float32Array): boolean => samples.every((sample) => Number.isFinite(sample));

describe('the seeded generator', () => {
  it('gives the same numbers for the same seed, between 0 and 1', () => {
    const a = seededRandom(7);
    const b = seededRandom(7);
    const drawn = Array.from({ length: 1000 }, () => a());
    expect(drawn).toEqual(Array.from({ length: 1000 }, () => b()));
    expect(Math.min(...drawn)).toBeGreaterThanOrEqual(0);
    expect(Math.max(...drawn)).toBeLessThan(1);
    expect(seededRandom(8)()).not.toBe(seededRandom(7)());
  });
});

describe('note names', () => {
  it('reads letters, flats, sharps and octaves', () => {
    expect(midiOf('C4')).toBe(60);
    expect(midiOf('A4')).toBe(69);
    expect(midiOf('Bb3')).toBe(58);
    expect(midiOf('F#5')).toBe(78);
    expect(frequencyOf(69)).toBe(440);
    expect(frequencyOf(midiOf('G4'))).toBeCloseTo(392, 0);
  });

  it('refuses what is not a note', () => {
    expect(() => midiOf('H4')).toThrow('bad_note');
    expect(() => midiOf('G')).toThrow('bad_note');
  });
});

describe('the plucked string', () => {
  const strings = ['G2', 'D3', 'G3', 'D4', 'G4', 'D5', 'G5', 'D6'].map(midiOf);

  it.each(strings)('string %i is in tune', (midi) => {
    const note = renderPluck(harpString(midi, RATE));
    expect(Math.abs(centsOff(note, RATE, frequencyOf(midi), 0.1, 0.7))).toBeLessThanOrEqual(3);
  });

  it('is in tune at 44.1 kHz too', () => {
    const midi = midiOf('A4');
    const note = renderPluck(harpString(midi, 44100));
    expect(Math.abs(centsOff(note, 44100, 440, 0.1, 0.7))).toBeLessThanOrEqual(3);
  });

  it.each(strings)('string %i stays within full scale, starts and ends at zero and dies away', (midi) => {
    const note = renderPluck(harpString(midi, RATE));
    expect(finite(note)).toBe(true);
    expect(peak(note)).toBeCloseTo(0.85, 2);
    expect(Math.abs(note[0] as number)).toBeLessThan(0.01);
    expect(Math.abs(note[note.length - 1] as number)).toBeLessThan(0.001);
    const early = rms(note, 0.02 * RATE, 0.12 * RATE);
    const late = rms(note, note.length - 0.3 * RATE, note.length - 0.1 * RATE);
    expect(decibels(late / early)).toBeLessThan(-20);
  });

  it('turns rounder while it rings: the high partials die first', () => {
    const note = renderPluck(harpString(midiOf('G3'), RATE));
    const start = brightness(note, RATE, 0.005 * RATE, 0.06 * RATE);
    const later = brightness(note, RATE, 1 * RATE, 1.2 * RATE);
    expect(later).toBeLessThan(start * 0.6);
  });

  it('rings longer on a low string than on a high one', () => {
    const fallTime = (midi: number): number => {
      const note = renderPluck(harpString(midi, RATE));
      const start = rms(note, 0.02 * RATE, 0.07 * RATE);
      for (let t = 0.1; t < note.length / RATE; t += 0.05) {
        if (decibels(rms(note, t * RATE, (t + 0.05) * RATE) / start) < -20) return t;
      }
      return note.length / RATE;
    };
    expect(fallTime(midiOf('G2'))).toBeGreaterThan(fallTime(midiOf('G5')));
    // A top string is short-lived, but it is a note and not a tick.
    expect(fallTime(midiOf('D6'))).toBeGreaterThan(0.25);
  });

  it('is the same every time', () => {
    const options = harpString(midiOf('D4'), RATE);
    expect(Array.from(renderPluck(options).subarray(0, 4000))).toEqual(Array.from(renderPluck(options).subarray(0, 4000)));
  });
});

describe('the drum strokes', () => {
  const strokes: readonly Stroke[] = ['boom', 'dum', 'tek', 'tap'];
  const render = (stroke: Stroke, seed = 1): Float32Array => renderStroke({ stroke, sampleRate: RATE, seed });

  it.each(strokes)('%s stays within full scale and ends in silence', (stroke) => {
    const samples = render(stroke);
    expect(finite(samples)).toBe(true);
    expect(peak(samples)).toBeLessThanOrEqual(0.9501);
    expect(Math.abs(samples[0] as number)).toBeLessThan(0.01);
    expect(decibels(rms(samples, samples.length - 0.03 * RATE, samples.length) / rms(samples, 0, 0.03 * RATE))).toBeLessThan(-35);
  });

  it('has a big drum that is deeper and longer than the hand drum', () => {
    const boom = render('boom');
    const dum = render('dum');
    expect(brightness(boom, RATE, 0, boom.length)).toBeLessThan(brightness(dum, RATE, 0, dum.length));
    expect(boom.length).toBeGreaterThan(dum.length);
    expect(rms(boom, 0.4 * RATE, 0.6 * RATE)).toBeGreaterThan(rms(dum, 0.4 * RATE, 0.6 * RATE));
  });

  it('are a low stroke, a bright stroke and a light tap', () => {
    const dum = render('dum');
    const tek = render('tek');
    const tap = render('tap');
    expect(brightness(dum, RATE, 0, dum.length)).toBeLessThan(brightness(tek, RATE, 0, tek.length) / 2);
    expect(peak(dum)).toBeGreaterThan(peak(tek));
    expect(peak(tek)).toBeGreaterThan(peak(tap));
    expect(dum.length).toBeGreaterThan(tek.length);
  });

  it('differ a little from take to take, and not at all for the same seed', () => {
    expect(Array.from(render('dum', 1))).toEqual(Array.from(render('dum', 1)));
    expect(Array.from(render('dum', 1))).not.toEqual(Array.from(render('dum', 2)));
  });
});

describe('the generated room', () => {
  const options = { ...HALL, sampleRate: RATE };
  const impulse = renderImpulse(options);

  it('is silent until the first reflection and silent at its end', () => {
    expect(finite(impulse.left) && finite(impulse.right)).toBe(true);
    expect(peak(impulse.left.subarray(0, Math.round((HALL.predelay - 0.002) * RATE)))).toBe(0);
    expect(Math.abs(impulse.left[impulse.left.length - 1] as number)).toBe(0);
  });

  it('has an energy of 1 per channel, so the send level alone sets how much room is heard', () => {
    let energy = 0;
    for (const sample of impulse.left) energy += sample * sample;
    for (const sample of impulse.right) energy += sample * sample;
    expect(energy / 2).toBeCloseTo(1, 5);
  });

  it('dies evenly, at about the stated rate', () => {
    for (const channel of [impulse.left, impulse.right]) {
      const first = rms(channel, 0.3 * RATE, 0.5 * RATE);
      const second = rms(channel, 1.3 * RATE, 1.5 * RATE);
      const third = rms(channel, 2.3 * RATE, 2.5 * RATE);
      // 60 dB in the stated time for the low end; the top goes faster, so the whole falls a little faster.
      const perSecond = 60 / HALL.decay;
      expect(decibels(second / first)).toBeLessThan(-perSecond + 1);
      expect(decibels(second / first)).toBeGreaterThan(-perSecond - 14);
      expect(decibels(third / second)).toBeLessThan(-perSecond + 1);
      expect(decibels(third / second)).toBeGreaterThan(-perSecond - 14);
    }
  });

  it('grows darker while it dies', () => {
    expect(brightness(impulse.left, RATE, 1.5 * RATE, 2 * RATE)).toBeLessThan(brightness(impulse.left, RATE, 0.1 * RATE, 0.3 * RATE) * 0.7);
  });

  it('is wide: the two channels are different draws', () => {
    let both = 0;
    let left = 0;
    let right = 0;
    for (let i = 0; i < impulse.left.length; i++) {
      const l = impulse.left[i] as number;
      const r = impulse.right[i] as number;
      both += l * r;
      left += l * l;
      right += r * r;
    }
    expect(Math.abs(both / Math.sqrt(left * right))).toBeLessThan(0.1);
  });

  it('is the same every time', () => {
    const again = renderImpulse(options);
    expect(Array.from(again.left.subarray(0, 5000))).toEqual(Array.from(impulse.left.subarray(0, 5000)));
  });
});
