import { describe, expect, it } from 'vitest';
import { parseHooks } from '../../../../src/app/hooks.ts';

describe('the hook ?rt=1 (steps 28 to 31)', () => {
  it('is off unless the page asks for it with exactly rt=1', () => {
    expect(parseHooks('').rt).toBeUndefined();
    expect(parseHooks('?rt=0').rt).toBeUndefined();
    expect(parseHooks('?rt=true').rt).toBeUndefined();
    expect(parseHooks('?rt=1').rt).toBe(true);
    expect(parseHooks('?nosave=1&rt=1&fixture=late')).toMatchObject({ rt: true, nosave: true, fixture: 'late' });
  });
});
