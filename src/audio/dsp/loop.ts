/**
 * A recording made into a loop without a seam. A recording that simply begins again clicks, or dips where it was
 * faded: here its end is laid over its beginning and the two are crossed, so that the last sample of the loop
 * is followed by its first as it was followed in the recording. Computed sample by sample, with no browser in it.
 *
 * The crossing keeps the loudness of sound that does not repeat itself (water, leaves, a crowd): the end goes
 * down as a cosine while the beginning comes up as a sine, and the two powers add up to one.
 */

/** Seconds that are crossed. A shorter recording is crossed over a quarter of its length. */
export const CROSS = 1.5;
/**
 * Seconds that are cut away at both ends first: a packed file may begin and end with a moment of nothing that
 * the packing put there.
 */
export const MARGIN = 0.05;

/**
 * The loop of a recording, every channel cut alike. It is shorter than the recording by both margins and by
 * the crossing. What is handed in is not touched.
 */
export function seamless(channels: readonly Float32Array[], sampleRate: number, cross = CROSS, margin = MARGIN): Float32Array[] {
  const total = Math.min(...channels.map((channel) => channel.length));
  if (!Number.isFinite(total) || total <= 0) return channels.map(() => new Float32Array(0));
  const rate = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 0;
  // As much as there is for a length without end: it is held to what the recording allows below. None for what is no length.
  const seconds = (value: number): number => (value > 0 ? (Number.isFinite(value) ? Math.round(value * rate) : Number.POSITIVE_INFINITY) : 0);
  // Never more than a tenth of the recording at each end: a short one keeps most of itself.
  const cut = rate > 0 ? Math.min(seconds(margin), Math.floor(total / 10)) : 0;
  const kept = total - 2 * cut;
  // With no sample rate to count by there is nothing to cross by either.
  const crossed = rate > 0 ? Math.min(seconds(cross), Math.floor(kept / 4)) : 0;
  const length = kept - crossed;
  return channels.map((channel) => {
    const out = new Float32Array(length);
    for (let index = 0; index < length; index++) out[index] = channel[cut + index] as number;
    for (let index = 0; index < crossed; index++) {
      const angle = ((index + 0.5) / crossed) * (Math.PI / 2);
      out[index] = (channel[cut + index] as number) * Math.sin(angle) + (channel[cut + length + index] as number) * Math.cos(angle);
    }
    return out;
  });
}
