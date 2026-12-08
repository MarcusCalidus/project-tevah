import { describe, expect, it } from 'vitest';
import { mutate } from './mutation.ts';

/*
 * Step 21, the review of step 21 (point 4): 2000 seeded single-field mutations of valid saves, in four
 * files that run side by side (mutation-a to mutation-d); this one takes mutations 1000 to 1499.
 */

describe('loading a save changed in one field (the review of step 21, point 4): mutations 1000 to 1499', () => {
  it('refuses it cleanly, or loads it and plays 900 ticks without a throw', () => {
    const results = mutate(1000, 1500);
    expect(results.length).toBe(500);
    expect(results.filter((r) => r.outcome === 'threw').map((r) => r.detail)).toEqual([]);
    // Both kinds occur: the mutations reach what loads as well as what is refused.
    expect(results.filter((r) => r.outcome === 'refused').length).toBeGreaterThan(100);
    expect(results.filter((r) => r.outcome === 'played').length).toBeGreaterThan(100);
  }, 120_000);
});
