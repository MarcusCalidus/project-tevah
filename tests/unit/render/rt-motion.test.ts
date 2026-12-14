import { describe, expect, it } from 'vitest';
import { WALLED } from '../../../src/render/rt-paths.ts';
import { APART, CATCH_UP, FamilyMotion, FADE_S, WALK_PACE } from '../../../src/render/rt-motion.ts';
import type { MemberTarget, MotionGround } from '../../../src/render/rt-motion.ts';
import { pathOf } from '../../../src/render/rt-paths.ts';
import { leaveLineState, playMap, playMapFrom, walkHomeUnexploredState } from './rt-harness.ts';
import type { Frame, Map25b } from './rt-harness.ts';

/**
 * Step 25b: the eight figures between the views of the engine in ticks (rt-motion.ts), fed tick by tick
 * from a campaign the careful player plays (tools/campaign), with frames between the ticks as the map
 * runs them. Every frame is checked:
 * - never a jump: no figure is drawn further from where it was in the last frame than the fastest it
 *   may walk (catching up with the game's point on a hurried way) plus the push that keeps two apart;
 * - nobody stands in another: no two figures nearer than 0.5 m while both stand, and two who pass each
 *   other on their ways are nearer only for a moment (`PASSING_S`);
 * - nobody walks into a house, the hull, a thing that stands, tar or a field's rows (`cost` of the
 *   map's ground at or above WALLED, judged where the figure is now and where it was a frame before,
 *   on the same ground: a wall that rises round a figure is left, never entered);
 * - a farmer at work stands on open ground (a field's bound or headland), never on its rows;
 * - nobody is drawn fully on land the map does not show.
 */
const M = 1 / 20;
/** How long two who pass each other may be nearer than 0.5 m (the push eases in). */
const PASSING_S = 0.25;

interface Tally {
  frames: number;
  jumps: string[];
  standing: string[];
  longPass: string[];
  entries: string[];
  farmerOnRows: string[];
  unshown: string[];
}

/** What every frame is checked for (above), into a tally. */
function watcher(speed: 1 | 2 | 4): { readonly t: Tally; readonly onFrame: (f: Frame, parts: Map25b) => void } {
  const t: Tally = { frames: 0, jumps: [], standing: [], longPass: [], entries: [], farmerOnRows: [], unshown: [] };
  const last = new Map<string, { x: number; y: number }>();
  const close = new Map<string, number>();
  const onFrame = (f: Frame, parts: Map25b): void => {
    t.frames++;
    // The fastest a figure may be drawn moving: catching up on a hurried way with a load, and a push.
    const most = WALK_PACE * speed * 1.5 * CATCH_UP * 1.5 * f.dt + APART;
    const cost = (x: number, y: number) => parts.poses.cost(x, y);
    for (const d of f.family) {
      const p = last.get(d.key);
      if (p) {
        const step = Math.hypot(d.x - p.x, d.y - p.y);
        if (step > most) t.jumps.push(`${f.tick} ${d.key} ${(step / M).toFixed(2)} m`);
        if (cost(d.x, d.y) >= WALLED && cost(p.x, p.y) < WALLED) t.entries.push(`${f.tick} ${d.key} at ${d.x.toFixed(3)},${d.y.toFixed(3)}`);
      }
      const m = f.view.members.find((x) => x.id === d.key);
      if (m && (m.doing === 'sow' || m.doing === 'tend' || m.doing === 'reap') && m.place !== null && d.move === 'stoop' && cost(d.x, d.y) > 1) t.farmerOnRows.push(`${f.tick} ${d.key}`);
      if (d.alpha >= 1 && !parts.poses.motionGround.shown(d.x, d.y)) t.unshown.push(`${f.tick} ${d.key}`);
    }
    for (let i = 0; i < f.family.length; i++) {
      for (let j = i + 1; j < f.family.length; j++) {
        const a = f.family[i];
        const b = f.family[j];
        if (!a || !b) continue;
        const key = `${a.key}+${b.key}`;
        const near = Math.hypot(a.x - b.x, a.y - b.y) < 0.5 * M;
        const run = near ? (close.get(key) ?? 0) + f.dt : 0;
        close.set(key, run);
        const walks = (m: string) => m === 'walk' || m === 'carry';
        if (near && !walks(a.move) && !walks(b.move) && !f.view.members.some((m) => m.id === a.key && m.place === null)) t.standing.push(`${f.tick} ${key}`);
        if (run > PASSING_S) t.longPass.push(`${f.tick} ${key}`);
      }
    }
    for (const d of f.family) last.set(d.key, { x: d.x, y: d.y });
  };
  return { t, onFrame };
}

function check(seed: number, units: number, speed: 1 | 2 | 4, frames: number): Tally {
  const w = watcher(speed);
  playMap({ seed, units, speed, frames }, w.onFrame);
  return w.t;
}

describe('the eight between the ticks (rt-motion.ts), tick by tick from the engine', () => {
  for (const [seed, units, speed, frames] of [
    [1, 16, 1, 6],
    [3, 16, 2, 3],
    [5, 20, 4, 2],
  ] as const) {
    it(`seed ${seed}, ${units} seasons (${units * 300} ticks) at ${speed}× with ${frames} frames a tick: no jump, nobody in another, nobody into a wall or onto the rows, nobody on hidden land`, () => {
      const t = check(seed, units, speed, frames);
      expect(t.frames).toBeGreaterThan(units * 300 * frames * 0.9);
      expect(t.jumps).toEqual([]);
      expect(t.standing).toEqual([]);
      expect(t.longPass).toEqual([]);
      expect(t.entries).toEqual([]);
      expect(t.farmerOnRows).toEqual([]);
      expect(t.unshown).toEqual([]);
    }, 120_000);
  }
});

/** A plain ground for the tests of the motion's own rules: all open and shown. */
const OPEN: MotionGround = {
  cost: () => 1,
  route: (ax, ay, bx, by) => pathOf([{ x: ax, y: ay }, { x: bx, y: by }]),
  shown: () => true,
};

const onWay = (key: string, index: number, x: number, along: number): MemberTarget => ({
  key,
  index,
  onWay: true,
  x,
  y: 0,
  dx: 1,
  dy: 0,
  way: { key: 'w', path: pathOf([{ x: 0, y: 0 }, { x: 1, y: 0 }]), s0: 0, s1: 1, room: new Float32Array(101).fill(0.2) },
  along,
  rotation: 0,
  move: 'walk',
  walkMove: 'walk',
  route: null,
  held: false,
  phase: 0,
});

describe('the eight on the walks the engine tells since steps 22b and 22e (step 25b, round 3)', () => {
  it('seed 7: Shem, recalled late on a line across his zone (19 to 67 at 12,001 mm, 30 ticks of the window left), leaves the line for the middle of the land under him and walks home: no jump, nobody into a wall, nobody on hidden land', () => {
    const w = watcher(4);
    let off = 0;
    playMapFrom(leaveLineState(), 900, { speed: 4, frames: 2 }, (f, parts) => {
      const m = f.view.members.find((x) => x.id === 'shem');
      if (m && m.place === null && m.heading && m.heading.from === m.heading.to) off++;
      w.onFrame(f, parts);
    });
    expect(off).toBeGreaterThan(0);
    expect(w.t.jumps).toEqual([]);
    expect(w.t.standing).toEqual([]);
    expect(w.t.longPass).toEqual([]);
    expect(w.t.entries).toEqual([]);
    expect(w.t.unshown).toEqual([]);
  }, 120_000);

  it('seed 7: Japheth, recalled with no explored way home, walks home over land nobody had explored (decision 206): no jump, nobody into a wall, nobody on hidden land', () => {
    const w = watcher(1);
    playMapFrom(walkHomeUnexploredState(), 463, { speed: 1, frames: 6 }, w.onFrame);
    expect(w.t.frames).toBeGreaterThan(463 * 6);
    expect(w.t.jumps).toEqual([]);
    expect(w.t.standing).toEqual([]);
    expect(w.t.longPass).toEqual([]);
    expect(w.t.entries).toEqual([]);
    expect(w.t.unshown).toEqual([]);
  }, 120_000);
});

describe('the motion\'s own rules', () => {
  it('eases a figure on a way between two ticks and never beyond the newest point', () => {
    const motion = new FamilyMotion(OPEN);
    motion.setTargets([onWay('noah', 0, 0, 0)], { running: true, speed: 1 }, true);
    for (let tick = 1; tick <= 20; tick++) {
      const along = tick * 0.02;
      motion.setTargets([onWay('noah', 0, along, along)], { running: true, speed: 1 }, false);
      for (let f = 0; f < 6; f++) {
        motion.advance(0.1 / 6);
        const d = motion.drawn()[0];
        expect(d && d.x).toBeLessThanOrEqual(along + 1e-9);
      }
    }
    // Caught up with the game's point by the end of a tick it walks at the way's pace.
    expect(motion.drawn()[0]?.x).toBeCloseTo(0.4, 3);
  });

  it('keeps two who walk together side by side, each in a lane of their own to the right of the line', () => {
    const motion = new FamilyMotion(OPEN);
    motion.setTargets([onWay('shem', 2, 0.2, 0.2), onWay('ham', 4, 0.2, 0.2)], { running: true, speed: 1 }, true);
    motion.advance(0.016);
    const [a, b] = motion.drawn();
    expect(a && b && Math.abs(a.y - b.y)).toBeGreaterThanOrEqual(APART * 0.99);
    // Walking east (+x) the right hand is +y (south): both lie to the south of the line.
    expect(a && a.y).toBeGreaterThan(0);
    expect(b && b.y).toBeGreaterThan(0);
  });

  it('while paused nothing moves: a figure stays where it is drawn and holds the calm frame of its movement', () => {
    const motion = new FamilyMotion(OPEN);
    motion.setTargets([onWay('noah', 0, 0, 0)], { running: true, speed: 1 }, true);
    motion.setTargets([onWay('noah', 0, 0.04, 0.04)], { running: true, speed: 1 }, false);
    motion.advance(0.05);
    const before = { ...(motion.drawn()[0] as { x: number; y: number }) };
    // Paused: the same view again (the clock's change), then frames.
    motion.setTargets([onWay('noah', 0, 0.04, 0.04)], { running: false, speed: 1 }, false);
    for (let f = 0; f < 30; f++) motion.advance(0.016);
    const d = motion.drawn()[0];
    expect(d?.x).toBe(before.x);
    expect(d?.y).toBe(before.y);
    expect(d?.calm).toBe(true);
    expect(d?.move).toBe('walk');
    expect(motion.placed.paused).toBe(0);
    // An action while paused: the view says something new, and the figure is there at once.
    motion.setTargets([onWay('noah', 0, 0.3, 0.3)], { running: false, speed: 1 }, false);
    expect(motion.drawn()[0]?.x).toBeCloseTo(0.3, 9);
    expect(motion.placed.paused).toBe(1);
  });

  it('with reduced motion time runs and figures change place with each view, with no movement between', () => {
    const motion = new FamilyMotion(OPEN);
    motion.setReduced(true);
    motion.setTargets([onWay('noah', 0, 0, 0)], { running: true, speed: 4 }, true);
    for (let tick = 1; tick <= 5; tick++) {
      motion.setTargets([onWay('noah', 0, tick * 0.08, tick * 0.08)], { running: true, speed: 4 }, false);
      const at = motion.drawn()[0]?.x;
      expect(at).toBeCloseTo(tick * 0.08, 9);
      expect(motion.advance(0.016)).toBe(false);
      expect(motion.drawn()[0]?.x).toBe(at);
    }
    expect(motion.placed.reduced).toBe(5);
  });

  it('walks a straight walk the view gives no stretch for (decision 193) along the points, drawing nothing on the ground', () => {
    const motion = new FamilyMotion(OPEN);
    const straight = (x: number): MemberTarget => ({ ...onWay('noah', 0, x, 0), way: null, dx: 0, dy: 0 });
    motion.setTargets([straight(0)], { running: true, speed: 1 }, true);
    for (let tick = 1; tick <= 10; tick++) {
      motion.setTargets([straight(tick * 0.02)], { running: true, speed: 1 }, false);
      for (let f = 0; f < 6; f++) {
        motion.advance(0.1 / 6);
        expect(motion.drawn()[0]?.x).toBeLessThanOrEqual(tick * 0.02 + 1e-9);
      }
    }
    expect(motion.drawn()[0]?.x).toBeCloseTo(0.2, 3);
    // The motion asks for no line of its own and lays nothing on the ground: no route was sought.
    expect(motion.routes).toBe(0);
  });

  it('fades a figure on land the map does not show over at least FADE_S, never at once', () => {
    let hidden = false;
    const motion = new FamilyMotion({ ...OPEN, shown: () => !hidden });
    motion.setTargets([onWay('noah', 0, 0, 0)], { running: true, speed: 1 }, true);
    hidden = true;
    let frames = 0;
    while ((motion.drawn()[0]?.alpha ?? 0) > 0) {
      motion.advance(0.016);
      frames++;
    }
    expect(frames * 0.016).toBeGreaterThanOrEqual(FADE_S - 0.016);
  });
});
