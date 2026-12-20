import { describe, expect, it } from 'vitest';
import { parseMapHooks } from '../../../src/app/map-hooks.ts';

describe('the map page’s hooks', () => {
  it('reads ?yaw=<degrees> as whole or fractional degrees wrapped into 0 to 360, and ignores anything else', () => {
    const yaw = (q: string): number | undefined => parseMapHooks(q).yaw;
    expect(yaw('?yaw=0')).toBe(0);
    expect(yaw('?yaw=45')).toBe(45);
    expect(yaw('?yaw=337.5')).toBe(337.5);
    expect(yaw('?yaw=360')).toBe(0);
    expect(yaw('?yaw=405')).toBe(45);
    expect(yaw('?yaw=720')).toBe(0);
    expect(yaw('?yaw=-90')).toBe(270);
    expect(yaw('?yaw=-0.5')).toBe(359.5);
    expect(yaw('?yaw=00090')).toBe(90);
    // Without a number nothing is taken: not a guess, not an empty value, not an exponent, not a sum.
    for (const q of ['', '?yaw=', '?yaw=north', '?yaw=1e2', '?yaw=45deg', '?yaw=%2045', '?yaw=.5', '?yaw=45.', '?yaw=NaN', '?yaw=Infinity', '?yaw=1,5', '?yaw=123456', '?yaw=--5']) expect(yaw(q), q).toBeUndefined();
    // It works by itself (step 26k: the hook `turn` is gone, and the view turns on every map the player moves).
    expect(yaw('?fixture=late&yaw=90')).toBe(90);
    expect(yaw('?rt=1&yaw=135')).toBe(135);
  });

  it('leaves the other hooks as they were, and reads no `turn` any more (step 26k): `?turn=1` is ignored like any unknown hook', () => {
    expect(parseMapHooks('?still=1&zoom=0.3&hex=203')).toEqual({ still: true, quality: undefined, hex: 203, toward: undefined, zoom: 0.3, yaw: undefined, rtmap: false });
    expect(parseMapHooks('?fixture=early')).toEqual({ still: false, quality: undefined, hex: undefined, toward: undefined, zoom: undefined, yaw: undefined, rtmap: false });
    for (const q of ['?turn=1', '?turn=0', '?fixture=late&turn=1&yaw=90']) expect(Object.keys(parseMapHooks(q)), q).not.toContain('turn');
    expect(parseMapHooks('?turn=1&still=1')).toEqual(parseMapHooks('?still=1'));
  });

  it('reads ?rtmap=1 (the map alone fed by the game in real time, step 25b) and nothing else', () => {
    expect(parseMapHooks('?rtmap=1').rtmap).toBe(true);
    expect(parseMapHooks('?rtmap=1&yaw=90&zoom=0.3').rtmap).toBe(true);
    for (const q of ['', '?rt=1', '?rtmap=', '?rtmap=0', '?rtmap=true', '?rtmap=11']) expect(parseMapHooks(q).rtmap, q).toBe(false);
  });
});
