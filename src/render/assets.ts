/**
 * The files the game ships in `assets/` (models, textures, the sky), as `assets/manifest.json`
 * lists them. Vite serves `assets/` as the public folder, so a file `assets/models/x.glb` is loaded
 * from the relative address `./models/x.glb`: always from the game's own origin, never from another
 * server. Nothing here is a hard-coded list of files: what the manifest names is what exists.
 *
 * How the model set's colours work (tools/blender/README.md): each part's vertex colour is the
 * palette colour with ambient occlusion baked in; a material whose name has a texture set adds that
 * set's photo detail as luminance only (colour × texture ÷ the texture's mean luminance), so the
 * palette keeps the hue, plus its normal and roughness maps. UVs are in metres; a set tiles every
 * TILE_METRES. The foliage cards are grey detail with an alpha mask, drawn double-sided with an
 * alpha test.
 */

import { DataArrayTexture, EquirectangularReflectionMapping, FileLoader, FloatType, ImageLoader, LinearFilter, LinearMipmapLinearFilter, LinearSRGBColorSpace, PMREMGenerator, RepeatWrapping, RGBAFormat, SRGBColorSpace, TextureLoader } from 'three';
import { HDRLoader } from 'three/examples/jsm/loaders/HDRLoader.js';
import type { Material, MeshStandardMaterial, Texture, WebGLRenderer } from 'three';
import { tameCoals } from './coals.ts';
import { catalogFrom } from './catalog.ts';
import type { Catalog, TextureSet } from './catalog.ts';

/** Size of one texture tile in metres, per set (from tools/blender/preview.py). */
export const TILE_METRES: Readonly<Record<string, number>> = {
  bark_conifer: 1.2,
  wood_hewn: 0.8,
  wood_end: 0.5,
  mud_wall: 2.0,
  rock: 2.0,
  soil: 2.0,
  grass: 2.0,
  grass_dry: 2.0,
  earth_trodden: 2.0,
  sand_gravel: 2.0,
  thatch: 1.5,
  // The ark's timber (tools/blender/ark_textures.py): eleven tiles to a bay of 25 cubits, so that a plank
  // running over a bay border goes on without a jump in its grain.
  wood_adzed: (25 * 0.445) / 11,
};
/** A material that borrows another's texture set. */
const BORROW: Readonly<Record<string, string>> = { wood_end: 'wood_hewn' };
/**
 * Alpha test of a card material where it differs from 0.5: the grass tufts are a few pixels high
 * on screen, where the picture's small copies average their thin blades away; a lower threshold
 * keeps the blades' tips. The cypress's sprays likewise, so the column stays dense out to the
 * middle zooms and its dark core never shows through.
 */
const CARD_ALPHA_TEST: Readonly<Record<string, number>> = { grass_card: 0.3, reed_card: 0.35, cypress_card: 0.25 };
/** The foliage cards' pictures, by material name. */
const CARDS: Readonly<Record<string, string>> = {
  needle_card: 'needle_cards/needle_twig',
  cypress_card: 'needle_cards/cypress_sprig',
  grass_card: 'plant_cards/grass_tuft',
  scrub_card: 'plant_cards/scrub_sprig',
  fern_card: 'plant_cards/fern_frond',
  reed_card: 'plant_cards/reed_stems',
};

export type { Catalog, TextureSet } from './catalog.ts';

/** Loads the manifest from the game's own files; null if there is none. */
export async function loadCatalog(): Promise<Catalog | null> {
  try {
    const text = (await new FileLoader().loadAsync('./manifest.json')) as string;
    return catalogFrom(JSON.parse(text));
  } catch {
    return null;
  }
}

/** Mean linear luminance of a texture's picture (0–1), measured on a small copy. */
function meanLuminance(texture: Texture): number {
  const image = texture.image as CanvasImageSource & { width: number; height: number };
  if (!image || !image.width) return 0.5;
  const c = document.createElement('canvas');
  c.width = 16;
  c.height = 16;
  const ctx = c.getContext('2d');
  if (!ctx) return 0.5;
  ctx.drawImage(image, 0, 0, 16, 16);
  const d = ctx.getImageData(0, 0, 16, 16).data;
  const lin = (v: number): number => {
    const x = v / 255;
    return x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  };
  let sum = 0;
  let n = 0;
  for (let i = 0; i < d.length; i += 4) {
    if ((d[i + 3] as number) < 128) continue;
    sum += 0.2126 * lin(d[i] as number) + 0.7152 * lin(d[i + 1] as number) + 0.0722 * lin(d[i + 2] as number);
    n++;
  }
  return n > 0 ? Math.max(0.02, sum / n) : 0.5;
}

export interface LoadedSet {
  readonly colour: Texture | null;
  readonly normal: Texture | null;
  readonly rough: Texture | null;
  /** Mean linear luminance of the colour picture. */
  readonly mean: number;
  readonly tile: number;
  readonly bytes: number;
}

/** Loads texture sets and pictures once each. */
export class TextureStore {
  private readonly catalog: Catalog;
  private readonly loader = new TextureLoader();
  private readonly sets = new Map<string, Promise<LoadedSet>>();
  private readonly withNormals: boolean;
  private readonly anisotropy: number;
  readonly all: Texture[] = [];

  constructor(catalog: Catalog, withNormals: boolean, anisotropy: number) {
    this.catalog = catalog;
    this.withNormals = withNormals;
    this.anisotropy = anisotropy;
  }

  private async one(url: string | undefined, colour: boolean, repeat: number): Promise<Texture | null> {
    if (!url) return null;
    try {
      const t = await this.loader.loadAsync(url);
      t.colorSpace = colour ? SRGBColorSpace : LinearSRGBColorSpace;
      t.wrapS = RepeatWrapping;
      t.wrapT = RepeatWrapping;
      t.repeat.set(repeat, repeat);
      t.anisotropy = this.anisotropy;
      this.all.push(t);
      return t;
    } catch {
      return null;
    }
  }

  /** A texture set by name (its own or the one it borrows), or null if the manifest has none. */
  set(name: string): Promise<LoadedSet> | null {
    const setName = this.catalog.textures.has(name) ? name : BORROW[name];
    if (!setName || !this.catalog.textures.has(setName)) return null;
    let p = this.sets.get(name);
    if (!p) {
      const files = this.catalog.textures.get(setName) as TextureSet;
      const tile = TILE_METRES[name] ?? TILE_METRES[setName] ?? 1.5;
      p = (async () => {
        const [colour, normal, rough] = await Promise.all([this.one(files.colour, true, 1 / tile), this.withNormals ? this.one(files.normal, false, 1 / tile) : null, this.withNormals ? this.one(files.rough, false, 1 / tile) : null]);
        return { colour, normal, rough, mean: colour ? meanLuminance(colour) : 0.5, tile, bytes: 0 };
      })();
      this.sets.set(name, p);
    }
    return p;
  }

  /** A foliage card's picture, or null. */
  async card(materialName: string): Promise<LoadedSet | null> {
    const path = CARDS[materialName];
    const url = path ? this.catalog.pictures.get(path) : undefined;
    if (!url) return null;
    const t = await this.one(url, true, 1);
    return t ? { colour: t, normal: null, rough: null, mean: meanLuminance(t), tile: 1, bytes: 0 } : null;
  }

  dispose(): void {
    for (const t of this.all) t.dispose();
  }
}

/**
 * The ground's detail layers: plain grass, then the first weight picture's channels (R soil, G
 * trodden earth, B sand and gravel, A rock), then the second's (R dry grass).
 */
export const GROUND_LAYERS = ['grass', 'soil', 'earth_trodden', 'sand_gravel', 'rock', 'grass_dry'] as const;

/**
 * The ground's photo detail as two texture arrays, a layer per set (GROUND_LAYERS):
 *   colour   rgb the set's colour divided by its own mean, channel by channel, halved (so 0.5 is "as
 *            painted": the painted ground keeps its hue and the photo adds its blades, clods and grit
 *            with their own light and dark and their small shifts of colour); alpha unused;
 *   normal   rgb the set's normal map (OpenGL convention, flat where it has none), alpha its roughness.
 * One sampler each for all sets.
 */
export async function groundLayers(catalog: Catalog, size = 1024): Promise<{ colour: DataArrayTexture; normal: DataArrayTexture; bytes: number } | null> {
  const LAYER_SIZE = size;
  const loader = new ImageLoader();
  const canvas = document.createElement('canvas');
  canvas.width = LAYER_SIZE;
  canvas.height = LAYER_SIZE;
  const ctx = canvas.getContext('2d', { willReadFrequently: true });
  if (!ctx) return null;
  const n = GROUND_LAYERS.length;
  const px = LAYER_SIZE * LAYER_SIZE;
  const colour = new Uint8Array(px * 4 * n);
  const normal = new Uint8Array(px * 4 * n);
  const lin = new Float32Array(256);
  for (let i = 0; i < 256; i++) {
    const x = i / 255;
    lin[i] = x <= 0.04045 ? x / 12.92 : Math.pow((x + 0.055) / 1.055, 2.4);
  }
  const read = async (url: string): Promise<Uint8ClampedArray> => {
    const image = await loader.loadAsync(url);
    ctx.clearRect(0, 0, LAYER_SIZE, LAYER_SIZE);
    ctx.drawImage(image, 0, 0, LAYER_SIZE, LAYER_SIZE);
    return ctx.getImageData(0, 0, LAYER_SIZE, LAYER_SIZE).data;
  };
  let found = 0;
  for (let l = 0; l < n; l++) {
    const set = catalog.textures.get(GROUND_LAYERS[l] as string);
    const base = l * px * 4;
    // As painted, flat and matt, until a picture says otherwise.
    for (let i = 0; i < px; i++) {
      colour.set([128, 128, 128, 255], base + i * 4);
      normal.set([128, 128, 255, 240], base + i * 4);
    }
    if (!set?.colour) continue;
    try {
      const c = await read(set.colour);
      const mean = [0, 0, 0];
      for (let i = 0; i < px; i++) for (let ch = 0; ch < 3; ch++) (mean[ch] as number) += lin[c[i * 4 + ch] as number] as number;
      const m = mean.map((v) => Math.max(0.005, v / px));
      for (let i = 0; i < px; i++) {
        for (let ch = 0; ch < 3; ch++) colour[base + i * 4 + ch] = Math.min(255, Math.round(((lin[c[i * 4 + ch] as number] as number) / (m[ch] as number)) * 127.5));
      }
      if (set.normal) {
        const nd = await read(set.normal);
        for (let i = 0; i < px; i++) {
          normal[base + i * 4] = nd[i * 4] as number;
          normal[base + i * 4 + 1] = nd[i * 4 + 1] as number;
          normal[base + i * 4 + 2] = nd[i * 4 + 2] as number;
        }
      }
      if (set.rough) {
        const rd = await read(set.rough);
        for (let i = 0; i < px; i++) normal[base + i * 4 + 3] = rd[i * 4] as number;
      }
      found++;
    } catch {
      // This layer stays as painted.
    }
  }
  if (found === 0) return null;
  const make = (data: Uint8Array): DataArrayTexture => {
    const t = new DataArrayTexture(data, LAYER_SIZE, LAYER_SIZE, n);
    t.format = RGBAFormat;
    t.wrapS = RepeatWrapping;
    t.wrapT = RepeatWrapping;
    t.minFilter = LinearMipmapLinearFilter;
    t.magFilter = LinearFilter;
    t.generateMipmaps = true;
    t.anisotropy = 8;
    t.needsUpdate = true;
    return t;
  };
  return { colour: make(colour), normal: make(normal), bytes: (colour.byteLength + normal.byteLength) * 1.34 };
}

/**
 * Takes the sun out of the sky picture: every pixel brighter than a few times the sky's mean is
 * brought down to that. The sun of the scene is the one directional light that casts shadows; a sun
 * in the sky light as well would light every shadow from the same side and wash it out.
 */
export function tameSun(data: Float32Array, channels = 4, cap = 2.5): void {
  let sum = 0;
  let n = 0;
  for (let i = 0; i + 2 < data.length; i += channels) {
    sum += 0.2126 * (data[i] as number) + 0.7152 * (data[i + 1] as number) + 0.0722 * (data[i + 2] as number);
    n++;
  }
  const limit = (n > 0 ? sum / n : 1) * cap;
  for (let i = 0; i + 2 < data.length; i += channels) {
    const lum = 0.2126 * (data[i] as number) + 0.7152 * (data[i + 1] as number) + 0.0722 * (data[i + 2] as number);
    if (lum <= limit) continue;
    const k = limit / lum;
    data[i] = (data[i] as number) * k;
    data[i + 1] = (data[i + 1] as number) * k;
    data[i + 2] = (data[i + 2] as number) * k;
  }
}

/** The sky for image-based light (ambient and reflections), as an environment map. */
export async function loadSky(catalog: Catalog, renderer: WebGLRenderer): Promise<Texture | null> {
  if (!catalog.sky) return null;
  try {
    const hdr = await new HDRLoader().setDataType(FloatType).loadAsync(catalog.sky);
    hdr.mapping = EquirectangularReflectionMapping;
    tameSun(hdr.image.data as Float32Array);
    hdr.needsUpdate = true;
    const pmrem = new PMREMGenerator(renderer);
    const env = pmrem.fromEquirectangular(hdr).texture;
    pmrem.dispose();
    hdr.dispose();
    return env;
  } catch {
    return null;
  }
}

/**
 * Prepares a model material by the set's rule: the vertex colour is the hue, the texture adds
 * luminance detail, a normal map and a roughness map; foliage cards get their alpha test.
 */
export async function dressMaterial(material: Material, store: TextureStore): Promise<{ mean: number } | null> {
  const m = material as MeshStandardMaterial;
  if (!('roughness' in m)) return null;
  m.vertexColors = true;
  const card = await store.card(m.name);
  if (card?.colour) {
    m.map = card.colour;
    m.alphaTest = CARD_ALPHA_TEST[m.name] ?? 0.5;
    m.transparent = false;
    return { mean: card.mean };
  }
  if (m.name === 'coals') tameCoals(m);
  const set = await store.set(m.name);
  if (!set) return null;
  if (set.colour) m.map = set.colour;
  if (set.normal) m.normalMap = set.normal;
  if (set.rough) m.roughnessMap = set.rough;
  return { mean: set.mean };
}
