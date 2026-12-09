/**
 * What lies over the ground, now that no hex is shown (decision 156): the mist over unexplored land
 * and the washes of the regions under threat and unsafe, as one small picture of fields (fields.ts)
 * that every shader of the map reads (shaders.ts): the ground, the water, the things that stand,
 * and the planning view.
 *
 * A change eases in: the picture as it was and the picture as it is now are both on the graphics
 * chip, and the shaders mix them by `uFieldMix`, which runs from 0 to 1 over FIELD_EASE (eased, at
 * once for reduced motion and a still picture). So land that becomes explored comes out of the mist
 * over at least four tenths of a second, and a region's wash comes up and fades as slowly; nothing
 * flashes. During the ease every point is covered at least as much as in the less covered of the
 * two pictures (the mix lies between them), so nothing that both hide is shown.
 */

import { DataTexture, LinearFilter, NearestFilter, RGBAFormat, UnsignedByteType } from 'three';
import type { GameMap } from '../sim/index.ts';
import { fieldGrid, sampleField } from './fields.ts';
import type { GroundFields } from './fields.ts';
import type { Rect } from './coords.ts';
import { shared } from './shaders.ts';

/** How long a change of the fields takes to ease in, seconds (CONTRIBUTING section 4: at least 0.4). */
export const FIELD_EASE = 0.6;

/** The eased share of a change at time `t` seconds into it: 0 to 1, smooth at both ends. */
export function fieldEase(t: number): number {
  const k = Math.min(1, Math.max(0, t / FIELD_EASE));
  return k * k * (3 - 2 * k);
}

export class Overlay {
  readonly rect: Rect;
  private readonly from: DataTexture;
  private readonly to: DataTexture;
  /** Which hexes are hidden, as they were and as they are: one texel a hex, R 255 if hidden. */
  private readonly hiddenFrom: DataTexture;
  private readonly hiddenTo: DataTexture;
  private current: GroundFields | null = null;
  /** Seconds into the change under way; FIELD_EASE or more when none is. */
  private t = FIELD_EASE;
  private readonly changed: () => void;

  constructor(map: Pick<GameMap, 'cols' | 'rows'>, changed: () => void) {
    this.changed = changed;
    const g = fieldGrid(map);
    this.rect = g.rect;
    const make = (): DataTexture => {
      const t = new DataTexture(new Uint8Array(g.nx * g.nz * 4), g.nx, g.nz, RGBAFormat, UnsignedByteType);
      t.magFilter = LinearFilter;
      t.minFilter = LinearFilter;
      t.generateMipmaps = false;
      t.flipY = false;
      // Before any view: all zeros, everything under the mist (the frontier's lowest value), no wash, no tongue.
      t.needsUpdate = true;
      return t;
    };
    this.from = make();
    this.to = make();
    const hex = (): DataTexture => {
      // Before any view: every hex hidden.
      const t = new DataTexture(new Uint8Array(map.cols * map.rows * 4).fill(255), map.cols, map.rows, RGBAFormat, UnsignedByteType);
      t.magFilter = NearestFilter;
      t.minFilter = NearestFilter;
      t.generateMipmaps = false;
      t.flipY = false;
      t.needsUpdate = true;
      return t;
    };
    this.hiddenFrom = hex();
    this.hiddenTo = hex();
    shared.uFieldA.value = this.from;
    shared.uFieldB.value = this.to;
    shared.uHiddenA.value = this.hiddenFrom;
    shared.uHiddenB.value = this.hiddenTo;
    shared.uMapSize.value.set(map.cols, map.rows);
    shared.uFieldMix.value = 1;
    shared.uFieldRect.value.set(this.rect.x0, this.rect.z0, this.rect.x1 - this.rect.x0, this.rect.z1 - this.rect.z0);
  }

  /** The fields now shown (the end of the change under way). */
  get fields(): GroundFields | null {
    return this.current;
  }

  /**
   * New fields: eased in from what is on screen now, or at once (`instant`: reduced motion, a still
   * picture, the first view). Returns whether anything changed.
   */
  set(fields: GroundFields, instant: boolean): boolean {
    const old = this.current;
    if (old === fields || (old && sameData(old.data, fields.data) && sameData(old.hidden, fields.hidden))) return false;
    this.current = fields;
    const hidden = new Uint8Array(fields.hidden.length * 4);
    for (let h = 0; h < fields.hidden.length; h++) hidden[h * 4] = fields.hidden[h] as number;
    const pairs: [Uint8Array, Uint8Array, Uint8Array][] = [
      [this.from.image.data as Uint8Array, this.to.image.data as Uint8Array, fields.data],
      [this.hiddenFrom.image.data as Uint8Array, this.hiddenTo.image.data as Uint8Array, hidden],
    ];
    const k = fieldEase(this.t);
    for (const [a, b, next] of pairs) {
      if (instant || old === null) {
        a.set(next);
        b.set(next);
      } else {
        // What is on screen now becomes the start: the mix as far as it has come.
        if (k >= 1) a.set(b);
        else if (k > 0) for (let i = 0; i < a.length; i++) a[i] = Math.round((a[i] as number) + ((b[i] as number) - (a[i] as number)) * k);
        b.set(next);
      }
    }
    this.t = instant || old === null ? FIELD_EASE : 0;
    shared.uFieldMix.value = fieldEase(this.t);
    this.from.needsUpdate = true;
    this.to.needsUpdate = true;
    this.hiddenFrom.needsUpdate = true;
    this.hiddenTo.needsUpdate = true;
    this.changed();
    return true;
  }

  /** Moves a change on by `dt` seconds (at once for reduced motion); true while one is under way. */
  step(dt: number, reduced: boolean): boolean {
    if (this.t >= FIELD_EASE) return false;
    this.t = reduced ? FIELD_EASE : this.t + dt;
    shared.uFieldMix.value = fieldEase(this.t);
    return this.t < FIELD_EASE;
  }

  /** The fields' values at a ground point as they now stand (for tests): the mist's byte and the two washes, 0 to 1. */
  probe(x: number, z: number): { mist: number; threatened: number; unsafe: number } {
    const f = this.current;
    if (!f) return { mist: 0, threatened: 0, unsafe: 0 };
    return { mist: sampleField(f, 0, x, z) / 255, threatened: sampleField(f, 1, x, z) / 255, unsafe: sampleField(f, 2, x, z) / 255 };
  }

  get bytes(): number {
    return ((this.from.image.data as Uint8Array).length + (this.hiddenFrom.image.data as Uint8Array).length) * 2;
  }

  dispose(): void {
    this.from.dispose();
    this.to.dispose();
    this.hiddenFrom.dispose();
    this.hiddenTo.dispose();
  }
}

function sameData(a: Uint8Array, b: Uint8Array): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return false;
  return true;
}
