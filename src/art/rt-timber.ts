/**
 * Timber moved by hand (step 25c of the refactor to real time, decision 130): the pulling movement's
 * pose, the rope, the log dragged on it, and the log sledge once log sledges are learned. Sizes in
 * metres; the colours from the one palette. Pure data and geometry built in code: nothing here is
 * placed (render/rt-loads.ts places it every frame) and nothing is read from a file (the dragged log
 * itself is the piles' log of the model set, taken out of its pile by render/rt-loads.ts `logFrom`).
 *
 * Shapes kept here (CONTRIBUTING section 3, from every direction the camera reaches):
 * - The rope runs from the hand at the right shoulder over that shoulder and back along the line of
 *   travel to the log's front end: never across the shoulders, never from the middle of the back (from
 *   above, the shoulders' bar and the rope would make a T); it is fastened into the log's front end's
 *   cut face (`TIE_UP`), with no turn or band round the log.
 * - The log trails at a rope's length (`TOW`): seen from in front at every tilt the camera has where
 *   people are drawn (art/rounds.ts `PEOPLE_TILTS`), its round front end lies well above the head of
 *   the one who pulls it, never just behind it (`TOW` is the least that holds: tests/unit/art/rt-timber.test.ts).
 * - The sledge: two runners with upturned front ends; what joins them are two cross-pieces flush between
 *   the runners (never past them), at uneven places, under a deck of poles laid lengthwise, so that no
 *   cross-piece shows as a bar across the runners from the side, from above, from in front or from
 *   behind; no lashing over the logs. The rope is fastened to a bridle, two cords from the runners'
 *   tips that meet ahead of them in a narrow V (a Y with the rope, never a T).
 */

import { BufferAttribute, BufferGeometry, Color } from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { PALETTE } from './palette.ts';
import type { ColourName, ToneName } from './palette.ts';

/**
 * The pose of the pulling movement (`drag`), made in code from the walk (render/figures.ts
 * `dragFromWalk`): the legs, hips and root keep the walk's tracks; the trunk leans forward into the
 * rope and the neck keeps the head looking ahead; the right arm holds the rope at the front of the
 * right shoulder through the whole stride (the upper arm forward and down, the forearm bent up and a
 * little in, so that the hand lies before the chest below the chin, never out to the side and never
 * raised); the left arm swings as in the walk, a little less. Degrees, as local rotations in each
 * joint's own rest axes (every joint rests with no rotation: tools/blender/figures_moves.py), Euler
 * order XYZ; x tips forward what points up and swings a hanging limb back.
 */
export const DRAG_POSE = {
  /**
   * Added to the walk's own rotation of each joint (multiplied on its right). The joint where long hair
   * leaves the head (step 26j: render/figures.ts `HAIR_JOINTS`) takes back the neck's lean, so that the
   * hair keeps lying on the back as the walk has it.
   */
  lean: { spine: [10, 0, 0], chest: [3, 0, 0], neck: [-12, 0, 0], hair: [12, 0, 0] },
  /** Held through the stride in place of the walk's swing. */
  hold: { upper_arm_r: [-15, 0, 0], forearm_r: [-135, 0, 20] },
  /** How much of the walk's swing the free arm keeps. */
  swing: 0.8,
} as const satisfies { lean: Record<string, readonly [number, number, number]>; hold: Record<string, readonly [number, number, number]>; swing: number };

/**
 * How far behind the one who pulls the rope's end lies (the log's front end, the sledge's bridle),
 * measured on the ground from the figure's place, when the rope is taut. Seen from in front, a log's
 * round front end then lies at least 0.6 m (a head and a half with the end's own size) above the head on
 * screen at every tilt of `PEOPLE_TILTS`; see the test.
 */
export const TOW = 4.4;
/** The log's length and radius as the piles' logs have them (tools/blender/models_trees.py `log_pile`). */
export const LOG_LENGTH = 4;
export const LOG_RADIUS = 0.2;
/** How high the rope lifts the log's front end off the ground: a hand's breadth. */
export const LOG_LIFT = 0.1;
/** How far to the right of the puller's way the thing pulled trails, metres: behind the right shoulder the rope comes off. */
export const PULL_SIDE = 0.3;
/** The rope's radius as drawn close up, and the least width it keeps far out, screen pixels (narrower, it broke up into dashes). */
export const ROPE_RADIUS = 0.014;
export const ROPE_MIN_PX = 1;
/** How far the slack rope sags at most below the straight line, metres. */
export const ROPE_SAG = 0.18;
/**
 * Where the rope is fastened to the log: into its front end's cut face, this far above the middle
 * (metres), with no turn round the log. A turn round it showed from in front as a band across an upright
 * log, wider than the log (CONTRIBUTING section 3), and a turn slanted enough to read as a stroke from
 * every side would have to wind along a metre and more of the log.
 */
export const TIE_UP = 0.08;

/**
 * The sledge, in its own frame: the bridle's point where the rope is fastened at the origin, the sledge
 * lying along +z behind it, y up, the runners at ±`SLEDGE_HALF` across.
 */
export const SLEDGE = {
  /** Where the runners' tips are (z), how high they curve up, and where the runner is level again. */
  tip: 0.9,
  tipHeight: 0.36,
  level: 1.4,
  /** Where the runners end, behind. */
  end: 4.7,
  /** The runners' middle across, and their width and depth. */
  half: 0.42,
  runnerWidth: 0.1,
  runnerDepth: 0.12,
  /** The two cross-pieces (z): flush between the runners under the deck, at uneven places. */
  cross: [1.75, 3.65] as const,
  /** The deck of poles lying lengthwise on the runners: how many, their radius, and where it starts. */
  poles: 5,
  poleRadius: 0.095,
  deckFrom: 1.3,
  /** The logs on it: two side by side and one in the groove above (x, z of the front end), each `LOG_LENGTH` long. */
  logs: [
    [-0.21, 1.05],
    [0.21, 1.15],
    [0.0, 1.1],
  ] as const,
} as const;

/** How high a log on the sledge lies (its axis), by its place in `SLEDGE.logs`: on the deck, or in the groove of the two below. */
export function sledgeLogHeight(i: number): number {
  const deckTop = SLEDGE.runnerDepth + 2 * SLEDGE.poleRadius;
  const low = deckTop + LOG_RADIUS;
  return i < 2 ? low : low + Math.sqrt((2 * LOG_RADIUS) ** 2 - 0.21 ** 2);
}

/** The colours of the props, from the palette: hewn runners and cross-pieces, poles with their bark, and the rope (dry fibre). */
export const TIMBER_TONES: Readonly<Record<'runner' | 'pole' | 'rope', readonly [ColourName, ToneName]>> = {
  runner: ['wood', 'shade'],
  pole: ['bark', 'light'],
  rope: ['roof', 'shade'],
};

/** A palette tone as a colour for a vertex (three.js takes a hex number as sRGB and keeps it linear). */
export function timberColour(part: keyof typeof TIMBER_TONES): Color {
  const [name, tone] = TIMBER_TONES[part];
  return new Color(PALETTE[name][tone]);
}

/** A prism swept along a path of points (x, y, z), its section a regular polygon of `sides` (radius `r`, or a rectangle `w` × `h` with sides 4), with both ends closed. */
function sweep(path: readonly (readonly [number, number, number])[], section: { r: number; sides: number } | { w: number; h: number }, colour: Color): BufferGeometry {
  const ring: [number, number][] = [];
  if ('r' in section) for (let i = 0; i < section.sides; i++) ring.push([Math.cos(((i + 0.5) / section.sides) * Math.PI * 2) * section.r, Math.sin(((i + 0.5) / section.sides) * Math.PI * 2) * section.r]);
  else ring.push([section.w / 2, section.h / 2], [-section.w / 2, section.h / 2], [-section.w / 2, -section.h / 2], [section.w / 2, -section.h / 2]);
  const n = ring.length;
  const pos: number[] = [];
  const at = (i: number): { p: readonly [number, number, number]; t: [number, number, number] } => {
    const a = path[Math.max(0, i - 1)] as readonly [number, number, number];
    const b = path[Math.min(path.length - 1, i + 1)] as readonly [number, number, number];
    const t: [number, number, number] = [b[0] - a[0], b[1] - a[1], b[2] - a[2]];
    const l = Math.hypot(...t) || 1;
    return { p: path[i] as readonly [number, number, number], t: [t[0] / l, t[1] / l, t[2] / l] };
  };
  // A frame for each point: across (side) and up (normal) of the path's tangent; the path never runs straight up.
  const frame = (t: readonly [number, number, number]): { s: [number, number, number]; u: [number, number, number] } => {
    const up: [number, number, number] = Math.abs(t[1]) > 0.95 ? [0, 0, 1] : [0, 1, 0];
    let s: [number, number, number] = [up[1] * t[2] - up[2] * t[1], up[2] * t[0] - up[0] * t[2], up[0] * t[1] - up[1] * t[0]];
    const sl = Math.hypot(...s) || 1;
    s = [s[0] / sl, s[1] / sl, s[2] / sl];
    const u: [number, number, number] = [t[1] * s[2] - t[2] * s[1], t[2] * s[0] - t[0] * s[2], t[0] * s[1] - t[1] * s[0]];
    return { s, u };
  };
  const rings = path.map((_, i) => {
    const { p, t } = at(i);
    const { s, u } = frame(t);
    return ring.map(([a, b]) => [p[0] + s[0] * a + u[0] * b, p[1] + s[1] * a + u[1] * b, p[2] + s[2] * a + u[2] * b] as const);
  });
  const tri = (a: readonly number[], b: readonly number[], c: readonly number[]): void => {
    pos.push(...a, ...b, ...c);
  };
  for (let i = 0; i + 1 < rings.length; i++) {
    const r0 = rings[i] as (readonly number[])[];
    const r1 = rings[i + 1] as (readonly number[])[];
    for (let k = 0; k < n; k++) {
      const k1 = (k + 1) % n;
      tri(r0[k] as number[], r1[k] as number[], r1[k1] as number[]);
      tri(r0[k] as number[], r1[k1] as number[], r0[k1] as number[]);
    }
  }
  const first = rings[0] as (readonly number[])[];
  const last = rings[rings.length - 1] as (readonly number[])[];
  for (let k = 1; k + 1 < n; k++) {
    tri(first[0] as number[], first[k + 1] as number[], first[k] as number[]);
    tri(last[0] as number[], last[k] as number[], last[k + 1] as number[]);
  }
  const g = new BufferGeometry();
  g.setAttribute('position', new BufferAttribute(new Float32Array(pos), 3));
  const colours = new Float32Array((pos.length / 3) * 3);
  for (let i = 0; i < colours.length; i += 3) colours.set([colour.r, colour.g, colour.b], i);
  g.setAttribute('color', new BufferAttribute(colours, 3));
  g.computeVertexNormals();
  return g;
}

/** A box between two corners, as a swept rectangle. */
function box(x0: number, x1: number, y0: number, y1: number, z0: number, z1: number, colour: Color): BufferGeometry {
  const cx = (x0 + x1) / 2;
  const cy = (y0 + y1) / 2;
  return sweep(
    [
      [cx, cy, z0],
      [cx, cy, z1],
    ],
    { w: x1 - x0, h: y1 - y0 },
    colour,
  );
}

/**
 * The log sledge without its load, in its own frame (`SLEDGE`): metres, y up, the bridle's point at the
 * origin and the sledge along +z behind it. One geometry with vertex colours (faceted: its faces are flat).
 */
export function sledgeGeometry(): BufferGeometry {
  const S = SLEDGE;
  const runner = timberColour('runner');
  const pole = timberColour('pole');
  const rope = timberColour('rope');
  const parts: BufferGeometry[] = [];
  for (const side of [-1, 1]) {
    const x = side * S.half;
    // The runner: level from its end to `level`, then curving up to its tip.
    const path: [number, number, number][] = [[x, S.runnerDepth / 2, S.end]];
    for (let i = 0; i <= 6; i++) {
      const t = i / 6;
      const z = S.level - (S.level - S.tip) * t;
      const y = S.runnerDepth / 2 + (S.tipHeight - S.runnerDepth / 2) * (1 - Math.cos((t * Math.PI) / 2));
      path.push([x, y, z]);
    }
    parts.push(sweep(path, { w: S.runnerWidth, h: S.runnerDepth }, runner));
    // The bridle's cord from this runner's tip to the point ahead.
    parts.push(
      sweep(
        [
          [x, S.tipHeight, S.tip],
          [0, S.tipHeight * 0.8, 0],
        ],
        { r: ROPE_RADIUS * 1.2, sides: 4 },
        rope,
      ),
    );
  }
  // The cross-pieces: flush between the runners' inner faces, below their top, under the deck.
  const inner = S.half - S.runnerWidth / 2;
  for (const z of S.cross) parts.push(box(-inner, inner, 0.02, S.runnerDepth - 0.005, z - 0.06, z + 0.06, runner));
  // The deck: poles lying lengthwise on the runners and the cross-pieces, side by side across.
  const span = S.half + S.runnerWidth / 2 - S.poleRadius;
  for (let i = 0; i < S.poles; i++) {
    const x = -span + (2 * span * i) / (S.poles - 1);
    const y = S.runnerDepth + S.poleRadius;
    parts.push(
      sweep(
        [
          [x, y, S.deckFrom + (i % 2) * 0.04],
          [x, y, S.end - 0.05 - ((i + 1) % 2) * 0.05],
        ],
        { r: S.poleRadius, sides: 6 },
        pole,
      ),
    );
  }
  const merged = mergeGeometries(parts, false);
  for (const p of parts) p.dispose();
  if (!merged) throw new Error('the sledge has no parts');
  return merged;
}
