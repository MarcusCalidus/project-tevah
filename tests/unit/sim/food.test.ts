import { describe, expect, it } from 'vitest';
import { newGame } from '../../../src/sim/newgame.ts';


describe('section 9: food', () => {
  it('starts with 60 food in the larder and empty ark stores', () => {
    expect(newGame(1).stock.larder).toBe(60);
    expect(newGame(1).stock.stores).toBe(0);
  });

});

