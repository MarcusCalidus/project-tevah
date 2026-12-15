import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { AnimationClip, AnimationMixer, Object3D, Vector3 } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { siteWork } from '../../../src/art/ark.ts';
import { onScreen, PEOPLE_TILTS } from '../../../src/art/rounds.ts';
import { LOG_LENGTH, LOG_RADIUS, PULL_SIDE, ROPE_RADIUS, SLEDGE, TOW } from '../../../src/art/rt-timber.ts';
import { getMap, MEMBERS } from '../../../src/sim/index.ts';
import type { GameMap, RtView } from '../../../src/sim/index.ts';
import { mmOfScene } from '../../../src/render/coords.ts';
import { shownHex } from '../../../src/render/explored.ts';
import { BLEND_S, dragFromWalk, dragWeight, HAIR_JOINTS, ropeOnBody, withoutHair } from '../../../src/render/figures.ts';
import { HeightGrid } from '../../../src/render/heights.ts';
import { standInLibrary } from '../../../src/render/models.ts';
import { QUALITIES } from '../../../src/render/quality.ts';
import { homeFootprints, inFootprint } from '../../../src/render/rt-home.ts';
import { logFrom, ROPE_SIDES, RtLoadsLayer } from '../../../src/render/rt-loads-draw.ts';
import { BODY_UNITS, CATCH, CATCH_LEAST, HALF_WIDTH, MEMBER_REACH, SET_OFF, TimberLoads, TOW_UNITS } from '../../../src/render/rt-loads.ts';
import { Trunks } from '../../../src/render/rt-trunks.ts';
import { WALLED } from '../../../src/render/rt-paths.ts';
import type { TowShown } from '../../../src/render/rt-loads.ts';
import type { DrawnMember } from '../../../src/render/rt-motion.ts';
import { FADE_S } from '../../../src/render/rt-motion.ts';
import { standingHull } from '../../../src/render/rt-poses.ts';
import { playMap } from './rt-harness.ts';

/**
 * Step 25c (decision 130): timber moved by hand on the map in real time. The pulling movement made in
 * code from the walk, the rope from the hand, the log and the sledge following the figure as drawn
 * along the way it walked, taking up and laying down where the figure is, and nothing of hidden land.
 */

const M = 1 / 20;
const map = getMap();

// ----- The pulling movement -----

async function glb(name: string): Promise<{ scene: Object3D; animations: AnimationClip[] }> {
  const b = readFileSync(`assets/models/${name}.glb`);
  return new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, '');
}

const world = (root: Object3D, name: string): Vector3 => {
  const o = root.getObjectByName(name);
  if (!o) throw new Error(name);
  o.updateWorldMatrix(true, false);
  return new Vector3().setFromMatrixPosition(o.matrixWorld);
};

/** Frames across one stride of `drag`. */
const FRAMES = 24;
/** How near the rope's upper end lies to the hand's grip, metres (the rope starts at the grip, read from the skeleton in the same frame). */
const HAND_NEAR = 0.002;
/** How far an arm may point out to the side of the body, degrees (CONTRIBUTING section 3: never stretched out). */
const SIDE_MOST = 20;

describe('the pulling movement, made from the walk (figures.ts dragFromWalk)', async () => {
  const moves = await glb('figure_moves');
  const walk = moves.animations.find((a) => a.name === 'walk') as AnimationClip;
  const drag = dragFromWalk(walk);

  it('keeps the walk\'s legs, hips and root and its length', () => {
    expect(drag.duration).toBe(walk.duration);
    for (const name of ['thigh_l', 'shin_l', 'foot_l', 'thigh_r', 'shin_r', 'foot_r', 'hips']) {
      const a = walk.tracks.find((t) => t.name === `${name}.quaternion`);
      const b = drag.tracks.find((t) => t.name === `${name}.quaternion`);
      expect(b && [...b.values], name).toEqual(a && [...a.values]);
    }
    expect([...(drag.tracks.find((t) => t.name === 'root.position')?.values ?? [])]).toEqual([...(walk.tracks.find((t) => t.name === 'root.position')?.values ?? [])]);
  });

  for (const member of MEMBERS) {
    for (const file of [`figure_${member}`, `figure_${member}_lod1`]) {
      it(`${file}: in each of ${FRAMES} frames of the stride the rope starts at the hand (within ${HAND_NEAR * 1000} mm), no wrist is above the head, no arm points more than ${SIDE_MOST}° out to the side, and the legs never cross`, async () => {
        const root = clone((await glb(file)).scene);
        const mixer = new AnimationMixer(root);
        // As the renderer plays it: the hair's tracks only on a body with the hair's joints.
        const action = mixer.clipAction(HAIR_JOINTS.every((j) => root.getObjectByName(j)) ? drag : withoutHair(drag));
        action.play();
        // The layer that draws the rope, on flat land, with a log pulled behind the figure.
        const layer = new RtLoadsLayer(new HeightGrid({ x0: -2, z0: -2, x1: 2, z1: 2 }, 0.05), QUALITIES.high);
        layer.useLog(standInLibrary(), [member]);
        const built = layer.counts.builds;
        const tow: TowShown = { key: member, prop: 'log', alpha: 1, laden: 1, fx: 0, fy: -TOW, bx: 0, by: -TOW - LOG_LENGTH, pulling: true, seen: 1, swinging: false, px: 0, py: 0, rot: 0 };
        const hold = { hand: new Vector3(), over: new Vector3(), off: new Vector3() };
        for (let k = 0; k < FRAMES; k++) {
          action.time = (k / FRAMES) * drag.duration;
          mixer.update(0);
          root.updateMatrixWorld(true);
          expect(ropeOnBody(root, hold)).toBe(true);
          const grip = world(root, 'grip_r');
          expect(hold.hand.distanceTo(grip)).toBeLessThanOrEqual(1e-6);
          // The rope as the layer draws it, the figure in metres (the layer works in scene units: a figure there is scaled by 1/20, so is this).
          const scaled = { hand: hold.hand.clone().multiplyScalar(M), over: hold.over.clone().multiplyScalar(M), off: hold.off.clone().multiplyScalar(M) };
          layer.frame([{ ...tow, fx: 0, fy: -TOW * M, bx: 0, by: -(TOW + LOG_LENGTH) * M }], { ropeHold: (_k, out) => (out.hand.copy(scaled.hand), out.over.copy(scaled.over), out.off.copy(scaled.off), true), drivenNear: () => true, dragWeight: () => 1 }, 4000);
          const rope = layer.group.children.find((c) => c.type === 'Mesh' && c.visible);
          expect(rope).toBeDefined();
          const pos = (rope as unknown as { geometry: { getAttribute(n: string): { getX(i: number): number; getY(i: number): number; getZ(i: number): number } } }).geometry.getAttribute('position');
          const first = new Vector3();
          for (let i = 0; i < ROPE_SIDES; i++) first.add(new Vector3(pos.getX(i), pos.getY(i), pos.getZ(i)).multiplyScalar(1 / ROPE_SIDES));
          expect(first.divideScalar(M).distanceTo(grip), `frame ${k}`).toBeLessThanOrEqual(HAND_NEAR);
          // No wrist above the head; no arm out to the side; the rope over the shoulder runs back, never across.
          const head = world(root, 'head');
          for (const side of ['l', 'r'] as const) {
            expect(world(root, `hand_${side}`).y, `frame ${k}, wrist ${side}`).toBeLessThan(head.y);
            const out = side === 'l' ? 1 : -1;
            const shoulder = world(root, `upper_arm_${side}`);
            const elbow = world(root, `forearm_${side}`);
            const wrist = world(root, `hand_${side}`);
            for (const [a, b] of [
              [shoulder, elbow],
              [elbow, wrist],
            ] as const) {
              const d = new Vector3().subVectors(b, a).normalize();
              expect((Math.asin(Math.max(-1, Math.min(1, d.x * out))) * 180) / Math.PI, `frame ${k}, arm ${side}`).toBeLessThanOrEqual(SIDE_MOST);
            }
          }
          expect(hold.off.z, `frame ${k}: the rope leaves the shoulder backwards`).toBeLessThan(hold.over.z);
          // Off the right shoulder on its outer side (the figure's right is -x), so that it runs back beside the body, never across its back.
          expect(hold.off.x, `frame ${k}: off the right shoulder's outer side`).toBeLessThan(world(root, 'upper_arm_r').x);
          expect(hold.off.x, `frame ${k}`).toBeGreaterThan(world(root, 'upper_arm_r').x - 0.12);
          // The legs keep apart: the left foot and knee stay left of the right ones.
          expect(world(root, 'foot_l').x, `frame ${k}`).toBeGreaterThan(world(root, 'foot_r').x);
          expect(world(root, 'shin_l').x, `frame ${k}`).toBeGreaterThan(world(root, 'shin_r').x);
        }
        // Built once: the frames only place what was built.
        expect(layer.counts.builds).toBe(built);
        expect(layer.counts.frames).toBe(FRAMES);
        layer.dispose();
      });
    }
  }
});

// ----- Following the figure as drawn -----

/** A fake view: one member with or without a load of logs, with or without log sledges learned. */
function viewOf(load: boolean, sledges: boolean, at: { x: number; y: number }, doing: 'carry' | 'walk_to_pile' = 'carry'): RtView {
  const p = mmOfScene(at.x, at.y);
  return {
    members: [{ id: 'shem', point: p, place: null, heading: null, role: 'hauler', zone: null, doing, why: null, load: load ? { cargo: 'logs', amount: 45 } : null }],
    skills: [{ skill: 'log_sledges', learned: sledges }],
  } as unknown as RtView;
}

/** A walk along a polyline (scene units) at a pace, with what the motion would say of the figure. */
function walker(route: readonly { x: number; y: number }[]): { at: (s: number) => DrawnMember; length: number; behind: (s: number) => (key: string, length: number, step: number) => { x: number; y: number }[]; dist: (x: number, y: number, upTo: number) => number } {
  const lens: number[] = [0];
  for (let i = 1; i < route.length; i++) lens.push((lens[i - 1] as number) + Math.hypot((route[i] as { x: number }).x - (route[i - 1] as { x: number }).x, (route[i] as { y: number }).y - (route[i - 1] as { y: number }).y));
  const length = lens[lens.length - 1] as number;
  const point = (s: number): { x: number; y: number; dx: number; dy: number } => {
    if (s <= 0) {
      const a = route[0] as { x: number; y: number };
      const b = route[1] as { x: number; y: number };
      const l = Math.hypot(b.x - a.x, b.y - a.y);
      return { x: a.x + ((b.x - a.x) / l) * s, y: a.y + ((b.y - a.y) / l) * s, dx: (b.x - a.x) / l, dy: (b.y - a.y) / l };
    }
    let i = 1;
    while (i < route.length - 1 && (lens[i] as number) < s) i++;
    const a = route[i - 1] as { x: number; y: number };
    const b = route[i] as { x: number; y: number };
    const l = (lens[i] as number) - (lens[i - 1] as number);
    const k = Math.min(1, (s - (lens[i - 1] as number)) / l);
    return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, dx: (b.x - a.x) / l, dy: (b.y - a.y) / l };
  };
  const at = (s: number): DrawnMember => {
    const p = point(s);
    const g = point(s + 0.05);
    return { key: 'shem', x: p.x, y: p.y, rotation: Math.atan2(p.dx, p.dy), move: 'drag', rate: 1, calm: false, alpha: 1, phase: 0, goalX: g.x, goalY: g.y, placed: 0 };
  };
  // Points walked before the start lie on the route's first line, straight back.
  const behind = (s: number) => (_key: string, len: number, step: number) => Array.from({ length: Math.ceil(len / step) }, (_, k) => point(s - (k + 1) * step));
  // Distance from a point to the route walked up to `upTo` (and before its start).
  const dist = (x: number, y: number, upTo: number): number => {
    let best = Infinity;
    const pts = [point(-1), ...route.filter((_, i) => (lens[i] as number) < upTo), point(upTo)];
    for (let i = 1; i < pts.length; i++) {
      const a = pts[i - 1] as { x: number; y: number };
      const b = pts[i] as { x: number; y: number };
      const l2 = (b.x - a.x) ** 2 + (b.y - a.y) ** 2;
      const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (y - a.y) * (b.y - a.y)) / l2)) : 0;
      best = Math.min(best, Math.hypot(x - (a.x + (b.x - a.x) * t), y - (a.y + (b.y - a.y) * t)));
    }
    return best;
  };
  return { at, length, behind, dist };
}

/** A route with two bends (a right angle, then a turn of about 60 degrees), scene units. */
/** How far an end of the thing pulled may lie off the way walked, metres: half a segment of the trail (20 cm, and up to one frame's walk more), a chord across a bend. */
const OFF_WAY = 0.15;

/**
 * The most the front end moves in a frame in which its figure moved `step`: towards its point on the
 * trail no more than CATCH times that, and as far again as the figure went where the rope, which does
 * not stretch, pulls it straight after the figure (rt-loads.ts `follow`).
 */
const FRONT_MOST = (step: number): number => (CATCH + 1) * step + CATCH_LEAST + 1e-9;

/** The most the back end moves in a frame in which the front moved `df`: towards its point no more than CATCH times that, kept a body's length from the front that moved too. */
const BACK_MOST = (df: number): number => 2 * (CATCH * df + CATCH_LEAST) + df + 1e-9;

/** The rope never stretches: how much longer than its length it may be drawn, scene units (numerical slack only, 1 mm). */
const STRETCH = 0.001 * M;

const TWO_BENDS = [
  { x: 0, y: 0 },
  { x: 20 * M, y: 0 },
  { x: 20 * M, y: 15 * M },
  { x: 5 * M, y: 30 * M },
].map((p) => ({ x: p.x + map.hexes.length * 0, y: p.y }));

describe('what is pulled follows the figure as drawn (rt-loads.ts)', () => {
  const open = { cost: () => 1 };
  for (const sledge of [false, true]) {
    it(`a ${sledge ? 'sledge' : 'log'} on a route with two bends lies on the way already walked at every step, its front end at most a rope's length behind`, () => {
      const w = walker(TWO_BENDS);
      const loads = new TimberLoads(open);
      loads.setView(viewOf(true, sledge, w.at(0)), true);
      const pace = 4 * M * 0.9;
      const dt = 1 / 30;
      let frames = 0;
      let worstEnds = 0;
      let worstMiddle = 0;
      let longest = 0;
      for (let s = 0; s <= w.length; s += pace * dt) {
        const d = w.at(s);
        loads.advance(dt, [d], w.behind(s), false);
        const t = loads.shown()[0] as TowShown;
        expect(t.prop).toBe(sledge ? 'sledge' : 'log');
        expect(t.alpha).toBe(1);
        // Both ends on the way walked (the trail's points are 20 cm apart: a chord across a bend leaves it by at most half that).
        worstEnds = Math.max(worstEnds, w.dist(t.fx, t.fy, s), w.dist(t.bx, t.by, s));
        // Never further from the figure than the rope reaches, never nearer than it once taut; a body's length long.
        const reach = Math.hypot(t.fx - d.x, t.fy - d.y);
        longest = Math.max(longest, reach);
        expect(Math.abs(Math.hypot(t.bx - t.fx, t.by - t.fy) - BODY_UNITS[sledge ? 'sledge' : 'log']) / M, 'body length, metres').toBeLessThan(0.002);
        // The middle of the body cuts a bend only as a chord does.
        for (const k of [0.25, 0.5, 0.75]) worstMiddle = Math.max(worstMiddle, w.dist(t.fx + (t.bx - t.fx) * k, t.fy + (t.by - t.fy) * k, s));
        frames++;
      }
      expect(frames).toBeGreaterThan(200);
      expect(worstEnds / M, 'metres off the way at either end').toBeLessThanOrEqual(OFF_WAY);
      // A straight body across a right-angled bend: its middle lies off the corner by at most half its length times sin 45°.
      expect(worstMiddle, 'off the way along the body').toBeLessThanOrEqual((BODY_UNITS[sledge ? 'sledge' : 'log'] / 2) * Math.SQRT1_2 + OFF_WAY * M);
      // A rope's length at most, round a bend too (the rope does not stretch).
      expect(longest).toBeLessThanOrEqual(TOW_UNITS + STRETCH);
    });
  }

  it('lies still while the rope is slack: a figure that turns back towards it does not push it, and it only gives way to the side before the figure comes (round 3)', () => {
    const w = walker(TWO_BENDS);
    const loads = new TimberLoads(open);
    loads.setView(viewOf(true, false, w.at(0)), true);
    const dt = 1 / 30;
    let s = 0;
    for (let k = 0; k < 100; k++) {
      s += 0.12 * M;
      loads.advance(dt, [w.at(s)], w.behind(s), false);
    }
    const before = { ...(loads.shown()[0] as TowShown) };
    // Back towards it for 3 m, then standing.
    for (let k = 0; k < 30; k++) {
      s -= 0.1 * M;
      const d = { ...w.at(s), rotation: w.at(s).rotation + Math.PI };
      loads.advance(dt, [d], w.behind(s), false);
    }
    const after = loads.shown()[0] as TowShown;
    // Moved as one, across the way the figure came and never along it.
    const gx = after.fx - before.fx;
    const gy = after.fy - before.fy;
    expect(after.bx - before.bx).toBeCloseTo(gx, 12);
    expect(after.by - before.by).toBeCloseTo(gy, 12);
    const d = w.at(s);
    const facing = d.rotation + Math.PI;
    expect(Math.abs(gx * Math.sin(facing) + gy * Math.cos(facing))).toBeLessThan(1e-9);
    // Then the figure stands: it lies still.
    for (let k = 0; k < 30; k++) loads.advance(dt, [{ ...d, rotation: facing }], w.behind(s), false);
    const still = loads.shown()[0] as TowShown;
    expect([still.fx, still.fy, still.bx, still.by]).toEqual([after.fx, after.fy, after.bx, after.by]);
  });

  for (const [sledge, lane] of [
    [false, 0.5],
    [true, 0.5],
    [false, 5],
    [true, 5],
  ] as const) {
    it(`a ${sledge ? 'sledge' : 'log'} pulled by a figure that turns right round ${lane} m to the side swings round, never leaps and is never further than a rope's length from it; then it is on the way again`, () => {
      // Out 15 m east, back 15 m west along a line `lane` to the side, and on.
      const w = walker([
        { x: 0, y: 0 },
        { x: 15 * M, y: 0 },
        { x: 15 * M, y: lane * M },
        { x: -10 * M, y: lane * M },
      ]);
      const loads = new TimberLoads(open);
      loads.setView(viewOf(true, sledge, w.at(0)), true);
      const dt = 1 / 30;
      const step = 0.1 * M;
      let last: TowShown | null = null;
      let swung = 0;
      let longest = 0;
      let s = 0;
      for (; s <= w.length; s += step) {
        const d = w.at(s);
        loads.advance(dt, [d], w.behind(s), false);
        const t = { ...(loads.shown()[0] as TowShown) };
        if (t.swinging) swung++;
        longest = Math.max(longest, Math.hypot(t.fx - d.x, t.fy - d.y));
        expect(Math.abs(Math.hypot(t.bx - t.fx, t.by - t.fy) - BODY_UNITS[t.prop as 'log' | 'sledge']) / M).toBeLessThan(0.002);
        if (last) {
          const df = Math.hypot(t.fx - last.fx, t.fy - last.fy);
          const db = Math.hypot(t.bx - last.bx, t.by - last.by);
          expect(df, `front at ${(s / M).toFixed(1)} m`).toBeLessThanOrEqual(FRONT_MOST(step));
          expect(db, `back at ${(s / M).toFixed(1)} m`).toBeLessThanOrEqual(BACK_MOST(df));
        }
        last = t;
      }
      expect(swung).toBeGreaterThan(0);
      expect(longest).toBeLessThanOrEqual(TOW_UNITS + STRETCH);
      // At the end, 10 m past the start on the way back, both ends lie on the way again and the swing is over.
      const t = loads.shown()[0] as TowShown;
      expect(t.swinging).toBe(false);
      expect(Math.abs(t.fy - lane * M) / M).toBeLessThanOrEqual(OFF_WAY);
      expect(Math.abs(t.by - lane * M) / M).toBeLessThanOrEqual(OFF_WAY);
      expect(t.bx).toBeGreaterThan(t.fx);
    });
  }

  it('placed at once with a house behind it (the way behind runs into its wall), the thing lies on open land at the figure, never in the wall', () => {
    // Walled east of x = 10 m (a house's wall); the figure stands 1 m west of it, facing west, its goal further west.
    const wall = 10 * M;
    const ground = { cost: (x: number) => (x >= wall ? WALLED : 1) };
    for (const sledge of [false, true]) {
      const loads = new TimberLoads(ground);
      const d: DrawnMember = { key: 'shem', x: 9 * M, y: 0, rotation: -Math.PI / 2, move: 'drag', rate: 1, calm: true, alpha: 1, phase: 0, goalX: 0, goalY: 0, placed: 1 };
      loads.setView(viewOf(true, sledge, d), true);
      // The way behind runs straight east, into the wall.
      const behind = (_k: string, len: number, step: number) => Array.from({ length: Math.ceil(len / step) }, (_, k) => ({ x: d.x + (k + 1) * step, y: 0 }));
      loads.advance(1 / 30, [d], behind, false);
      const t = loads.shown()[0] as TowShown;
      expect(t.prop).toBe(sledge ? 'sledge' : 'log');
      for (let k = 0; k <= 10; k++) expect(t.fx + ((t.bx - t.fx) * k) / 10, `point ${k}`).toBeLessThan(wall);
      // It lies a step behind the figure (SET_OFF), not under its feet, turned off the wall (lay: the first turn from straight back whose body is all on open land).
      expect(Math.abs(Math.hypot(t.fx - d.x, t.fy - d.y) - SET_OFF)).toBeLessThan(0.01 * M);
    }
  });

  it('takes a load up where the figure as drawn comes, fading in over FADE_S, and lays it down where it comes to the site, fading away', () => {
    const w = walker(TWO_BENDS);
    const loads = new TimberLoads(open);
    const dt = 1 / 30;
    loads.setView(viewOf(false, false, w.at(0)), true);
    loads.advance(dt, [w.at(0)], w.behind(0), false);
    // The engine says the load is taken at a point 20 m along; the figure as drawn is only at the start.
    const pile = w.at(20 * M);
    loads.setView(viewOf(true, false, pile), false);
    let s = 0;
    let seen = -1;
    let alpha = 0;
    for (; s < w.length; s += 0.12 * M) {
      const d = w.at(s);
      loads.advance(dt, [d], w.behind(s), false);
      const t = loads.shown()[0] as TowShown;
      expect(t.alpha - alpha).toBeLessThanOrEqual(dt / FADE_S + 1e-9);
      alpha = t.alpha;
      if (t.alpha > 0 && seen < 0) {
        seen = s;
        // It comes where the figure is, not before: taken up within 3 m of the place the engine took it up,
        // and shown lying there once the figure has set off from it (SET_OFF and one step on).
        expect(Math.hypot(d.x - pile.x, d.y - pile.y) / M).toBeLessThanOrEqual(3.01 + SET_OFF / M + 0.12);
        expect(Math.hypot(t.fx - d.x, t.fy - d.y)).toBeLessThanOrEqual(SET_OFF + 0.12 * M + 1e-9);
        // Behind the figure, along the way it sets off.
        expect((d.x - t.fx) * (t.fx - t.bx) + (d.y - t.fy) * (t.fy - t.by)).toBeGreaterThan(0);
      }
      if (seen >= 0 && s > seen + 30 * M) break;
    }
    expect(seen).toBeGreaterThan(0);
    expect(alpha).toBe(1);
    // Laid down: the engine is at the site 30 m on, the figure as drawn comes there later.
    const site = w.at(s + 10 * M);
    loads.setView(viewOf(false, false, site), false);
    let gone = -1;
    for (let k = 0; k < 400; k++) {
      s += 0.12 * M;
      loads.advance(dt, [w.at(Math.min(s, w.length))], w.behind(s), false);
      const t = loads.shown()[0] as TowShown;
      expect(alpha - t.alpha).toBeLessThanOrEqual(dt / FADE_S + 1e-9);
      alpha = t.alpha;
      // From the moment it is laid down the figure walks plainly: its arm is free at once.
      if (t.alpha < 1) expect(loads.moveOf(w.at(Math.min(s, w.length)))).toBe('walk');
      if (t.prop === null) {
        gone = s;
        break;
      }
    }
    expect(gone).toBeGreaterThan(0);
    // Not before the figure came within 3 m of the site.
    expect(gone).toBeGreaterThanOrEqual(s - (FADE_S / dt + 2) * 0.12 * M);
  });
});

// ----- Over played campaigns -----

/** Where each figure was drawn, every frame (its own record, beside the loads' trails). */
interface Walked {
  xs: number[];
  ys: number[];
}

function nearPolyline(w: Walked, x: number, y: number, from: number): number {
  let best = Infinity;
  for (let i = Math.max(1, from); i < w.xs.length; i++) {
    const ax = w.xs[i - 1] as number;
    const ay = w.ys[i - 1] as number;
    const bx = w.xs[i] as number;
    const by = w.ys[i] as number;
    const l2 = (bx - ax) ** 2 + (by - ay) ** 2;
    const t = l2 > 0 ? Math.max(0, Math.min(1, ((x - ax) * (bx - ax) + (y - ay) * (by - ay)) / l2)) : 0;
    best = Math.min(best, Math.hypot(x - (ax + (bx - ax) * t), y - (ay + (by - ay) * t)));
  }
  return best;
}

describe('over played campaigns: on the way walked, never in a house or the ark (rt-loads.ts)', () => {
  // KNOWN FAULTS, HELD TO THEIR SIZE, NOT CURED. These shares are the size measured after round 2 (a
  // little over), so that the faults cannot grow unseen; they do not say the faults are gone:
  // - a thing pulled lies at a tree's trunk the map draws (`trunkShare` of the frames pulled; of those,
  //   `swingTrunk` frames while it swings round, where round 2 stops the swing at a trunk): the figures'
  //   own ways pass trunks closely in a wood (the figure itself within 35 cm of a trunk's middle now and
  //   then), and the thing follows the way its figure walked;
  // - a thing pulled lies over another member's place (`memberShare`): the members' own ways pass there
  //   (two the engine sends the same way, one standing at work beside it), and the thing trails to the
  //   right of the way only (to the left its rope would run across the back) and, as the rope does not
  //   stretch, cannot hold back.
  for (const [seed, seasons, sledges, trunkShare, swingTrunk, memberShare] of [
    [1, 6, false, 0.02, 0, 0.011],
    [3, 6, true, 0.036, 4, 0.009],
  ] as const) {
    it(`seed ${seed}, ${seasons} seasons at 2× with 3 frames a tick${sledges ? ', log sledges learned in the view' : ''}: both ends on the way the figure was drawn along; no part in a house's footprint or the hull that stands`, () => {
      const houses = homeFootprints(map);
      let loads: TimberLoads | null = null;
      const walked = new Map<string, Walked>();
      const since = new Map<string, number>();
      const prev = new Map<string, { prop: string | null; alpha: number; fx: number; fy: number; bx: number; by: number; x: number; y: number; placed: number }>();
      const tally = { shown: 0, frames: 0, laid: 0, off: [] as string[], inHouse: [] as string[], inHull: [] as string[], nearOther: 0, nearOtherStill: 0, atTrunk: 0, swingAtTrunk: 0, figureAtTrunk: 0, longest: 0, worst: 0, swing: 0, swinging: 0, leaps: [] as string[] };
      const trunks = new Trunks(map);
      let hull: { x0: number; x1: number; y0: number; y1: number } | null = null;
      const alter = sledges ? (v: RtView): RtView => ({ ...v, skills: v.skills.map((s) => (s.skill === 'log_sledges' ? { ...s, learned: true } : s)) }) : undefined;
      playMap(
        { seed, units: seasons, speed: 2, frames: 3, ...(alter ? { alter } : {}) },
        (f, parts) => {
          const l = loads as TimberLoads;
          l.advance(f.dt, f.family, (k, len, step) => parts.motion.behind(k, len, step), false);
          tally.frames++;
          for (const d of f.family) {
            const w = walked.get(d.key) ?? { xs: [], ys: [] };
            walked.set(d.key, w);
            const n = w.xs.length;
            if (n === 0 || Math.hypot(d.x - (w.xs[n - 1] as number), d.y - (w.ys[n - 1] as number)) > 0.05 * M) {
              w.xs.push(d.x);
              w.ys.push(d.y);
            }
          }
          for (const t of l.shown()) {
            if (!t.prop || t.alpha <= 0) {
              since.delete(t.key);
              prev.delete(t.key);
              continue;
            }
            tally.shown++;
            const w = walked.get(t.key) as Walked;
            if (!since.has(t.key)) since.set(t.key, Math.max(0, w.xs.length - 2));
            // Once the figure has drawn the thing a rope's and a body's length from where it was taken up, both its ends lie on the way it walked.
            const start = since.get(t.key) as number;
            let walkedSince = 0;
            for (let i = start + 1; i < w.xs.length; i++) walkedSince += Math.hypot((w.xs[i] as number) - (w.xs[i - 1] as number), (w.ys[i] as number) - (w.ys[i - 1] as number));
            if (t.swinging) tally.swinging++;
            const was = prev.get(t.key);
            const fig = f.family.find((d) => d.key === t.key) as DrawnMember;
            if (was && was.prop === t.prop && was.alpha === 1 && t.alpha === 1 && was.placed === fig.placed) {
              const figStep = Math.hypot(fig.x - was.x, fig.y - was.y);
              const df = Math.hypot(t.fx - was.fx, t.fy - was.fy);
              const db = Math.hypot(t.bx - was.bx, t.by - was.by);
              if (df > FRONT_MOST(figStep) || db > BACK_MOST(df)) tally.leaps.push(`${f.tick} ${t.key} ${(df / M).toFixed(2)} ${(db / M).toFixed(2)} m`);
            }
            prev.set(t.key, { prop: t.prop, alpha: t.alpha, fx: t.fx, fy: t.fy, bx: t.bx, by: t.by, x: fig.x, y: fig.y, placed: fig.placed });
            if (!t.swinging && walkedSince > TOW_UNITS + BODY_UNITS[t.prop] + 0.5 * M) {
              const off = nearPolyline(w, t.fx, t.fy, start);
              const swing = nearPolyline(w, t.bx, t.by, start);
              tally.worst = Math.max(tally.worst, off);
              tally.swing = Math.max(tally.swing, swing);
              if (off > OFF_WAY * M) tally.off.push(`${f.tick} ${t.key} front ${(off / M).toFixed(2)} m`);
              if (swing > OFF_WAY * M) tally.off.push(`${f.tick} ${t.key} back ${(swing / M).toFixed(2)} m`);
            } else tally.laid++;
            // The rope never stretches.
            tally.longest = Math.max(tally.longest, Math.hypot(t.fx - fig.x, t.fy - fig.y));
            // Where it is drawn: PULL_SIDE to the right of its way (rt-loads-draw.ts).
            const al = Math.hypot(t.fx - t.bx, t.fy - t.by) || 1;
            const sx = (-(t.fy - t.by) / al) * PULL_SIDE * M;
            const sy = ((t.fx - t.bx) / al) * PULL_SIDE * M;
            const [fx0, fy0, bx, by] = [t.fx + sx, t.fy + sy, t.bx + sx, t.by + sy];
            // Its body: from the log's front end, from the runners' tips of a sledge (its bridle is cords only).
            const lead = t.prop === 'sledge' ? (SLEDGE.tip * M) / al : 0;
            const fx = fx0 + (bx - fx0) * lead;
            const fy = fy0 + (by - fy0) * lead;
            for (let k = 0; k <= 10; k++) {
              const x = fx0 + ((bx - fx0) * k) / 10;
              const y = fy0 + ((by - fy0) * k) / 10;
              if (houses.some((h) => inFootprint(h, x, y, 0))) tally.inHouse.push(`${f.tick} ${t.key}`);
              if (hull && x > hull.x0 && x < hull.x1 && y > hull.y0 && y < hull.y1) tally.inHull.push(`${f.tick} ${t.key}`);
            }
            const half = HALF_WIDTH[t.prop];
            if (trunks.nearSegment(fx, fy, bx, by, half)) {
              tally.atTrunk++;
              if (t.swinging) tally.swingAtTrunk++;
            }
            if (trunks.nearSegment(fig.x, fig.y, fig.x, fig.y, 0)) tally.figureAtTrunk++;
            for (const d of f.family) {
              if (d.key === t.key || d.alpha <= 0) continue;
              const dx = bx - fx;
              const dy = by - fy;
              const l2 = dx * dx + dy * dy;
              const u = Math.max(0, Math.min(1, ((d.x - fx) * dx + (d.y - fy) * dy) / l2));
              if (Math.hypot(d.x - (fx + dx * u), d.y - (fy + dy * u)) < half + MEMBER_REACH) {
                tally.nearOther++;
                if (d.move !== 'walk' && d.move !== 'drag' && d.move !== 'carry') tally.nearOtherStill++;
              }
            }
          }
        },
        (view, parts) => {
          if (!loads) {
            loads = new TimberLoads(parts.poses.motionGround);
            loads.useTrunks(trunks);
          }
          loads.setView(view, tally.frames === 0);
          const ground = parts.sync.ground;
          if (ground) trunks.setView(ground);
          const site = ground ? siteWork(map, ground) : null;
          hull = site?.hull && ground ? standingHull(map, ground, site.hull) : null;
        },
      );
      expect(tally.shown, 'frames with something pulled').toBeGreaterThan(1000);
      if (tally.off.length > 0) console.info(tally.off.join('\n'));
      expect(tally.off, `off the way walked (worst ${(tally.worst / M).toFixed(3)} m at the front, ${(tally.swing / M).toFixed(3)} m at the back)`).toEqual([]);
      expect(tally.leaps, "an end that moved further in a frame than FRONT_MOST of its puller's step").toEqual([]);
      // Swinging round a turn back is the exception, not the rule.
      expect(tally.swinging / tally.shown).toBeLessThan(0.05);
      expect(tally.inHouse).toEqual([]);
      expect(tally.inHull).toEqual([]);
      expect(tally.longest, 'the rope never stretches').toBeLessThanOrEqual(TOW_UNITS + STRETCH);
      expect(tally.atTrunk / tally.shown, 'at a trunk').toBeLessThanOrEqual(trunkShare);
      expect(tally.swingAtTrunk, 'swinging into a trunk').toBeLessThanOrEqual(swingTrunk);
      expect(tally.nearOther / tally.shown, "over another member's place").toBeLessThanOrEqual(memberShare);
      console.info(`seed ${seed}: ${tally.swinging} frames swinging round a turn back; front off the way at most ${(tally.worst / M).toFixed(3)} m, back ${(tally.swing / M).toFixed(3)} m; ${tally.shown} frames pulled, ${tally.laid} still lying where taken up; at a trunk ${tally.atTrunk} (swinging ${tally.swingAtTrunk}; its figure itself at one ${tally.figureAtTrunk}); over another member's place ${tally.nearOther} (one standing or working ${tally.nearOtherStill}); rope ${(tally.longest / M).toFixed(3)} m at most`);
    }, 300_000);
  }
});

// ----- Hidden land -----

function turned(hexes: ReadonlySet<number>, terrain: string): GameMap {
  const copy = JSON.parse(JSON.stringify(map)) as { hexes: { index: number; terrain: string }[]; fields: number[]; settlements: number[] };
  for (const h of copy.hexes) if (hexes.has(h.index)) h.terrain = terrain;
  copy.fields = copy.hexes.filter((h) => h.terrain === 'field').map((h) => h.index);
  copy.settlements = copy.hexes.filter((h) => h.terrain === 'settlement').map((h) => h.index);
  return copy as unknown as GameMap;
}

describe('what is pulled tells nothing of hidden land (rt-loads.ts)', () => {
  for (const [seed, sledges] of [
    [1, false],
    [3, true],
  ] as const) {
    it(`seed ${seed}, 3 seasons${sledges ? ', log sledges learned in the view' : ''}: with the land hidden all through turned into forest or water, no prop, place or turn changes`, () => {
      const SEASONS = 3;
      const alter = sledges ? (v: RtView): RtView => ({ ...v, skills: v.skills.map((s) => (s.skill === 'log_sledges' ? { ...s, learned: true } : s)) }) : undefined;
      const run = (m?: GameMap): { shapes: string[]; end: RtView | null } => {
        let loads: TimberLoads | null = null;
        const shapes: string[] = [];
        let end: RtView | null = null;
        // The trunks the map draws, read from the map the test plays (a swing stops at one).
        const trunks = new Trunks(m ?? map);
        playMap(
          { seed, units: SEASONS, speed: 2, frames: 2, ...(m ? { map: m } : {}), ...(alter ? { alter } : {}) },
          (f, parts) => {
            (loads as TimberLoads).advance(f.dt, f.family, (k, len, step) => parts.motion.behind(k, len, step), false);
            shapes.push(JSON.stringify((loads as TimberLoads).shown().map((t) => [t.key, t.prop, t.alpha, t.laden, t.fx, t.fy, t.bx, t.by, t.seen, t.swinging])));
          },
          (view, parts) => {
            if (!loads) {
              loads = new TimberLoads(parts.poses.motionGround);
              loads.useTrunks(trunks);
            }
            loads.setView(view, shapes.length === 0);
            const ground = parts.sync.ground;
            if (ground) trunks.setView(ground);
            end = view;
          },
        );
        return { shapes, end };
      };
      const own = run();
      const last = own.end as RtView | null;
      expect(last).not.toBeNull();
      if (!last) return;
      const hidden = new Set(map.hexes.filter((h) => !shownHex(map, last, h.index)).map((h) => h.index));
      expect(hidden.size).toBeGreaterThan(50);
      const pulled = own.shapes.filter((s) => s.includes(sledges ? '"sledge"' : '"log"')).length;
      expect(pulled).toBeGreaterThan(100);
      for (const terrain of ['forest', 'water']) {
        const other = run(turned(hidden, terrain));
        expect(other.shapes.length).toBe(own.shapes.length);
        const differ = other.shapes.findIndex((s, i) => s !== own.shapes[i]);
        expect(differ, `hidden land as ${terrain}: frame ${differ}`).toBe(-1);
      }
    }, 300_000);
  }
});

// ----- The rope's ends -----

/** A figure pulling at the origin towards +z, its log a rope's length behind; where the rope lies on its body, metres (the right shoulder is towards −x). */
const PULLER = { hand: new Vector3(-0.17, 1.32, 0.08), over: new Vector3(-0.2, 1.46, -0.02), off: new Vector3(-0.29, 1.38, -0.13) };

function pullerLayer(): RtLoadsLayer {
  const layer = new RtLoadsLayer(new HeightGrid({ x0: -1, z0: -1, x1: 1, z1: 1 }, 0.01), QUALITIES.high);
  layer.useLog(standInLibrary(), ['ham']);
  return layer;
}

const towBehind = (prop: 'log' | 'sledge'): TowShown => ({ key: 'ham', prop, alpha: 1, laden: 1, fx: 0, fy: -TOW * M, bx: 0, by: -TOW * M - BODY_UNITS[prop], pulling: true, seen: 1, swinging: false, px: 0, py: 0, rot: 0 });

/** The middles of the rope's rings as drawn, world units, from its upper end. */
function ropeRings(layer: RtLoadsLayer): Vector3[] {
  const rope = layer.group.children[2] as unknown as { visible: boolean; geometry: { getAttribute(n: string): { count: number; getX(i: number): number; getY(i: number): number; getZ(i: number): number } } };
  expect(rope.visible).toBe(true);
  const pos = rope.geometry.getAttribute('position');
  const out: Vector3[] = [];
  for (let r = 0; r < pos.count / ROPE_SIDES; r++) {
    const c = new Vector3();
    for (let k = 0; k < ROPE_SIDES; k++) c.add(new Vector3(pos.getX(r * ROPE_SIDES + k), pos.getY(r * ROPE_SIDES + k), pos.getZ(r * ROPE_SIDES + k)));
    out.push(c.multiplyScalar(1 / ROPE_SIDES));
  }
  return out;
}

describe("the rope's ends (rt-loads-draw.ts)", () => {
  it('is fastened into the log\'s front end with no turn round it: seen from eight directions at every tilt people are drawn at, where it meets the log it is no wider across the log than the log is (+1 cm), and never runs within 20° of square to it', () => {
    const layer = pullerLayer();
    const at = (v: Vector3): Vector3 => v.clone().multiplyScalar(M);
    layer.frame([towBehind('log')], { ropeHold: (_k, out) => (out.hand.copy(at(PULLER.hand)), out.over.copy(at(PULLER.over)), out.off.copy(at(PULLER.off)), true), drivenNear: () => true, dragWeight: () => 1 }, 4000);
    const log = layer.group.children[0] as Object3D;
    // Nothing on the log but the log itself (its bark and its cut ends): no ring, no band.
    expect(log.children.length).toBe(logFrom(standInLibrary())?.parts.length);
    log.updateMatrixWorld(true);
    const front = new Vector3(0, 0, 0).applyMatrix4(log.matrixWorld).divideScalar(M);
    const back = new Vector3(0, 0, LOG_LENGTH).applyMatrix4(log.matrixWorld).divideScalar(M);
    const rings = ropeRings(layer).map((c) => c.divideScalar(M));
    const tie = rings[rings.length - 1] as Vector3;
    // The rope ends in the front end's face, within the log's round.
    expect(Math.hypot(tie.x - front.x, tie.y - front.y)).toBeLessThan(LOG_RADIUS);
    // Where it meets the log: its last 30 cm, along its last stretch (from the ring before the tie).
    const before = rings[rings.length - 2] as Vector3;
    const reach = Math.min(1, 0.3 / before.distanceTo(tie));
    const near = [0, 0.25, 0.5, 0.75, 1].map((k) => tie.clone().lerp(before, k * reach));
    for (let yaw = 0; yaw < 360; yaw += 45) {
      const a = (yaw * Math.PI) / 180;
      const turn = (v: Vector3): Vector3 => new Vector3(v.x * Math.cos(a) + v.z * Math.sin(a), v.y, -v.x * Math.sin(a) + v.z * Math.cos(a));
      for (const tilt of PEOPLE_TILTS) {
        const sc = (v: Vector3): { u: number; v: number } => onScreen(turn(v).x, turn(v).y, turn(v).z, tilt);
        const f = sc(front);
        const b = sc(back);
        const au = b.u - f.u;
        const av = b.v - f.v;
        const al = Math.hypot(au, av);
        const label = `turned ${yaw}°, tilt ${((tilt * 180) / Math.PI).toFixed(0)}°`;
        // Across the log on the screen: the log is as wide as its round from every side.
        let across = 0;
        for (const c of near) {
          const p = sc(c);
          across = Math.max(across, Math.abs(((p.u - f.u) * av - (p.v - f.v) * au) / al));
        }
        expect(across + ROPE_RADIUS, label).toBeLessThanOrEqual(LOG_RADIUS + 0.01);
        // Its last stretch against the log's axis on the screen.
        const p0 = sc(near[near.length - 1] as Vector3);
        const p1 = sc(tie);
        const du = p1.u - p0.u;
        const dv = p1.v - p0.v;
        const cos = Math.abs(du * au + dv * av) / (Math.hypot(du, dv) * al);
        expect(90 - (Math.acos(Math.min(1, cos)) * 180) / Math.PI, label).toBeGreaterThanOrEqual(20);
      }
    }
    layer.dispose();
  });

  for (const prop of ['log', 'sledge'] as const) {
    it(`no hand holds the rope of a ${prop} unless its figure is in the pulling movement over a half: below that it lies on the ground from the ${prop} towards the figure, and it comes to the hand as the figure moves into the pull`, () => {
      const layer = pullerLayer();
      const at = (v: Vector3): Vector3 => v.clone().multiplyScalar(M);
      const hand = at(PULLER.hand);
      let last = -1;
      for (let k = 0; k <= 20; k++) {
        const w = k / 20;
        layer.frame([towBehind(prop)], { ropeHold: (_k, out) => (out.hand.copy(hand), out.over.copy(at(PULLER.over)), out.off.copy(at(PULLER.off)), true), drivenNear: () => true, dragWeight: () => w }, 4000);
        const top = ropeRings(layer)[0] as Vector3;
        const off = top.distanceTo(hand) / M;
        if (w < 0.5) {
          // On the ground (as high as the rope is thick), short of the figure's feet.
          expect(off, `weight ${w}`).toBeGreaterThan(1);
          expect(top.y / M, `weight ${w}`).toBeLessThan(0.05);
        }
        if (w >= 1) expect(off).toBeLessThanOrEqual(HAND_NEAR);
        // It comes up to the hand steadily as the weight grows.
        if (last >= 0) expect(off).toBeLessThanOrEqual(last + 1e-6);
        last = off;
      }
      layer.dispose();
    });
  }

  it('the weight of the pull is that of the movement the body shows (figures.ts dragWeight)', () => {
    const root = new Object3D();
    const mixer = new AnimationMixer(root);
    const clip = (name: string): AnimationClip => new AnimationClip(name, 1, []);
    const drag = mixer.clipAction(clip('drag'));
    const walk = mixer.clipAction(clip('walk'));
    expect(dragWeight({ action: drag, leaving: null, blend: 1 })).toBe(1);
    expect(dragWeight({ action: walk, leaving: null, blend: 1 })).toBe(0);
    expect(dragWeight({ action: null, leaving: null, blend: 1 })).toBe(0);
    // Into the pull from the walk, and out of it.
    expect(dragWeight({ action: drag, leaving: walk, blend: 0.3 })).toBeCloseTo(0.3, 9);
    expect(dragWeight({ action: walk, leaving: drag, blend: 0.3 })).toBeCloseTo(0.7, 9);
  });
});

// ----- A turn back -----

/** Half the width of a figure's body, its depth from its middle, and the height of its knees, metres: the rope never passes inside this above the knees. */
const BODY_HALF = 0.15;
const KNEE = 0.5;

describe('a figure that turns back towards what it pulls (rt-loads.ts, rt-loads-draw.ts)', () => {
  for (const prop of ['log', 'sledge'] as const) {
    for (const lane of [0, 0.5, 1, 2]) {
      it(`a ${prop}, back along a lane ${lane} m to the side: the figure never walks over it, the rope never runs through the body while the ${prop} lies ahead, it never leaps and the rope never stretches`, () => {
        const route = [{ x: 0, y: 0 }, { x: 15 * M, y: 0 }, ...(lane > 0 ? [{ x: 15 * M, y: lane * M }] : []), { x: -10 * M, y: lane * M }];
        const w = walker(route);
        const loads = new TimberLoads({ cost: () => 1 });
        loads.setView(viewOf(true, prop === 'sledge', w.at(0)), true);
        const layer = pullerLayer();
        const dt = 1 / 30;
        const step = 0.045 * M;
        let weight = 1;
        let last: TowShown | null = null;
        let ahead = 0;
        let let_go = 0;
        const through: string[] = [];
        const half = HALF_WIDTH[prop];
        for (let s = 0; s <= w.length; s += step) {
          const d = w.at(s);
          loads.advance(dt, [d], w.behind(s), false);
          const t = { ...(loads.shown()[0] as TowShown) };
          // The pulling movement as the figure blends into it and out of it (figures.ts BLEND_S).
          const want = loads.moveOf(d) === 'drag' ? 1 : 0;
          weight = want > weight ? Math.min(1, weight + dt / BLEND_S) : Math.max(0, weight - dt / BLEND_S);
          const ux = Math.sin(d.rotation);
          const uy = Math.cos(d.rotation);
          // The rope's hold on the body where the figure is, facing its way (the figure's left is +x in its own frame).
          const place = (v: Vector3): Vector3 => new Vector3(d.x + (v.x * uy + v.z * ux) * M, v.y * M, d.y + (-v.x * ux + v.z * uy) * M);
          layer.frame([{ ...t, key: 'ham' }], { ropeHold: (_k, out) => (out.hand.copy(place(PULLER.hand)), out.over.copy(place(PULLER.over)), out.off.copy(place(PULLER.off)), true), drivenNear: () => true, dragWeight: () => weight }, 4000);
          const label = `at ${(s / M).toFixed(2)} m`;
          // Where it is drawn (PULL_SIDE to the right of its line), its body from the runners' tips of a sledge.
          const al = Math.hypot(t.fx - t.bx, t.fy - t.by);
          expect(t.prop, label).toBe(prop);
          expect(al / M, label).toBeCloseTo(BODY_UNITS[prop] / M, 2);
          const sx = (-(t.fy - t.by) / al) * PULL_SIDE * M;
          const sy = ((t.fx - t.bx) / al) * PULL_SIDE * M;
          const lead = prop === 'sledge' ? (SLEDGE.tip * M) / al : 0;
          const f0 = { x: t.fx + sx + (t.bx - t.fx) * lead, y: t.fy + sy + (t.by - t.fy) * lead };
          const b0 = { x: t.bx + sx, y: t.by + sy };
          const dx = b0.x - f0.x;
          const dy = b0.y - f0.y;
          const u = Math.max(0, Math.min(1, ((d.x - f0.x) * dx + (d.y - f0.y) * dy) / (dx * dx + dy * dy)));
          // The figure never stands on it: its middle stays its own half width off the thing's.
          expect(Math.hypot(d.x - (f0.x + dx * u), d.y - (f0.y + dy * u)) / M, label).toBeGreaterThanOrEqual(half / M + BODY_HALF);
          expect(Math.hypot(t.fx - d.x, t.fy - d.y), label).toBeLessThanOrEqual(TOW_UNITS + STRETCH);
          if (last) {
            const df = Math.hypot(t.fx - last.fx, t.fy - last.fy);
            expect(df, label).toBeLessThanOrEqual(FRONT_MOST(step));
            expect(Math.hypot(t.bx - last.bx, t.by - last.by), label).toBeLessThanOrEqual(BACK_MOST(df));
          }
          last = t;
          if ((t.fx - d.x) * ux + (t.fy - d.y) * uy <= 0) continue;
          ahead++;
          if (want === 0) let_go++;
          // While its front end lies ahead: no part of the rope inside the body above the knees.
          for (const c of ropeRings(layer)) {
            const vx = (c.x - d.x) / M;
            const vz = (c.z - d.y) / M;
            const across = vx * uy - vz * ux;
            const along = vx * ux + vz * uy;
            if (c.y / M > KNEE && Math.abs(across) < BODY_HALF && Math.abs(along) < BODY_HALF) through.push(`${label}: ${across.toFixed(2)}, ${(c.y / M).toFixed(2)}, ${along.toFixed(2)} m`);
          }
        }
        expect(through, 'the rope through the body').toEqual([]);
        // It did turn back with the thing ahead, and walked plainly while the rope lay slack.
        expect(ahead).toBeGreaterThan(10);
        expect(let_go).toBeGreaterThan(ahead / 2);
        layer.dispose();
      });
    }
  }
});

// ----- Over the land -----

describe('the log and the sledge lie over the land (rt-loads-draw.ts)', () => {
  // A ridge across the way, halfway along the thing: 0.3 m high, 1 m wide, the ends on level ground.
  // Each lies a body's length behind its front end (rt-loads.ts BODY_UNITS); the ridge is under its middle.
  const MID = -(TOW + LOG_LENGTH / 2) * M;
  const ridge = (_x: number, z: number): number => 0.3 * M * Math.max(0, 1 - Math.abs(z - MID) / (0.5 * M));
  for (const prop of ['log', 'sledge'] as const) {
    it(`no rise of the land shows through a ${prop} (a pale band across it)`, () => {
      const layer = new RtLoadsLayer(new HeightGrid({ x0: -1, z0: -1, x1: 1, z1: 1 }, 0.005, undefined, ridge), QUALITIES.high);
      layer.useLog(standInLibrary(), ['ham']);
      const tow: TowShown = { key: 'ham', prop, alpha: 1, laden: 1, fx: 0, fy: -TOW * M, bx: 0, by: -TOW * M - BODY_UNITS[prop], pulling: false, seen: 1, swinging: false, px: 0, py: 0, rot: 0 };
      layer.frame([tow], { ropeHold: () => false, drivenNear: () => true, dragWeight: () => 1 }, 4000);
      // A place's things are its log, its sledge and its rope, in that order.
      const shown = layer.group.children[prop === 'log' ? 0 : 1];
      expect(shown?.visible).toBe(true);
      expect(shown).toBeDefined();
      layer.group.updateMatrixWorld(true);
      // The underside at the ridge's top (the log's bottom under its axis; the runners' soles, which are
      // the sledge's own level 0), in the world: no lower than the land there.
      const under = new Vector3(0, prop === 'log' ? -LOG_RADIUS : 0, LOG_LENGTH / 2).applyMatrix4((shown as Object3D).matrixWorld);
      expect(Math.abs(under.z - MID)).toBeLessThan(0.05 * M);
      // Within 2 cm on this sharp crest (the land is read at a quarter of its grid step).
      expect(under.y).toBeGreaterThanOrEqual(ridge(0, MID) - 0.02 * M);
      layer.dispose();
    });
  }
});

// ----- The log is the piles' log -----

describe('the dragged log (rt-loads-draw.ts logFrom)', () => {
  it('is one log of the pile\'s model with its bark and its cut ends, its front end at the origin and lying along +z', async () => {
    const pile = await glb('log_pile');
    const parts: { geometry: never; material: never }[] = [];
    pile.scene.traverse((o) => {
      const mesh = o as unknown as { isMesh?: boolean; geometry: never; material: never };
      if (mesh.isMesh) parts.push({ geometry: mesh.geometry, material: mesh.material });
    });
    const { Box3: B } = await import('three');
    const box = new B();
    for (const p of parts) {
      (p.geometry as { computeBoundingBox(): void }).computeBoundingBox();
      box.union((p.geometry as { boundingBox: never }).boundingBox);
    }
    const library = { get: () => ({ parts, metric: true, size: box.getSize(new Vector3()), min: box.min.clone() }) } as never;
    const log = logFrom(library);
    expect(log).not.toBeNull();
    if (!log) return;
    expect(log.parts.length).toBe(2);
    const all = new B();
    for (const p of log.parts) {
      p.geometry.computeBoundingBox();
      if (p.geometry.boundingBox) all.union(p.geometry.boundingBox);
    }
    const size = all.getSize(new Vector3());
    // One log of 4 m and about 0.4 m across (the pile's bottom row's front log), its front end at the origin.
    expect(size.z).toBeGreaterThan(3.7);
    expect(size.z).toBeLessThan(4.5);
    expect(size.x).toBeLessThan(0.5);
    expect(size.y).toBeLessThan(0.5);
    expect(all.min.z).toBeCloseTo(0, 3);
    // One log, not two: every corner within its radius (and the bark's unevenness) of one axis, and it is as wide as one log.
    expect(size.x).toBeGreaterThan(0.36);
    expect(size.x).toBeLessThan(0.47);
    for (const p of log.parts) {
      const pos = p.geometry.getAttribute('position');
      for (let i = 0; i < pos.count; i++) expect(Math.hypot(pos.getX(i) - (all.min.x + all.max.x) / 2, pos.getY(i) - (all.min.y + all.max.y) / 2)).toBeLessThan(0.2 + 0.04);
    }
    // No hole in the bark (a gap across a log reads as a band round it): every edge of the bark is
    // shared by two of its triangles, but at the log's two ends, where the cut ends meet it.
    const bark = log.parts.reduce((x, y) => (x.geometry.getAttribute('position').count >= y.geometry.getAttribute('position').count ? x : y));
    const bp = bark.geometry.getAttribute('position');
    const key = (i: number): string => `${Math.round(bp.getX(i) * 1e4)},${Math.round(bp.getY(i) * 1e4)},${Math.round(bp.getZ(i) * 1e4)}`;
    const edges = new Map<string, number>();
    for (let t = 0; t < bp.count; t += 3) {
      for (const [a, b] of [[t, t + 1], [t + 1, t + 2], [t + 2, t]] as const) {
        const e = [key(a), key(b)].sort().join('|');
        edges.set(e, (edges.get(e) ?? 0) + 1);
      }
    }
    let open = 0;
    for (const [e, n] of edges) {
      if (n !== 1) continue;
      const zs = e.split('|').map((k) => Number(k.split(',')[2]) / 1e4);
      if (zs.every((z) => z < all.min.z + 0.05 || z > all.max.z - 0.05)) continue;
      open++;
    }
    expect(open).toBe(0);
    // Both parts are there: the bark and the cut ends.
    for (const p of log.parts) expect(p.geometry.getAttribute('position').count).toBeGreaterThan(30);
    void SLEDGE;
  });
});
