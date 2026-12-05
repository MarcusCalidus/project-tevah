import { describe, expect, it } from 'vitest';
import { buildingGround, groundModel, heightAt, MAT, newSample, sampleGround } from '../../../src/art/ground.ts';
import { worldCentre } from '../../../src/art/hex.ts';
import { hexSteps, nephilimOf, villageLayout, villagersOf } from '../../../src/art/people.ts';
import { siteLayout } from '../../../src/art/placement.ts';
import { shownHex } from '../../../src/render/explored.ts';
import { shownPeople } from '../../../src/render/figures.ts';
import { fixtureState, getMap, playerView } from '../../../src/sim/index.ts';
import type { PlayerView } from '../../../src/sim/index.ts';

const map = getMap();
const mid = playerView(fixtureState('midgame'));

describe('the ark’s footprint is one building ground', () => {
  it('lies level and trodden across the whole footprint, with the work set out on it', () => {
    const g = buildingGround(map);
    expect(g).not.toBeNull();
    if (!g) return;
    const s = newSample();
    const model = groundModel(map);
    const level = heightAt(map, (g.x0 + g.x1) / 2, (g.y0 + g.y1) / 2);
    for (let i = 0; i <= 20; i++) {
      for (let j = 0; j <= 6; j++) {
        // A little way in from the ground's ragged edge.
        const x = g.x0 + 0.06 + ((g.x1 - g.x0 - 0.12) * i) / 20;
        const y = g.y0 + 0.06 + ((g.y1 - g.y0 - 0.12) * j) / 6;
        sampleGround(model, x, y, 64, s);
        expect(s.mat).toBe(MAT.site);
        expect(Math.abs(heightAt(map, x, y) - level)).toBeLessThan(1e-6);
      }
    }
    // The ark's row lies on it from the ark hex to the west end (whose outer half eases back to grass):
    // no hex gets a little site of its own.
    for (const i of map.arkRow) {
      const h = map.hexes[i] as { col: number; row: number };
      const c = worldCentre(h.col, h.row);
      sampleGround(model, Math.max(c.x, g.x0 + 0.06), c.y, 64, s);
      expect(s.mat).toBe(MAT.site);
    }
    const site = siteLayout(map);
    for (const p of [...site.trestles, site.beams, site.logs, site.logsNorth, site.planks, site.tarPot, ...site.tools]) {
      expect(p.x).toBeGreaterThan(g.x0);
      expect(p.x).toBeLessThan(g.x1);
      expect(p.y).toBeGreaterThan(g.y0);
      expect(p.y).toBeLessThan(g.y1);
    }
  });
});

describe('the village people and the Nephilim follow the view', () => {
  it('places the same people for the same view; the smith only where there is one, the herder only where there are tents', () => {
    expect(villagersOf(map)).toEqual(villagersOf(map));
    expect(nephilimOf(map, mid)).toEqual(nephilimOf(map, mid));
    for (const s of map.settlements) {
      const people = villageLayout(map, s);
      expect(people.length).toBeGreaterThan(3);
      expect(people.some((p) => p.move === 'smith')).toBe(map.smiths.includes(s));
      expect(people.some((p) => p.move === 'herd')).toBe(map.tents.includes(s));
      for (const p of people) expect(p.hex).toBe(s);
      people.forEach((p, i) => people.slice(i + 1).forEach((q) => expect(Math.hypot(p.x - q.x, p.y - q.y)).toBeGreaterThanOrEqual(0.025)));
    }
  });

  it('shows Nephilim only in threatened or unsafe regions, off settlements, never within two steps of the family', () => {
    const giants = nephilimOf(map, mid);
    expect(giants.length).toBeGreaterThan(0);
    const status = new Map(mid.regions.map((r) => [r.id, r.status]));
    for (const g of giants) {
      expect(['threatened', 'unsafe']).toContain(status.get(map.hexes[g.hex]?.region ?? 'home_valley'));
      expect(map.settlements).not.toContain(g.hex);
      for (const m of mid.members) expect(hexSteps(map, m.position, g.hex)).toBeGreaterThan(2);
    }
    // A region that becomes safe loses its figures.
    const safe: PlayerView = { ...mid, regions: mid.regions.map((r) => ({ ...r, status: 'safe' as const })) };
    expect(nephilimOf(map, safe)).toEqual([]);
    // A family member within two steps removes the figure; the others stay where they were.
    const one = giants[0];
    if (!one) return;
    const near: PlayerView = { ...mid, members: mid.members.map((m, i) => (i === 0 ? { ...m, position: one.hex } : m)) };
    const after = nephilimOf(map, near);
    expect(after.some((g) => g.key === one.key)).toBe(false);
    for (const g of after) expect(giants.find((x) => x.key === g.key)).toEqual(g);
  });

  it('draws nobody on a hex that is not explored, the village people and the Nephilim included', () => {
    for (const f of ['start', 'midgame', 'late'] as const) {
      const view = playerView(fixtureState(f));
      const shown = shownPeople(map, view);
      for (const p of shown) expect(shownHex(map, view, p.hex)).toBe(true);
      if (f === 'start') expect(shown.every((p) => p.body.startsWith('figure_'))).toBe(true);
    }
  });

  it('leaves the village people as they are when a member of the family comes to the settlement', () => {
    const s = map.settlements[0] as number;
    const visit: PlayerView = { ...mid, members: mid.members.map((m, i) => (i === 0 ? { ...m, position: s } : m)) };
    const before = shownPeople(map, mid).filter((p) => p.hex === s && !p.body.startsWith('figure_'));
    const after = shownPeople(map, visit).filter((p) => p.hex === s && !p.body.startsWith('figure_'));
    expect(after).toEqual(before);
  });
});
