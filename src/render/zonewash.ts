/**
 * The faint wash of a work zone's area (decision 256, beside the outline of decision 176): while a
 * zone's outline is shown (groundmarks.ts `setZone`), the land inside the outline's curve is tinted
 * faintly in the outline's paper tone, so that the zone reads as an area even where most of its rim
 * falls on hidden land, on built ground or on a worn path, where the outline has its gaps.
 *
 * - **On shown land only**: nothing over land that is not shown (the mist), off the map or over the
 *   river's water (groundmarks.ts washGround); it may lie on built ground and on worn paths, since it
 *   is no line that could run across a wall or along a path. Its edge there is soft too: it keeps a
 *   cell of its picture (WASH_STEP) clear of what it may not lie on and comes in over WASH_SOFT_CELLS
 *   more, so its form tells nothing about hidden land beyond what the mist's edge already shows.
 * - **On the ground only**: drawn by the ground's own shader (shaders.ts patchGround: the ground's
 *   colour eased toward the paper tone before it is lit), so it is lit and shaded as the ground is,
 *   lies exactly on it at every zoom, and whatever stands (trees, houses, the hull, people, the plants
 *   of the ground's dressing) is drawn over it and never tinted. It has no seen-through form.
 * - **Faint and pale**: the outline's paper tone, at WASH_STRENGTH of the way from the ground's colour,
 *   even inside, so the ground's own colours (fields, paths, the building ground, the regions'
 *   washes) stay readable through it; fainter close up than far out (washStrength), where it covers
 *   the whole view and the ground's detail matters. It ends softly at the outline's curve (washRim:
 *   full to WASH_RIM.from of the curve's distance, then easing to nothing at the curve itself), with
 *   no hard edge and no ring; the curve wanders, so it is never a disc.
 * - **Different from the regions' washes** (art/washes.ts): the threatened wash is amber and mottled
 *   in patches, the unsafe wash dark and even; this one is pale, neutral, even, fainter than either and
 *   has the broken outline at its rim. Laid over them, it lightens their tint a little and keeps their
 *   pattern; over an unsafe region it is half as strong (shaders.ts ZONE_WASH_OVER_UNSAFE), so that the
 *   dark wash stays dark and the pale tint never reads as a haze over it. Neither hides the other.
 * - **Comes and goes over WASH_FADE** (the marks' FADE_TIME, never faster than 0.4 s; at once for
 *   reduced motion and a still map); nothing pulses. When the zone jumps to another place, the wash
 *   that was there fades out over WASH_FADE while the new one comes up over the same time; where the
 *   two overlap, their strengths add up to no more than one wash's.
 * - **In the planning view** the same picture is laid flat over the planning picture as a single
 *   quad in the paper tone, as the flat outline is, at WASH_STRENGTH.flat.
 *
 * Cost: on the land no draw call, no triangle and no pass of its own: two texture lookups in the
 * ground's shader, skipped by a uniform test when no zone is shown. In the planning view one quad (two
 * triangles). Per zone a picture of about 75 by 75 texels (22 kB), made once (the land is asked about
 * 5 500 points) and again only when the mist moves.
 */

import { BufferAttribute, BufferGeometry, DataTexture, LinearFilter, Mesh, MeshBasicMaterial, RGBAFormat, UnsignedByteType } from 'three';
import type { Color } from 'three';
import { shared } from './shaders.ts';

/** A point on the ground in scene units: x east, z south. */
export interface WashPoint {
  readonly x: number;
  readonly z: number;
}

/** How long the wash takes to come up or go, seconds: the marks' FADE_TIME (groundmarks.ts), at least 0.4. */
export const WASH_FADE = 0.45;

/**
 * How strongly the wash lays the paper tone on the ground inside: on the land far out (`far`) easing
 * to `close` between `fromPx` and `toPx` CSS pixels per world unit (as the outline's ZONE_DRAPED), and
 * in the planning view (`flat`).
 */
export const WASH_STRENGTH = { far: 0.24, close: 0.13, fromPx: 150, toPx: 650, flat: 0.3 } as const;

/**
 * How it ends at the outline's curve: full up to `from` of the curve's distance from the zone's point,
 * then easing smoothly to nothing at `to` (the curve itself). Never stronger towards its rim than
 * inside (no ring).
 */
export const WASH_RIM = { from: 0.78, to: 1 } as const;

/** Its picture's texels lie this far apart (world units: 2 m). */
export const WASH_STEP = 0.1;
/** Over how many of its texels the wash comes in from land it may not lie on (3: 6 m), after one texel kept clear. */
export const WASH_SOFT_CELLS = 3;

const TAU = Math.PI * 2;

const smoothstep = (e0: number, e1: number, x: number): number => {
  const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
  return t * t * (3 - 2 * t);
};

/** How strongly the wash is laid on the lit land at a scale (CSS pixels per world unit): fainter close up than far. */
export function washStrength(pxPerUnit: number): number {
  return WASH_STRENGTH.far - (WASH_STRENGTH.far - WASH_STRENGTH.close) * smoothstep(WASH_STRENGTH.fromPx, WASH_STRENGTH.toPx, pxPerUnit);
}

/**
 * The wash's share at a point whose distance from the zone's point is `rho` of the outline's distance
 * there: 1 inside, easing to 0 at the curve, 0 beyond it. Never rising outwards.
 */
export function washRim(rho: number): number {
  return 1 - smoothstep(WASH_RIM.from, WASH_RIM.to, rho);
}

/** A field of values on a lattice: `nx` by `nz` values (row by row), the first at (x0, z0), `step` apart. */
export interface WashField {
  readonly x0: number;
  readonly z0: number;
  readonly step: number;
  readonly nx: number;
  readonly nz: number;
  readonly data: Float32Array;
}

/**
 * The soft mask of where the wash may lie, over a rectangle: `may` asked at each point of a lattice
 * `step` apart, then each point's distance to the nearest point it may not lie on (a chamfer distance,
 * in cells), eased from 0 one cell out to 1 WASH_SOFT_CELLS further. So the wash keeps a cell clear of
 * what it may not lie on (water, hidden land, off the map) and comes in softly, and a strip it may not
 * lie on (the river) stays bare however narrow, as long as the lattice meets it.
 */
export function washMask(rect: { readonly x0: number; readonly z0: number; readonly x1: number; readonly z1: number }, may: (x: number, z: number) => boolean, step = WASH_STEP): WashField {
  const nx = Math.max(2, Math.ceil((rect.x1 - rect.x0) / step) + 1);
  const nz = Math.max(2, Math.ceil((rect.z1 - rect.z0) / step) + 1);
  const big = 1e6;
  const d = new Float32Array(nx * nz);
  for (let j = 0; j < nz; j++) for (let i = 0; i < nx; i++) d[j * nx + i] = may(rect.x0 + i * step, rect.z0 + j * step) ? big : 0;
  const diag = Math.SQRT2;
  const relax = (k: number, other: number, w: number): void => {
    const v = (d[other] as number) + w;
    if (v < (d[k] as number)) d[k] = v;
  };
  // Forward and back: each point takes the least of its neighbours' distances plus the step to them.
  for (let j = 0; j < nz; j++) {
    for (let i = 0; i < nx; i++) {
      const k = j * nx + i;
      if (i > 0) relax(k, k - 1, 1);
      if (j > 0) {
        relax(k, k - nx, 1);
        if (i > 0) relax(k, k - nx - 1, diag);
        if (i < nx - 1) relax(k, k - nx + 1, diag);
      }
    }
  }
  for (let j = nz - 1; j >= 0; j--) {
    for (let i = nx - 1; i >= 0; i--) {
      const k = j * nx + i;
      if (i < nx - 1) relax(k, k + 1, 1);
      if (j < nz - 1) {
        relax(k, k + nx, 1);
        if (i < nx - 1) relax(k, k + nx + 1, diag);
        if (i > 0) relax(k, k + nx - 1, diag);
      }
    }
  }
  const data = new Float32Array(nx * nz);
  for (let k = 0; k < data.length; k++) data[k] = smoothstep(1, 1 + WASH_SOFT_CELLS, d[k] as number);
  return { x0: rect.x0, z0: rect.z0, step, nx, nz, data };
}

/** A field's value at a point (bilinear between its points; 0 outside them). */
export function fieldAt(f: WashField, x: number, z: number): number {
  const fx = (x - f.x0) / f.step;
  const fz = (z - f.z0) / f.step;
  if (fx < 0 || fz < 0 || fx > f.nx - 1 || fz > f.nz - 1) return 0;
  const i = Math.min(f.nx - 2, Math.floor(fx));
  const j = Math.min(f.nz - 2, Math.floor(fz));
  const tx = fx - i;
  const tz = fz - j;
  const at = (a: number, b: number): number => f.data[b * f.nx + a] as number;
  return (at(i, j) * (1 - tx) + at(i + 1, j) * tx) * (1 - tz) + (at(i, j + 1) * (1 - tx) + at(i + 1, j + 1) * tx) * tz;
}

/** A zone for the wash: its point and the outline's distance from it at an angle (world units; the angle as atan2(z, x)). */
export interface WashZone {
  readonly centre: WashPoint;
  readonly rim: (angle: number) => number;
}

/** Over how much of a turn to either side the wash's rim is smoothed (smoothRim), degrees. */
export const RIM_SMOOTH_DEG = 20;

/**
 * The outline's distance from its point smoothed for the wash's rim: its mean over RIM_SMOOTH_DEG to
 * either side (sampled each degree). Where the outline is moved off a worn path (groundmarks.ts
 * zoneOffWays) its curve steps out or in by up to a sixth of a hex over a few metres and follows the
 * path; the wash's edge would follow the path's straight line there and read as bounded by it. The
 * mean keeps the outline's slow waves and the bulge of such a move, without its steep sides.
 */
export function smoothRim(rim: (angle: number) => number, halfDeg = RIM_SMOOTH_DEG): (angle: number) => number {
  const n = 360;
  const raw = new Float64Array(n);
  for (let i = 0; i < n; i++) raw[i] = rim((i / n) * TAU);
  const h = Math.max(0, Math.round(halfDeg));
  const table = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    let sum = 0;
    for (let k = -h; k <= h; k++) sum += raw[(((i + k) % n) + n) % n] as number;
    table[i] = sum / (2 * h + 1);
  }
  return (angle: number): number => {
    const f = ((((angle / TAU) % 1) + 1) % 1) * n;
    const i = Math.floor(f) % n;
    const t = f - Math.floor(f);
    return (table[i] as number) * (1 - t) + (table[(i + 1) % n] as number) * t;
  };
}

/** The farthest the outline lies from its point (sampled a whole turn round). */
export function rimReach(zone: WashZone): number {
  let r = 0;
  for (let i = 0; i < 360; i++) r = Math.max(r, zone.rim((i / 360) * TAU));
  return r;
}

/** The wash's share at a ground point before the mask: washRim of its distance against the outline's there. */
export function washShare(zone: WashZone, x: number, z: number): number {
  const dx = x - zone.centre.x;
  const dz = z - zone.centre.z;
  const r = Math.hypot(dx, dz);
  if (r < 1e-9) return 1;
  return washRim(r / Math.max(1e-9, zone.rim(Math.atan2(dz, dx))));
}

/**
 * The wash of a zone as a field over a square round its point, WASH_STEP apart: at each point its
 * share (washShare) times the mask of where it may lie (washMask). The square reaches past the
 * outline's farthest point by the mask's soft cells and one more, so its border is 0 all round.
 */
export function washField(zone: WashZone, may: (x: number, z: number) => boolean): WashField {
  const reach = rimReach(zone) + (WASH_SOFT_CELLS + 2) * WASH_STEP;
  const c = zone.centre;
  const mask = washMask({ x0: c.x - reach, z0: c.z - reach, x1: c.x + reach, z1: c.z + reach }, may);
  const data = new Float32Array(mask.data.length);
  for (let j = 0; j < mask.nz; j++) {
    for (let i = 0; i < mask.nx; i++) {
      const k = j * mask.nx + i;
      const m = mask.data[k] as number;
      data[k] = m > 0 ? m * washShare(zone, mask.x0 + i * mask.step, mask.z0 + j * mask.step) : 0;
    }
  }
  return { ...mask, data };
}

/** How many of a field's points carry any wash. */
export function washedPoints(f: WashField): number {
  let n = 0;
  for (const v of f.data) if (v > 0) n++;
  return n;
}

/** One wash as drawn: its picture, the rectangle it covers, its flat quad, and its fade. */
interface Slot {
  readonly flat: Mesh;
  texture: DataTexture | null;
  readonly rect: { x0: number; z0: number; w: number; h: number };
  zone: WashZone | null;
  points: number;
  level: number;
  on: boolean;
}

/** What a test reads of the wash: how far the present one has come up, and the points of the land washed now (0 when nothing is drawn). */
export interface WashReading {
  readonly level: number;
  readonly points: number;
}

/**
 * The wash of the zone shown, kept by groundmarks.ts: `set` with a zone (or null), `remask` when the
 * land it may lie on changes, `step` for the fades, `apply` with the planning view's share and the
 * scale. The land's wash is drawn by the ground's shader from the shared uniforms (shaders.ts
 * uZoneWash*), the flat one by a quad in `flats`.
 */
export class ZoneWash {
  /** The quads of the planning view (one a wash). */
  readonly flats: readonly Mesh[];
  private readonly flatY: number;
  /** The present wash and the one that fades out after a jump. */
  private current: Slot;
  private leaving: Slot;
  private may: (x: number, z: number) => boolean;
  private planning = 0;
  private ppu = 100;
  /** Pictures made (tests: the same zone again, a turn of the view or a zoom makes none). */
  built = 0;

  constructor(flatY: number, colour: Color, may: (x: number, z: number) => boolean) {
    this.flatY = flatY;
    this.may = may;
    // Its tone on the land, linear as the ground's colour is in its shader.
    shared.uZoneWashTone.value.copy(colour);
    const slot = (): Slot => {
      const geometry = new BufferGeometry();
      geometry.setAttribute('position', new BufferAttribute(new Float32Array(12), 3));
      geometry.setAttribute('uv', new BufferAttribute(new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), 2));
      geometry.setIndex([0, 2, 1, 1, 2, 3]);
      const flat = new Mesh(geometry, new MeshBasicMaterial({ color: colour, transparent: true, opacity: 0, depthTest: false, depthWrite: false, toneMapped: false, fog: false }));
      // Over the planning picture (15), under the flat outline (34).
      flat.renderOrder = 32;
      flat.frustumCulled = false;
      flat.visible = false;
      flat.name = 'zone-wash';
      return { flat, texture: null, rect: { x0: 0, z0: 0, w: 1, h: 1 }, zone: null, points: 0, level: 0, on: false };
    };
    this.current = slot();
    this.leaving = slot();
    this.flats = [this.current.flat, this.leaving.flat];
  }

  /**
   * The wash of a zone (or none). The same place again keeps its wash and its fade; another place
   * cross-fades: the wash that was shown fades out over WASH_FADE while the new one comes up.
   */
  set(zone: WashZone | null): void {
    const cur = this.current;
    if (!zone) {
      cur.on = false;
      this.apply(this.planning, this.ppu);
      return;
    }
    if (cur.zone && sameZone(cur.zone, zone)) {
      cur.on = true;
      this.apply(this.planning, this.ppu);
      return;
    }
    if (cur.level > 0) {
      // The shown one goes on fading out in the other slot; whatever faded there before is gone (it had all but gone).
      this.current = this.leaving;
      this.leaving = cur;
      cur.on = false;
    }
    const next = this.current;
    next.zone = zone;
    next.level = 0;
    next.on = true;
    this.build(next);
    this.apply(this.planning, this.ppu);
  }

  /** Where the wash may lie has changed (land explored, the mist moved): both washes are made again. */
  remask(may: (x: number, z: number) => boolean): void {
    this.may = may;
    for (const s of [this.current, this.leaving]) if (s.zone && (s.on || s.level > 0)) this.build(s);
    this.apply(this.planning, this.ppu);
  }

  /** Advances the fades; true while one still changes. */
  step(dt: number, instant: boolean): boolean {
    let changing = false;
    for (const s of [this.current, this.leaving]) {
      const target = s.on ? 1 : 0;
      if (s.level === target) continue;
      if (instant) s.level = target;
      else s.level = target > s.level ? Math.min(1, s.level + dt / WASH_FADE) : Math.max(0, s.level - dt / WASH_FADE);
      if (s.level !== target) changing = true;
    }
    this.apply(this.planning, this.ppu);
    return changing;
  }

  /** Shows each wash at its level: on the land by the ground's shader and flat by the planning view's share `p` (0 to 1), at a scale (CSS pixels per world unit). */
  apply(p: number, pxPerUnit: number): void {
    this.planning = p;
    this.ppu = pxPerUnit;
    const land = washStrength(pxPerUnit);
    const k = [0, 0];
    [this.current, this.leaving].forEach((s, i) => {
      const on = s.level > 0 && s.points > 0 && s.texture !== null;
      k[i] = on ? land * s.level * (1 - p) : 0;
      s.flat.visible = on && p > 0;
      (s.flat.material as MeshBasicMaterial).opacity = WASH_STRENGTH.flat * s.level * p;
    });
    // The present wash in the first of the shader's two, the leaving one in the second.
    shared.uZoneWashA.value = this.current.texture;
    shared.uZoneWashRectA.value.set(this.current.rect.x0, this.current.rect.z0, this.current.rect.w, this.current.rect.h);
    shared.uZoneWashB.value = this.leaving.texture;
    shared.uZoneWashRectB.value.set(this.leaving.rect.x0, this.leaving.rect.z0, this.leaving.rect.w, this.leaving.rect.h);
    shared.uZoneWashK.value.set(k[0] as number, k[1] as number);
  }

  /** How strongly each wash is laid on the land now (the present one, the leaving one): the shader's own numbers. */
  get onLand(): readonly [number, number] {
    return [shared.uZoneWashK.value.x, shared.uZoneWashK.value.y];
  }

  /** How far the present wash has come up, and the points of the land washed by the washes drawn now. */
  get reading(): WashReading {
    const k = this.onLand;
    let points = 0;
    [this.current, this.leaving].forEach((s, i) => {
      if ((k[i] as number) > 0 || s.flat.visible) points += s.points;
    });
    return { level: this.current.on ? this.current.level : 0, points };
  }

  /** The washes drawn now (on the land or flat): 0, 1, or 2 while one place gives way to another. */
  get drawn(): number {
    const k = this.onLand;
    let n = 0;
    [this.current, this.leaving].forEach((s, i) => {
      if ((k[i] as number) > 0 || s.flat.visible) n++;
    });
    return n;
  }

  /** The present wash's picture (null without one), for the tests. */
  get field(): DataTexture | null {
    return this.current.texture;
  }

  private build(s: Slot): void {
    const zone = s.zone;
    if (!zone) return;
    const f = washField(zone, this.may);
    // One texel a point: the texels' middles on the field's points.
    const bytes = new Uint8Array(f.nx * f.nz * 4);
    for (let k = 0; k < f.data.length; k++) {
      const v = Math.round(Math.min(1, Math.max(0, f.data[k] as number)) * 255);
      bytes[k * 4] = v;
      bytes[k * 4 + 1] = v;
      bytes[k * 4 + 2] = v;
      bytes[k * 4 + 3] = 255;
    }
    const texture = new DataTexture(bytes, f.nx, f.nz, RGBAFormat, UnsignedByteType);
    texture.magFilter = LinearFilter;
    texture.minFilter = LinearFilter;
    texture.generateMipmaps = false;
    texture.flipY = false;
    texture.needsUpdate = true;
    s.texture?.dispose();
    s.texture = texture;
    s.rect.x0 = f.x0 - f.step / 2;
    s.rect.z0 = f.z0 - f.step / 2;
    s.rect.w = f.nx * f.step;
    s.rect.h = f.nz * f.step;
    s.points = washedPoints(f);
    // The flat quad over the same rectangle, its picture as its alpha (alphaMap reads green).
    const pos = s.flat.geometry.getAttribute('position') as BufferAttribute;
    const y = this.flatY + 0.001;
    const { x0, z0, w, h } = s.rect;
    (pos.array as Float32Array).set([x0, y, z0, x0 + w, y, z0, x0, y, z0 + h, x0 + w, y, z0 + h]);
    pos.needsUpdate = true;
    const material = s.flat.material as MeshBasicMaterial;
    material.alphaMap = texture;
    material.needsUpdate = true;
    this.built++;
  }

  dispose(): void {
    for (const s of [this.current, this.leaving]) {
      s.texture?.dispose();
      s.flat.geometry.dispose();
      (s.flat.material as MeshBasicMaterial).dispose();
    }
    shared.uZoneWashA.value = null;
    shared.uZoneWashB.value = null;
    shared.uZoneWashK.value.set(0, 0);
  }
}

/** Whether two zones are the same: the same point and the same outline (sampled). */
function sameZone(a: WashZone, b: WashZone): boolean {
  if (a.centre.x !== b.centre.x || a.centre.z !== b.centre.z) return false;
  if (a.rim === b.rim) return true;
  for (let i = 0; i < 16; i++) {
    const ang = (i / 16) * TAU;
    if (Math.abs(a.rim(ang) - b.rim(ang)) > 1e-9) return false;
  }
  return true;
}
