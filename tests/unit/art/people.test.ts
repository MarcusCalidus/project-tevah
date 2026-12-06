import { describe, expect, it } from 'vitest';
import { buildingGround, groundModel, heightAt, MAT, newSample, sampleGround } from '../../../src/art/ground.ts';
import { PATH_WIDTH } from '../../../src/art/ground.ts';
import { worldCentre } from '../../../src/art/hex.ts';
import { hexSteps, nephilimOf, villageLayout, villagersOf } from '../../../src/art/people.ts';
import { siteLayout } from '../../../src/art/placement.ts';
import { shownAt, shownHex } from '../../../src/render/explored.ts';
import { peopleOf, shownPeople } from '../../../src/render/figures.ts';
import { FIXTURES, fixtureState, getMap, playerView } from '../../../src/sim/index.ts';
import { features } from '../../../src/art/features.ts';
import { hexAtWorld } from '../../../src/art/hex.ts';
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

  it('draws nobody in the mist’s soft edge, where they stand or anywhere they walk, and moves nobody elsewhere for it', () => {
    let left = 0;
    for (const f of FIXTURES) {
      const view = playerView(fixtureState(f));
      const shown = shownPeople(map, view);
      for (const p of shown) {
        expect(shownAt(map, view, p.x, p.y)).toBe(true);
        for (const q of p.route ?? []) expect(shownAt(map, view, q.x, q.y)).toBe(true);
      }
      // Whoever is drawn stands exactly where the art placed them; whoever stood in the mist is left out.
      const all = peopleOf(map, view).filter((p) => shownHex(map, view, p.hex));
      for (const p of shown) expect(all.find((q) => q.key === p.key)).toEqual(p);
      left += all.length - shown.length;
    }
    // The fixtures do have someone near a hidden hex: the rule is not vacuous.
    expect(left).toBeGreaterThan(0);
  });

  it('leaves the village people as they are when a member of the family comes to the settlement', () => {
    const s = map.settlements[0] as number;
    const visit: PlayerView = { ...mid, members: mid.members.map((m, i) => (i === 0 ? { ...m, position: s } : m)) };
    const before = shownPeople(map, mid).filter((p) => p.hex === s && !p.body.startsWith('figure_'));
    const after = shownPeople(map, visit).filter((p) => p.hex === s && !p.body.startsWith('figure_'));
    expect(after).toEqual(before);
  });
});

describe('the Nephilim keep the rule (CONTRIBUTING section 2), for every fixture and every region’s danger', () => {
  const f = features(map);
  const segments = f.paths.flatMap((c) => Array.from({ length: c.xs.length - 1 }, (_, i) => [c.xs[i] as number, c.ys[i] as number, c.xs[i + 1] as number, c.ys[i + 1] as number] as const));
  const toPath = (x: number, y: number): number => {
    let best = Infinity;
    for (const [x1, y1, x2, y2] of segments) {
      const dx = x2 - x1;
      const dy = y2 - y1;
      const t = Math.max(0, Math.min(1, ((x - x1) * dx + (y - y1) * dy) / (dx * dx + dy * dy || 1)));
      best = Math.min(best, Math.hypot(x - x1 - dx * t, y - y1 - dy * t));
    }
    return best;
  };
  const footprint = new Set(map.arkFootprint ?? []);
  const hexOf = (x: number, y: number): number => {
    const h = hexAtWorld(x, y);
    return h.row * map.cols + h.col;
  };
  /** Every point where a figure stands, or every point of its walk. */
  const pointsOf = (g: { x: number; y: number; route: readonly { x: number; y: number }[] | null }): { x: number; y: number }[] => {
    if (!g.route || g.route.length < 2) return [{ x: g.x, y: g.y }];
    const out: { x: number; y: number }[] = [];
    for (let i = 0; i + 1 < g.route.length; i++) {
      const a = g.route[i] as { x: number; y: number };
      const b = g.route[i + 1] as { x: number; y: number };
      for (let k = 0; k <= 20; k++) out.push({ x: a.x + ((b.x - a.x) * k) / 20, y: a.y + ((b.y - a.y) * k) / 20 });
    }
    return out;
  };
  const check = (view: PlayerView): number => {
    const giants = nephilimOf(map, view);
    for (const g of giants) {
      for (const p of pointsOf(g)) {
        const hex = hexOf(p.x, p.y);
        for (const m of view.members) expect(hexSteps(map, m.position, hex)).toBeGreaterThan(2);
        for (const s of map.settlements) expect(hexSteps(map, s, hex)).toBeGreaterThan(1);
        expect(footprint.has(hex)).toBe(false);
        expect(toPath(p.x, p.y)).toBeGreaterThan(PATH_WIDTH / 2);
      }
    }
    return giants.length;
  };
  const hexesAt = (from: number, d: number): number[] => map.hexes.filter((h) => hexSteps(map, from, h.index) === d).map((h) => h.index);

  it('no figure stands or walks within two hexes of a member, on or beside a settlement, on the footprint or on a path', () => {
    let seen = 0;
    for (const fixture of FIXTURES) {
      const base = playerView(fixtureState(fixture));
      for (const status of ['threatened', 'unsafe'] as const) {
        const danger: PlayerView = { ...base, regions: base.regions.map((r) => ({ ...r, status })) };
        // The family far away (all in one corner hex), then each figure's hex approached at 0, 1, 2 and 3 steps.
        const corner = map.hexes.reduce((a, h) => (hexSteps(map, map.home, h.index) > hexSteps(map, map.home, a.index) ? h : a)).index;
        const far: PlayerView = { ...danger, members: danger.members.map((m) => ({ ...m, position: corner })) };
        const giants = nephilimOf(map, far);
        seen += check(far) + check(danger);
        for (const g of giants.slice(0, 3)) {
          for (const d of [0, 1, 2, 3]) {
            const at = hexesAt(g.hex, d)[0];
            if (at === undefined) continue;
            const near: PlayerView = { ...far, members: far.members.map((m, i) => (i === 0 ? { ...m, position: at } : m)) };
            check(near);
            // Within two steps the figure is gone; three steps away it stays where it was.
            const again = nephilimOf(map, near).find((x) => x.key === g.key);
            if (d <= 2) expect(again).toBeUndefined();
            else expect(again).toEqual(g);
          }
        }
      }
    }
    expect(seen).toBeGreaterThan(20);
  });
});
