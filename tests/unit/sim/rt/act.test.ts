import { describe, expect, it } from 'vitest';
import { act } from '../../../../src/sim/rt/act.ts';
import { newRtGame } from '../../../../src/sim/rt/newgame.ts';
import type { RtState } from '../../../../src/sim/rt/types.ts';
import { patchRt } from './helpers.ts';

const HULL = { hull_material: 'resinous', hull_length: 300, hull_width: 50, hull_height: 30 } as const;

describe('rules section 4: the player’s actions take effect at once', () => {
  it('sets a design section at once, without advancing the tick, and never changes its input', () => {
    const input = JSON.parse(JSON.stringify(patchRt(newRtGame(1), { tick: 1234 }))) as RtState;
    const before = JSON.stringify(input);
    const result = act(input, { type: 'set_design', section: 'hull', values: HULL });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.design).toMatchObject(HULL);
    expect(result.state.design.door_position).toBeNull();
    expect(result.state.tick).toBe(1234);
    expect(result.state.lastEvents).toEqual(input.lastEvents);
    expect(JSON.stringify(input)).toBe(before);
    expect(Object.isFrozen(result.state) && Object.isFrozen(result.state.design)).toBe(true);
    // Everything else is as it was.
    expect({ ...result.state, design: input.design, built: input.built }).toEqual(input);
  });

  it('keeps material built into a stage up to its new amount, as tier 1 section 8 says', () => {
    const base = newRtGame(1);
    const set = act(base, { type: 'set_design', section: 'hull', values: HULL });
    expect(set.ok).toBe(true);
    if (!set.ok) return;
    const built = patchRt(set.state, { built: { ...set.state.built, frame: 700 } });
    const smaller = act(built, { type: 'set_design', section: 'hull', values: { hull_length: 200 } });
    expect(smaller.ok && smaller.state.built.frame).toBe(Math.round(720 * ((200 / 300 + 1 + 1) / 3)));
  });

  it('refuses a change with its reason and changes nothing', () => {
    const base = newRtGame(1);
    const locked = patchRt(base, { passed: ['hull'] });
    const before = JSON.stringify(locked);
    expect(act(locked, { type: 'set_design', section: 'hull', values: HULL })).toEqual({ ok: false, reason: 'section_locked' });
    expect(JSON.stringify(locked)).toBe(before);
    expect(act(base, { type: 'set_design', section: 'hull', values: { hull_length: 123 } })).toEqual({ ok: false, reason: 'invalid_value' });
    expect(act(base, { type: 'set_design', section: 'door', values: { hull_length: 300 } })).toEqual({ ok: false, reason: 'invalid_value' });
  });
});
