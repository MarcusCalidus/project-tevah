import { describe, expect, it } from 'vitest';
import { newGame } from '../../../src/sim/newgame.ts';
import { unityWord } from '../../../src/sim/queries.ts';
import { unityFactorOf } from '../../../src/sim/work.ts';
import { patch } from './helpers.ts';


describe('section 12: family unity', () => {
  it('starts at 95 and is shown as a word with a work factor', () => {
    expect(newGame(1).unity).toBe(95);
    expect(unityWord(newGame(1))).toBe('close');
    const word = (u: number) => unityWord(patch(newGame(1), { unity: u }));
    const factor = (u: number) => unityFactorOf(u);
    expect([100, 95, 94, 80, 79, 65, 64, 50, 49, 25, 24, 1].map(word)).toEqual([
      'close', 'close', 'steady', 'steady', 'strained', 'strained', 'tense', 'tense', 'divided', 'divided', 'breaking', 'breaking',
    ]);
    expect([100, 95, 94, 80, 79, 65, 64, 50, 49, 25, 24, 1].map(factor)).toEqual([1, 1, 0.96, 0.96, 0.9, 0.9, 0.82, 0.82, 0.7, 0.7, 0.55, 0.55]);
  });

});

