import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { getMap, playerView } from '../../../src/sim/index.ts';
import type { GameMap } from '../../../src/sim/index.ts';
import { shownHex } from '../../../src/render/explored.ts';
import { mapRect } from '../../../src/render/coords.ts';
import { install } from './fake-canvas.ts';
import type { FakeCanvas } from './fake-canvas.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';

// The planning view's painting (render/planning.ts) on a stand-in canvas: planning.ts and the paint
// queue reach for the DOM, so they are loaded by path (the unit tests' type check has no DOM).
const planningPath = '../../../src/render/planning.ts';
const paintingPath = '../../../src/render/painting.ts';
const painterPath = '../../../src/art/painter.ts';

interface Cost {
  msPerPixel: number;
}
interface Job {
  priority(): number;
  step(): boolean;
}
interface PlanningClass {
  new (map: GameMap, rect: { x0: number; z0: number; x1: number; z1: number }, scale: number, queue: unknown, changed: () => void): {
    setShown(shown: (i: number) => boolean, changed: readonly number[]): void;
    paint(priority: number): void;
    readonly cost: Cost;
  };
}
interface PlanningModule {
  Planning: PlanningClass;
  PLANNING_RIM: number;
  PLANNING_STEP_MS: number;
  stripRows(cost: Cost, width: number, ms?: number): number;
  costStripJob(painter: (ctx: unknown, req: { x: number; y: number; width: number; height: number }) => void, base: () => object, rect: { x: number; y: number; width: number; height: number }, target: unknown, dx: number, dy: number, opts: { priority: () => number; done: () => void; cost: Cost; ready: () => boolean; prepare: () => void; strip: (w: number, h: number) => { canvas: unknown; ctx: unknown }; now?: () => number }): Job;
}
interface QueueClass {
  new (budget: number, idle: () => void): { add(job: Job, tag?: string): void; flush(): void; readonly busy: boolean; readonly counts: Record<'tile' | 'detail' | 'hex' | 'planning', { jobs: number; ms: number }> };
}

let planning: PlanningModule;
let PaintQueue: QueueClass;
let painter: { planningMarks: (m: GameMap, s?: (i: number) => boolean) => readonly unknown[]; stepPlanningMarks: (m: GameMap, s: ((i: number) => boolean) | undefined, ms: number) => boolean; planningMarksReady: (m: GameMap, s?: (i: number) => boolean) => boolean };
let uninstall: () => void;

beforeAll(async () => {
  uninstall = install();
  planning = (await import(/* @vite-ignore */ planningPath)) as PlanningModule;
  PaintQueue = ((await import(/* @vite-ignore */ paintingPath)) as { PaintQueue: QueueClass }).PaintQueue;
  painter = (await import(/* @vite-ignore */ painterPath)) as typeof painter;
});
afterAll(() => uninstall());

const map = getMap();
const told = (fixture: 'start' | 'early' | 'midgame') => {
  const v = playerView(fixtureState(fixture));
  const bits = map.hexes.map((h) => shownHex(map, v, h.index));
  return (i: number): boolean => bits[i] === true;
};

/** A planning view at a small scale, its canvas, its queue, and how often it asked for a frame. */
function make(scale = 10) {
  const queue = new PaintQueue(10, () => undefined);
  const rect = mapRect(map);
  const r = planning.PLANNING_RIM;
  const frames = { asked: 0 };
  const p = new planning.Planning(map, { x0: rect.x0 - r, z0: rect.z0 - r, x1: rect.x1 + r, z1: rect.z1 + r }, scale, queue, () => frames.asked++);
  const canvas = (p as unknown as { canvas: FakeCanvas }).canvas;
  return { p, queue, canvas, frames };
}

/** Runs the queue's jobs one step at a time, and counts the steps. */
function drain(queue: unknown): number {
  const jobs = (queue as { jobs: Job[] }).jobs;
  let steps = 0;
  while (jobs.length > 0 && steps < 1000000) {
    const job = jobs[0] as Job;
    steps++;
    if (job.step()) jobs.shift();
  }
  return steps;
}

describe('the planning picture is painted right when what may be told changes while it is first painted (step 26h)', () => {
  it('a setShown that arrives before the first whole picture is done is painted too, marks and all', () => {
    const start = told('start');
    const later = told('midgame');
    // Straight through with what is told at the end.
    const ref = make();
    ref.p.setShown(later, []);
    ref.p.paint(30);
    ref.queue.flush();
    // Begun with less told, and more told when a third of it is painted.
    const raced = make();
    raced.p.setShown(start, []);
    raced.p.paint(30);
    const job = (raced.queue as unknown as { jobs: Job[] }).jobs[0] as Job;
    const rows = raced.canvas.height;
    let steps = 0;
    while ((raced.p as unknown as { pending: unknown[] }).pending.length > 0 && steps < 100000) {
      job.step();
      steps++;
      if (rowsPainted(raced.canvas) > rows / 3) break;
    }
    const opened = map.hexes.filter((h) => start(h.index) !== later(h.index)).map((h) => h.index);
    expect(opened.length).toBeGreaterThan(10);
    raced.p.setShown(later, opened);
    raced.queue.flush();
    expect(differing(raced.canvas, ref.canvas)).toBe(0);
  });
});

describe('the planning picture is painted once at the first mount, and a reveal in tiles (step 26h, round 3)', () => {
  it('a view that comes before the first strip is painted by the whole picture itself: no hex is painted twice', () => {
    const later = told('midgame');
    const ref = make();
    ref.p.setShown(later, []);
    ref.p.paint(30);
    ref.queue.flush();
    // As the map mounts: the picture is queued with nothing told, and the player's view comes before its first strip.
    const mount = make();
    mount.p.paint(30);
    const opened = map.hexes.filter((h) => later(h.index)).map((h) => h.index);
    mount.p.setShown(later, opened);
    const queued = (mount.queue as unknown as { jobs: Job[] }).jobs.length;
    mount.queue.flush();
    expect(queued).toBe(1);
    expect(mount.queue.counts.planning.jobs).toBe(1);
    expect(differing(mount.canvas, ref.canvas)).toBe(0);
  });

  it('a reveal of many hexes is painted as one job over the tiles it touches, each pixel once, as if painted whole', () => {
    const start = told('start');
    const later = told('midgame');
    const ref = make();
    ref.p.setShown(later, []);
    ref.p.paint(30);
    ref.queue.flush();
    const shown = make();
    shown.p.setShown(start, []);
    shown.p.paint(30);
    shown.queue.flush();
    const opened = map.hexes.filter((h) => start(h.index) !== later(h.index)).map((h) => h.index);
    expect(opened.length).toBeGreaterThan(50);
    const jobs = shown.queue.counts.planning.jobs;
    let painted = 0;
    const real = (shown.p as unknown as { strip: (w: number, h: number) => unknown }).strip.bind(shown.p);
    (shown.p as unknown as { strip: (w: number, h: number) => unknown }).strip = (w, h) => ((painted += w * h), real(w, h));
    shown.p.setShown(later, opened);
    shown.queue.flush();
    // The hexes' tiles, the marks' working out (markChanges), and the tiles of the marks that changed.
    expect(shown.queue.counts.planning.jobs - jobs).toBeLessThanOrEqual(3);
    // Each tile once for the hexes and at most once more for the marks.
    expect(painted).toBeLessThanOrEqual(2 * shown.canvas.width * shown.canvas.height);
    expect(differing(shown.canvas, ref.canvas)).toBe(0);
  });

  it('asks for no frame while the picture is out of view, and for one when it is painted in view', () => {
    const v = make();
    v.p.paint(30);
    drain(v.queue);
    v.p.setShown(told('midgame'), map.hexes.map((h) => h.index));
    drain(v.queue);
    expect(v.frames.asked).toBe(0);
    (v.p as unknown as { setAmount(a: number): void }).setAmount(1);
    v.p.setShown(told('start'), map.hexes.map((h) => h.index));
    drain(v.queue);
    expect(v.frames.asked).toBeGreaterThan(0);
  });
});

/** How many rows of the canvas hold painted pixels. */
function rowsPainted(c: FakeCanvas): number {
  let n = 0;
  for (let j = 0; j < c.height; j++) if ((c.data[(j * c.width + Math.floor(c.width / 2)) * 4 + 3] as number) > 0) n++;
  return n;
}

function differing(a: FakeCanvas, b: FakeCanvas): number {
  let n = 0;
  for (let i = 0; i < a.data.length; i += 4) if (a.data[i] !== b.data[i] || a.data[i + 1] !== b.data[i + 1] || a.data[i + 2] !== b.data[i + 2] || a.data[i + 3] !== b.data[i + 3]) n++;
  return n;
}

describe('the planning picture is painted in steps that keep the paint queue’s slice (step 26h)', () => {
  it('a strip’s height follows the measured cost, so that every step after the first takes about PLANNING_STEP_MS', () => {
    for (const msPerPixel of [0.0002, 0.001, 0.006]) {
      // A painter that takes msPerPixel per pixel on a clock of its own.
      let clock = 0;
      const steps: { ms: number; rows: number }[] = [];
      const covered: number[] = [];
      const rect = { x: 0, y: 0, width: 700, height: 400 };
      const cost: Cost = { msPerPixel: 0 };
      let done = false;
      const job = planning.costStripJob(
        (_ctx, req) => {
          clock += req.width * req.height * msPerPixel;
          for (let j = 0; j < req.height; j++) covered.push(req.y + j);
          steps.push({ ms: req.width * req.height * msPerPixel, rows: req.height });
        },
        () => ({}),
        rect,
        { clearRect: () => undefined, drawImage: () => undefined },
        0,
        0,
        { priority: () => 1, done: () => (done = true), cost, ready: () => true, prepare: () => undefined, strip: () => ({ canvas: {}, ctx: {} }), now: () => clock },
      );
      let n = 0;
      while (!job.step() && n++ < 100000);
      expect(done).toBe(true);
      expect(covered).toEqual([...Array(rect.height).keys()]);
      // The first strip is a guess; every later one keeps within the step's time (one row at the least).
      for (const s of steps.slice(1)) expect(s.ms <= planning.PLANNING_STEP_MS || s.rows === 1, `${msPerPixel}: ${s.ms} ms in ${s.rows} rows`).toBe(true);
      // And is not much smaller than it may be.
      for (const s of steps.slice(1, -1)) expect(s.ms, `${msPerPixel}`).toBeGreaterThan(planning.PLANNING_STEP_MS * 0.5);
    }
  });

  it('a slower strip shortens the next at once', () => {
    const cost: Cost = { msPerPixel: 0.001 };
    const before = planning.stripRows(cost, 500);
    let clock = 0;
    const job = planning.costStripJob(
      (_c, req) => (clock += req.width * req.height * 0.004),
      () => ({}),
      { x: 0, y: 0, width: 500, height: 100 },
      { clearRect: () => undefined, drawImage: () => undefined },
      0,
      0,
      { priority: () => 1, done: () => undefined, cost, ready: () => true, prepare: () => undefined, strip: () => ({ canvas: {}, ctx: {} }), now: () => clock },
    );
    job.step();
    expect(planning.stripRows(cost, 500)).toBeLessThanOrEqual(Math.ceil(before / 4));
  });

  it('works the marks out in slices before the first strip, and the marks are the same however the work was sliced', () => {
    // Sliced first, on a copy of the map (nothing of it worked out yet), then at once on the map.
    const copy = JSON.parse(JSON.stringify(map)) as GameMap;
    const shown = told('early');
    let slices = 0;
    while (!painter.stepPlanningMarks(copy, shown, 0) && slices < 100000) slices++;
    // With no time at all each slice does one small piece: a row of the scatter's cells, a few dozen hexes
    // round, one mark worked out, a few dozen candidates or marks looked at (measured: 4000 slices, none
    // over 3 ms in node but the fields' pieces built once for a map, which the 3D land builds first).
    expect(slices).toBeGreaterThan(1000);
    expect(painter.planningMarksReady(copy, shown)).toBe(true);
    expect(JSON.stringify(painter.planningMarks(copy, shown))).toBe(JSON.stringify(painter.planningMarks(map, told('early'))));
    // A reveal on top of it (start to early on the map, its scatter known) is sliced as finely.
    const start = told('start');
    painter.planningMarks(map, start);
    const next = (() => {
      const v = playerView(fixtureState('midgame'));
      const bits = map.hexes.map((h) => shownHex(map, v, h.index));
      return (i: number): boolean => bits[i] === true;
    })();
    let more = 0;
    while (!painter.stepPlanningMarks(map, next, 0) && more < 100000) more++;
    expect(more).toBeGreaterThan(1000);
  });

  it('a strip job paints nothing until the marks are known, and only prepares them meanwhile', () => {
    let ready = false;
    let prepared = 0;
    let painted = 0;
    const job = planning.costStripJob(
      () => painted++,
      () => ({}),
      { x: 0, y: 0, width: 10, height: 10 },
      { clearRect: () => undefined, drawImage: () => undefined },
      0,
      0,
      { priority: () => 1, done: () => undefined, cost: { msPerPixel: 0 }, ready: () => ready, prepare: () => (prepared++, prepared >= 3 && (ready = true)), strip: () => ({ canvas: {}, ctx: {} }) },
    );
    for (let i = 0; i < 3; i++) expect(job.step()).toBe(false);
    expect(painted).toBe(0);
    expect(prepared).toBe(3);
    while (!job.step());
    expect(painted).toBeGreaterThan(0);
  });
});
