import { describe, expect, it } from 'vitest';
import { CROSS, MARGIN, seamless } from '../../../src/audio/dsp/loop.ts';
import { seededRandom } from '../../../src/audio/rng.ts';

const RATE = 8000;
const noise = (seconds: number, seed: number): Float32Array => {
  const random = seededRandom(seed);
  return Float32Array.from({ length: Math.round(seconds * RATE) }, () => random() * 2 - 1);
};
const power = (samples: Float32Array, from: number, to: number): number => {
  let sum = 0;
  for (let index = from; index < to; index++) sum += (samples[index] as number) ** 2;
  return sum / (to - from);
};

describe('a recording made into a loop', () => {
  it('is shorter than the recording by both margins and by the crossing, and is the recording itself after the crossing', () => {
    const recording = noise(10, 1);
    const [loop] = seamless([recording], RATE);
    const cut = Math.round(MARGIN * RATE);
    const crossed = Math.round(CROSS * RATE);
    expect(loop).toHaveLength(recording.length - 2 * cut - crossed);
    for (const index of [crossed, crossed + 1, 30_000, (loop?.length ?? 0) - 1]) expect(loop?.[index]).toBe(recording[cut + index]);
  });

  it('has no seam: its first sample is what followed its last one in the recording', () => {
    // A slow wave, so that one sample is close to the next and a seam would show as a jump.
    const wave = Float32Array.from({ length: 10 * RATE }, (_sample, index) => Math.sin((index / RATE) * 2 * Math.PI * 3.37) * 0.8);
    const [loop] = seamless([wave], RATE);
    const cut = Math.round(MARGIN * RATE);
    const length = loop?.length ?? 0;
    const after = wave[cut + length] as number;
    expect(loop?.[0]).toBeCloseTo(after, 3);
    // As small a step as between any two samples that follow each other in the recording; begun again as it is, the wave would jump.
    const step = Math.abs((loop?.[0] as number) - (loop?.[length - 1] as number));
    expect(step).toBeLessThan(0.005);
    expect(Math.abs((wave[0] as number) - (wave[wave.length - 1] as number))).toBeGreaterThan(0.01);
  });

  it('keeps the loudness of sound that does not repeat itself all through the crossing', () => {
    const [loop] = seamless([noise(12, 2)], RATE);
    const crossed = Math.round(CROSS * RATE);
    const steady = power(loop as Float32Array, crossed, 4 * crossed);
    for (const part of [0, 1, 2, 3]) {
      const here = power(loop as Float32Array, (part * crossed) / 4, ((part + 1) * crossed) / 4);
      expect(here / steady).toBeGreaterThan(0.85);
      expect(here / steady).toBeLessThan(1.15);
    }
  });

  it('cuts every channel alike and does not touch what it was handed', () => {
    const left = noise(8, 3);
    const right = noise(8.5, 4);
    const before = [left.slice(), right.slice()];
    const loop = seamless([left, right], RATE);
    expect(loop).toHaveLength(2);
    // The shorter channel says how long both are.
    expect(loop[0]?.length).toBe(loop[1]?.length);
    expect(loop[0]?.length).toBe(left.length - 2 * Math.round(MARGIN * RATE) - Math.round(CROSS * RATE));
    expect(left).toEqual(before[0]);
    expect(right).toEqual(before[1]);
    expect(loop[0]).not.toBe(left);
  });

  it('crosses a short recording over a quarter of itself, and cuts little from it', () => {
    const short = noise(2, 5);
    const [loop] = seamless([short], RATE);
    const kept = short.length - 2 * Math.round(MARGIN * RATE);
    expect(loop).toHaveLength(kept - Math.floor(kept / 4));
    // A very short one loses at most a tenth at each end to the margins.
    const tiny = noise(0.2, 6);
    const [small] = seamless([tiny], RATE);
    expect(small?.length).toBeGreaterThan(tiny.length / 2);
    expect([...(small ?? [])].every((sample) => Number.isFinite(sample))).toBe(true);
  });

  it('gives nothing for nothing, and numbers for lengths that are none', () => {
    expect(seamless([], RATE)).toEqual([]);
    expect(seamless([new Float32Array(0)], RATE).map((channel) => channel.length)).toEqual([0]);
    const one = noise(3, 7);
    for (const [cross, margin, rate] of [[Number.NaN, Number.NaN, RATE], [-1, -1, RATE], [1, 0.05, Number.NaN], [1, 0.05, 0], [Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY, RATE]] as const) {
      const [loop] = seamless([one], rate, cross, margin);
      expect(loop?.length).toBeGreaterThan(0);
      expect(loop?.length).toBeLessThanOrEqual(one.length);
      expect([...(loop ?? [])].every((sample) => Number.isFinite(sample))).toBe(true);
    }
    // No crossing and no margin: the recording as it is.
    expect(seamless([one], RATE, 0, 0)[0]).toEqual(one);
    // A crossing and a margin without end are as long as the recording allows: a tenth at each end, and a quarter of the rest.
    const kept = one.length - 2 * Math.floor(one.length / 10);
    expect(seamless([one], RATE, Number.POSITIVE_INFINITY, Number.POSITIVE_INFINITY)[0]).toHaveLength(kept - Math.floor(kept / 4));
    expect(seamless([one], RATE, Number.POSITIVE_INFINITY, 0)[0]).toHaveLength(one.length - Math.floor(one.length / 4));
  });
});
