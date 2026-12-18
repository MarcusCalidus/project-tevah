/**
 * The quality level's thinning of a wood (art/placement.ts `keptTree`, used by render/objects.ts) keeps
 * the tree each feller works at, and every tree of a wood at its first level, so that a feller never
 * swings at a tree that is not drawn, however the thinning is changed later.
 *
 * What it costs (measured on the fixed map, every wood at its full stand): at the low level up to 252
 * more trees than the thinning alone would draw (2,100 instead of 1,848), at the medium level 86 more.
 * No budget for trees is set anywhere; the maintainer has been told.
 */
import { describe, expect, it } from 'vitest';
import { familyLayout } from '../../../src/art/family.ts';
import { keptTree, standAt, timberLevel, TIMBER_LEVELS } from '../../../src/art/placement.ts';
import { QUALITIES } from '../../../src/render/quality.ts';
import { FIXTURES, getMap, MEMBERS, playerView } from '../../../src/sim/index.ts';
import type { PlayerView } from '../../../src/sim/index.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';

const map = getMap();
const shownIn = (v: PlayerView, hex: number): boolean => hex === map.home || hex === map.ark || map.arkFootprint.includes(hex) || (v.explored[hex] ?? 0) > 0;

describe('the thinning of a wood keeps the fellers’ trees', () => {
  it('keeps the tree each feller stands at, at every quality level and every timber level, on the fixtures', () => {
    let checked = 0;
    for (const f of FIXTURES) {
      const base = playerView(fixtureState(f));
      for (const wood of map.forests.filter((i) => shownIn(base, i)).slice(0, 6)) {
        const full = map.hexes[wood]?.fullTimber || 1;
        for (let level = 1; level < TIMBER_LEVELS; level++) {
          // The wood at this level's share of its timber.
          const v: PlayerView = { ...base, timber: base.timber.map((t) => (t.hex === wood ? { hex: wood, logs: (full * level) / (TIMBER_LEVELS - 1) } : t)) };
          const lv = timberLevel((full * level) / (TIMBER_LEVELS - 1) / full);
          const trees = standAt(map, wood, lv, (n) => shownIn(v, n)).trees;
          const plan = Object.fromEntries(MEMBERS.map((m) => [m, { task: 'fell' as const, hex: wood }]));
          for (const p of familyLayout(map, v, 'auto', plan)) {
            if (p.move !== 'fell') continue;
            const tree = trees.reduce((a, b) => (Math.hypot(a.x - p.x, a.y - p.y) < Math.hypot(b.x - p.x, b.y - p.y) ? a : b));
            for (const q of Object.values(QUALITIES)) expect(keptTree(trees, tree, lv, q.treeShare), `${f} ${wood} level ${lv} ${q.name}: ${p.member}'s tree thinned away`).toBe(true);
            checked++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(200);
  });

  it('keeps every tree of a wood at its first level, at every quality level', () => {
    for (const wood of map.forests.slice(0, 20)) {
      const trees = standAt(map, wood, 1).trees;
      expect(trees.length).toBeGreaterThan(0);
      for (const q of Object.values(QUALITIES)) for (const t of trees) expect(keptTree(trees, t, 1, q.treeShare)).toBe(true);
    }
  });
});
