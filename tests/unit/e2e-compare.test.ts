import { describe, expect, it } from 'vitest';
import { missing, pairsOf } from '../../tools/e2e-compare/compare.ts';

const report = (specs: [string, string, string][]) => ({
  suites: [
    {
      title: 'a.spec.ts',
      specs: [],
      suites: [{ title: 'group', specs: specs.map(([file, title, project]) => ({ title, file, tests: [{ projectName: project }] })) }],
    },
  ],
});

describe('e2e list comparison', () => {
  it('flattens nested suites into pairs', () => {
    expect(pairsOf(report([['a.spec.ts', 'one', 'desktop']]))).toEqual([{ project: 'desktop', title: 'one', file: 'a.spec.ts' }]);
  });

  it('reports a pair that is only in the first list, and ignores the file', () => {
    const before = report([
      ['a.spec.ts', 'one', 'desktop'],
      ['a.spec.ts', 'one', 'tablet'],
      ['a.spec.ts', 'two', 'desktop'],
    ]);
    const after = report([
      ['b.spec.ts', 'one', 'desktop'],
      ['b.spec.ts', 'one', 'tablet'],
      ['b.spec.ts', 'three', 'desktop'],
    ]);
    expect(missing(before, after).map((p) => `${p.project}:${p.title}`)).toEqual(['desktop:two']);
    expect(missing(after, before).map((p) => `${p.project}:${p.title}`)).toEqual(['desktop:three']);
  });

  it('reports nothing for equal lists', () => {
    const list = report([['a.spec.ts', 'one', 'desktop']]);
    expect(missing(list, list)).toEqual([]);
  });
});
