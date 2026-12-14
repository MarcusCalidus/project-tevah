/**
 * Paints the art's flat pictures into canvases without blocking the page: the work is cut into
 * strips and run in slices of a few milliseconds, the most urgent job first, so the map stays
 * responsive while the sharp ground is painted in behind a coarse first picture.
 */

import { paintGroundColour, paintPlanning, paintRoughness } from '../art/painter.ts';
import type { PaintRequest } from '../art/painter.ts';
import type { Ctx } from '../art/pen.ts';

export type Painter = (ctx: Ctx, req: PaintRequest) => void;
export const PAINTERS = { colour: paintGroundColour, roughness: paintRoughness, planning: paintPlanning } as const;

/** A canvas for painting (the 2D context's alpha is kept for overlays). */
export function makeCanvas(width: number, height: number): HTMLCanvasElement {
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(width));
  c.height = Math.max(1, Math.round(height));
  return c;
}

export function context2d(canvas: HTMLCanvasElement): CanvasRenderingContext2D {
  const ctx = canvas.getContext('2d', { willReadFrequently: false });
  if (!ctx) throw new Error('render: no 2D canvas');
  return ctx;
}

/** Pixels painted per strip: a strip takes a few milliseconds on a slow machine. */
const STRIP_PIXELS = 24000;

export interface PaintJob {
  /** Lower runs first; read again before each strip, so a job can become more urgent as the view moves. */
  priority(): number;
  /** Paints the next strip; returns true when the job is complete. */
  step(): boolean;
}

/**
 * A job that paints `req` (a rectangle of map pixels) into `target` at (dx, dy), strip by strip, and
 * calls `done` at the end.
 */
export function stripJob(painter: Painter, base: Omit<PaintRequest, 'x' | 'y' | 'width' | 'height'>, rect: { x: number; y: number; width: number; height: number }, target: CanvasRenderingContext2D, dx: number, dy: number, priority: () => number, done: () => void): PaintJob {
  const rows = Math.max(1, Math.floor(STRIP_PIXELS / Math.max(1, rect.width)));
  let y = 0;
  let strip: HTMLCanvasElement | null = null;
  return {
    priority,
    step() {
      if (y >= rect.height) return true;
      const h = Math.min(rows, rect.height - y);
      if (!strip || strip.height !== h || strip.width !== rect.width) strip = makeCanvas(rect.width, h);
      const ctx = context2d(strip);
      painter(ctx, { ...base, x: rect.x, y: rect.y + y, width: rect.width, height: h });
      // Replaced, not laid over: the planning picture keeps the river's mark in its alpha (art/ground.ts planningColourOf).
      target.clearRect(dx, dy + y, rect.width, h);
      target.drawImage(strip, dx, dy + y);
      y += h;
      if (y >= rect.height) {
        done();
        return true;
      }
      return false;
    },
  };
}

/** Runs paint jobs in slices of `budget` milliseconds between frames. */
/** What asked for a picture to be painted (PaintQueue.counts): a tile's sharp picture, the close picture round the camera, a hex painted again, the planning view. */
export type PaintTag = 'tile' | 'detail' | 'hex' | 'planning';

export class PaintQueue {
  private readonly jobs: (PaintJob & { tag?: PaintTag })[] = [];
  /** Jobs queued and milliseconds spent painting, by what asked (for the measurements of step 25b). */
  readonly counts: Record<PaintTag, { jobs: number; ms: number }> = { tile: { jobs: 0, ms: 0 }, detail: { jobs: 0, ms: 0 }, hex: { jobs: 0, ms: 0 }, planning: { jobs: 0, ms: 0 } };
  private timer = 0;
  private stopped = false;
  private readonly budget: number;
  private readonly idle: () => void;

  constructor(budget: number, idle: () => void) {
    this.budget = budget;
    this.idle = idle;
  }

  get busy(): boolean {
    return this.jobs.length > 0;
  }

  add(job: PaintJob, tag: PaintTag = 'tile'): void {
    this.counts[tag].jobs++;
    this.jobs.push(tag === 'tile' ? job : { priority: () => job.priority(), step: () => job.step(), tag });
    this.schedule();
  }

  /** Runs every job to the end now (for still pictures and tests). */
  flush(): void {
    while (this.jobs.length > 0) this.runOne();
    this.idle();
  }

  private schedule(): void {
    if (this.timer || this.stopped) return;
    this.timer = window.setTimeout(() => this.slice(), 0);
  }

  private runOne(): void {
    let best = 0;
    let bestP = Infinity;
    this.jobs.forEach((j, i) => {
      const p = j.priority();
      if (p < bestP) {
        bestP = p;
        best = i;
      }
    });
    const job = this.jobs[best];
    if (!job) return;
    const t0 = performance.now();
    const done = job.step();
    this.counts[job.tag ?? 'tile'].ms += performance.now() - t0;
    if (done) this.jobs.splice(this.jobs.indexOf(job), 1);
  }

  private slice(): void {
    this.timer = 0;
    if (this.stopped) return;
    const start = performance.now();
    while (this.jobs.length > 0 && performance.now() - start < this.budget) this.runOne();
    if (this.jobs.length > 0) this.schedule();
    else this.idle();
  }

  stop(): void {
    this.stopped = true;
    if (this.timer) window.clearTimeout(this.timer);
    this.jobs.length = 0;
  }
}
