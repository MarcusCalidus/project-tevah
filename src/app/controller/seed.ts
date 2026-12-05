/**
 * A seed for a new campaign, from the platform's random source. This lives outside `src/sim`: the
 * simulation itself never draws a random number except from the campaign's seed. The unit tests
 * pass fixed seeds instead.
 */
export function randomSeed(): number {
  const values = new Uint32Array(1);
  globalThis.crypto.getRandomValues(values);
  return values[0] ?? 0;
}
