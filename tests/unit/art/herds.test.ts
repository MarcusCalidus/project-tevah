import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { STEP as CATTLE_STEP } from '../../../src/art/cattle.ts';
import { ANIMAL_BODY, ANIMAL_GAP, bodyRadius, besidePen, HERD_WALK_SPEED, herdAt, herdPose, herdsOf, STEP as PEN_STEP, stride, WALK_CYCLE, WALL_CLEAR } from '../../../src/art/herds.ts';
import type { HerdAnimal, HerdAnimalPlace } from '../../../src/art/herds.ts';
import { villageLayout } from '../../../src/art/people.ts';
import { settlementLayout } from '../../../src/art/placement.ts';
import { PEN_RING } from '../../../src/art/rounds.ts';
import { getMap } from '../../../src/sim/index.ts';

/**
 * The herds at the pens (art/herds.ts): inside the pen, clear of its stones, never through one
 * another, at their own times; the herder beside the pen, never on its wall. The pen's numbers and
 * the animals' bodies are checked against the model files themselves.
 */

const map = getMap();
const W = 20;

/** Every vertex position of a model file (glTF axes: x across, y up, z to the front). */
function vertices(file: string): [number, number, number][] {
  const b = readFileSync(join('assets', 'models', `${file}.glb`));
  const len = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + len).toString()) as { meshes: { primitives: { attributes: { POSITION: number } }[] }[]; accessors: { bufferView: number; byteOffset?: number; count: number }[]; bufferViews: { byteOffset?: number }[] };
  const bin = b.subarray(20 + len + 8);
  const out: [number, number, number][] = [];
  for (const m of json.meshes) {
    for (const p of m.primitives) {
      const a = json.accessors[p.attributes.POSITION];
      if (!a) continue;
      const o = (json.bufferViews[a.bufferView]?.byteOffset ?? 0) + (a.byteOffset ?? 0);
      for (let i = 0; i < a.count; i++) out.push([bin.readFloatLE(o + i * 12), bin.readFloatLE(o + i * 12 + 4), bin.readFloatLE(o + i * 12 + 8)]);
    }
  }
  return out;
}

/** The pen's stones in a pen's own frame: their reach inward and outward as shares of PEN_RING's extents (the pen's footprint), from the file. */
const penStones = vertices('pen_stone');
const reach = penStones.map(([x, , z]) => Math.hypot((x - PEN_RING.cx) / PEN_RING.rx, (z - PEN_RING.cz) / PEN_RING.rz));

/** A world point in a pen's own frame (metres from the ring's middle at full size, as the file has it). */
function inPenFrame(hex: number, p: { x: number; y: number }): { x: number; z: number } {
  const pen = settlementLayout(map, hex).pen;
  if (!pen) throw new Error('no pen');
  const yaw = -pen.rotation;
  const dx = (p.x - pen.x) * W;
  const dz = (p.y - pen.y) * W;
  // Undo the turn, then the scale.
  const x = (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / pen.scale;
  const z = (dx * Math.sin(yaw) + dz * Math.cos(yaw)) / pen.scale;
  return { x, z };
}

/** The share of PEN_RING's extents at which a pen-frame point lies (1 on the ellipse of the extents). */
const share = (q: { x: number; z: number }): number => Math.hypot((q.x - PEN_RING.cx) / PEN_RING.rx, (q.z - PEN_RING.cz) / PEN_RING.rz);

/** Every point the animal's body footprint (a round of its turning radius) covers at a pose, on its rim. */
function rim(hex: number, pose: { x: number; y: number }, r: number): { x: number; z: number }[] {
  const out: { x: number; z: number }[] = [];
  for (let k = 0; k < 24; k++) {
    const a = (k / 24) * Math.PI * 2;
    out.push(inPenFrame(hex, { x: pose.x + (Math.cos(a) * r) / W, y: pose.y + (Math.sin(a) * r) / W }));
  }
  return out;
}

const herds = map.settlements.filter((s) => settlementLayout(map, s).pen !== null);

describe('the pen and the animals as the files have them', () => {
  it('the pen’s stones keep to PEN_RING, the footprint the herd and the herder are placed by (pen_stone.glb)', () => {
    // Since step 26e the wall is straight runs (rounds.ts PEN_WALL), laid inside the band where the old
    // ring of stones stood: no stone reaches into the animals' open middle, nor out onto the ground
    // where the herder walks and the cattle graze. (Until then PEN_RING was the ring's own measure, and
    // this test held each number equal to the file's.)
    expect(Math.min(...reach)).toBeGreaterThanOrEqual(PEN_RING.inner);
    expect(Math.max(...reach)).toBeLessThanOrEqual(PEN_RING.outer);
    // And it fills that band: no smaller pen inside the footprint.
    const xs = penStones.map((v) => v[0]);
    const zs = penStones.map((v) => v[2]);
    expect((Math.max(...xs) - Math.min(...xs)) / 2).toBeGreaterThan(PEN_RING.rx * 0.9);
    expect((Math.max(...zs) - Math.min(...zs)) / 2).toBeGreaterThan(PEN_RING.rz * 0.9);
  });

  it('ANIMAL_BODY is each animal’s reach forward, back and to the side (herd_<animal>.glb, facing +X)', () => {
    for (const animal of Object.keys(ANIMAL_BODY) as HerdAnimal[]) {
      const v = vertices(`herd_${animal}`);
      const b = ANIMAL_BODY[animal];
      expect(Math.max(...v.map((p) => p[0]))).toBeCloseTo(b.front, 1);
      expect(-Math.min(...v.map((p) => p[0]))).toBeCloseTo(b.back, 1);
      expect(Math.max(...v.map((p) => Math.abs(p[2])))).toBeCloseTo(b.half, 1);
    }
  });
});

describe('the herds stand and walk inside their pens', () => {
  it('there is a herd at every pen: a ewe with her lambs, or a nanny goat; and every animal of the set is seen somewhere', async () => {
    const { allHerdsOf } = await import('../../../src/art/cattle.ts');
    expect(herds.length).toBeGreaterThan(0);
    for (const s of herds) {
      const h = herdAt(map, s);
      expect(h.length).toBeGreaterThanOrEqual(1);
      expect(h.length).toBeLessThanOrEqual(3);
    }
    expect(new Set(allHerdsOf(map).map((a) => a.animal))).toEqual(new Set(Object.keys(ANIMAL_BODY)));
    // No herd where there is no pen.
    for (const s of map.settlements.filter((x) => !herds.includes(x))) expect(herdAt(map, s)).toEqual([]);
  });

  /** Poses along each animal's own timetable: every half second for ten minutes. */
  const poses = (a: HerdAnimalPlace): { x: number; y: number; rotation: number; walking: boolean }[] => {
    const speed = 0.5;
    const out = [herdPose(a, speed, null)];
    for (let t = 0; t <= 600; t += 0.5) out.push(herdPose(a, speed, t));
    return out;
  };

  it('every animal, at every moment, stands wholly inside the stones’ inner edge with room to spare', () => {
    for (const s of herds) {
      for (const a of herdAt(map, s)) {
        const r = bodyRadius(a.animal) + WALL_CLEAR * 0.99;
        for (const p of poses(a)) for (const q of rim(s, p, r)) expect(share(q)).toBeLessThanOrEqual(PEN_RING.inner + 1e-6);
      }
    }
  });

  it('no two animals ever come within reach of one another, whenever each is in its own time', () => {
    for (const s of herds) {
      const h = herdAt(map, s);
      for (let i = 0; i < h.length; i++) {
        for (let j = i + 1; j < h.length; j++) {
          const a = h[i] as HerdAnimalPlace;
          const b = h[j] as HerdAnimalPlace;
          const pa = poses(a);
          const pb = poses(b);
          let least = Infinity;
          for (const p of pa) for (const q of pb) least = Math.min(least, Math.hypot(p.x - q.x, p.y - q.y) * W);
          expect(least).toBeGreaterThanOrEqual(bodyRadius(a.animal) + bodyRadius(b.animal) + ANIMAL_GAP - 1e-6);
        }
      }
    }
  });

  /** How long after `t0` (within half a second) the animal sets off on a walk, to a twentieth of a second. */
  const findStart = (a: HerdAnimalPlace, t0: number): number => {
    let was = herdPose(a, 0.5, t0).walking;
    for (let d = 0.05; d <= 0.5 + 1e-9; d += 0.05) {
      const w = herdPose(a, 0.5, t0 + d).walking;
      if (w && !was) return d - 0.5;
      was = w;
    }
    return 0;
  };

  it('an animal turns where it stands, with steps, before it walks; walks straight and calmly; goes to and fro, never round', async () => {
    // Every animal of the pens and the cattle since step 26e (the horned ones drifted one way before).
    const { allHerdsOf } = await import('../../../src/art/cattle.ts');
    for (const a of allHerdsOf(map)) {
      const ps = poses(a);
      let walks = 0;
      for (let i = 1; i < ps.length; i++) {
        const p = ps[i - 1] as (typeof ps)[number];
        const q = ps[i] as (typeof ps)[number];
        if (q.walking && p.walking) {
          // The same facing all the way, and no faster than its pace (0.5 m a second here).
          expect(Math.abs(Math.atan2(Math.sin(q.rotation - p.rotation), Math.cos(q.rotation - p.rotation)))).toBeLessThan(1e-9);
          expect(Math.hypot(q.x - p.x, q.y - p.y) * W).toBeLessThanOrEqual(0.5 * 0.5 + 1e-9);
        }
        if (q.walking && !p.walking) {
          walks++;
          // It faced the way it walks just before it set off (a twentieth of a second earlier).
          const before = herdPose(a, 0.5, (i - 2) * 0.5 + 0.5 - 0.05 + findStart(a, (i - 2) * 0.5));
          const at = herdPose(a, 0.5, (i - 2) * 0.5 + 0.5 + findStart(a, (i - 2) * 0.5));
          expect(Math.abs(Math.atan2(Math.sin(at.rotation - before.rotation), Math.cos(at.rotation - before.rotation)))).toBeLessThan(0.05);
        }
        // Standing, it never slides.
        if (!q.walking && !p.walking && ps.indexOf(q) > 1) expect(Math.hypot(q.x - p.x, q.y - p.y)).toBeLessThan(1e-9);
      }
      expect(walks).toBeGreaterThan(3);
      // Its spots are a short line of its own (to and fro), a few steps apart.
      for (let k = 1; k < a.spots.length; k++) {
        const d = Math.hypot((a.spots[k] as { x: number }).x - (a.spots[k - 1] as { x: number }).x, (a.spots[k] as { y: number }).y - (a.spots[k - 1] as { y: number }).y) * W;
        expect(d).toBeGreaterThan(0.3);
        // A few steps: a sheep's or a goat's in its pen (herds.ts STEP), a longer one for the cattle grazing outside (cattle.ts STEP);
        // whole strides of its walk, so at most one stride beyond the range where no whole number of strides falls in it.
        const most = (a.key.includes(':cattle') ? CATTLE_STEP : PEN_STEP)[1];
        expect(d).toBeLessThanOrEqual(Math.max(most, stride(a.animal)) + 1e-6);
      }
    }
  });

  it('each walk goes as far as its clip strides: whole strides in whole cycles, for every walk of every animal (herd_moves.glb walkSpeed)', async () => {
    const { allHerdsOf } = await import('../../../src/art/cattle.ts');
    // The pace the renderer passes (render/herds.ts `speed`): the file's own, which HERD_WALK_SPEED holds.
    const b = readFileSync(join('assets', 'models', 'herd_moves.glb'));
    const n = b.readUInt32LE(12);
    const json = JSON.parse(b.subarray(20, 20 + n).toString('utf8')) as { extras?: { walkSpeed?: Record<string, number> }; scenes?: { extras?: { walkSpeed?: Record<string, number> } }[] };
    const fileSpeed = json.extras?.walkSpeed ?? json.scenes?.[0]?.extras?.walkSpeed ?? {};
    expect(fileSpeed).toEqual(HERD_WALK_SPEED);
    const off: string[] = [];
    let walks = 0;
    for (const a of allHerdsOf(map)) {
      const pace = fileSpeed[a.animal] as number;
      const dt = 1 / 60;
      let start: { t: number; x: number; y: number } | null = null;
      let last = herdPose(a, pace, 0);
      for (let t = dt; t <= 400; t += dt) {
        const p = herdPose(a, pace, t);
        if (p.walking && !last.walking) start = { t: t - dt, x: last.x, y: last.y };
        if (!p.walking && last.walking && start) {
          walks++;
          const seconds = t - dt - start.t;
          const metres = Math.hypot(p.x - start.x, p.y - start.y) * W;
          const cycles = seconds / WALK_CYCLE;
          const whole = Math.max(1, Math.round(cycles));
          // The clip's stride against the distance the walk covers in its cycles (within 3 %), and whole cycles (within two frames).
          const ratio = metres / (whole * pace * WALK_CYCLE);
          if (Math.abs(ratio - 1) > 0.03 || Math.abs(cycles - whole) * WALK_CYCLE > 2 * dt) off.push(`${a.key} (${a.animal}): ${metres.toFixed(2)} m in ${cycles.toFixed(2)} cycles of a ${(pace * WALK_CYCLE).toFixed(2)} m stride`);
          start = null;
        }
        last = p;
      }
    }
    expect(walks).toBeGreaterThan(20);
    expect(off).toEqual([]);
  });

  it('keeps its own times: the animals of a herd never walk in step', () => {
    for (const s of herds) {
      const h = herdAt(map, s);
      const starts = h.map((a) => {
        const out: number[] = [];
        let was = false;
        for (let t = 0; t <= 600; t += 0.25) {
          const w = herdPose(a, 0.5, t).walking;
          if (w && !was) out.push(t);
          was = w;
        }
        return out;
      });
      for (let i = 0; i < starts.length; i++) {
        for (let j = i + 1; j < starts.length; j++) {
          const mine = starts[i] ?? [];
          const together = mine.filter((t) => (starts[j] ?? []).some((u) => Math.abs(u - t) < 1)).length;
          // Now and then by chance, never as a rule.
          expect(together).toBeLessThan(Math.max(2, mine.length / 3));
        }
      }
      // Their own rests and offsets differ.
      expect(new Set(h.map((a) => a.offset.toFixed(3))).size).toBe(h.length);
    }
  });

  it('is the same every time: from the map’s hashes and each animal’s index, not from a clock or chance', () => {
    const first = JSON.stringify(herdsOf(map));
    expect(JSON.stringify(herdsOf(map))).toBe(first);
    // A copy of the map (no cache shared) gives the same herds.
    const copy = { ...map, hexes: [...map.hexes] };
    expect(JSON.stringify(herdsOf(copy))).toBe(first);
    const a = herdsOf(map)[0] as HerdAnimalPlace;
    expect(herdPose(a, 0.5, 123.4)).toEqual(herdPose(a, 0.5, 123.4));
  });
});

describe('the herder', () => {
  it('stands and walks beside the pen at every point of the walk, never on its wall nor inside its stones', () => {
    for (const s of herds) {
      const pen = settlementLayout(map, s).pen;
      const herder = villageLayout(map, s).find((p) => p.move === 'herd');
      expect(herder).toBeDefined();
      if (!pen || !herder?.route) continue;
      const [a, b] = herder.route as [{ x: number; y: number }, { x: number; y: number }];
      for (let k = 0; k <= 20; k++) {
        const p = { x: a.x + ((b.x - a.x) * k) / 20, y: a.y + ((b.y - a.y) * k) / 20 };
        expect(besidePen(pen, p, 0.5)).toBe(true);
        // Measured against the file's stones: beyond their outermost reach.
        expect(share(inPenFrame(s, p))).toBeGreaterThan(PEN_RING.outer);
      }
      // Close by: within a few metres of the pen.
      const mid = inPenFrame(s, { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 });
      expect(share(mid)).toBeLessThan(PEN_RING.outer * 1.6);
    }
  });
});

describe('the cattle beside the pen', () => {
  it('graze on their own settlement’s open ground near the herder, clear of fields, paths, water, buildings, the pen’s stones, people and one another, in every fixture', async () => {
    const { cattleAt, CATTLE_NEAR_HERDER } = await import('../../../src/art/cattle.ts');
    const { groundModel, hexDistance, MAT, newSample, sampleGround } = await import('../../../src/art/ground.ts');
    const { settlementPieces } = await import('../../../src/art/people.ts');
    const { worldCentre } = await import('../../../src/art/hex.ts');
    const { FIXTURES, playerView } = await import('../../../src/sim/index.ts');
    const { fixtureState } = await import('../../../src/sim/fixtures.ts');
    const { shownHerds } = await import('../../../src/render/herds.ts');
    const model = groundModel(map);
    const sample = newSample();
    let cattle = 0;
    for (const s of herds) {
      const herd = cattleAt(map, s);
      expect(herd.length).toBeGreaterThanOrEqual(1);
      expect(herd.length).toBeLessThanOrEqual(2);
      const h = map.hexes[s] as { col: number; row: number };
      const c = worldCentre(h.col, h.row);
      const pen = settlementLayout(map, s).pen;
      const pieces = settlementPieces(map, s).filter((p) => !pen || Math.hypot(p.x - pen.x, p.y - pen.y) > 1e-9);
      const people = villageLayout(map, s);
      const herder = people.find((p) => p.move === 'herd');
      for (const a of herd) {
        cattle++;
        expect(['cow', 'bull', 'billy']).toContain(a.animal);
        const r = bodyRadius(a.animal);
        const ps = [herdPose(a, 0.8, null)];
        for (let t = 0; t <= 600; t += 0.5) ps.push(herdPose(a, 0.8, t));
        for (const p of ps) {
          // Within a short walk of the herder.
          if (herder) expect(Math.hypot(p.x - herder.x, p.y - herder.y)).toBeLessThanOrEqual(CATTLE_NEAR_HERDER.max + 1e-9);
          for (let k = 0; k < 12; k++) {
            const ang = (k / 12) * Math.PI * 2;
            const q = { x: p.x + (Math.cos(ang) * r) / W, y: p.y + (Math.sin(ang) * r) / W };
            // On their own hex, on open ground: never a field, a path, water or tar.
            expect(hexDistance(q.x - c.x, q.y - c.y)).toBeLessThan(0.5);
            sampleGround(model, q.x, q.y, 64, sample);
            expect([MAT.meadow, MAT.hill, MAT.clay]).toContain(sample.mat);
            expect(sample.wear).toBeLessThanOrEqual(0.05);
            // Clear of the pen's stones, measured against the file.
            expect(share(inPenFrame(s, q))).toBeGreaterThan(PEN_RING.outer);
          }
          for (const b of pieces) expect(Math.hypot(p.x - b.x, p.y - b.y)).toBeGreaterThanOrEqual(b.r + r / W - 1e-9);
          for (const person of people) {
            const pts = person.route && person.route.length >= 2 ? person.route : [{ x: person.x, y: person.y }];
            for (const q of pts) expect(Math.hypot(p.x - q.x, p.y - q.y) * W).toBeGreaterThanOrEqual(r + 0.5);
          }
        }
      }
      // Never through one another, nor through the pen's animals.
      const all = [...herdAt(map, s), ...herd];
      for (let i = 0; i < all.length; i++) {
        for (let j = i + 1; j < all.length; j++) {
          const a = all[i] as HerdAnimalPlace;
          const b = all[j] as HerdAnimalPlace;
          let least = Infinity;
          for (let t = 0; t <= 300; t += 1) {
            for (let u = 0; u <= 300; u += 7) {
              const p = herdPose(a, 0.6, t);
              const q = herdPose(b, 0.6, u);
              least = Math.min(least, Math.hypot(p.x - q.x, p.y - q.y) * W);
            }
          }
          expect(least).toBeGreaterThanOrEqual(bodyRadius(a.animal) + bodyRadius(b.animal) - 1e-6);
        }
      }
    }
    expect(cattle).toBeGreaterThan(0);
    // And in every fixture they stand where they are explored, with the pen's animals.
    for (const f of FIXTURES) for (const a of shownHerds(map, playerView(fixtureState(f)))) expect(map.hexes[a.hex]?.terrain).toBe('settlement');
  });
});

describe('nothing slides', () => {
  it('every walk and every turn lasts whole walk cycles, from planted pose to planted pose; standing, an animal stays put', async () => {
    const { allHerdsOf } = await import('../../../src/art/cattle.ts');
    const { WALK_CYCLE } = await import('../../../src/art/herds.ts');
    const moves = JSON.parse(readFileSync(join('assets', 'models', 'herd_moves.glb')).subarray(20, 20 + readFileSync(join('assets', 'models', 'herd_moves.glb')).readUInt32LE(12)).toString()) as { animations: { name: string; samplers: { input: number }[] }[]; accessors: { max?: number[] }[] };
    const walk = moves.animations.find((x) => x.name === 'walk');
    expect(Math.max(...(walk?.samplers ?? []).map((sm) => moves.accessors[sm.input]?.max?.[0] ?? 0))).toBeCloseTo(WALK_CYCLE, 3);
    const dt = 0.02;
    for (const a of allHerdsOf(map)) {
      let start: number | null = null;
      // From the very start of its timetable (its own offset puts it further along at time 0).
      // At the animal's own pace, as the renderer passes it (herd_moves.glb walkSpeed).
      const pace = HERD_WALK_SPEED[a.animal];
      let prev = herdPose(a, pace, -a.offset);
      let stepping = 0;
      for (let t = -a.offset + dt; t <= 400; t += dt) {
        const p = herdPose(a, pace, t);
        if (p.moving && !prev.moving) start = t;
        if (!p.moving && prev.moving && start !== null) {
          const span = t - start;
          // A whole number of cycles (to the sampling step).
          expect(Math.abs(span / WALK_CYCLE - Math.round(span / WALK_CYCLE)) * WALK_CYCLE).toBeLessThanOrEqual(dt * 1.5);
          stepping++;
        }
        if (!p.moving && !prev.moving) expect(Math.hypot(p.x - prev.x, p.y - prev.y)).toBeLessThan(1e-12);
        // Stepping plays the walk; at rest a rest clip.
        expect(p.moving ? p.clip === 'walk' : p.clip !== 'walk').toBe(true);
        prev = p;
      }
      expect(stepping).toBeGreaterThan(0);
    }
  });
});

describe('the cattle and the people', () => {
  it('keep clear of everyone’s whole way, the family’s too, in every fixture', async () => {
    const { allHerdsOf } = await import('../../../src/art/cattle.ts');
    const { familyLayout } = await import('../../../src/art/family.ts');
    const { FIXTURES, playerView } = await import('../../../src/sim/index.ts');
    const { fixtureState } = await import('../../../src/sim/fixtures.ts');
    const cattle = allHerdsOf(map).filter((a) => a.key.includes(':cattle'));
    expect(cattle.length).toBeGreaterThan(0);
    const gap = (p: { x: number; y: number }, a: { x: number; y: number }, b: { x: number; y: number }): number => {
      const dx = b.x - a.x;
      const dy = b.y - a.y;
      const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / (dx * dx + dy * dy || 1)));
      return Math.hypot(p.x - a.x - dx * t, p.y - a.y - dy * t);
    };
    for (const f of FIXTURES) {
      const view = playerView(fixtureState(f));
      const people = [
        ...familyLayout(map, view).map((p) => ({ hex: p.hex, x: p.x, y: p.y, route: p.route })),
        ...herds.flatMap((s) => villageLayout(map, s)).map((p) => ({ hex: p.hex, x: p.x, y: p.y, route: p.route })),
      ];
      for (const a of cattle) {
        const r = bodyRadius(a.animal);
        for (const person of people.filter((p) => p.hex === a.hex)) {
          // Every point of the person's way, against every point of the animal's.
          const way = person.route && person.route.length >= 2 ? person.route : [{ x: person.x, y: person.y }];
          for (let i = 0; i < way.length; i++) {
            const p0 = way[i] as { x: number; y: number };
            const p1 = (way[i + 1] ?? p0) as { x: number; y: number };
            for (let k = 0; k <= 20; k++) {
              const q = { x: p0.x + ((p1.x - p0.x) * k) / 20, y: p0.y + ((p1.y - p0.y) * k) / 20 };
              for (let j = 0; j < a.spots.length; j++) {
                const s0 = a.spots[j] as { x: number; y: number };
                const s1 = (a.spots[j + 1] ?? s0) as { x: number; y: number };
                expect(gap(q, s0, s1) * W).toBeGreaterThanOrEqual(r + 0.4);
              }
            }
          }
        }
      }
    }
  });
});


describe('the herds and the ground cover', () => {
  it('no tuft of grass or bush of scrub stands inside an animal, wherever it rests or walks', async () => {
    const { allHerdsOf } = await import('../../../src/art/cattle.ts');
    const { coverAt } = await import('../../../src/art/placement.ts');
    const { hexSteps } = await import('../../../src/art/people.ts');
    let checked = 0;
    for (const a of allHerdsOf(map)) {
      const cover = map.hexes.filter((x) => hexSteps(map, x.index, a.hex) <= 1).flatMap((x) => coverAt(map, x.index));
      const r = bodyRadius(a.animal);
      for (let t = -a.offset; t <= 300; t += 0.5) {
        const p = herdPose(a, 0.6, t);
        for (const c of cover) {
          expect(Math.hypot(c.x - p.x, c.y - p.y) * W).toBeGreaterThanOrEqual(r + 0.5);
          checked++;
        }
      }
    }
    expect(checked).toBeGreaterThan(1000);
  });
});
