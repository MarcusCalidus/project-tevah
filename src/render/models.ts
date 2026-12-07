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
 *      stumpBlock      side 1, height 1: a stump's far stand-in (variant 0 a felled tree's, 1 an old broken one's)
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
  'stumpBlock',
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
  'cluster',
  'fence',
  'fieldBank',
  'hedge',
  'sheaves',
  'plankStack',
  'tarPot',
  'toolAxe',
  'toolAdze',
  'toolMallet',
  'stall',
  // The ground's dressing (tools/blender/models_plants.py).
  'grass',
  'scrub',
  'fern',
  'forestRock',
  'oldStump',
  'reeds',
  'pebbles',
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
  [/^settlement_cluster_[a-z]$/, 'cluster'],
  [/^fence_straight$/, 'fence'],
  [/^field_bank$/, 'fieldBank'],
  [/^field_hedge$/, 'hedge'],
  [/^field_sheaves$/, 'sheaves'],
  [/^plank_stack$/, 'plankStack'],
  [/^tar_pot_pit$/, 'tarPot'],
  [/^tool_axe$/, 'toolAxe'],
  [/^tool_adze$/, 'toolAdze'],
  [/^tool_mallet$/, 'toolMallet'],
  [/^market_stall_[a-z]$/, 'stall'],
  // The ground's dressing (tools/blender/models_plants.py).
  [/^grass_patch_[a-z]$/, 'grass'],
  [/^scrub_[a-z]$/, 'scrub'],
  [/^fern_[a-z]$/, 'fern'],
  [/^rock_forest_[a-z]$/, 'forestRock'],
  [/^stump_old_[a-z]$/, 'oldStump'],
  [/^reeds_[a-z]$/, 'reeds'],
  [/^pebbles_[a-z]$/, 'pebbles'],
];

/** The suffix of a model's low-detail version in the manifest: `conifer_pine_a_lod1` for `conifer_pine_a`. */
export const LOD_SUFFIX = '_lod1';

/** The model a low-detail file belongs to (`conifer_pine_a` for `conifer_pine_a_lod1`), or null. */
export function lodBaseOf(name: string): string | null {
  return name.endsWith(LOD_SUFFIX) ? name.slice(0, -LOD_SUFFIX.length) : null;
}

export function kindOfFile(name: string): ModelKind | null {
  // A low-detail version is the same kind as its model.
  const base = lodBaseOf(name) ?? name;
  for (const [re, kind] of FILE_KINDS) if (re.test(base)) return kind;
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
  /**
   * The low-detail version of a model from a file: `<name>_lod1` when the manifest lists it
   * (`fromFile` true); without one, for a model with foliage cards, the model without its cards (the
   * core mass and the trunk; `fromFile` false). Null if neither.
   */
  lod(model: Model): { model: Model; fromFile: boolean } | null;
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
  private readonly lods = new Map<string, Model>();
  private readonly owned = new Set<{ dispose(): void }>();

  variants(kind: ModelKind): number {
    return this.files.get(kind)?.length || STAND_IN_VARIANTS[kind] || 0;
  }

  fromFile(kind: ModelKind): boolean {
    return (this.files.get(kind)?.length ?? 0) > 0;
  }

  private readonly cores = new Map<string, Model | null>();

  lod(model: Model): { model: Model; fromFile: boolean } | null {
    if (!model.name) return null;
    const file = this.lods.get(model.name);
    if (file) return { model: file, fromFile: true };
    let core = this.cores.get(model.name);
    if (core === undefined) {
      // Foliage cards are the alpha-tested parts (assets.ts dressMaterial).
      const parts = model.parts.filter((p) => !((p.material as { alphaTest?: number }).alphaTest ?? 0));
      core = parts.length > 0 && parts.length < model.parts.length ? { ...model, parts, name: `${model.name}~core` } : null;
      this.cores.set(model.name, core);
    }
    return core ? { model: core, fromFile: false } : null;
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
      for (const p of l.model.parts) this.owned.add(p.geometry);
      // A low-detail version stands beside its model; it is never a variant of its own.
      const base = lodBaseOf(l.model.name ?? '');
      if (base) {
        this.lods.set(base, l.model);
        continue;
      }
      const list = this.files.get(l.kind) ?? [];
      list.push(l.model);
      this.files.set(l.kind, list);
    }
    for (const m of materials) this.owned.add(m);
  }

  dispose(): void {
    for (const o of this.owned) o.dispose();
    this.owned.clear();
    this.cache.clear();
    this.cores.clear();
    MATERIALS.dispose();
  }
}

/** The library with stand-ins only; `useFiles` adds the models from files. */
export function standInLibrary(): ModelLibrary & { useFiles(loaded: readonly { kind: ModelKind; model: Model }[], materials: readonly Material[]): void } {
  return new Library();
}

export type { MaterialName };

// ----- The herds (render/herds.ts) -----

/**
 * The animated herd files (decision 102): `herd_<animal>` and its `_lod1` (render/herds.ts loads them
 * by the animals' names, art/herds.ts `ANIMAL_BODY`), and `herd_moves` with the clips. They are no kind of the static library (`kindOfFile` leaves them alone): render/herds.ts
 * loads and plays them as figures.ts does the people. The still animals (`cattle_`, `sheep_`,
 * `goat_`, kind `animal`) are no longer drawn where the herds stand.
 */
export const HERD_MOVES_FILE = 'herd_moves';
