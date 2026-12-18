import { describe, expect, it } from 'vitest';
import * as sim from '../../../src/sim/index.ts';

/*
 * The test of the outlook of an order against the season's resolution went with the season engine (step 32d). What was left
 * of the file is the check that the saved-game format and its migrations stay as they are.
 */

describe('saved games: the format and its migrations', () => {
  it('saves keep their format', () => {
    expect(sim.FORMAT_VERSION).toBe(5);
    expect(Object.keys(sim.MIGRATIONS).sort()).toEqual(['1', '2', '3', '4']);
  });
});
