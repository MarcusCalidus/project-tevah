import { describe, expect, it } from 'vitest';
import { orderOptions } from '../../src/ui/design/stages.ts';
import { DESIGN_PARAMETERS } from '../../src/sim/index.ts';
import type { DesignOption } from '../../src/sim/index.ts';

/** Every order of a short list. */
function permutations<T>(list: readonly T[]): T[][] {
  if (list.length <= 1) return [[...list]];
  return list.flatMap((item, i) => permutations([...list.slice(0, i), ...list.slice(i + 1)]).map((rest) => [item, ...rest]));
}

describe('the order in which the design screen lists the options of a parameter', () => {
  for (const parameter of DESIGN_PARAMETERS) {
    it(`${parameter.id}: the same for every order of the options, so it cannot tell which one is commanded`, () => {
      const shown = orderOptions(parameter.options);
      for (const order of permutations<DesignOption>(parameter.options)) expect(orderOptions(order)).toEqual(shown);
    });

    it(`${parameter.id}: numbers ascending, words in plain alphabetical order of their id`, () => {
      const shown = orderOptions(parameter.options);
      if (shown.every((o) => typeof o === 'number')) expect(shown).toEqual([...(shown as number[])].sort((a, b) => a - b));
      else expect(shown).toEqual([...shown].map(String).sort());
    });
  }
});
