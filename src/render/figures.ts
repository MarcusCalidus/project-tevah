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

import { AnimationMixer, BufferAttribute, DoubleSide, Frustum, Group, Matrix4, Mesh, MeshStandardMaterial, SkinnedMesh, Sphere, Vector3 } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { AnimationAction, AnimationClip, BufferGeometry, Camera, Material, Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone as cloneSkinned } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { familyLayout, hexIndexAt, MOVES } from '../art/family.ts';
import type { FigurePlace, Move, Phase, PlannedOrders } from '../art/family.ts';
import { nephilimOf, villagersOf } from '../art/people.ts';
import type { PersonPlace } from '../art/people.ts';
import type { Point } from '../art/hex.ts';
import type { GameMap, PlayerView } from '../sim/index.ts';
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
export const CALM_AT: Readonly<Record<Move | VillageMove, number>> = {
  stand: 0.25,
  walk: 0.25,
  carry: 0.25,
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
export function personShown(map: GameMap, view: PlayerView, p: Standing): boolean {
  return shownHex(map, view, p.hex) && clearOfMist(map, view, p);
}

/** Steps along a walking route at which it is checked against the mist, world units (a fraction of MIST_SPILL). */
const ROUTE_CHECK_STEP = 0.03;

/** Whether a person's place and every point of the way it walks lie clear of the mist. */
function clearOfMist(map: GameMap, view: PlayerView, p: Standing): boolean {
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
  action: AnimationAction | null;
  prop: Object3D | null;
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
    this.loaded = { figures, clips, props, propOf, walkSpeed, materials: [...materials.values()] };
    if (this.view) this.update(this.view);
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
    const loaded = this.loaded;
    if (!loaded) return;
    // The same gate as for everything that stands on the land: nobody is drawn on an unexplored hex.
    const places = shownPeople(this.map, view, this.phase, this.plan);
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
    const b: Body = { root, mixer, action: null, prop: null };
    this.setMove(b, move);
    return b;
  }

  /** Plays a movement on a body, with the prop it uses in the joint it hangs from. */
  private setMove(b: Body, move: string): void {
    const loaded = this.loaded as Loaded;
    b.action?.stop();
    if (b.prop) {
      b.prop.removeFromParent();
      b.prop = null;
    }
    const clip = loaded.clips.get(move) ?? loaded.clips.get('stand');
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

  /** The figure files' triangles, for the numbers. */
  stats(): { figures: number } {
    return { figures: this.figures.size };
  }

  dispose(): void {
    for (const f of this.figures.values()) {
      f.near.mixer.stopAllAction();
      f.far?.mixer.stopAllAction();
    }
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
