import { describe, expect, it } from 'vitest';
import { features } from '../../../src/art/features.ts';
import { buildingGround, groundModel, heightAt, hexDistance, MAT, newSample, onBuildingGround, PATH_WIDTH, PATH_WOBBLE, riverHalfWidth, sampleGround } from '../../../src/art/ground.ts';
import { BOUND_OUTER, BOUND_RISE, BOUND_SHARED, newPlotPoint, onSoil, pieceOutline, pieceSigned, plotAt, plotClearance } from '../../../src/art/plots.ts';
import { worldCentre } from '../../../src/art/hex.ts';
import type { EdgePiece } from '../../../src/art/placement.ts';
import { BANK_JUNCTION_CLEAR, BANK_PATH_CLEAR, BANK_T_CLEAR, BERM_HEIGHT, BERM_RUN_MIN, BERM_SECTION, BERM_RUN_SHARE, coverAt, fieldEdgeLayout, reapedFrom, scatterAt, settlementLayout, sheafLayout, siteLayout, standAt, STAND_STEP, TIMBER_LEVELS } from '../../../src/art/placement.ts';
import { getMap } from '../../../src/sim/index.ts';
import { PITCH_CLOSE } from '../../../src/render/camera.ts';
import { bermGeometry } from '../../../src/render/berms.ts';
import { HEIGHT_SCALE } from '../../../src/render/heights.ts';

const map = getMap();
const model = groundModel(map);

describe('life on open ground (scatterAt)', () => {
  const all = map.hexes.flatMap((h) => scatterAt(map, h.index).map((p) => ({ ...p, hex: h.index })));

  it('is the same every time', () => {
    for (const h of map.hexes.slice(0, 60)) expect(scatterAt(map, h.index)).toEqual(scatterAt(map, h.index));
    expect(all.length).toBeGreaterThan(100);
  });

  it('stands on open meadow or hill only: never on a plot, a path, a yard, the building ground, the river or a seep, nor at a hex middle', () => {
    const s = newSample();
    for (const p of all) {
      sampleGround(model, p.x, p.y, 64, s);
      expect([MAT.meadow, MAT.hill]).toContain(s.mat);
      expect(s.wear).toBeLessThanOrEqual(0.02);
      const hex = map.hexes[p.hex] as { col: number; row: number; terrain: string };
      expect(['forest', 'water', 'ford', 'home', 'ark', 'settlement']).not.toContain(hex.terrain);
      const c = worldCentre(hex.col, hex.row);
      expect(Math.hypot(p.x - c.x, p.y - c.y)).toBeGreaterThanOrEqual(0.11);
      // Clear of field land, whichever hex it lies in: a piece may reach a little into plain beside it.
      expect(plotClearance(map, p.x, p.y)).toBeGreaterThanOrEqual(0.06);
    }
  });

  it('is denser on hills than on plain meadow', () => {
    const per = (terrain: string): number => {
      const hexes = map.hexes.filter((h) => h.terrain === terrain);
      return all.filter((p) => map.hexes[p.hex]?.terrain === terrain).length / Math.max(1, hexes.length);
    };
    expect(per('hill')).toBeGreaterThan(per('plain'));
  });
});

describe("the ground's dressing (coverAt)", () => {
  const all = map.hexes.flatMap((h) => coverAt(map, h.index).map((p) => ({ ...p, hex: h.index })));
  const of = (kind: string) => all.filter((p) => p.kind === kind);

  it('is the same every time, and every kind is placed', () => {
    for (const h of map.hexes.slice(0, 80)) expect(coverAt(map, h.index)).toEqual(coverAt(map, h.index));
    for (const kind of ['grass', 'scrub', 'fern', 'forestRock', 'oldStump', 'reeds', 'pebbles']) expect(of(kind).length).toBeGreaterThan(10);
  });

  it('lies in its own hex, never at its middle, on a path, a yard, the building ground, a field, or in the water', () => {
    const s = newSample();
    const site = buildingGround(map);
    for (const p of all) {
      const hex = map.hexes[p.hex] as { col: number; row: number; terrain: string };
      const c = worldCentre(hex.col, hex.row);
      expect(hexDistance(p.x - c.x, p.y - c.y)).toBeLessThanOrEqual(0.5 + 1e-9);
      expect(Math.hypot(p.x - c.x, p.y - c.y)).toBeGreaterThanOrEqual(0.1);
      sampleGround(model, p.x, p.y, 64, s);
      expect(s.wear).toBeLessThanOrEqual(0.02);
      expect([MAT.bed, MAT.soil, MAT.bank, MAT.clay, MAT.site, MAT.tar, MAT.stain, MAT.cut]).not.toContain(s.mat);
      if (site) expect(onBuildingGround(site, p.x, p.y)).toBe(false);
      // Clear of field land, whichever hex it lies in: a piece may reach a little into plain beside it.
      expect(plotClearance(map, p.x, p.y)).toBeGreaterThanOrEqual(0.06);
      expect(['home', 'ark', 'settlement', 'ford']).not.toContain(hex.terrain);
    }
  });

  it('puts grass and scrub on open meadow and hill, the forest floor on forest hexes clear of every tree, reeds and pebbles by the water', () => {
    const s = newSample();
    for (const p of [...of('grass'), ...of('scrub')]) {
      sampleGround(model, p.x, p.y, 64, s);
      expect([MAT.meadow, MAT.hill]).toContain(s.mat);
      expect(['forest', 'water', 'ford']).not.toContain(map.hexes[p.hex]?.terrain);
    }
    for (const p of [...of('fern'), ...of('forestRock'), ...of('oldStump')]) {
      expect(map.hexes[p.hex]?.terrain).toBe('forest');
      // Clear of the trees of a full stand, at their trunks' foot.
      for (const t of standAt(map, p.hex, TIMBER_LEVELS - 1).trees) expect(Math.hypot(t.x - p.x, t.y - p.y)).toBeGreaterThan(STAND_STEP * 0.3);
    }
    const f = features(map);
    for (const p of [...of('reeds'), ...of('pebbles')]) {
      // Beside the river: within a little of its water's edge, outside the water.
      let best = Infinity;
      f.river.forEach((curve, ci) => {
        for (let i = 0; i < curve.xs.length; i++) best = Math.min(best, Math.hypot((curve.xs[i] as number) - p.x, (curve.ys[i] as number) - p.y) - riverHalfWidth(f, ci, curve.s[i] as number, curve.xs[i] as number, curve.ys[i] as number));
      });
      expect(best).toBeGreaterThan(-0.02);
      expect(best).toBeLessThan(0.09);
    }
  });

  it('turns the plant cards all round, as the camera turns (step 26b: the spread and the share seen edge-on in plant-facing.test.ts)', () => {
    // Until step 26b the camera never turned and the cards kept facing it, within 0.3 of south.
    for (const kind of ['grass', 'scrub', 'reeds']) {
      const list = of(kind);
      for (const p of list) expect(Math.abs(p.rotation)).toBeLessThanOrEqual(Math.PI);
      // About half of each kind turned more than a quarter turn from south.
      expect(list.filter((p) => Math.abs(p.rotation) > Math.PI / 2).length / list.length).toBeGreaterThan(0.4);
    }
  });
});

describe('fields', () => {
  it('lays low banks along each piece’s bound, as wide as the bound, never twice and none where a path comes in', () => {
    const s = newSample();
    const all: EdgePiece[] = [];
    for (const f of map.fields) {
      const pieces = fieldEdgeLayout(map, f);
      expect(pieces.length).toBeGreaterThan(2);
      for (const e of pieces) {
        sampleGround(model, e.x, e.y, 64, s);
        expect(s.wear).toBeLessThanOrEqual(0.05);
        // On the bound of its own piece: within the bound's width of the outline.
        expect(Math.abs(pieceSigned(map, f, e.x, e.y))).toBeLessThanOrEqual(BOUND_OUTER[1] + 0.012);
        // Along the outline, not across it: both its ends lie on the bound too.
        for (const end of [-0.5, 0.5]) expect(Math.abs(pieceSigned(map, f, e.x + Math.cos(-e.rotation) * e.length * end, e.y + Math.sin(-e.rotation) * e.length * end))).toBeLessThanOrEqual(BOUND_OUTER[1] + 0.012);
        expect(e.width).toBeLessThanOrEqual(2 * BOUND_SHARED[1] + 1e-9);
        // Lower than a knee: at most BERM_HEIGHT over the bound's own rise.
        expect(e.height).toBeLessThanOrEqual(1);
        expect(e.height).toBeGreaterThan(0);
        all.push(e);
      }
    }
    // A shared line's bank is laid by one of its two pieces only.
    for (let i = 0; i < all.length; i++) for (let j = i + 1; j < all.length; j++) expect(Math.hypot((all[i] as EdgePiece).x - (all[j] as EdgePiece).x, (all[i] as EdgePiece).y - (all[j] as EdgePiece).y)).toBeGreaterThan(0.02);
  });

  it('keeps the berms lower than a knee: their height and the bound’s rise together under half a metre', () => {
    // One world unit is about 20 m.
    expect((BERM_HEIGHT + BOUND_RISE) * 20).toBeLessThan(0.5);
    // And the mesh as drawn: its highest vertex over the land under it (which has the bound's rise in it).
    let most = 0;
    for (const f of map.fields) {
      const ground = (x: number, z: number): number => heightAt(map, x, z) * HEIGHT_SCALE;
      const g = bermGeometry(fieldEdgeLayout(map, f), ground, { x: 0, z: 0 }, 300 + f);
      const pos = g?.getAttribute('position');
      if (pos) for (let i = 0; i < pos.count; i++) most = Math.max(most, pos.getY(i) - ground(pos.getX(i), pos.getZ(i)));
    }
    expect(most).toBeGreaterThan(0);
    expect((most + BOUND_RISE) * 20).toBeLessThan(0.5);
  });

  it('breaks the berms: none shorter than BERM_RUN_MIN or longer than BERM_RUN_SHARE of its piece’s outline, and a third of every outline free of berm', () => {
    const p = newPlotPoint();
    const all = map.fields.map((f) => ({ f, pieces: fieldEdgeLayout(map, f) }));
    const shares: number[] = [];
    let longest = 0;
    for (const { f, pieces } of all) {
      const ring = pieceOutline(map, f, 160, p);
      let outline = 0;
      for (let i = 0; i < ring.length; i++) outline += Math.hypot((ring[(i + 1) % ring.length] as { x: number }).x - (ring[i] as { x: number }).x, (ring[(i + 1) % ring.length] as { y: number }).y - (ring[i] as { y: number }).y);
      // Each berm's length: its pieces, one after another.
      const runs = new Map<number, number>();
      for (const e of pieces) runs.set(e.run, (runs.get(e.run) ?? 0) + e.length);
      for (const length of runs.values()) {
        // A piece's ends lie on the outline's steps: a berm may fall a step short of the least.
        expect(length, `a berm of ${f}`).toBeGreaterThanOrEqual(BERM_RUN_MIN - 0.03);
        expect(length / outline, `a berm of ${f}`).toBeLessThanOrEqual(BERM_RUN_SHARE + 0.02);
        longest = Math.max(longest, length / outline);
      }
      // The outline's steps that a berm lies on, its own or its neighbour's on a shared line.
      let covered = 0;
      for (const o of ring) {
        const on = all.some(({ pieces: ps }) =>
          ps.some((e) => {
            const ux = Math.cos(-e.rotation);
            const uy = Math.sin(-e.rotation);
            const t = (o.x - e.x) * ux + (o.y - e.y) * uy;
            const across = -(o.x - e.x) * uy + (o.y - e.y) * ux;
            return Math.abs(t) <= e.length / 2 + 0.004 && Math.abs(across) <= e.width / 2 + 0.03;
          }),
        );
        if (on) covered++;
      }
      shares.push(1 - covered / ring.length);
      expect(1 - covered / ring.length, `free share of ${f}`).toBeGreaterThanOrEqual(1 / 3);
    }
    expect(longest).toBeGreaterThan(0.08);
    expect(Math.max(...shares)).toBeLessThan(0.95);
  });

  it('keeps every part of a berm clear of a point where three pieces of land meet (no join, no T there)', () => {
    const p = newPlotPoint();
    let junctions = 0;
    let nearest = Infinity;
    for (const f of map.fields) {
      const hex = map.hexes[f] as { col: number; row: number };
      const c = worldCentre(hex.col, hex.row);
      // The points where three owners (pieces or open land) lie within a step of one another.
      const meet: [number, number][] = [];
      for (let x = c.x - 0.75; x <= c.x + 0.75; x += 0.012) {
        for (let z = c.y - 0.75; z <= c.y + 0.75; z += 0.012) {
          const seen = new Set<number>();
          for (const [dx, dz] of [[0, 0], [0.012, 0], [0, 0.012], [0.012, 0.012]] as const) {
            plotAt(map, x + dx, z + dz, p);
            seen.add(p.owner);
          }
          if (seen.size >= 3) meet.push([x + 0.006, z + 0.006]);
        }
      }
      junctions += meet.length;
      for (const e of fieldEdgeLayout(map, f)) {
        const ux = Math.cos(-e.rotation);
        const uy = Math.sin(-e.rotation);
        for (let t = -0.5; t <= 0.5; t += 0.1) {
          const x = e.x + ux * e.length * t;
          const y = e.y + uy * e.length * t;
          // As wide as it is drawn; what the code means (BANK_JUNCTION_CLEAR + BANK_T_CLEAR), less the
          // grid's step that finds a junction here (0.012). It asked for 0.03 before the second review of step 24.
          for (const [jx, jy] of meet) {
            const d = Math.hypot(x - jx, y - jy) - (e.width / 2) * BERM_SECTION.wide;
            nearest = Math.min(nearest, d);
            expect(d, `berm of ${f} at ${x.toFixed(3)},${y.toFixed(3)}`).toBeGreaterThan(BANK_JUNCTION_CLEAR + BANK_T_CLEAR - 0.012);
          }
        }
      }
    }
    expect(junctions).toBeGreaterThan(20);
    expect(nearest).toBeLessThan(0.2);
  });

  it('keeps every berm off the worn paths as the ground draws them, so a path comes to a field between two ends', () => {
    const paths = features(map).paths;
    // Clear of the path's edge as the ground draws it (its half width and its wobble) by the number
    // asked (0.035), with the berm as wide as it is drawn: measured from the path's half width alone,
    // the test passed at BANK_PATH_CLEAR = 0 (the second review of step 24, mutation X2).
    expect(BANK_PATH_CLEAR).toBeGreaterThanOrEqual(0.035);
    const clear = PATH_WIDTH / 2 + PATH_WOBBLE + 0.035 - 0.004;
    let near = 0;
    for (const f of map.fields) {
      for (const e of fieldEdgeLayout(map, f)) {
        const ux = Math.cos(-e.rotation);
        const uy = Math.sin(-e.rotation);
        for (let t = -0.5; t <= 0.5; t += 0.1) {
          for (const w of [-0.5, 0, 0.5]) {
            const x = e.x + ux * e.length * t - uy * e.width * BERM_SECTION.wide * w;
            const y = e.y + uy * e.length * t + ux * e.width * BERM_SECTION.wide * w;
            let best = Infinity;
            for (const c of paths) {
              for (let i = 1; i < c.xs.length; i++) {
                const ax = c.xs[i - 1] as number;
                const ay = c.ys[i - 1] as number;
                const dx = (c.xs[i] as number) - ax;
                const dy = (c.ys[i] as number) - ay;
                const q = Math.min(1, Math.max(0, ((x - ax) * dx + (y - ay) * dy) / (dx * dx + dy * dy || 1)));
                best = Math.min(best, Math.hypot(x - (ax + dx * q), y - (ay + dy * q)));
              }
            }
            if (best < clear + 0.1) near++;
            expect(best, `berm of ${f} at ${x.toFixed(3)},${y.toFixed(3)}`).toBeGreaterThanOrEqual(clear);
          }
        }
      }
    }
    // Paths do come close to fields: the rule is tried.
    expect(near).toBeGreaterThan(10);
  });

  it('never sets a bank’s end against another bank’s side near square, seen from any yaw the camera can take', () => {
    const all = map.fields.flatMap((f) => fieldEdgeLayout(map, f));
    const axis = (e: EdgePiece): [number, number] => [Math.cos(-e.rotation), Math.sin(-e.rotation)];
    // The angle two ground directions make on screen, for a yaw and a pitch (the ground's depth is foreshortened by sin(pitch)).
    const seen = (a: [number, number], b: [number, number], yaw: number, pitch: number): number => {
      const c = Math.cos(yaw);
      const s = Math.sin(yaw);
      const k = Math.sin(pitch);
      const ax = c * a[0] - s * a[1];
      const ay = (s * a[0] + c * a[1]) * k;
      const bx = c * b[0] - s * b[1];
      const by = (s * b[0] + c * b[1]) * k;
      return Math.acos(Math.min(1, Math.abs(ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by))));
    };
    const pitches = [PITCH_CLOSE, Math.PI / 5, Math.PI / 4, Math.PI / 3, Math.PI / 2];
    for (const a of all) {
      const [ux, uy] = axis(a);
      for (const end of [-1, 1]) {
        const ex = a.x + ux * end * (a.length / 2);
        const ey = a.y + uy * end * (a.length / 2);
        for (const b of all) {
          if (b === a) continue;
          const [vx, vy] = axis(b);
          // The end's distance from b's body (its middle line, less half its width).
          const t = Math.max(-b.length / 2, Math.min(b.length / 2, (ex - b.x) * vx + (ey - b.y) * vy));
          const d = Math.hypot(ex - (b.x + vx * t), ey - (b.y + vy * t)) - b.width / 2;
          if (d > BANK_T_CLEAR) continue;
          // Against b's side: an end that meets b's end is a bend of one line (the next bank along it), not a T.
          if (Math.abs(t) > b.length / 2 - BANK_T_CLEAR) continue;
          for (const pitch of pitches) {
            for (let k = 0; k < 72; k++) {
              const angle = seen([ux, uy], [vx, vy], (k / 72) * Math.PI * 2, pitch);
              expect(angle, `bank at ${a.x.toFixed(2)},${a.y.toFixed(2)} against ${b.x.toFixed(2)},${b.y.toFixed(2)}`).toBeLessThan(Math.PI / 2 - Math.PI / 9);
            }
          }
        }
      }
    }
  });

  it('lays the sheaves of a ripe field on its reaped part, on the plot', () => {
    for (const f of map.fields) {
      const plot = features(map).plots[f];
      if (!plot) continue;
      const hex = map.hexes[f] as { col: number; row: number };
      const c = worldCentre(hex.col, hex.row);
      const reap = reapedFrom(map, f);
      for (const t of sheafLayout(map, f)) {
        const lx = t.x - c.x;
        const ly = t.y - c.y;
        const u = Math.cos(plot.angle) * lx + Math.sin(plot.angle) * ly;
        expect(reap >= 0 ? u > reap : u < reap).toBe(true);
        expect(onSoil(map, t.x, t.y, 0, f)).toBe(true);
      }
    }
  });
});

describe('settlements and the building ground', () => {
  it('places a smithy only where the map names a smith, tents and a pen only where it names tents, and keeps the middle open', () => {
    for (const s of map.settlements) {
      const l = settlementLayout(map, s);
      expect(l.smithy !== null).toBe(map.smiths.includes(s));
      expect(l.wares !== null).toBe(map.smiths.includes(s));
      expect(l.tents.length > 0).toBe(map.tents.includes(s));
      expect(l.pen !== null).toBe(map.tents.includes(s));
      expect(l.clusters.length).toBeGreaterThan(0);
      const hex = map.hexes[s] as { col: number; row: number };
      const c = worldCentre(hex.col, hex.row);
      for (const t of [...l.dwellings, ...l.tents, ...(l.smithy ? [l.smithy] : []), ...(l.pen ? [l.pen] : [])]) expect(Math.hypot(t.x - c.x, t.y - c.y)).toBeGreaterThan(0.2);
      expect(settlementLayout(map, s)).toEqual(l);
    }
  });

  it('sets out tools, planks and the tar pot on the building ground, the tools never turned far', () => {
    const site = siteLayout(map);
    expect(site.tools.map((t) => t.kind).sort()).toEqual(['adze', 'axe', 'mallet']);
    for (const t of site.tools) expect(Math.abs(t.rotation)).toBeLessThanOrEqual(0.15);
    for (const p of [site.planks, site.tarPot, ...site.tools]) {
      expect(Math.abs(p.x - site.ground.x)).toBeLessThan(site.ground.halfLength);
      expect(Math.abs(p.y - site.ground.y)).toBeLessThan(site.ground.halfDepth);
    }
  });
});
