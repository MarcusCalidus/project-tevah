import { describe, expect, it } from 'vitest';
import { keptTree, scatterAt, standAt, timberLevel, TIMBER_LEVELS } from '../../../src/art/placement.ts';
import type { GroundView } from '../../../src/art/ground-view.ts';
import { getMap } from '../../../src/sim/index.ts';
import { shownHex } from '../../../src/render/explored.ts';
import { QUALITIES } from '../../../src/render/quality.ts';
import { TRUNK_REACH, Trunks } from '../../../src/render/rt-trunks.ts';
import { playMap } from './rt-harness.ts';

/**
 * Step 25c, round 2: the trunks the map draws, which what is pulled keeps off (rt-trunks.ts). They are
 * the trees render/objects.ts draws for a view: each shown forest hex's stand at its timber level and
 * the lone conifers of shown open land; nothing of a hidden hex. Round 3: thinned as the map thins
 * them at the quality level in use (objects.ts: `keptTree` by `treeShare`).
 */

const map = getMap();

/** The trunks the map draws for `view` at a quality level's tree share, and those of its stands it leaves out. */
function drawnOf(view: GroundView, share: number): { drawn: { x: number; y: number }[]; left: { x: number; y: number }[] } {
  const shown = (h: number): boolean => shownHex(map, view, h);
  const timber = new Map(view.timber.map((t) => [t.hex, t.logs]));
  const drawn: { x: number; y: number }[] = [];
  const left: { x: number; y: number }[] = [];
  for (const hex of map.hexes) {
    if (!shown(hex.index)) continue;
    if (hex.terrain === 'forest') {
      const level = Math.min(TIMBER_LEVELS - 1, timberLevel((timber.get(hex.index) ?? hex.fullTimber) / (hex.fullTimber || 1)));
      const { trees } = standAt(map, hex.index, level, shown);
      for (const t of trees) (keptTree(trees, t, level, share) ? drawn : left).push(t);
    }
    drawn.push(...scatterAt(map, hex.index).filter((p) => p.kind === 'conifer'));
  }
  return { drawn, left };
}

function groundsOf(): GroundView[] {
  const grounds: GroundView[] = [];
  playMap({ seed: 1, units: 2, speed: 2, frames: 0 }, () => undefined, (_v, p) => {
    const g = p.sync.ground;
    if (g && grounds[grounds.length - 1] !== g) grounds.push(g);
  });
  return grounds;
}

describe('the trunks the map draws (rt-trunks.ts)', () => {
  it('at the low and medium quality levels, and after a change of level: every trunk the map draws is in the list, and no tree the level leaves out stops anything', () => {
    const grounds = groundsOf();
    const view = grounds[grounds.length - 1] as GroundView;
    const lowShare = QUALITIES.low.treeShare;
    const changed = new Trunks(map, QUALITIES.high.treeShare);
    changed.setView(view);
    changed.setShare(lowShare);
    for (const [name, trunks] of [
      ['low', new Trunks(map, lowShare)],
      ['medium', new Trunks(map, QUALITIES.medium.treeShare)],
      ['high to low', changed],
    ] as const) {
      const share = name === 'medium' ? QUALITIES.medium.treeShare : lowShare;
      trunks.setView(view);
      const { drawn, left } = drawnOf(view, share);
      expect(left.length, name).toBeGreaterThan(0);
      for (const p of drawn) expect(trunks.nearSegment(p.x, p.y, p.x, p.y, 0), name).toBe(true);
      // A tree left out, with no drawn trunk within twice the reach: nothing stops at it.
      const alone = left.filter((p) => !drawn.some((q) => Math.hypot(q.x - p.x, q.y - p.y) < 2 * TRUNK_REACH));
      expect(alone.length, name).toBeGreaterThan(0);
      for (const p of alone) expect(trunks.nearSegment(p.x, p.y, p.x, p.y, 0), name).toBe(false);
    }
  });

  it('seed 1, 2 seasons: every tree of a shown hex is found at its trunk, no place far from every tree is, and a stand is read again only where it changed', () => {
    const grounds = groundsOf();
    expect(grounds.length).toBeGreaterThan(1);
    const trunks = new Trunks(map);
    for (const view of grounds) {
      trunks.setView(view);
      const shown = (h: number): boolean => shownHex(map, view, h);
      const timber = new Map(view.timber.map((t) => [t.hex, t.logs]));
      const pts: { x: number; y: number }[] = [];
      for (const hex of map.hexes) {
        if (!shown(hex.index)) continue;
        if (hex.terrain === 'forest') {
          const level = Math.min(TIMBER_LEVELS - 1, timberLevel((timber.get(hex.index) ?? hex.fullTimber) / (hex.fullTimber || 1)));
          pts.push(...standAt(map, hex.index, level, shown).trees);
        }
        pts.push(...scatterAt(map, hex.index).filter((p) => p.kind === 'conifer'));
      }
      expect(pts.length).toBeGreaterThan(0);
      for (const p of pts) expect(trunks.nearSegment(p.x, p.y, p.x, p.y, 0)).toBe(true);
      // A segment that passes a trunk a hair further than its reach, with no other trunk near, is clear of it.
      const gap = TRUNK_REACH * 1.01;
      const far = pts.filter((p) => !pts.some((q) => q !== p && Math.hypot(q.x - p.x, q.y - (p.y + gap)) < 0.01 + 2 * TRUNK_REACH));
      expect(far.length).toBeGreaterThan(0);
      for (const p of far.slice(0, 200)) expect(trunks.nearSegment(p.x - 0.005, p.y + gap, p.x + 0.005, p.y + gap, 0)).toBe(false);
    }
    // The last view again reads nothing.
    const before = trunks.counts.stands;
    trunks.setView(grounds[grounds.length - 1] as GroundView);
    expect(trunks.counts.stands).toBe(before);
  });
});
