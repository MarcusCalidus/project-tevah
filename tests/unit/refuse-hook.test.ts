import { describe, expect, it } from 'vitest';
import { withRefusals } from '../../src/app/forced-failure.ts';
import type { Controller } from '../../src/app/controller-interface.ts';
import { parseHooks } from '../../src/app/hooks.ts';

describe('the test hook that makes every action refused', () => {
  it('is read from ?refuse=save_conflict and from nothing else', () => {
    expect(parseHooks('?fixture=midgame&refuse=save_conflict').refuse).toBe('save_conflict');
    expect(parseHooks('?fixture=midgame&refuse=anything_else').refuse).toBeUndefined();
    expect(parseHooks('?fixture=midgame').refuse).toBeUndefined();
  });

  it('refuses what is sent and passes on what is only read', async () => {
    const real = { dispatch: async () => ({ ok: true }), plan: () => 'the plan' } as unknown as Controller;
    const wrapped = withRefusals(real, 'save_conflict');
    expect(await wrapped.dispatch({ type: 'end_season' })).toEqual({ ok: false, refusal: 'save_conflict' });
    expect(wrapped.plan()).toBe('the plan');
  });
});
