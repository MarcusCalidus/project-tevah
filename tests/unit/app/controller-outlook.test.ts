import { describe, expect, it } from 'vitest';
import { createController, memorySaveStores } from '../../../src/app/controller/index.ts';
import { getMap } from '../../../src/sim/index.ts';
import { newController } from './helpers.ts';

describe('the controller\'s outlook of an order', () => {
  it('is null while there is no campaign', async () => {
    const controller = await createController({ stores: memorySaveStores() });
    expect(controller.outlookAt('noah', { task: 'stay' })).toBeNull();
  });

  it('answers with the simulation\'s outlook for the plan in the making, and with a reason for an order that is not possible', async () => {
    const controller = await newController(memorySaveStores(), 11);
    const map = getMap();
    const stay = controller.outlookAt('noah', { task: 'stay' });
    expect(stay?.ok).toBe(true);
    // A place nobody has explored is not a possible order: the answer says why.
    const unexplored = map.hexes.find((hex) => controller.checkOrder('noah', { task: 'fell', hex: hex.index })?.ok === false);
    if (unexplored) {
      const refused = controller.outlookAt('noah', { task: 'fell', hex: unexplored.index });
      expect(refused?.ok).toBe(false);
      expect(refused && !refused.ok ? typeof refused.reason : '').toBe('string');
    }
    // An order's outlook does not change the plan.
    expect(controller.plan().orders['noah']).toBeUndefined();
  });
});
