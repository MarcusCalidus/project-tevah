/**
 * Second-order filters for sound that is computed sample by sample ahead of time (drum strokes, the room).
 * The formulas are the common ones of the "Audio EQ Cookbook" by Robert Bristow-Johnson.
 */
export type Filter = (sample: number) => number;

export function biquad(kind: 'lowpass' | 'highpass' | 'bandpass', frequency: number, q: number, sampleRate: number): Filter {
  const w = (2 * Math.PI * Math.min(frequency, sampleRate * 0.45)) / sampleRate;
  const cos = Math.cos(w);
  const alpha = Math.sin(w) / (2 * q);
  let b0: number;
  let b1: number;
  let b2: number;
  if (kind === 'lowpass') {
    b1 = 1 - cos;
    b0 = b1 / 2;
    b2 = b0;
  } else if (kind === 'highpass') {
    b1 = -(1 + cos);
    b0 = (1 + cos) / 2;
    b2 = b0;
  } else {
    // A band-pass whose peak passes unchanged.
    b0 = alpha;
    b1 = 0;
    b2 = -alpha;
  }
  const a0 = 1 + alpha;
  const a1 = (-2 * cos) / a0;
  const a2 = (1 - alpha) / a0;
  b0 /= a0;
  b1 /= a0;
  b2 /= a0;
  let x1 = 0;
  let x2 = 0;
  let y1 = 0;
  let y2 = 0;
  return (x) => {
    const y = b0 * x + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1;
    x1 = x;
    y2 = y1;
    y1 = y;
    return y;
  };
}

/** Scales the samples so that the loudest one has the size `peak`. Silence stays silence. */
export function normalize(samples: Float32Array, peak: number): void {
  let max = 0;
  for (const sample of samples) max = Math.max(max, Math.abs(sample));
  if (max === 0) return;
  const scale = peak / max;
  for (let i = 0; i < samples.length; i++) samples[i] = (samples[i] as number) * scale;
}

/** Fades the first and the last samples, so that a rendered sound starts and ends at zero and never clicks. */
export function fadeEdges(samples: Float32Array, fadeIn: number, fadeOut: number): void {
  const n = samples.length;
  for (let i = 0; i < Math.min(fadeIn, n); i++) samples[i] = (samples[i] as number) * (0.5 - 0.5 * Math.cos((Math.PI * i) / fadeIn));
  for (let i = 0; i < Math.min(fadeOut, n); i++) {
    const at = n - 1 - i;
    samples[at] = (samples[at] as number) * (0.5 - 0.5 * Math.cos((Math.PI * i) / fadeOut));
  }
}
