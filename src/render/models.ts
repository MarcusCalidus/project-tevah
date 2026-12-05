/**
 * The model library: every object on the map comes from here. A caller asks for a kind and a
 * variant and gets a model (one or more parts, each a geometry with a material) to place and
 * instance. Behind it are the Blender models that `assets/manifest.json` lists (tools/blender) and,
 * for a kind without a file, a code-built stand-in (standins.ts).
 *
 * Two kinds of model come back, and `model.metric` says which:
 *  - from a file (metric): real size in metres, y up, front +z, origin at ground level in the
 *    middle (trees: the foot of the trunk); the caller scales by 1/20 (a hex is 20 m across) and by
 *    what the art's layout asks for. `model.size` is its bounding box in metres.
 *  - a stand-in (not metric), in unit sizes:
 *      pine, cypress   a conifer of height 1 at the origin; crown reach 0.2
 *      stump           radius 1, height 1
 *      dwelling, store, house   a flat-roofed mud house, footprint 1 × 1, height 1, doorway on +z;
 *                      the variant chooses the doorway's place
 *      wall            a low earthen wall piece 1 long (x), 1 high, 1 thick
 *      logStack        logs with one end to the front (+z), variant = number of logs − 1
 *      choppingBlock, tarLump, stone   radius 1, height 1
 *      peg             a stake 1 high; line: a cord 1 long along x, 1 thick
 *      trestle, beam   1 long along x
 *
 * Which file is which kind follows the file names of the model set (FILE_KINDS); the variants of a
 * kind are its files in the manifest's order.
 */

import { Box3, Vector3 } from 'three';
import type { BufferGeometry, Material } from 'three';
import { buildStandIn, MATERIALS, STAND_IN_VARIANTS } from './standins.ts';
import type { MaterialName } from './standins.ts';

export const MODEL_KINDS = [
  'pine',
  'cypress',
  'pineYoung',
  'cypressYoung',
  'stump',
  'felled',
  'dwelling',
  'store',
  'house',
  'wall',
  'logStack',
  'choppingBlock',
  'peg',
  'line',
  'pegsLine',
  'trestle',
  'beam',
  'beamStack',
  'tarLump',
  'tarHeap',
  'tarSeep',
  'stone',
  'rock',
  'outcrop',
  'smithy',
  'wares',
  'tent',
  'pen',
  'animal',
] as const;
export type ModelKind = (typeof MODEL_KINDS)[number];

/** Which model files are which kind, by file name. */
export const FILE_KINDS: readonly (readonly [RegExp, ModelKind])[] = [
  [/^conifer_pine_young_[a-z]$/, 'pineYoung'],
  [/^conifer_cypress_young_[a-z]$/, 'cypressYoung'],
  [/^conifer_pine_[a-z]$/, 'pine'],
  [/^conifer_cypress_[a-z]$/, 'cypress'],
  [/^tree_stump$/, 'stump'],
  [/^tree_felled$/, 'felled'],
  [/^log_pile$/, 'logStack'],
  [/^home_courtyard$/, 'dwelling'],
  [/^store_home$/, 'store'],
  [/^dwelling_[a-z]$/, 'house'],
  [/^wall_straight$/, 'wall'],
  [/^pegs_line$/, 'pegsLine'],
  [/^trestle$/, 'trestle'],
  [/^beam_stack$/, 'beamStack'],
  [/^tar_heap$/, 'tarHeap'],
  [/^tar_seep$/, 'tarSeep'],
  [/^rock_(boulder_[a-z]|split|cluster)$/, 'rock'],
  [/^rock_outcrop$/, 'outcrop'],
  [/^smithy$/, 'smithy'],
  [/^smith_wares_weapons$/, 'wares'],
  [/^tent_[a-z]+$/, 'tent'],
  [/^pen_stone$/, 'pen'],
  [/^(sheep|goat|cattle)_[a-z]+$/, 'animal'],
];

export function kindOfFile(name: string): ModelKind | null {
  for (const [re, kind] of FILE_KINDS) if (re.test(name)) return kind;
  return null;
}

/** Close models may carry more detail than far ones; a kind without a far model uses the close one. */
export type Detail = 'near' | 'far';

export interface ModelPart {
  readonly geometry: BufferGeometry;
  readonly material: Material;
}

export interface Model {
  readonly parts: readonly ModelPart[];
  /** True for a model from a file: metres, real size. */
  readonly metric: boolean;
  /** Bounding box (in the model's own units). */
  readonly size: Vector3;
  readonly min: Vector3;
  /** The file's name, for a model from a file. */
  readonly name?: string;
}

export interface ModelLibrary {
  /** How many variants of a kind there are (0 if none at all). */
  variants(kind: ModelKind): number;
  /** One variant of a kind (wraps round), or null if the kind has neither a file nor a stand-in. */
  get(kind: ModelKind, variant: number, detail?: Detail): Model | null;
  /** Whether a kind comes from files. */
  fromFile(kind: ModelKind): boolean;
  dispose(): void;
}

export function boxOf(parts: readonly ModelPart[]): { size: Vector3; min: Vector3 } {
  const box = new Box3();
  for (const p of parts) {
    p.geometry.computeBoundingBox();
    if (p.geometry.boundingBox) box.union(p.geometry.boundingBox);
  }
  return { size: box.getSize(new Vector3()), min: box.min.clone() };
}

class Library implements ModelLibrary {
  private readonly cache = new Map<string, Model>();
  private readonly files = new Map<ModelKind, Model[]>();
  private readonly owned = new Set<{ dispose(): void }>();

  variants(kind: ModelKind): number {
    return this.files.get(kind)?.length || STAND_IN_VARIANTS[kind] || 0;
  }

  fromFile(kind: ModelKind): boolean {
    return (this.files.get(kind)?.length ?? 0) > 0;
  }

  get(kind: ModelKind, variant: number, detail: Detail = 'near'): Model | null {
    const fromFile = this.files.get(kind);
    if (fromFile && fromFile.length > 0) return fromFile[((variant % fromFile.length) + fromFile.length) % fromFile.length] as Model;
    const n = STAND_IN_VARIANTS[kind] ?? 0;
    if (n === 0) return null;
    const v = ((variant % n) + n) % n;
    const key = `${kind}:${v}:${detail}`;
    let model = this.cache.get(key);
    if (!model) {
      const built = buildStandIn(kind, v, detail);
      if (built.length === 0) return null;
      const parts = built.map((p) => ({ geometry: p.geometry, material: MATERIALS.get(p.material) }));
      model = { parts, metric: false, ...boxOf(parts) };
      for (const p of model.parts) this.owned.add(p.geometry);
      this.cache.set(key, model);
    }
    return model;
  }

  /** Puts the models of loaded files in place of the stand-ins of their kinds. */
  useFiles(loaded: readonly { kind: ModelKind; model: Model }[], materials: readonly Material[]): void {
    for (const l of loaded) {
      const list = this.files.get(l.kind) ?? [];
      list.push(l.model);
      this.files.set(l.kind, list);
      for (const p of l.model.parts) this.owned.add(p.geometry);
    }
    for (const m of materials) this.owned.add(m);
  }

  dispose(): void {
    for (const o of this.owned) o.dispose();
    this.owned.clear();
    this.cache.clear();
    MATERIALS.dispose();
  }
}

/** The library with stand-ins only; `useFiles` adds the models from files. */
export function standInLibrary(): ModelLibrary & { useFiles(loaded: readonly { kind: ModelKind; model: Model }[], materials: readonly Material[]): void } {
  return new Library();
}

export type { MaterialName };
