/**
 * The family on the map: the eight figures of the model set (`figure_<member>.glb`, with
 * `figure_<member>_lod1.glb` for distance), each a skinned mesh on the shared skeleton, posed by the
 * movements of `figure_moves.glb` through one AnimationMixer per figure (the clips are shared by
 * all eight), with the props of `figure_props.glb` in the hand or on the shoulder where a movement
 * uses them. Where each one stands and what it does comes from the art (art/family.ts), from the
 * player's view and the season's plan (the player's own orders) only.
 *
 * Rules kept here:
 * - A figure is posed before it is ever drawn: it is added to the scene only after its movement has
 *   been applied once, so the rest pose never shows.
 * - Still pictures and reduced motion: every figure holds one calm frame of its movement
 *   (`CALM_AT`), chosen so that no tool is level or upright and no legs cross. Nothing moves.
 * - A prop is a child of the hand's or the shoulder's joint: a tool is only ever in a hand.
 * - Every figure is drawn at its own real size and with the same light: none larger or brighter.
 * - The low-detail figure is shown far out (the trees' distance) and at the low quality level.
 * - Everyone stands on a soft contact shadow (contact.ts) that follows them as they walk, so that
 *   nobody seems to hover, also at the low level where the sun casts no shadows.
 *
 * Animation is the one thing that needs frames: `tick` says whether a figure in view is moving, and
 * the map draws frames only then (index.ts), at a capped rate.
 */

import { AnimationClip, AnimationMixer, BufferAttribute, DoubleSide, Euler, Frustum, Group, MathUtils, Matrix4, Mesh, MeshStandardMaterial, Quaternion, QuaternionKeyframeTrack, SkinnedMesh, Sphere, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { AnimationAction, BufferGeometry, Camera, Material, Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { familyLayout, hexIndexAt, MOVES } from '../art/family.ts';
import type { FigurePlace, Move, Phase, PlannedOrders } from '../art/family.ts';
import { nephilimOf, villagersOf } from '../art/people.ts';
import type { PersonPlace } from '../art/people.ts';
import type { Point } from '../art/hex.ts';
import type { GameMap, PlayerView } from '../sim/index.ts';
import type { GroundView } from '../art/ground-view.ts';
import { DRAG_POSE } from '../art/rt-timber.ts';
import type { Catalog } from './catalog.ts';
import { BROAD_SPOT, ContactShadows, PERSON_SPOT } from './contact.ts';
import type { ContactSpot } from './contact.ts';
import { shownAt, shownAtFor, shownHex } from './explored.ts';
import type { HeightGrid } from './heights.ts';
import type { Quality } from './quality.ts';
import { patchObject } from './shaders.ts';

/** Metres to world units: a hex is 20 m across. */
const M = 1 / 20;
/** Movements whose round props are left out, and which props are round. */
export const EMPTY_HANDED: ReadonlySet<string> = new Set(['sell']);
export const ROUND_PROPS: ReadonlySet<string> = new Set(['prop_pot', 'prop_jar', 'prop_bowl']);

/**
 * The calm frame of each movement, as a share of its length: for a still picture and for reduced
 * motion. Chosen by looking at the movements: the axe and the adze at a slant between the strokes,
 * (the fellers and hewers stand side-on to the view), the walking legs apart and not crossed, the
 * seated figures at rest.
 */
export const CALM_AT: Readonly<Record<Move | VillageMove | 'drag', number>> = {
  stand: 0.25,
  walk: 0.25,
  carry: 0.25,
  // The pull keeps the walk's legs (`dragFromWalk`): the same calm frame.
  drag: 0.25,
  fell: 0,
  hew: 0.06,
  stoop: 0.3,
  sit_a: 0.2,
  sit_b: 0.2,
  smith: 0,
  talk_a: 0.3,
  talk_b: 0.6,
  eat: 0.3,
  sell: 0.25,
  browse: 0.25,
  carry_jar: 0.25,
  herd: 0,
  stand_heavy: 0.25,
  walk_heavy: 0.25,
};

/** The village people's and the Nephilim's movements (villager_moves.glb). */
type VillageMove = 'smith' | 'talk_a' | 'talk_b' | 'eat' | 'sell' | 'browse' | 'carry_jar' | 'herd' | 'stand_heavy' | 'walk_heavy';

/**
 * Everyone drawn for a view, family, village people and Nephilim alike: nobody on a hex that is not
 * explored, and nobody in the mist's soft edge beside a hidden hex (explored.ts `shownAt`), neither
 * where they stand nor anywhere along the way they walk. Whoever cannot stand clear of the mist is
 * not drawn; nobody is moved to another place for it.
 */
export function shownPeople(map: GameMap, view: PlayerView, phase: Phase = 'auto', plan: PlannedOrders | null = null): PersonPlace[] {
  return peopleOf(map, view, phase, plan).filter((p) => personShown(map, view, p));
}

/** Where a person stands and walks: enough to say whether the person is drawn. */
type Standing = Pick<PersonPlace, 'hex' | 'x' | 'y' | 'route'>;

/** The rule of `shownPeople` for one person, family or not: on a shown hex, and clear of the mist where it stands and walks. */
export function personShown(map: GameMap, view: GroundView, p: Standing): boolean {
  return shownHex(map, view, p.hex) && clearOfMist(map, view, p);
}

/** Steps along a walking route at which it is checked against the mist, world units (a fraction of MIST_SPILL). */
const ROUTE_CHECK_STEP = 0.03;

/** Whether a person's place and every point of the way it walks lie clear of the mist. */
function clearOfMist(map: GameMap, view: GroundView, p: Standing): boolean {
  if (!shownAt(map, view, p.x, p.y)) return false;
  const route = p.route;
  if (!route) return true;
  for (let i = 0; i < route.length; i++) {
    const b = route[i] as Point;
    const a = (i > 0 ? route[i - 1] : b) as Point;
    const n = Math.max(1, Math.ceil(Math.hypot(b.x - a.x, b.y - a.y) / ROUTE_CHECK_STEP));
    for (let k = i > 0 ? 1 : 0; k <= n; k++) {
      const t = i > 0 ? k / n : 1;
      if (!shownAt(map, view, a.x + (b.x - a.x) * t, a.y + (b.y - a.y) * t)) return false;
    }
  }
  return true;
}

/**
 * The family as the map draws it: placed clear of the mist (explored.ts `shownAt`), from the view
 * and, while a season is planned, the plan's orders (art/family.ts).
 */
export function familyOf(map: GameMap, view: PlayerView, phase: Phase = 'auto', plan: PlannedOrders | null = null): FigurePlace[] {
  return familyLayout(map, view, phase, plan, { shown: shownAtFor(map, view) });
}

/** Every hex a figure of the family stands on or walks through (for the Nephilim's distance). */
export function familyHexes(map: GameMap, family: readonly FigurePlace[]): number[] {
  const out = new Set<number>();
  for (const p of family) {
    out.add(p.hex);
    out.add(hexIndexAt(map, p.x, p.y));
    for (const q of p.route ?? []) out.add(hexIndexAt(map, q.x, q.y));
  }
  return [...out];
}

/** Everyone on the map for a view: the family (art/family.ts), the village people and the Nephilim (art/people.ts). */
export function peopleOf(map: GameMap, view: PlayerView, phase: Phase = 'auto', plan: PlannedOrders | null = null): PersonPlace[] {
  const places = familyOf(map, view, phase, plan);
  const family: PersonPlace[] = places.map((p) => ({ key: p.member, body: `figure_${p.member}`, hex: p.hex, move: p.move, x: p.x, y: p.y, rotation: p.rotation, route: p.route, phase: p.phase }));
  return [...family, ...villagersOf(map), ...nephilimOf(map, view, familyHexes(map, places))];
}

/** Walking speed in metres per second, if the moves file does not say. */
const WALK_SPEED: Readonly<Record<string, number>> = { walk: 0.63, carry: 0.44 };

interface Body {
  readonly root: Object3D;
  readonly mixer: AnimationMixer;
  /** Whether the body carries the joints of long hair (`HAIR_JOINTS`): the movements' hair tracks are left out for a body without them. */
  readonly hair: boolean;
  action: AnimationAction | null;
  prop: Object3D | null;
  /** The movement it leaves while it blends into `action` (between the walk and the pull only: `BLENDS`), and how far the blend has come (0 to 1). */
  leaving: AnimationAction | null;
  blend: number;
}

/**
 * Movements a figure blends between instead of starting the new one afresh: the walk and the pull
 * (step 25c), whose legs are the same tracks, so the stride goes on and only the arms and the trunk
 * move into the other pose, over `BLEND_S`.
 */
const BLENDS: ReadonlySet<string> = new Set(['walk>drag', 'drag>walk']);
export const BLEND_S = 0.35;

/**
 * How far a body is in the pulling movement now (step 25c, round 2): 1 in it, 0 out of it, and between
 * while it blends into it or out of it. The rope is at the hand only as far as this is over a half
 * (rt-loads-draw.ts), so that no hand that has let go, or not yet taken hold, holds a rope.
 */
export function dragWeight(b: Pick<Body, 'action' | 'leaving' | 'blend'>): number {
  const into = b.action?.getClip().name === 'drag';
  const from = b.leaving?.getClip().name === 'drag';
  if (!b.leaving) return into ? 1 : 0;
  return (into ? b.blend : 0) + (from ? 1 - b.blend : 0);
}

/**
 * The joints of long hair down the back (step 26j, decision 218): `hair` where it leaves the head and
 * `hair_low` where it comes down onto the back. Only the figures with such hair carry them
 * (tools/blender/models_figures.py `HAIR_JOINTS`), and every movement turns them so that the hair lies
 * on the back as the trunk lies. A body without them plays the movements without their tracks, so that
 * three.js never looks for a joint that is not there.
 */
export const HAIR_JOINTS: readonly string[] = ['hair', 'hair_low'];

/** A movement without its tracks for the hair's joints (for the bodies that have none). */
export function withoutHair(clip: AnimationClip): AnimationClip {
  const tracks = clip.tracks.filter((t) => !HAIR_JOINTS.includes(t.name.slice(0, t.name.lastIndexOf('.'))));
  return tracks.length === clip.tracks.length ? clip : new AnimationClip(clip.name, clip.duration, tracks);
}

/** The joints that hold the rope (the right hand's grip), the shoulder it runs over, and the chest whose frame the rope's way over the shoulder is in. */
const ROPE_JOINTS = ['grip_r', 'shoulder_r', 'upper_arm_r', 'chest'] as const;

/**
 * Where the rope lies on the body, in the chest's own frame from the shoulder ball (metres: x to the
 * figure's left, y up, z forward): over the top of the right shoulder, and off its back on the outer
 * side, so that it runs back beside the body (art/rt-timber.ts `PULL_SIDE`) and never across its back.
 */
export const ROPE_OVER = [0.0, 0.1, -0.01] as const;
export const ROPE_OFF = [-0.09, 0.03, -0.11] as const;

/**
 * The pulling movement (`drag`, step 25c), made from the walk (`walk` of figure_moves.glb) as
 * art/rt-timber.ts `DRAG_POSE` says: the legs, hips and root keep the walk's tracks, the trunk leans
 * into the rope, the right arm holds the rope at the shoulder through the whole stride and the left
 * swings a little less. One clip for every figure (the clips bind to the joints by name, and every
 * figure's joints rest with no rotation), built once when the movements are loaded.
 */
export function dragFromWalk(walk: AnimationClip): AnimationClip {
  const q = (e: readonly [number, number, number]): Quaternion => new Quaternion().setFromEuler(new Euler(e[0] * MathUtils.DEG2RAD, e[1] * MathUtils.DEG2RAD, e[2] * MathUtils.DEG2RAD, 'XYZ'));
  const lean = new Map(Object.entries(DRAG_POSE.lean).map(([k, v]) => [k, q(v)]));
  const hold = new Map(Object.entries(DRAG_POSE.hold).map(([k, v]) => [k, q(v)]));
  const a = new Quaternion();
  const none = new Quaternion();
  const tracks = walk.tracks.map((t) => {
    const joint = t.name.slice(0, t.name.lastIndexOf('.'));
    const out = t.clone();
    if (!t.name.endsWith('.quaternion')) return out;
    const v = Float32Array.from(t.values);
    for (let i = 0; i < v.length; i += 4) {
      a.fromArray(v, i);
      const by = lean.get(joint);
      const held = hold.get(joint);
      if (held) a.copy(held);
      else if (by) a.multiply(by);
      else if (joint === 'upper_arm_l' || joint === 'forearm_l') a.copy(none.identity().slerp(a, DRAG_POSE.swing));
      a.toArray(v, i);
    }
    out.values = v;
    return out;
  });
  // A joint the walk leaves at rest but the pose holds (none today) is held by a track of its own.
  for (const [joint, held] of hold) {
    if (tracks.some((t) => t.name === `${joint}.quaternion`)) continue;
    tracks.push(new QuaternionKeyframeTrack(`${joint}.quaternion`, [0, walk.duration], [...held.toArray(), ...held.toArray()]));
  }
  return new AnimationClip('drag', walk.duration, tracks);
}

/**
 * Where the rope lies on a posed body (step 25c), world units: the right hand's grip (`hand`, the rope's
 * upper end), the point over the shoulder and the point off its back (`ROPE_OVER`, `ROPE_OFF` in the
 * chest's frame from the shoulder ball). Read from the skeleton as it is posed now. False where the body
 * has no such joints.
 */
export function ropeOnBody(root: Object3D, out: { hand: Vector3; over: Vector3; off: Vector3 }): boolean {
  const [grip, shoulder, arm, chest] = ROPE_JOINTS.map((n) => root.getObjectByName(n));
  if (!grip || !shoulder || !arm || !chest) return false;
  grip.updateWorldMatrix(true, false);
  chest.updateWorldMatrix(true, false);
  out.hand.setFromMatrixPosition(grip.matrixWorld);
  // The shoulder ball in the chest's frame (the shoulder joint never turns in a movement).
  const bx = shoulder.position.x + arm.position.x;
  const by = shoulder.position.y + arm.position.y;
  const bz = shoulder.position.z + arm.position.z;
  out.over.set(bx + ROPE_OVER[0], by + ROPE_OVER[1], bz + ROPE_OVER[2]).applyMatrix4(chest.matrixWorld);
  out.off.set(bx + ROPE_OFF[0], by + ROPE_OFF[1], bz + ROPE_OFF[2]).applyMatrix4(chest.matrixWorld);
  return true;
}

interface Figure {
  place: PersonPlace;
  readonly group: Group;
  readonly near: Body;
  readonly far: Body | null;
  showing: 'near' | 'far';
  chosen?: boolean;
  /** Distance walked along the route, ping-ponging. */
  walked: number;
}

interface Loaded {
  readonly figures: Map<string, { near: Object3D; far: Object3D | null }>;
  readonly clips: Map<string, AnimationClip>;
  /** The same movements without the hair's tracks, for the bodies without the hair's joints. */
  readonly bare: Map<string, AnimationClip>;
  readonly props: Map<string, Object3D>;
  /** For each movement that uses a prop: the joint and the prop's name. */
  readonly propOf: Readonly<Record<string, Readonly<Record<string, string>>>>;
  readonly walkSpeed: Readonly<Record<string, number>>;
  readonly materials: Material[];
}

export class Figures {
  readonly group = new Group();
  private readonly map: GameMap;
  private readonly heights: HeightGrid;
  private quality: Quality;
  private loaded: Loaded | null = null;
  private readonly figures = new Map<string, Figure>();
  private view: PlayerView | null = null;
  private plan: PlannedOrders | null = null;
  private phase: Phase = 'auto';
  private still = false;
  private nearAt: { x: number; z: number; r: number } = { x: 0, z: 0, r: -1 };
  private readonly frustum = new Frustum();
  private readonly m = new Matrix4();
  private readonly v = new Vector3();
  /** The contact shadows under everyone, and each figure's place in their list. */
  private readonly contacts: ContactShadows;
  private readonly contactIndex = new Map<string, number>();

  constructor(map: GameMap, heights: HeightGrid, quality: Quality) {
    this.map = map;
    this.heights = heights;
    this.quality = quality;
    this.group.name = 'figures';
    this.contacts = new ContactShadows(heights, 48);
    this.group.add(this.contacts.mesh);
  }

  /** How many contact shadows lie under the figures (for tests). */
  get contactCount(): number {
    return this.contacts.count;
  }

  /** How many figures stand on the map now. */
  get count(): number {
    return this.figures.size;
  }

  /** Loads the figures, the movements and the props the manifest lists. Without them the map has no figures. */
  async load(catalog: Catalog): Promise<void> {
    const url = (name: string): string | undefined => catalog.models.get(name);
    if (!url('figure_moves')) return;
    const loader = new GLTFLoader();
    const materials = new Map<string, Material>();
    const prepare = (root: Object3D): void => {
      root.traverse((o) => {
        if (!(o instanceof Mesh)) return;
        const list = Array.isArray(o.material) ? (o.material as Material[]) : [o.material as Material];
        const shared = list.map((mat) => {
          const key = mat.name || mat.uuid;
          let s = materials.get(key);
          if (!s) {
            s = mat;
            (s as MeshStandardMaterial).vertexColors = true;
            patchObject(s, 'figure');
            materials.set(key, s);
          } else if (s !== mat) mat.dispose();
          return s;
        });
        o.material = Array.isArray(o.material) ? shared : (shared[0] as Material);
        o.castShadow = this.quality.shadowMap > 0;
        o.receiveShadow = true;
        // A skinned figure is culled by a sphere that holds it in every movement (metres, its own frame).
        if (o instanceof SkinnedMesh) o.boundingSphere = new Sphere(new Vector3(0, 0.85, 0), 1.6);
      });
    };
    // One material for every figure: the colours are in the vertices, so the skin, garments, hair and
    // leather of a figure can be one mesh, one draw (the files' parts differ only a little in roughness).
    const body = new MeshStandardMaterial({ name: 'figure', vertexColors: true, roughness: 0.86, metalness: 0, side: DoubleSide });
    patchObject(body, 'figure');
    materials.set('figure', body);
    const merge = (root: Object3D): void => {
      const parts: SkinnedMesh[] = [];
      root.traverse((o) => {
        if (o instanceof SkinnedMesh) parts.push(o);
      });
      const first = parts[0];
      if (!first || !first.parent) return;
      const geometry = parts.length > 1 ? mergeGeometries(parts.map((m) => m.geometry as BufferGeometry), false) : (first.geometry as BufferGeometry);
      if (!geometry) return;
      const mesh = new SkinnedMesh(geometry, body);
      mesh.name = 'figure-body';
      mesh.position.copy(first.position);
      mesh.quaternion.copy(first.quaternion);
      mesh.scale.copy(first.scale);
      first.parent.add(mesh);
      mesh.bind(first.skeleton, first.bindMatrix);
      for (const m of parts) {
        m.removeFromParent();
        if (m.geometry !== geometry) m.geometry.dispose();
        for (const mat of Array.isArray(m.material) ? m.material : [m.material]) mat.dispose();
      }
    };
    // The family's movements and the village people's (one skeleton for all), with their props and walking speeds.
    type Extras = { props?: Record<string, Record<string, string>>; walkSpeed?: Record<string, number> };
    const clips = new Map<string, AnimationClip>();
    const propOf: Record<string, Record<string, string>> = {};
    const walkSpeed: Record<string, number> = { ...WALK_SPEED };
    for (const name of ['figure_moves', 'villager_moves']) {
      const u = url(name);
      if (!u) continue;
      const moves = await loader.loadAsync(u);
      const extras: Extras = (moves.parser.json as { extras?: Extras }).extras ?? (moves.scene.userData as Extras) ?? {};
      for (const a of moves.animations) clips.set(a.name, a);
      Object.assign(propOf, extras.props ?? {});
      Object.assign(walkSpeed, extras.walkSpeed ?? {});
    }
    // The pull, made from the walk (step 25c): the same stride, so the same walking speed.
    const walkClip = clips.get('walk');
    if (walkClip) {
      const t0 = performance.now();
      clips.set('drag', dragFromWalk(walkClip));
      this.dragMs = performance.now() - t0;
      walkSpeed['drag'] = walkSpeed['walk'] ?? WALK_SPEED['walk'] ?? 0.63;
    }
    const props = new Map<string, Object3D>();
    const propsUrl = url('figure_props');
    if (propsUrl) {
      const p = await loader.loadAsync(propsUrl);
      prepare(p.scene);
      for (const node of [...p.scene.children]) if (node.name.startsWith('prop_')) props.set(node.name, onePiece(node, body));
    }
    const figures = new Map<string, { near: Object3D; far: Object3D | null }>();
    await Promise.all(
      [...catalog.models.keys()]
        .filter((n) => /^(figure|villager|nephilim)_[a-z_]+$/.test(n) && !n.endsWith('_lod1') && !n.endsWith('_moves') && !n.endsWith('_props'))
        .map(async (name) => {
          try {
            const near = (await loader.loadAsync(url(name) as string)).scene;
            merge(near);
            prepare(near);
            const lodUrl = url(`${name}_lod1`);
            let far: Object3D | null = null;
            if (lodUrl) {
              try {
                far = (await loader.loadAsync(lodUrl)).scene;
                merge(far);
                prepare(far);
              } catch {
                far = null;
              }
            }
            figures.set(name, { near, far });
          } catch {
            // That member is not shown.
          }
        }),
    );
    const bare = new Map([...clips].map(([name, clip]) => [name, withoutHair(clip)]));
    this.loaded = { figures, clips, bare, props, propOf, walkSpeed, materials: [...materials.values()] };
    if (this.view) this.update(this.view);
    else if (this.villagerGround) this.setVillagers(this.villagerGround);
  }

  /** No animation at all (still pictures, reduced motion): every figure holds its calm frame. */
  setStill(still: boolean): void {
    if (still === this.still) return;
    this.still = still;
    for (const f of this.figures.values()) this.pose(f, true);
  }

  /** Day's work, the evening, or the rule of art/family.ts. */
  setPhase(phase: Phase): void {
    this.phase = phase;
    if (this.view) this.update(this.view);
  }

  /**
   * Places the family as the view and the plan say (the plan: the orders given this season, or null
   * for none, `undefined` to keep the last one); a figure whose place and movement are unchanged
   * keeps its motion, so a change of one order moves only the figures whose place it changes.
   */
  update(view: PlayerView, plan?: PlannedOrders | null): void {
    this.view = view;
    if (plan !== undefined) this.plan = plan;
    if (!this.loaded) return;
    // The same gate as for everything that stands on the land: nobody is drawn on an unexplored hex.
    this.applyPlaces(shownPeople(this.map, view, this.phase, this.plan));
  }

  /**
   * The game in real time (step 25b): only the village people, from the ground (the eight and the
   * Nephilim are placed every frame by `setDriven`). Called when the explored land changed.
   */
  setVillagers(ground: GroundView): void {
    this.villagerGround = ground;
    this.view = null;
    if (!this.loaded) return;
    this.villagerBuilds++;
    this.applyPlaces(villagersOf(this.map).filter((p) => personShown(this.map, ground, p)));
  }

  /** The ground the village people were last placed for (the game in real time), and how often they were placed. */
  private villagerGround: GroundView | null = null;
  villagerBuilds = 0;
  /** How long making the pulling movement from the walk took when the movements loaded, milliseconds (step 25c). */
  dragMs = 0;

  private applyPlaces(places: readonly PersonPlace[]): void {
    const loaded = this.loaded as Loaded;
    const seen = new Set<string>();
    for (const place of places) {
      const parts = loaded.figures.get(place.body);
      if (!parts) continue;
      seen.add(place.key);
      let f = this.figures.get(place.key);
      if (f && f.place.move === place.move && f.place.x === place.x && f.place.y === place.y && f.place.rotation === place.rotation) continue;
      if (!f) {
        f = this.make(place, parts.near, parts.far);
        this.figures.set(place.key, f);
      } else {
        f.place = place;
        f.walked = 0;
        this.setMove(f.near, place.move);
        if (f.far) this.setMove(f.far, place.move);
      }
      this.pose(f, true);
      if (!f.group.parent) this.group.add(f.group);
    }
    for (const [member, f] of this.figures) {
      if (seen.has(member)) continue;
      this.group.remove(f.group);
      this.figures.delete(member);
    }
    this.syncContacts();
  }

  /** One contact shadow under each figure where it stands now: broader under a Nephilim. */
  private syncContacts(): void {
    const spots: ContactSpot[] = [];
    this.contactIndex.clear();
    for (const [key, f] of this.figures) {
      const size = f.place.body.startsWith('nephilim_') ? BROAD_SPOT : PERSON_SPOT;
      this.contactIndex.set(key, spots.length);
      spots.push({ x: f.group.position.x, z: f.group.position.z, rx: size.rx, rz: size.rz, yaw: f.group.rotation.y });
    }
    this.contacts.set('people', spots);
  }

  private body(source: Object3D, move: string): Body {
    const root = cloneSkinned(source);
    const mixer = new AnimationMixer(root);
    const b: Body = { root, mixer, hair: HAIR_JOINTS.every((j) => root.getObjectByName(j) !== undefined), action: null, prop: null, leaving: null, blend: 1 };
    this.setMove(b, move);
    return b;
  }

  /** Plays a movement on a body, with the prop it uses in the joint it hangs from. */
  private setMove(b: Body, move: string): void {
    const loaded = this.loaded as Loaded;
    b.action?.stop();
    b.leaving?.stop();
    b.leaving = null;
    b.blend = 1;
    if (b.prop) {
      b.prop.removeFromParent();
      b.prop = null;
    }
    const clips = b.hair ? loaded.clips : loaded.bare;
    const clip = clips.get(move) ?? clips.get('stand');
    b.action = clip ? b.mixer.clipAction(clip) : null;
    b.action?.play();
    for (const [joint, prop] of Object.entries(loaded.propOf[move] ?? {})) {
      // A seller shows the goods with an empty hand: a pot held up at chest height would stand
      // round behind the head of a buyer in front (CONTRIBUTING section 3; art/rounds.ts).
      if (EMPTY_HANDED.has(move) && ROUND_PROPS.has(prop)) continue;
      const node = loaded.props.get(prop);
      const at = b.root.getObjectByName(joint);
      if (!node || !at) continue;
      // Modelled in the frame of the joint it hangs from: its own transform in the file stays.
      const p = node.clone();
      at.add(p);
      b.prop = p;
    }
  }

  /** Blends a body from its movement into `move` (`BLENDS`): the new clip starts where the old one is and takes over within `BLEND_S`. */
  private blendTo(b: Body, move: string): void {
    const loaded = this.loaded as Loaded;
    const clip = (b.hair ? loaded.clips : loaded.bare).get(move);
    const from = b.action;
    if (!clip || !from) {
      this.setMove(b, move);
      return;
    }
    b.leaving?.stop();
    b.leaving = from;
    const to = b.mixer.clipAction(clip);
    to.reset();
    to.play();
    to.time = (from.time / from.getClip().duration) * clip.duration;
    to.setEffectiveWeight(0);
    from.setEffectiveWeight(1);
    b.action = to;
    b.blend = 0;
  }

  /** Moves a blend on by `dt` seconds (both clips at the same share of their loop). */
  private stepBlend(b: Body, dt: number): void {
    const from = b.leaving;
    const to = b.action;
    if (!from || !to) return;
    b.blend = Math.min(1, b.blend + dt / BLEND_S);
    from.time = (to.time / to.getClip().duration) * from.getClip().duration;
    from.setEffectiveWeight(1 - b.blend);
    to.setEffectiveWeight(b.blend);
    if (b.blend >= 1) {
      from.stop();
      b.leaving = null;
    }
  }

  private make(place: PersonPlace, near: Object3D, far: Object3D | null): Figure {
    const group = new Group();
    group.name = `person-${place.key}`;
    group.scale.setScalar(M);
    const f: Figure = { place, group, near: this.body(near, place.move), far: far ? this.body(far, place.move) : null, showing: 'near', walked: 0 };
    group.add(f.near.root);
    if (f.far) group.add(f.far.root);
    this.choose(f);
    return f;
  }

  /** Where in its movement a figure is: its own phase, or the calm frame. */
  private pose(f: Figure, reset: boolean): void {
    for (const b of [f.near, f.far]) {
      if (!b?.action) continue;
      const d = b.action.getClip().duration;
      if (this.still) b.action.time = (CALM_AT[f.place.move as Move] ?? 0.25) * d;
      else if (reset) b.action.time = f.place.phase * d;
      b.mixer.update(0);
    }
    this.placeOnRoute(f);
  }

  /** Puts the figure on the land: at its place, or walking along its route. */
  private placeOnRoute(f: Figure): void {
    const p = f.place;
    let x = p.x;
    let y = p.y;
    let rot = p.rotation;
    const route = p.route;
    if (route && route.length >= 2 && !this.still) {
      const lengths: number[] = [];
      let total = 0;
      for (let i = 1; i < route.length; i++) {
        const l = Math.hypot((route[i] as Point).x - (route[i - 1] as Point).x, (route[i] as Point).y - (route[i - 1] as Point).y);
        lengths.push(l);
        total += l;
      }
      if (total > 0) {
        const t = f.walked % (2 * total);
        const back = t > total;
        let s = back ? 2 * total - t : t;
        let i = 0;
        while (i < lengths.length - 1 && s > (lengths[i] as number)) s -= lengths[i++] as number;
        const a = route[i] as Point;
        const b = route[i + 1] as Point;
        const k = s / ((lengths[i] as number) || 1);
        x = a.x + (b.x - a.x) * k;
        y = a.y + (b.y - a.y) * k;
        rot = back ? Math.atan2(a.x - b.x, a.y - b.y) : Math.atan2(b.x - a.x, b.y - a.y);
      }
    }
    f.group.position.set(x, this.heights.at(x, y), y);
    f.group.rotation.set(0, rot, 0);
    const i = this.contactIndex.get(f.place.key);
    if (i !== undefined) this.contacts.move('people', i, x, y, rot);
  }

  /** Close figures in full detail, far ones (and all at the low level) in low detail. */
  setNear(x: number, z: number, radius: number): void {
    this.nearAt = { x, z, r: radius };
    for (const f of this.figures.values()) this.choose(f);
    for (const f of this.driven.values()) this.chooseDriven(f);
  }

  private choose(f: Figure): void {
    const n = this.nearAt;
    const near = !f.far || (this.quality.treeDetail !== 'coarse' && n.r > 0 && Math.hypot(f.place.x - n.x, f.place.y - n.z) < n.r);
    if (near === (f.showing === 'near') && f.chosen) return;
    f.chosen = true;
    f.showing = near ? 'near' : 'far';
    f.near.root.visible = near;
    if (f.far) f.far.root.visible = !near;
    // Far figures and every prop throw no shadow of their own: a pixel or two, and a draw each.
    const cast = this.quality.shadowMap > 0;
    f.near.root.traverse((o) => {
      if (o instanceof SkinnedMesh) o.castShadow = cast && near;
      else if (o instanceof Mesh) o.castShadow = false;
    });
    f.far?.root.traverse((o) => {
      if (o instanceof Mesh) o.castShadow = false;
    });
  }

  setQuality(q: Quality): void {
    this.quality = q;
    for (const f of this.figures.values()) {
      f.chosen = false;
      this.choose(f);
    }
    for (const f of this.driven.values()) {
      f.chosen = false;
      this.chooseDriven(f);
    }
  }

  /**
   * Advances every figure in view by `dt` seconds when `animate` is true. Returns whether a figure in
   * view moves (then the map needs another frame).
   */
  tick(dt: number, camera: Camera, animate: boolean): boolean {
    if (!animate || this.still || this.figures.size === 0 || !this.group.visible) return false;
    this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.m);
    const loaded = this.loaded as Loaded;
    let moving = false;
    for (const f of this.figures.values()) {
      this.v.copy(f.group.position);
      if (!this.frustum.containsPoint(this.v)) continue;
      moving = true;
      const b = f.showing === 'near' ? f.near : (f.far ?? f.near);
      b.mixer.update(dt);
      if (f.place.route) {
        f.walked += dt * ((loaded.walkSpeed[f.place.move] ?? 0.5) * M);
        this.placeOnRoute(f);
      }
    }
    return moving;
  }

  // ----- The game in real time (step 25b): figures placed every frame -----

  private readonly driven = new Map<string, DrivenFigure>();
  /** How high a placed figure stands above the land at a point (the ark's entrance ramp), scene units: only for those placed every frame. */
  private lift: (x: number, y: number) => number = () => 0;

  /** Sets what lifts a figure placed every frame above the land (rt-poses.ts `lift`: the entrance's ramp). */
  setLift(fn: (x: number, y: number) => number): void {
    this.lift = fn;
  }
  private drivenKeys = '';

  /** The walk clips' own speeds, metres a second at rate 1 (from the moves files), once loaded. */
  get walkSpeeds(): Readonly<Record<string, number>> | null {
    return this.loaded?.walkSpeed ?? null;
  }

  /** How many figures are placed every frame now (the eight and the Nephilim of the game in real time). */
  get drivenCount(): number {
    return this.driven.size;
  }

  /** Where each figure placed every frame is drawn and what it plays (for tests). */
  drivenState(): { key: string; body: string; x: number; y: number; rotation: number; move: string; alpha: number; time: number }[] {
    return [...this.driven.values()].map((d) => ({ key: d.key, body: d.body, x: d.group.position.x, y: d.group.position.z, rotation: d.group.rotation.y, move: d.move, alpha: d.alpha, time: d.near.action?.time ?? 0 }));
  }

  /**
   * Where the rope lies on the body of figure `key` as it is drawn now (the body shown, near or far:
   * `ropeOnBody`), world units; false where that figure is not drawn or has no such joints (step 25c).
   */
  ropeHold(key: string, out: { hand: Vector3; over: Vector3; off: Vector3 }): boolean {
    const f = this.driven.get(key);
    if (!f || !f.group.visible) return false;
    const b = f.showing === 'near' || !f.far ? f.near : f.far;
    return ropeOnBody(b.root, out);
  }

  /** How far figure `key`, as it is drawn now, is in the pulling movement (`dragWeight`; 0 where it is not drawn). */
  dragWeight(key: string): number {
    const f = this.driven.get(key);
    if (!f || !f.group.visible) return 0;
    return dragWeight(f.showing === 'near' || !f.far ? f.near : f.far);
  }

  /** Whether figure `key` is drawn in full detail (its props then cast a shadow as it does). */
  drivenNear(key: string): boolean {
    return this.driven.get(key)?.showing === 'near';
  }

  /**
   * The game in real time: the figures the map places every frame (the eight from rt-motion.ts, the
   * Nephilim from rt-nephilim.ts), each where it is drawn, with its movement at its rate, or easing
   * into the calm frame of its movement (`calm`: the game is paused). A figure that fades in or away is
   * drawn with a material of its own while it does. With `animate` false (out of view, a hidden page,
   * the planning view) the clips do not run. Returns whether a figure in view moves.
   */
  setDriven(list: readonly Driven[], dt: number, camera: Camera | null, animate: boolean): boolean {
    const loaded = this.loaded;
    if (!loaded) return false;
    const keys = list.map((d) => d.key).join(',');
    let changed = keys !== this.drivenKeys;
    this.drivenKeys = keys;
    const seen = new Set<string>();
    if (camera) {
      this.m.multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse);
      this.frustum.setFromProjectionMatrix(this.m);
    }
    let moving = false;
    for (const want of list) {
      const parts = loaded.figures.get(want.body);
      if (!parts) continue;
      seen.add(want.key);
      let f = this.driven.get(want.key);
      if (!f) {
        const group = new Group();
        group.name = `person-${want.key}`;
        group.scale.setScalar(M);
        f = { key: want.key, body: want.body, group, near: this.body(parts.near, want.move), far: parts.far ? this.body(parts.far, want.move) : null, move: want.move, alpha: 1, own: null, showing: 'near', chosen: false };
        group.add(f.near.root);
        if (f.far) group.add(f.far.root);
        this.driven.set(want.key, f);
        this.group.add(group);
        this.startAt(f, want.phase);
        changed = true;
      } else if (f.move !== want.move) {
        if (BLENDS.has(`${f.move}>${want.move}`) && !this.still) {
          // Into and out of the pull: the stride goes on and the arms and trunk move over (step 25c).
          this.blendTo(f.near, want.move);
          if (f.far) this.blendTo(f.far, want.move);
          f.move = want.move;
        } else {
          f.move = want.move;
          this.setMove(f.near, want.move);
          if (f.far) this.setMove(f.far, want.move);
          this.startAt(f, want.phase);
        }
      }
      f.group.position.set(want.x, this.heights.at(want.x, want.y) + this.lift(want.x, want.y), want.y);
      f.group.rotation.set(0, want.rotation, 0);
      this.chooseDriven(f);
      this.fade(f, want.alpha);
      const inView = !camera || this.frustum.containsPoint(this.v.copy(f.group.position));
      for (const b of [f.near, f.far]) {
        if (!b?.action) continue;
        const d = b.action.getClip().duration;
        if (this.still) b.action.time = (CALM_AT[want.move as Move | 'drag'] ?? 0.25) * d;
        else if (want.calm) {
          // Into the calm frame of the movement, the shorter way round its loop, within about half a second.
          const calm = (CALM_AT[want.move as Move | 'drag'] ?? 0.25) * d;
          const now = ((b.action.time % d) + d) % d;
          let delta = calm - now;
          if (delta > d / 2) delta -= d;
          if (delta < -d / 2) delta += d;
          const most = Math.max(1, Math.abs(delta) / 0.5) * dt;
          if (Math.abs(delta) > 1e-4) {
            b.action.time = now + Math.sign(delta) * Math.min(Math.abs(delta), most);
            if (inView && animate) moving = true;
          }
        } else if (animate && inView) {
          b.action.time += dt * want.rate;
          moving = true;
        }
        if (b.leaving) {
          this.stepBlend(b, this.still ? BLEND_S : dt);
          moving = true;
        }
        b.mixer.update(0);
      }
    }
    for (const [key, f] of this.driven) {
      if (seen.has(key)) continue;
      this.group.remove(f.group);
      f.near.mixer.stopAllAction();
      f.far?.mixer.stopAllAction();
      f.own?.dispose();
      this.driven.delete(key);
      changed = true;
    }
    // One contact shadow under each, as strong as the figure is faded in.
    if (changed) {
      const spots: ContactSpot[] = [];
      for (const f of this.driven.values()) {
        const size = f.body.startsWith('nephilim_') ? BROAD_SPOT : PERSON_SPOT;
        spots.push({ x: f.group.position.x, z: f.group.position.z, rx: size.rx, rz: size.rz, yaw: f.group.rotation.y, strength: f.alpha });
      }
      this.contacts.set('driven', spots);
    } else {
      let i = 0;
      for (const f of this.driven.values()) this.contacts.moveFaded('driven', i++, f.group.position.x, f.group.position.z, f.group.rotation.y, f.alpha);
    }
    return moving;
  }

  /** A figure's clips from where its phase says, so that the family does not move in step. */
  private startAt(f: DrivenFigure, phase: number): void {
    for (const b of [f.near, f.far]) {
      if (!b?.action) continue;
      b.action.time = (this.still ? (CALM_AT[f.move as Move | 'drag'] ?? 0.25) : phase) * b.action.getClip().duration;
      b.mixer.update(0);
    }
  }

  private chooseDriven(f: DrivenFigure): void {
    const n = this.nearAt;
    const near = !f.far || (this.quality.treeDetail !== 'coarse' && n.r > 0 && Math.hypot(f.group.position.x - n.x, f.group.position.z - n.z) < n.r);
    if (near === (f.showing === 'near') && f.chosen) return;
    f.chosen = true;
    f.showing = near ? 'near' : 'far';
    f.near.root.visible = near;
    if (f.far) f.far.root.visible = !near;
    this.castDriven(f);
  }

  private castDriven(f: DrivenFigure): void {
    const cast = this.quality.shadowMap > 0 && f.alpha >= 1;
    f.near.root.traverse((o) => {
      if (o instanceof SkinnedMesh) o.castShadow = cast && f.showing === 'near';
      else if (o instanceof Mesh) o.castShadow = false;
    });
    f.far?.root.traverse((o) => {
      if (o instanceof Mesh) o.castShadow = false;
    });
  }

  /** Fades a figure: a material of its own while it is not fully in (the shared one again once it is). */
  private fade(f: DrivenFigure, alpha: number): void {
    const a = Math.min(1, Math.max(0, alpha));
    if (a === f.alpha) return;
    const was = f.alpha;
    f.alpha = a;
    f.group.visible = a > 0;
    const body = this.loaded?.materials.find((m) => m.name === 'figure');
    if (a < 1 && !f.own && body) {
      const own = body.clone();
      patchObject(own, 'figure');
      own.transparent = true;
      own.depthWrite = false;
      f.own = own;
    }
    if (f.own) f.own.opacity = a;
    const use = a < 1 && f.own ? f.own : body;
    if (use) {
      for (const root of [f.near.root, f.far?.root]) {
        root?.traverse((o) => {
          if (o instanceof Mesh) o.material = use;
        });
      }
    }
    if (a >= 1 && f.own) {
      f.own.dispose();
      f.own = null;
    }
    if ((was >= 1) !== (a >= 1)) this.castDriven(f);
  }

  /** The figure files' triangles, for the numbers. */
  stats(): { figures: number } {
    return { figures: this.figures.size };
  }

  dispose(): void {
    for (const f of this.figures.values()) {
      f.near.mixer.stopAllAction();
      f.far?.mixer.stopAllAction();
    }
    for (const f of this.driven.values()) {
      f.near.mixer.stopAllAction();
      f.far?.mixer.stopAllAction();
      f.own?.dispose();
    }
    this.driven.clear();
    this.figures.clear();
    this.contacts.dispose();
    this.contactIndex.clear();
    if (this.loaded) {
      for (const m of this.loaded.materials) m.dispose();
      for (const { near, far } of this.loaded.figures.values()) {
        for (const root of [near, far]) root?.traverse((o) => (o as Mesh).geometry?.dispose());
      }
    }
    this.group.clear();
  }
}

/** A figure the map places every frame (the game in real time). */
export interface Driven {
  readonly key: string;
  readonly body: string;
  readonly x: number;
  readonly y: number;
  readonly rotation: number;
  readonly move: string;
  readonly rate: number;
  readonly calm: boolean;
  readonly alpha: number;
  readonly phase: number;
}

interface DrivenFigure {
  readonly key: string;
  readonly body: string;
  readonly group: Group;
  readonly near: Body;
  readonly far: Body | null;
  move: string;
  alpha: number;
  own: Material | null;
  showing: 'near' | 'far';
  chosen: boolean;
}

/** The movements a figure can play (for tests). */
export const FIGURE_MOVES = MOVES;

/**
 * A prop as one mesh in the figures' material (its colours are in its vertices): one draw instead
 * of one per material. Keeps the prop node's own transform (the frame of the joint it hangs from).
 */
function onePiece(node: Object3D, material: Material): Object3D {
  node.updateMatrixWorld(true);
  const inverse = new Matrix4().copy(node.matrixWorld).invert();
  const parts: BufferGeometry[] = [];
  node.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const g = (o.geometry as BufferGeometry).clone();
    g.applyMatrix4(new Matrix4().multiplyMatrices(inverse, o.matrixWorld));
    for (const name of Object.keys(g.attributes)) if (!['position', 'normal', 'color'].includes(name)) g.deleteAttribute(name);
    if (!g.getAttribute('color')) {
      const n = g.getAttribute('position').count;
      g.setAttribute('color', new BufferAttribute(new Float32Array(n * 4).fill(1), 4));
    }
    parts.push(g.index ? g.toNonIndexed() : g);
  });
  const merged = parts.length > 0 ? mergeGeometries(parts, false) : null;
  if (!merged) return node;
  const mesh = new Mesh(merged, material);
  mesh.name = node.name;
  mesh.position.copy(node.position);
  mesh.quaternion.copy(node.quaternion);
  mesh.scale.copy(node.scale);
  mesh.castShadow = false;
  mesh.receiveShadow = true;
  return mesh;
}
