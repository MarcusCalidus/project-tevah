import { describe, expect, it } from 'vitest';
import { eveningShown, familyLayout, MOVE_OF, MOVES } from '../../../src/art/family.ts';
import { groundModel, MAT, newSample, sampleGround } from '../../../src/art/ground.ts';
import { homeLayout, onFieldEdge } from '../../../src/art/placement.ts';
import { siteWork } from '../../../src/art/ark.ts';
import { CALM_AT } from '../../../src/render/figures.ts';
import { fixtureState, getMap, playerView } from '../../../src/sim/index.ts';
import type { PlayerView } from '../../../src/sim/index.ts';

const map = getMap();
const views: Record<string, PlayerView> = Object.fromEntries(['start', 'midgame', 'late'].map((f) => [f, playerView(fixtureState(f as 'start'))]));

describe('the family on the map (art/family.ts)', () => {
  it('gives the same places for the same view, one figure per member on the member’s hex', () => {
    for (const view of Object.values(views)) {
      const a = familyLayout(map, view);
      expect(familyLayout(map, view)).toEqual(a);
      expect(a.map((p) => p.member)).toEqual(view.members.map((m) => m.id));
      for (const p of a) expect(p.hex).toBe(view.members.find((m) => m.id === p.member)?.position);
    }
  });

  it('follows the view: at the start the family sits together at home in the evening; in mid-game each works where the view puts them', () => {
    const start = familyLayout(map, views['start'] as PlayerView);
    expect(eveningShown(map, views['start'] as PlayerView)).toBe(true);
    expect(start.every((p) => p.hex === map.home && (p.move === 'sit_a' || p.move === 'sit_b'))).toBe(true);
    expect(new Set(start.map((p) => p.move))).toEqual(new Set(['sit_a', 'sit_b']));

    const mid = familyLayout(map, views['midgame'] as PlayerView);
    expect(eveningShown(map, views['midgame'] as PlayerView)).toBe(false);
    const changed = mid.filter((p, i) => p.hex !== start[i]?.hex || p.move !== start[i]?.move);
    expect(changed.length).toBeGreaterThan(4);
    // Each movement fits what the report says the member did.
    for (const p of mid) expect(p.move === MOVE_OF[p.doing] || (p.move === 'stand' && p.route === null)).toBe(true);
    expect(mid.some((p) => p.move === 'hew')).toBe(true);
    expect(mid.some((p) => p.move === 'carry' && p.route !== null && p.route.length >= 2)).toBe(true);
    // The evening can be asked for and is not shown when the phase says day.
    expect(familyLayout(map, views['start'] as PlayerView, 'day').every((p) => p.move === 'stand')).toBe(true);
  });

  it('never stands a figure on a field’s rows, in the river, in a house or on another figure; hewers stand at a trestle’s end', () => {
    const model = groundModel(map);
    const s = newSample();
    const home = homeLayout(map);
    for (const view of Object.values(views)) {
      const places = familyLayout(map, view);
      places.forEach((p, i) => {
        sampleGround(model, p.x, p.y, 64, s);
        // Soil only on a field's headland, where no row stands (step 24: the piece fills its hex).
        const headland = map.hexes[p.hex]?.terrain === 'field' && onFieldEdge(map, p.x, p.y);
        expect(headland ? [MAT.bed, MAT.wet, MAT.tar] : [MAT.soil, MAT.bed, MAT.wet, MAT.tar]).not.toContain(s.mat);
        // On the soil, only where no furrow is painted (the ground as drawn, not onFieldEdge's own answer).
        if (s.mat === MAT.soil) expect(Math.abs(s.aux)).toBe(0);
        for (const q of places.slice(i + 1)) expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThanOrEqual(0.04);
        // Outside every building's footprint (the model set's courtyard house is about 0.38 by 0.41 world units).
        if (p.hex === map.home) {
          for (const b of home.buildings) {
            const half = b.role === 'dwelling' ? { x: 0.19, y: 0.205 } : { x: b.width / 2, y: b.depth / 2 };
            expect(Math.abs(p.x - b.x) > half.x || Math.abs(p.y - b.y) > half.y).toBe(true);
          }
        }
        if (p.move === 'hew' && (p.hex === map.ark || (map.arkFootprint ?? []).includes(p.hex))) {
          // At a hewing trestle's end, looking along its log; or at the wall's foot, never in front of the staging.
          const site = siteWork(map, view);
          const t = site.gear.find((g) => g.kind === 'hewing' && Math.abs(g.y - p.y) < 0.01);
          if (t) expect(Math.abs(p.x - t.x)).toBeGreaterThan(t.halfX);
          else {
            expect(site.hull).not.toBeNull();
            if (site.hull) expect(p.y - site.hull.y1).toBeLessThan(0.08);
          }
          for (const g of site.gear.filter((q) => q.kind === 'scaffold')) expect(p.x > g.x + 1.84 / 20 || p.x < g.x - 8.3 / 20 || Math.abs(p.y - g.y) > 0.06).toBe(true);
        }
      });
    }
  });

  it('has a calm frame for every movement', () => {
    for (const m of MOVES) {
      expect(CALM_AT[m]).toBeGreaterThanOrEqual(0);
      expect(CALM_AT[m]).toBeLessThan(1);
    }
  });
});
