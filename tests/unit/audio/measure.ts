/** Small measuring tools for the tests of rendered sound. */

export function rms(samples: Float32Array, from: number, to: number): number {
  let sum = 0;
  const start = Math.max(0, Math.floor(from));
  const end = Math.min(samples.length, Math.floor(to));
  for (let i = start; i < end; i++) sum += (samples[i] as number) ** 2;
  return Math.sqrt(sum / Math.max(1, end - start));
}

export function peak(samples: Float32Array): number {
  let max = 0;
  for (const sample of samples) max = Math.max(max, Math.abs(sample));
  return max;
}

export const decibels = (ratio: number): number => 20 * Math.log10(ratio);

/** Strength of one frequency in a stretch of samples (a single bin of a Fourier transform, with a Hann window). */
export function strengthAt(samples: Float32Array, sampleRate: number, frequency: number, from: number, to: number): number {
  let re = 0;
  let im = 0;
  const n = to - from;
  const step = (2 * Math.PI * frequency) / sampleRate;
  for (let i = 0; i < n; i++) {
    const windowed = (samples[from + i] as number) * (0.5 - 0.5 * Math.cos((2 * Math.PI * i) / n));
    re += windowed * Math.cos(step * i);
    im += windowed * Math.sin(step * i);
  }
  return Math.hypot(re, im) / n;
}

/** How many cents the strongest frequency near `expected` lies above it (searched half a semitone to each side). */
export function centsOff(samples: Float32Array, sampleRate: number, expected: number, fromSeconds: number, toSeconds: number): number {
  const from = Math.round(fromSeconds * sampleRate);
  const to = Math.min(samples.length, Math.round(toSeconds * sampleRate));
  let best = 0;
  let bestStrength = -1;
  for (let cents = -50; cents <= 50; cents += 0.5) {
    const strength = strengthAt(samples, sampleRate, expected * 2 ** (cents / 1200), from, to);
    if (strength > bestStrength) {
      bestStrength = strength;
      best = cents;
    }
  }
  return best;
}

/** Where the weight of the spectrum lies, in Hz, estimated from how often the signal changes direction. */
export function brightness(samples: Float32Array, sampleRate: number, from: number, to: number): number {
  let diff = 0;
  let sum = 0;
  for (let i = Math.max(1, from); i < Math.min(samples.length, to); i++) {
    diff += ((samples[i] as number) - (samples[i - 1] as number)) ** 2;
    sum += (samples[i] as number) ** 2;
  }
  return (Math.sqrt(diff / Math.max(sum, 1e-20)) * sampleRate) / (2 * Math.PI);
}
