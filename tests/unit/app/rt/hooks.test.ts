import { describe, expect, it } from 'vitest';
import { parseHooks } from '../../../../src/app/hooks.ts';

describe('the former hook ?rt=1 (steps 28 to 31; the game itself since step 32c)', () => {
  it('is ignored: an address with it reads exactly as the same address without it', () => {
    for (const search of ['', '?nosave=1&fixture=late', '?lang=de&seed=12', '?fixture=complete&panel=none&content=unchecked']) {
      const without = parseHooks(search);
      for (const rt of ['rt=1', 'rt=0', 'rt=true']) {
        const withIt = parseHooks(search === '' ? `?${rt}` : `${search}&${rt}`);
        expect(withIt, `${search} with ${rt}`).toEqual(without);
        expect(Object.keys(withIt)).not.toContain('rt');
      }
    }
    expect(parseHooks('?nosave=1&rt=1&fixture=late')).toMatchObject({ nosave: true, fixture: 'late' });
  });
});
