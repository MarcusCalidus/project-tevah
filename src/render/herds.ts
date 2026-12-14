/**
 * The herds on the map (decision 102; CONTRIBUTING section 4, "The map is alive"): the animated
 * animals of the settlements' pens. Where each stands and what it does when comes from art/herds.ts
 * (the map's hashes and each animal's own time, never the clock's start); this layer loads the files,
 * plays their clips and moves them.
 *
 * - What each animal does when is art/herds.ts `herdPose`: horned ones drift one way and never turn
 *   round; sheep go to and fro, turning in place with steps. Walks and turns last whole walk cycles
 *   at about the animal's pace (`extras.walkSpeed` of herd_moves.glb); every clip's time is set from
 *   the timetable, so a walk begins and ends on its planted pose and the two bodies stay in step.
 * - Frames only while an animal in view moves (index.ts asks, as for the figures); none at all for a
 *   still picture, reduced motion, a hidden page, the planning view or a software renderer: then
 *   every animal holds its calm pose at its first spot.
 * - At most `quality.herdAnimate` animals move at once, the nearest to the view's middle in view; the
 *   others hold still, each only once it is at rest (one in a step or a turn finishes it first). Near the view the full files, beyond (and everywhere at the low
 *   level) the `_lod1` files; far ones cast no shadow of their own.
 * - Every animal stands on a soft contact shadow (contact.ts) that follows it.
 * - Nothing on a hex that is not shown, nor in the mist's spill (explored.ts).
 */

import type { GroundView } from '../art/ground-view.ts';
import { AnimationMixer, Frustum, Group, Matrix4, Mesh, SkinnedMesh, Sphere, Vector3 } from 'three';
import type { AnimationAction, AnimationClip, Camera, Material, MeshStandardMaterial, Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { allHerdsOf } from '../art/cattle.ts';
import { ANIMAL_BODY, herdPose } from '../art/herds.ts';
import type { HerdAnimal, HerdAnimalPlace, HerdClip, HerdPose } from '../art/herds.ts';
import type { GameMap } from '../sim/index.ts';
import type { Catalog } from './catalog.ts';
import { ContactShadows } from './contact.ts';
import type { ContactSpot } from './contact.ts';
import { shownAt, shownHex } from './explored.ts';
import type { HeightGrid } from './heights.ts';
import { HERD_MOVES_FILE } from './models.ts';
import type { Quality } from './quality.ts';
import { patchObject } from './shaders.ts';

/** Metres to world units: a hex is 20 m across. */
const M = 1 / 20;
/** Where in its rest clip an animal holds its calm pose (a share of the clip's length). */
const CALM_AT = 0.3;

/** The herds shown for a view: on shown hexes, every spot clear of the mist's spill. */
export function shownHerds(map: GameMap, view: GroundView): HerdAnimalPlace[] {
  return allHerdsOf(map).filter((a) => shownHex(map, view, a.hex) && a.spots.every((p) => shownAt(map, view, p.x, p.y)));
}

/**
 * Which animals move this frame: those in view, nearest the view's middle first, at most `cap`.
 * (Pure, for tests: `inView` says which are in view, `distance` how far each is.)
 */
export function movingHerd(keys: readonly string[], inView: (key: string) => boolean, distance: (key: string) => number, cap: number): Set<string> {
  return new Set(
    keys
      .filter(inView)
      .sort((a, b) => distance(a) - distance(b) || (a < b ? -1 : 1))
      .slice(0, Math.max(0, cap)),
  );
}

/**
 * Which animals advance this frame: those `movingHerd` picks, and every other that is not at rest
 * (walking or turning with steps), so that an animal only ever stops at rest, never in the middle of a
 * step or a turn. (Pure, for tests.)
 */
export function advancingHerd(keys: readonly string[], inView: (key: string) => boolean, distance: (key: string) => number, cap: number, atRest: (key: string) => boolean): Set<string> {
  const out = movingHerd(keys, inView, distance, cap);
  for (const k of keys) if (!atRest(k)) out.add(k);
  return out;
}

interface Body {
  readonly root: Object3D;
  readonly mixer: AnimationMixer;
  readonly actions: Map<HerdClip, AnimationAction>;
  playing: HerdClip | null;
}

interface Beast {
  readonly place: HerdAnimalPlace;
  readonly group: Group;
  readonly near: Body;
  readonly far: Body | null;
  showing: 'near' | 'far';
  /** This animal's own animation time, seconds: it runs only while the animal moves. */
  clock: number;
  pose: HerdPose;
}

interface Loaded {
  readonly animals: Map<HerdAnimal, { near: Object3D; far: Object3D | null }>;
  readonly clips: Map<string, AnimationClip>;
  readonly walkSpeed: Readonly<Record<string, number>>;
  readonly materials: Material[];
}

export class Herds {
  readonly group = new Group();
  private readonly map: GameMap;
  private readonly heights: HeightGrid;
  private quality: Quality;
  private loaded: Loaded | null = null;
  private readonly beasts = new Map<string, Beast>();
  private view: GroundView | null = null;
  private still = false;
  private nearAt: { x: number; z: number; r: number } = { x: 0, z: 0, r: -1 };
  private readonly frustum = new Frustum();
  private readonly m = new Matrix4();
  private readonly v = new Vector3();
  private readonly contacts: ContactShadows;
  private readonly contactIndex = new Map<string, number>();
  /** The animals that moved in the last frame (for tests and the numbers). */
  private lastMoving = 0;

  constructor(map: GameMap, heights: HeightGrid, quality: Quality) {
    this.map = map;
    this.heights = heights;
    this.quality = quality;
    this.group.name = 'herds';
    this.contacts = new ContactShadows(heights, 32);
    this.group.add(this.contacts.mesh);
  }

  /** How many animals stand on the map now, and how many moved in the last frame. */
  get count(): number {
    return this.beasts.size;
  }

  get moving(): number {
    return this.lastMoving;
  }

  /** Loads the animals and their clips; without them the map shows no herds. */
  async load(catalog: Catalog): Promise<void> {
    const url = (name: string): string | undefined => catalog.models.get(name);
    const movesUrl = url(HERD_MOVES_FILE);
    if (!movesUrl) return;
    const loader = new GLTFLoader();
    const moves = await loader.loadAsync(movesUrl);
    const clips = new Map<string, AnimationClip>();
    for (const a of moves.animations) clips.set(a.name, a);
    type Extras = { walkSpeed?: Record<string, number> };
    const extras: Extras = (moves.parser.json as { extras?: Extras }).extras ?? {};
    const materials = new Map<string, Material>();
    const prepare = (root: Object3D, animal: HerdAnimal): void => {
      root.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        const list = Array.isArray(o.material) ? (o.material as Material[]) : [o.material as Material];
        const shared = list.map((mat) => {
          const key = mat.name || mat.uuid;
          let s = materials.get(key);
          if (!s) {
            s = mat;
            // The pack's flat facets; the colours are in the vertices.
            (s as MeshStandardMaterial).flatShading = true;
            (s as MeshStandardMaterial).vertexColors = true;
            patchObject(s, 'herd');
            s.needsUpdate = true;
            materials.set(key, s);
          } else if (s !== mat) mat.dispose();
          return s;
        });
        o.material = Array.isArray(o.material) ? shared : (shared[0] as Material);
        o.receiveShadow = true;
        // A skinned animal is culled by a sphere that holds it in every clip (metres, its own frame).
        if (o instanceof SkinnedMesh) {
          const b = ANIMAL_BODY[animal];
          o.boundingSphere = new Sphere(new Vector3((b.front - b.back) / 2, (b.front + b.back) / 4, 0), (b.front + b.back) * 0.75);
        }
      });
    };
    const animals = new Map<HerdAnimal, { near: Object3D; far: Object3D | null }>();
    await Promise.all(
      (Object.keys(ANIMAL_BODY) as HerdAnimal[]).map(async (animal) => {
        const u = url(`herd_${animal}`);
        if (!u) return;
        try {
          const near = (await loader.loadAsync(u)).scene;
          prepare(near, animal);
          let far: Object3D | null = null;
          const lu = url(`herd_${animal}_lod1`);
          if (lu) {
            try {
              far = (await loader.loadAsync(lu)).scene;
              prepare(far, animal);
            } catch {
              far = null;
            }
          }
          animals.set(animal, { near, far });
        } catch {
          // That animal is not shown.
        }
      }),
    );
    this.loaded = { animals, clips, walkSpeed: extras.walkSpeed ?? {}, materials: [...materials.values()] };
    if (this.view) this.update(this.view);
  }

  /** No movement at all (still pictures, reduced motion, a software renderer): every animal at rest at its first spot. */
  setStill(still: boolean): void {
    if (still === this.still) return;
    this.still = still;
    for (const b of this.beasts.values()) this.apply(b, herdPose(b.place, this.speed(b), still ? null : b.clock));
  }

  /** Brings the herds in line with a view (only what is explored and clear of the mist). */
  update(view: GroundView): void {
    this.view = view;
    const loaded = this.loaded;
    if (!loaded) return;
    const seen = new Set<string>();
    for (const place of shownHerds(this.map, view)) {
      const parts = loaded.animals.get(place.animal);
      if (!parts) continue;
      seen.add(place.key);
      if (this.beasts.has(place.key)) continue;
      const b = this.make(place, parts.near, parts.far);
      this.beasts.set(place.key, b);
      this.group.add(b.group);
    }
    for (const [key, b] of this.beasts) {
      if (seen.has(key)) continue;
      this.group.remove(b.group);
      b.near.mixer.stopAllAction();
      b.far?.mixer.stopAllAction();
      this.beasts.delete(key);
    }
    this.syncContacts();
  }

  private speed(b: Beast): number {
    return (this.loaded?.walkSpeed[b.place.animal] ?? 0.5) as number;
  }

  private body(source: Object3D): Body {
    const root = cloneSkinned(source);
    const mixer = new AnimationMixer(root);
    const actions = new Map<HerdClip, AnimationAction>();
    for (const clip of ['idle', 'idle_headlow', 'eating', 'walk'] as const) {
      const c = this.loaded?.clips.get(clip);
      if (c) actions.set(clip, mixer.clipAction(c));
    }
    return { root, mixer, actions, playing: null };
  }

  private make(place: HerdAnimalPlace, near: Object3D, far: Object3D | null): Beast {
    const group = new Group();
    group.name = `herd-${place.key}`;
    group.scale.setScalar(M);
    const b: Beast = { place, group, near: this.body(near), far: far ? this.body(far) : null, showing: 'near', clock: 0, pose: herdPose(place, 0.5, null) };
    group.add(b.near.root);
    if (b.far) group.add(b.far.root);
    this.choose(b, true);
    this.apply(b, herdPose(place, this.speed(b), this.still ? null : b.clock));
    return b;
  }

  /**
   * Plays a pose on the body that shows: its clip at the pose's own time (and, while one rest clip
   * hands over to the next, the earlier one with its share), and the animal on the land at its place
   * and facing. The clips' times come from the timetable, never from a running mixer, so the full and
   * the low-detail body show the same step whenever they are swapped, and a walk begins and ends on
   * its planted pose (art/herds.ts: whole walk cycles).
   */
  private apply(b: Beast, pose: HerdPose): void {
    b.pose = pose;
    this.playOn(b.showing === 'near' ? b.near : (b.far ?? b.near), pose);
    // The file's origin lies between the hind legs, the body's middle forward of it along its facing.
    const body = ANIMAL_BODY[b.place.animal];
    const back = ((body.front - body.back) / 2) * M;
    const fx = Math.sin(pose.rotation);
    const fy = Math.cos(pose.rotation);
    const x = pose.x - fx * back;
    const y = pose.y - fy * back;
    b.group.position.set(x, this.heights.at(pose.x, pose.y), y);
    // The files face +X; placement's 0 faces south (+z).
    b.group.rotation.set(0, pose.rotation - Math.PI / 2, 0);
    const i = this.contactIndex.get(b.place.key);
    if (i !== undefined) this.contacts.move('herds', i, pose.x, pose.y, pose.rotation - Math.PI / 2);
  }

  private playOn(body: Body, pose: HerdPose): void {
    const main = body.actions.get(pose.clip) ?? body.actions.get('idle');
    if (!main) return;
    const other = pose.blend ? body.actions.get(pose.blend.clip) : undefined;
    for (const a of body.actions.values()) if (a !== main && a !== other) a.stop();
    const at = (a: AnimationAction, time: number, weight: number): void => {
      if (!a.isRunning()) a.play();
      a.enabled = true;
      a.setEffectiveTimeScale(0);
      a.setEffectiveWeight(weight);
      const d = a.getClip().duration;
      a.time = this.still ? CALM_AT * d : ((time % d) + d) % d;
    };
    const share = pose.blend && other ? pose.blend.weight : 0;
    at(main, pose.clipTime, 1 - share);
    if (pose.blend && other) at(other, pose.blend.clipTime, share);
    body.playing = pose.clip;
    body.mixer.update(0);
  }

  /** One soft patch under each animal, as long and as wide as its body. */
  private syncContacts(): void {
    const spots: ContactSpot[] = [];
    this.contactIndex.clear();
    for (const [key, b] of this.beasts) {
      const body = ANIMAL_BODY[b.place.animal];
      this.contactIndex.set(key, spots.length);
      spots.push({ x: b.pose.x, z: b.pose.y, rx: ((body.front + body.back) / 2) * 0.8 * M, rz: body.half * 1.6 * M, yaw: b.pose.rotation - Math.PI / 2 });
    }
    this.contacts.set('herds', spots);
  }

  /** Close animals in full detail, far ones (and all at the low level) in low detail. */
  setNear(x: number, z: number, radius: number): void {
    this.nearAt = { x, z, r: radius };
    for (const b of this.beasts.values()) this.choose(b, false);
  }

  private choose(b: Beast, force: boolean): void {
    const n = this.nearAt;
    const near = !b.far || (this.quality.treeDetail !== 'coarse' && n.r > 0 && Math.hypot(b.pose.x - n.x, b.pose.y - n.z) < n.r);
    if (!force && near === (b.showing === 'near')) return;
    b.showing = near ? 'near' : 'far';
    b.near.root.visible = near;
    if (b.far) b.far.root.visible = !near;
    // The body now shown takes the same step as the one it replaces.
    if (b.pose) this.playOn(near ? b.near : (b.far ?? b.near), b.pose);
    const cast = this.quality.shadowMap > 0;
    b.near.root.traverse((o) => {
      if (o instanceof Mesh) o.castShadow = cast && near;
    });
    b.far?.root.traverse((o) => {
      if (o instanceof Mesh) o.castShadow = false;
    });
  }

  setQuality(q: Quality): void {
    this.quality = q;
    for (const b of this.beasts.values()) this.choose(b, true);
  }

  /**
   * Moves the animals in view on by `dt` seconds when `animate` is true (at most the level's cap, the
   * nearest first). Returns whether one moved (then the map needs another frame).
   */
  tick(dt: number, camera: Camera, animate: boolean): boolean {
    this.lastMoving = 0;
    if (!animate || this.still || this.beasts.size === 0 || !this.group.visible) return false;
    this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.m);
    const centre = this.nearAt;
    const inView = (key: string): boolean => {
      const b = this.beasts.get(key) as Beast;
      this.v.set(b.pose.x, this.heights.at(b.pose.x, b.pose.y), b.pose.y);
      return this.frustum.containsPoint(this.v);
    };
    const moving = advancingHerd(
      [...this.beasts.keys()],
      inView,
      (key) => {
        const b = this.beasts.get(key) as Beast;
        return Math.hypot(b.pose.x - centre.x, b.pose.y - centre.z);
      },
      this.quality.herdAnimate,
      (key) => !(this.beasts.get(key) as Beast).pose.moving,
    );
    let seen = 0;
    for (const key of moving) {
      const b = this.beasts.get(key) as Beast;
      b.clock += dt;
      this.apply(b, herdPose(b.place, this.speed(b), b.clock));
      if (b.pose.walking) this.choose(b, false);
      if (inView(key)) seen++;
    }
    this.lastMoving = seen;
    return seen > 0;
  }

  dispose(): void {
    for (const b of this.beasts.values()) {
      b.near.mixer.stopAllAction();
      b.far?.mixer.stopAllAction();
    }
    this.beasts.clear();
    this.contacts.dispose();
    this.contactIndex.clear();
    if (this.loaded) {
      for (const m of this.loaded.materials) m.dispose();
      for (const { near, far } of this.loaded.animals.values()) {
        for (const root of [near, far]) root?.traverse((o) => (o as Mesh).geometry?.dispose());
      }
    }
    this.group.clear();
  }
}
