import { describe, expect, it } from 'vitest';
import { parseMapHooks } from '../../../src/app/map-hooks.ts';

describe('the map page’s hooks', () => {
  it('reads ?marks=demo, water and mist (the new marks at fixed places, for pictures and tests) and nothing else', () => {
    expect(parseMapHooks('?fixture=early&marks=demo').marks).toBe('demo');
    expect(parseMapHooks('?marks=water').marks).toBe('water');
    expect(parseMapHooks('?marks=mist&turn=1').marks).toBe('mist');
    for (const q of ['', '?fixture=early', '?marks=', '?marks=1', '?marks=Demo', '?marks=demo2', '?marks=ring']) expect(parseMapHooks(q).marks, q).toBeUndefined();
  });

  it('leaves the other hooks as they were', () => {
    expect(parseMapHooks('?turn=1&still=1&zoom=0.3&hex=203&marks=demo')).toEqual({ still: true, turn: true, quality: undefined, hex: 203, toward: undefined, zoom: 0.3, marks: 'demo' });
    expect(parseMapHooks('?fixture=early')).toEqual({ still: false, turn: false, quality: undefined, hex: undefined, toward: undefined, zoom: undefined, marks: undefined });
  });
});
