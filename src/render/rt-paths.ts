/**
 * The game in real time (step 25b): the line a figure walks where the straight one would lead through
 * something a person does not walk through (a house, the hull, the gear, a pool of tar, a field's rows).
 * Pure: no three.js and no DOM.
 *
 * `findPath` is a search on a fine grid over the box round the two ends: each cell costs what the
 * ground there costs (`Cost`: 1 for open land, more for what is to be walked round, so that a line that
 * cannot go round at all still ends), and the result is pulled straight wherever the open land allows
 * (`pull`). A path is a polyline with its lengths summed (`Path`), so that a figure can be placed at any
 * share of it (`pointAt`).
 */

/** What a step at a point costs: 1 on open land; more where a person keeps off. */
export type Cost = (x: number, y: number) => number;

/** A polyline and the length up to each of its points. */
export interface Path {
  readonly xs: Float64Array;
  readonly ys: Float64Array;
  readonly at: Float64Array;
  readonly length: number;
}

export function pathOf(points: readonly { readonly x: number; readonly y: number }[]): Path {
  const n = points.length;
  const xs = new Float64Array(n);
  const ys = new Float64Array(n);
  const at = new Float64Array(n);
  let sum = 0;
  points.forEach((p, i) => {
    xs[i] = p.x;
    ys[i] = p.y;
    if (i > 0) sum += Math.hypot(p.x - (xs[i - 1] as number), p.y - (ys[i - 1] as number));
    at[i] = sum;
  });
  return { xs, ys, at, length: sum };
}

/** The point at arc length `s` along a path, and the path's direction there. */
export function pointAt(path: Path, s: number, out: { x: number; y: number; dx: number; dy: number }): void {
  const n = path.xs.length;
  if (n === 1 || path.length <= 0) {
    out.x = path.xs[0] as number;
    out.y = path.ys[0] as number;
    if (n > 1) {
      out.dx = 0;
      out.dy = 0;
    }
    return;
  }
  const t = Math.min(path.length, Math.max(0, s));
  let i = 1;
  while (i < n - 1 && (path.at[i] as number) < t) i++;
  const a0 = path.at[i - 1] as number;
  const a1 = path.at[i] as number;
  const k = a1 > a0 ? (t - a0) / (a1 - a0) : 0;
  const x0 = path.xs[i - 1] as number;
  const y0 = path.ys[i - 1] as number;
  const x1 = path.xs[i] as number;
  const y1 = path.ys[i] as number;
  out.x = x0 + (x1 - x0) * k;
  out.y = y0 + (y1 - y0) * k;
  const d = Math.hypot(x1 - x0, y1 - y0) || 1;
  out.dx = (x1 - x0) / d;
  out.dy = (y1 - y0) / d;
}

/**
 * The direction of a path at arc length `s`, smoothed over `half` on either side (the chord between the
 * two points), so that it turns gradually at the path's corners.
 */
export function directionAt(path: Path, s: number, half: number, out: { x: number; y: number; dx: number; dy: number }): void {
  pointAt(path, s - half, out);
  const ax = out.x;
  const ay = out.y;
  pointAt(path, s + half, out);
  const bx = out.x;
  const by = out.y;
  const d = Math.hypot(bx - ax, by - ay);
  pointAt(path, s, out);
  if (d > 1e-9) {
    out.dx = (bx - ax) / d;
    out.dy = (by - ay) / d;
  }
}

/** Whether the straight line between two points crosses only open land (cost 1), sampled every `step`. */
export function openLine(cost: Cost, ax: number, ay: number, bx: number, by: number, step: number): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / step));
  for (let k = 0; k <= n; k++) {
    if (cost(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n) > 1) return false;
  }
  return true;
}

/**
 * The cheapest line between two points on a grid of `cell` over their box widened by `margin`, pulled
 * straight. Where the straight line is open, it is the line itself.
 */
/** Options of `findPath`. */
export interface PathOptions {
  /** The costs of grid points asked for before, by `gridKey` (the grid is fixed to whole multiples of the cell). */
  readonly known?: Map<number, number>;
  /** Widens the box searched (to take in the whole of something large that lies across it). */
  readonly widen?: (box: { x0: number; y0: number; x1: number; y1: number }) => { x0: number; y0: number; x1: number; y1: number };
  /** Asked at every point looked at and every cell settled: whether `findPathSteps` pauses (yields) there. */
  readonly pause?: () => boolean;
  /** Where the search may go at all (a corridor round a line found on a coarser grid); everywhere when absent. */
  readonly corridor?: (x: number, y: number) => boolean;
}

/** The key of a point of the grid of `cell` (whole multiples of the cell, on land of the map's size). */
const gridKey = (i: number, j: number): number => (i + 1024) * 16384 + (j + 1024);

/**
 * How much more the distance left weighs than the way walked (weighted A*): the search reaches its
 * goal far sooner, and the line found is at most this much longer than the shortest.
 */
const GREED = 1.5;

export function findPath(cost: Cost, ax: number, ay: number, bx: number, by: number, cell: number, margin: number, options: PathOptions = {}): Path {
  return drain(findPathSteps(cost, ax, ay, bx, by, cell, margin, options));
}

/**
 * `findPath` in steps (step 25b, round 2): it pauses (yields) wherever `options.pause` asks it to, so
 * that a line can be sought ahead in short slices of idle time; run to its end, it returns the very
 * line `findPath` returns (which is this, run to its end at once).
 */
export function* findPathSteps(cost: Cost, ax: number, ay: number, bx: number, by: number, cell: number, margin: number, options: PathOptions = {}): Generator<void, Path, void> {
  // `openLine`, pausing.
  const n = Math.max(1, Math.ceil(Math.hypot(bx - ax, by - ay) / (cell / 2)));
  let open = true;
  for (let k = 0; k <= n && open; k++) {
    if (cost(ax + ((bx - ax) * k) / n, ay + ((by - ay) * k) / n) > 1) open = false;
    if (options.pause?.()) yield;
  }
  if (open) return pathOf([{ x: ax, y: ay }, { x: bx, y: by }]);
  // A long line (step 25b, round 4: a figure leaving its place across the building ground, 100 m and
  // more, searched up to 300 ms at once) is first sought on a grid COARSE times as wide, then on the
  // fine grid within CORRIDOR coarse cells of that line only: a tenth of the cells. Where either finds
  // nothing, the whole box is searched as before.
  if (Math.hypot(bx - ax, by - ay) >= COARSE_FROM) {
    const rough = yield* search(cost, ax, ay, bx, by, cell * COARSE, margin, options, true);
    if (rough) {
      const corridor = corridorOf(rough, cell * COARSE);
      const fine = yield* search(cost, ax, ay, bx, by, cell, margin, { ...options, corridor }, true);
      if (fine) return fine;
    }
  }
  // What is walled (a house, the hull) is not walked through at all, in a box widened if need be;
  // only where no line round it is found is it crossed like the rest.
  return (yield* search(cost, ax, ay, bx, by, cell, margin, options, true)) ?? (yield* search(cost, ax, ay, bx, by, cell, margin * 3, options, true)) ?? ((yield* search(cost, ax, ay, bx, by, cell, margin, options, false)) as Path);
}

/** From how long a line between two points is first sought on a coarse grid, scene units (20 m), how much coarser, and how many coarse cells either side of that line the fine search keeps to. */
const COARSE_FROM = 1;
const COARSE = 4;
const CORRIDOR = 2;

/** The points within CORRIDOR cells of `cell` of a line (whether a point lies in its corridor). */
function corridorOf(path: Path, cell: number): (x: number, y: number) => boolean {
  const cells = new Set<number>();
  const at = { x: 0, y: 0, dx: 0, dy: 0 };
  const n = Math.max(1, Math.ceil(path.length / (cell / 2)));
  for (let k = 0; k <= n; k++) {
    pointAt(path, (path.length * k) / n, at);
    const ci = Math.round(at.x / cell);
    const cj = Math.round(at.y / cell);
    for (let dj = -CORRIDOR; dj <= CORRIDOR; dj++) for (let di = -CORRIDOR; di <= CORRIDOR; di++) cells.add(gridKey(ci + di, cj + dj));
  }
  return (x, y) => cells.has(gridKey(Math.round(x / cell), Math.round(y / cell)));
}

/** A generator run to its end at once. */
export function drain<T>(steps: Generator<void, T, void>): T {
  for (;;) {
    const r = steps.next();
    if (r.done) return r.value;
  }
}

/** Cost from which a point counts as walled (a house, the hull, a thing that stands): `findPath` does not cross it. */
export const WALLED = 200;
/** Near its end a line may cross walled ground (to reach a point just inside), scene units. */
const LEAVE = 0.08;

function* search(cost: Cost, ax: number, ay: number, bx: number, by: number, cell: number, margin: number, options: PathOptions, walls: boolean): Generator<void, Path | null, void> {
  let box = { x0: Math.min(ax, bx) - margin, y0: Math.min(ay, by) - margin, x1: Math.max(ax, bx) + margin, y1: Math.max(ay, by) + margin };
  if (options.widen) box = options.widen(box);
  const i0 = Math.floor(box.x0 / cell);
  const j0 = Math.floor(box.y0 / cell);
  const x0 = i0 * cell;
  const y0 = j0 * cell;
  const w = Math.max(2, Math.ceil((box.x1 - x0) / cell) + 1);
  const h = Math.max(2, Math.ceil((box.y1 - y0) / cell) + 1);
  const cells = w * h;
  // Each cell's cost is asked for only when the search reaches it, and kept for the next search.
  const costs = new Float32Array(cells).fill(-1);
  const known = options.known;
  const costAt = (c: number): number => {
    let v = costs[c] as number;
    if (v < 0) {
      const ci = i0 + (c % w);
      const cj = j0 + Math.floor(c / w);
      const k = gridKey(ci, cj);
      const hit = known?.get(k);
      v = hit ?? cost(ci * cell, cj * cell);
      if (hit === undefined) known?.set(k, v);
      costs[c] = v;
    }
    return v;
  };
  const idx = (x: number, y: number): number => Math.min(h - 1, Math.max(0, Math.round((y - y0) / cell))) * w + Math.min(w - 1, Math.max(0, Math.round((x - x0) / cell)));
  const start = idx(ax, ay);
  const goal = idx(bx, by);
  const gi = goal % w;
  const gj = Math.floor(goal / w);
  const g = new Float64Array(cells).fill(Infinity);
  const from = new Int32Array(cells).fill(-1);
  const done = new Uint8Array(cells);
  // A binary heap of cells by g + the distance left.
  const heap: number[] = [];
  const f = new Float64Array(cells);
  const push = (c: number): void => {
    heap.push(c);
    let i = heap.length - 1;
    while (i > 0) {
      const p = (i - 1) >> 1;
      if ((f[heap[p] as number] as number) <= (f[c] as number)) break;
      heap[i] = heap[p] as number;
      i = p;
    }
    heap[i] = c;
  };
  const pop = (): number => {
    const top = heap[0] as number;
    const last = heap.pop() as number;
    if (heap.length > 0) {
      let i = 0;
      for (;;) {
        const l = 2 * i + 1;
        if (l >= heap.length) break;
        const r = l + 1;
        const m = r < heap.length && (f[heap[r] as number] as number) < (f[heap[l] as number] as number) ? r : l;
        if ((f[heap[m] as number] as number) >= (f[last] as number)) break;
        heap[i] = heap[m] as number;
        i = m;
      }
      heap[i] = last;
    }
    return top;
  };
  g[start] = 0;
  // Whether a cell is reached from the start without leaving the walled ground the start lies in.
  const inside = new Uint8Array(cells);
  inside[start] = costAt(start) >= WALLED ? 1 : 0;
  // A goal that lies in walled ground (just inside it) is reached through it from as near as LEAVE.
  const goalWalled = costAt(goal) >= WALLED;
  f[start] = GREED * Math.hypot((start % w) - gi, Math.floor(start / w) - gj);
  push(start);
  while (heap.length > 0) {
    const c = pop();
    if (done[c]) continue;
    done[c] = 1;
    if (c === goal) break;
    if (options.pause?.()) yield;
    const ci = c % w;
    const cj = Math.floor(c / w);
    for (let dj = -1; dj <= 1; dj++) {
      for (let di = -1; di <= 1; di++) {
        if (di === 0 && dj === 0) continue;
        const ni = ci + di;
        const nj = cj + dj;
        if (ni < 0 || nj < 0 || ni >= w || nj >= h) continue;
        const n = nj * w + ni;
        if (done[n]) continue;
        if (options.corridor && n !== goal && !options.corridor(x0 + ni * cell, y0 + nj * cell)) continue;
        // A line that starts inside walled ground (a figure stood where the hull has just risen) leaves
        // it by the shortest way; once out, it does not go in again but at its very end.
        if (walls && costAt(n) >= WALLED && !(inside[c] === 1) && !(goalWalled && Math.hypot(x0 + ni * cell - bx, y0 + nj * cell - by) <= LEAVE)) continue;
        const step = (di !== 0 && dj !== 0 ? Math.SQRT2 : 1) * (costAt(c) + costAt(n)) * 0.5;
        const ng = (g[c] as number) + step;
        if (ng < (g[n] as number)) {
          g[n] = ng;
          from[n] = c;
          inside[n] = inside[c] === 1 && costAt(n) >= WALLED ? 1 : 0;
          f[n] = ng + GREED * Math.hypot(ni - gi, nj - gj);
          push(n);
        }
      }
    }
  }
  if (!done[goal]) return null;
  const cellsOnPath: number[] = [];
  for (let c = goal; c >= 0; c = from[c] as number) {
    cellsOnPath.push(c);
    if (c === start) break;
  }
  cellsOnPath.reverse();
  const points = [{ x: ax, y: ay }, ...cellsOnPath.slice(1, -1).map((c) => ({ x: x0 + (c % w) * cell, y: y0 + Math.floor(c / w) * cell })), { x: bx, y: by }];
  const onGrid: Cost = (x, y) => costAt(idx(x, y));
  // Pulled straight on the grid, then each pulled stretch checked against the ground itself: where it
  // crosses worse ground than the points it left out, those points stay.
  const pulled = pull(onGrid, points, cell / 2);
  const out: { x: number; y: number }[] = [points[0] as { x: number; y: number }];
  let k = 0;
  for (let p = 1; p < pulled.length; p++) {
    const b = pulled[p] as { x: number; y: number };
    let e = k + 1;
    while (e < points.length - 1 && points[e] !== b) e++;
    const a = points[k] as { x: number; y: number };
    if (e > k + 1 && worstOn(cost, a, b, cell / 4) > Math.max(1, worstAlong(cost, points, k, e, cell / 4))) out.push(...points.slice(k + 1, e + 1));
    else out.push(b);
    k = e;
  }
  return pathOf(out);
}

/**
 * A polyline pulled straight: from each point on, the next ones are left out as long as the straight
 * line past them crosses open land only (its two ends aside). Points in costly ground stay as found.
 */
export function pull(cost: Cost, points: readonly { x: number; y: number }[], step: number): { x: number; y: number }[] {
  if (points.length <= 2) return [...points];
  const out = [points[0] as { x: number; y: number }];
  let i = 0;
  while (i < points.length - 1) {
    const a = points[i] as { x: number; y: number };
    let j = i + 1;
    while (j < points.length - 1 && openBetween(cost, a, points[j + 1] as { x: number; y: number }, step)) j++;
    out.push(points[j] as { x: number; y: number });
    i = j;
  }
  return out;
}

/** Whether the line between two points is open land, its two ends aside. */
function openBetween(cost: Cost, a: { x: number; y: number }, b: { x: number; y: number }, step: number): boolean {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
  for (let k = 1; k < n; k++) if (cost(a.x + ((b.x - a.x) * k) / n, a.y + ((b.y - a.y) * k) / n) > 1) return false;
  return true;
}

/** The worst cost on the straight line between two points. */
function worstOn(cost: Cost, a: { x: number; y: number }, b: { x: number; y: number }, step: number): number {
  const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / step));
  let worst = 0;
  for (let k = 0; k <= n; k++) worst = Math.max(worst, cost(a.x + ((b.x - a.x) * k) / n, a.y + ((b.y - a.y) * k) / n));
  return worst;
}

/** The worst cost along a polyline from point `i` to point `j`. */
function worstAlong(cost: Cost, points: readonly { x: number; y: number }[], i: number, j: number, step: number): number {
  let worst = 0;
  for (let k = i; k < j; k++) worst = Math.max(worst, worstOn(cost, points[k] as { x: number; y: number }, points[k + 1] as { x: number; y: number }, step));
  return worst;
}
