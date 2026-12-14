import { describe, expect, it } from 'vitest';
import { scatterAt, standAt, timberLevel, TIMBER_LEVELS } from '../../../src/art/placement.ts';
import type { GroundView } from '../../../src/art/ground-view.ts';
import { getMap } from '../../../src/sim/index.ts';
import { shownHex } from '../../../src/render/explored.ts';
import { TRUNK_REACH, Trunks } from '../../../src/render/rt-trunks.ts';
import { playMap } from './rt-harness.ts';

/**
 * Step 25c, round 2: the trunks the map draws, which what is pulled keeps off (rt-trunks.ts). They are
 * the trees render/objects.ts draws for a view: each shown forest hex's stand at its timber level and
 * the lone conifers of shown open land; nothing of a hidden hex.
 */

const map = getMap();

describe('the trunks the map draws (rt-trunks.ts)', () => {
  it('seed 1, 2 seasons: every tree of a shown hex is found at its trunk, no place far from every tree is, and a stand is read again only where it changed', () => {
    const grounds: GroundView[] = [];
    const parts = playMap({ seed: 1, units: 2, speed: 2, frames: 0 }, () => undefined, (_v, p) => {
      const g = p.sync.ground;
      if (g && grounds[grounds.length - 1] !== g) grounds.push(g);
    });
    expect(parts).toBeTruthy();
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
