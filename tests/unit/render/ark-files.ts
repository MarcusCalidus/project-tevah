/**
 * For the ark's unit tests: the ark kit read from `assets/models` (no textures: the materials stay
 * as the files have them), a flat land, and the commanded design's view at any progress.
 *
 * src/render/ark.ts is type-checked with the DOM's types (tsconfig.app.json; it reaches the texture
 * loader in assets.ts); the unit tests' project has no DOM library, so the module is loaded from a
 * computed address and the part of it the tests use is typed here by hand (as input.test.ts does).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import type { BufferGeometry, Camera, Material, Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { HeightGrid } from '../../../src/render/heights.ts';
import { QUALITIES } from '../../../src/render/quality.ts';
import type { QualityName } from '../../../src/render/quality.ts';
import { getMap, playerView } from '../../../src/sim/index.ts';
import type { GameMap, PlayerView, StageInfo } from '../../../src/sim/index.ts';
import type { PlannedOrders } from '../../../src/art/family.ts';
import type { ArkView } from '../../../src/art/ark.ts';
import type { Quality } from '../../../src/render/quality.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';

/** One thing the ark draws (ArkLayer.drawn). */
export interface Drawn {
  readonly material: string;
  readonly geometry: string;
  readonly matrix: readonly number[];
  readonly visible: boolean;
  readonly alpha: number;
  readonly rank: number;
}

/** The part of src/render/ark.ts's ArkLayer the tests use. */
export interface ArkLayer {
  update(view: PlayerView, orders?: PlannedOrders | null): void;
  updateGear(view: PlayerView, orders?: PlannedOrders | null): void;
  standNext(): void;
  drawOrder(camera: Camera): string[][];
  readonly hashed: string[];
  trimShadows(): { alpha: number; depth: Material | undefined; fade: number | null }[];
  grow(input: ArkView): boolean;
  step(dt: number): boolean;
  setStill(still: boolean): void;
  setFocus(x: number, z: number, zoom: number, radius: number): void;
  readonly growing: boolean;
  readonly made: { batched: number; built: number; materials: number };
  drawn(): Drawn[];
  gearDrawn(): Omit<Drawn, 'alpha'>[];
  loadKit(file: (name: string) => Promise<Object3D | null>, dress: (material: unknown) => Promise<void>): Promise<void>;
  kitNode(file: string, node: string): { material: string; geometry: BufferGeometry; drawnWith: Material }[];
  load(catalog: unknown, store: unknown, prepare: (material: Material, mean: number | null) => void): Promise<void>;
}

interface ArkModule {
  ArkLayer: new (map: GameMap, heights: HeightGrid, quality: Quality) => ArkLayer;
  ARK_FADE_S: number;
  FADE_MOST: number;
  arkInputOf(view: Pick<PlayerView, 'design' | 'stages' | 'currentStage'>): ArkView;
  steppedBack(last: ArkView, next: ArkView): boolean;
  ARK_GLINT: number;
  ARK_SHINE: ReadonlySet<string>;
  shineArk(material: Material): void;
}

const ARK_MODULE = new URL('../../../src/render/ark.ts', import.meta.url).href;
/** src/render/ark.ts. */
export const ark = (await import(ARK_MODULE)) as ArkModule;

const scenes = new Map<string, ArrayBuffer | null>();

/** A kit file's scene, parsed afresh each time (the layer takes its nodes apart). */
export async function kitFile(name: string): Promise<Object3D | null> {
  let bytes = scenes.get(name);
  if (bytes === undefined) {
    try {
      const b = readFileSync(join('assets', 'models', `${name}.glb`));
      bytes = b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer;
    } catch {
      bytes = null;
    }
    scenes.set(name, bytes);
  }
  if (!bytes) return null;
  return (await new GLTFLoader().parseAsync(bytes.slice(0), '')).scene;
}

/** An ark layer with the kit not yet loaded, on flat land or on land of the given height. */
export function bareLayer(quality: QualityName = 'high', land?: (x: number, z: number) => number): ArkLayer {
  return new ark.ArkLayer(getMap(), new HeightGrid({ x0: -50, z0: -50, x1: 50, z1: 50 }, land ? 0.2 : 1, undefined, land), QUALITIES[quality]);
}

/** An ark layer on flat land (or on land of the given height) with the kit loaded. */
export async function arkLayer(quality: QualityName = 'high', land?: (x: number, z: number) => number): Promise<ArkLayer> {
  const layer = bareLayer(quality, land);
  await layer.loadKit(kitFile, async () => undefined);
  return layer;
}

/** The finished commanded ark's view (the `complete` fixture). */
export function finishedView(): PlayerView {
  return playerView(fixtureState('complete'));
}

/** Everything the design builds, in the stages' units (beams and pitch). */
export function totalWork(base: PlayerView): number {
  return base.stages.reduce((a, s) => a + (s.amount ?? 0), 0);
}

/**
 * The view with `work` units built, stage after stage in the stages' order (the order the household
 * builds them in): each stage full before the next begins, the first one not full the current one.
 */
export function viewAt(base: PlayerView, work: number): PlayerView {
  let left = Math.max(0, work);
  let current: StageInfo['stage'] | null = null;
  const stages = base.stages.map((s): StageInfo => {
    const amount = s.amount ?? 0;
    const built = Math.min(amount, left);
    left -= built;
    const finished = s.amount !== null && built >= amount - 1e-6;
    const isCurrent = !finished && current === null;
    if (isCurrent) current = s.stage;
    return { ...s, built, finished, current: isCurrent };
  });
  return { ...base, stages, currentStage: current };
}
