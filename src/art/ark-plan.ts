/**
 * The schematic of the ark that follows the design values, as SVG text (the build-design screen).
 *
 * It is a pure function of the design values and the palette. It draws no words: the screen puts its
 * labels beside the picture as DOM elements.
 *
 * The picture is an axonometric cutaway of a long box (flat bottom, square corners, no keel, no bow,
 * no rudder, no sail), seen from the left and in front and above. The near long wall is taken away on
 * its left part and the roof is lifted off there, so that the decks and the compartments can be seen.
 *
 * Cross shapes (CONTRIBUTING section 3). Every drawn line runs along one of three directions: the
 * length, the width or the height of the box. The three are projected so that no two of them are
 * within `ARK_MIN_FROM_RIGHT_ANGLE` (20) degrees of a right angle on screen, so wherever two lines meet, they meet at a slant and
 * never as a plus or an upright T. Besides that:
 *  - the partitions of one level stand halfway between those of the level above and below, so that no
 *    line runs on through a deck and makes a plus;
 *  - a partition stops at the deck it stands on and at the deck above it, and never crosses one; it also stops
 *    short of the deck's near edge, so that no line of it ends on a line of the deck;
 *  - the posts under the roof stand at its two ends only, never under the middle of a beam;
 *  - the person and the tree are filled shapes with no drawn outline, the person has no arms, and the
 *    tree's trunk does not cross a line of the ground (the ground has no outline either).
 * `segments` lists every outlined edge, in the drawing's own units, so that a test can check all of it.
 *
 * Nothing in the picture tells which option is the commanded one: an unset value is drawn as absent
 * (or, for the size of the hull, as a faded stand-in that equals none of the options).
 */
import type { DesignValues } from '../sim/index.ts';
import { PALETTE, cssColour } from './palette.ts';

export interface Segment {
  readonly x1: number;
  readonly y1: number;
  readonly x2: number;
  readonly y2: number;
}

export interface ArkPlan {
  /** x, y, width, height of the drawing's view box; the same for every design, so that sizes can be compared. */
  readonly viewBox: readonly [number, number, number, number];
  readonly svg: string;
  /** Every outlined edge of the drawing. */
  readonly segments: readonly Segment[];
}

type Pt = readonly [number, number];
type V3 = readonly [number, number, number];

/** Screen direction of the length (rising a little to the right), the width (receding to the upper left) and the height. */
/** The three directions of the drawing on screen, in degrees (0 = to the right, up is positive, taken modulo 180). */
export const ARK_AXES = { length: 22, width: 140, height: 90 } as const;
/** No two of the three directions come nearer than this to a right angle, in degrees. */
export const ARK_MIN_FROM_RIGHT_ANGLE = 20;
const LENGTH_ANGLE = (ARK_AXES.length * Math.PI) / 180;
const WIDTH_ANGLE = ((180 - ARK_AXES.width) * Math.PI) / 180;
const EX: Pt = [Math.cos(LENGTH_ANGLE), -Math.sin(LENGTH_ANGLE)];
const EY: Pt = [-Math.cos(WIDTH_ANGLE), -Math.sin(WIDTH_ANGLE)];

/** One cubit is one unit of the drawing. */
function project(p: V3): Pt {
  return [p[0] * EX[0] + p[1] * EY[0], p[0] * EX[1] + p[1] * EY[1] - p[2]];
}

interface Face {
  readonly pts: readonly Pt[];
  readonly fill: string;
  readonly stroke: string | null;
}
interface Line {
  readonly a: Pt;
  readonly b: Pt;
  readonly stroke: string;
}
interface Blob {
  readonly cx: number;
  readonly cy: number;
  readonly rx: number;
  readonly ry: number;
  readonly fill: string;
}

/** Stand-ins for a hull size that is not set. They equal none of the options, and the hull is drawn faded. */
const STAND_IN = { length: 270, width: 45, height: 25 } as const;

/** The largest design, whose drawing fixes the view box. */
const LARGEST: DesignValues = {
  hull_material: 'any_wood',
  hull_length: 350,
  hull_width: 60,
  hull_height: 40,
  deck_count: 4,
  compartments_layout: 'compartments',
  coating_sides: 'both',
  window_gap: 3,
  door_position: 'top',
};

const colour = {
  ground: cssColour(PALETTE.meadow.light),
  line: cssColour(PALETTE.ink.base),
  wallOut: cssColour(PALETTE.wood.base),
  wallIn: cssColour(PALETTE.wood.shade),
  floor: cssColour(PALETTE.wood.light),
  slabTop: cssColour(PALETTE.wood.pale),
  slabFront: cssColour(PALETTE.wood.shade),
  partition: cssColour(PALETTE.wood.base),
  roofNear: cssColour(PALETTE.roof.light),
  roofFar: cssColour(PALETTE.roof.base),
  roofCut: cssColour(PALETTE.roof.shade),
  light: cssColour(PALETTE.sky.pale),
  opening: cssColour(PALETTE.dusk.light),
  tarOut: cssColour(PALETTE.tar.pale),
  tarIn: cssColour(PALETTE.tar.light),
  tarLine: cssColour(PALETTE.paper.base),
  tarFloor: cssColour(PALETTE.tar.base),
  garment: cssColour(PALETTE.earth.deep),
  head: cssColour(PALETTE.wood.deep),
  trunk: cssColour(PALETTE.bark.base),
  crown: cssColour(PALETTE.forestFloor.light),
  crownShade: cssColour(PALETTE.forestFloor.base),
};

function number(value: unknown): number | null {
  return typeof value === 'number' ? value : null;
}

interface Scene {
  faces: Face[];
  lines: Line[];
  blobs: Blob[];
  ghost: boolean;
}

function buildScene(design: DesignValues): Scene {
  const hullSet = ['hull_length', 'hull_width', 'hull_height'].every((id) => number(design[id as keyof DesignValues]) !== null);
  const L = number(design.hull_length) ?? STAND_IN.length;
  const W = number(design.hull_width) ?? STAND_IN.width;
  const H = number(design.hull_height) ?? STAND_IN.height;
  const decks = Math.max(1, number(design.deck_count) ?? 1);
  const holds = design.compartments_layout === 'compartments';
  const coating = design.coating_sides;
  const inner = coating === 'inside' || coating === 'both';
  const outer = coating === 'outside' || coating === 'both';
  const gap = number(design.window_gap) ?? 0;
  const door = design.door_position;

  const faces: Face[] = [];
  const lines: Line[] = [];
  const blobs: Blob[] = [];
  const edge = colour.line;
  const outLine = outer ? colour.tarLine : edge;
  const inLine = inner ? colour.tarLine : edge;
  const face = (pts: readonly V3[], fill: string, stroke: string | null = edge): void => {
    faces.push({ pts: pts.map(project), fill, stroke });
  };

  const floorTop = 1;
  const slab = 1.5;
  /** Where the cutaway ends: left of it the near wall is taken away and the roof is lifted off. */
  const cut = Math.round(L * 0.42);

  // The ground, with no outline.
  face(
    [
      [-88, -30, 0],
      [L + 8, -30, 0],
      [L + 8, W + 10, 0],
      [-88, W + 10, 0],
    ],
    colour.ground,
    null,
  );

  // The far wall and the right end wall, seen from inside.
  face(
    [
      [0, W, floorTop],
      [L, W, floorTop],
      [L, W, H],
      [0, W, H],
    ],
    inner ? colour.tarIn : colour.wallIn,
    inLine,
  );
  face(
    [
      [L, 0, floorTop],
      [L, W, floorTop],
      [L, W, H],
      [L, 0, H],
    ],
    inner ? colour.tarIn : colour.wallIn,
    inLine,
  );
  // The floor.
  face(
    [
      [0, 0, floorTop],
      [L, 0, floorTop],
      [L, W, floorTop],
      [0, W, floorTop],
    ],
    inner ? colour.tarFloor : colour.floor,
    inLine,
  );

  // The levels, from the floor up. A deck above the first is a slab; the partitions of a level stand on its floor.
  const levelHeight = (H - floorTop) / decks;
  const spacing = 24;
  const inset = 3;
  for (let k = 0; k < decks; k++) {
    const z0 = floorTop + k * levelHeight;
    if (k >= 1) {
      face(
        [
          [0, 0, z0],
          [L, 0, z0],
          [L, W, z0],
          [0, W, z0],
        ],
        colour.slabTop,
      );
      face(
        [
          [0, 0, z0 - slab],
          [L, 0, z0 - slab],
          [L, 0, z0],
          [0, 0, z0],
        ],
        colour.slabFront,
      );
    }
    if (holds) {
      // Each level's partitions stand halfway between those of the level below, from the far end to the near end.
      const offset = (k % 2) * (spacing / 2);
      const at: number[] = [];
      for (let x = spacing / 2 + offset; x < cut - 6; x += spacing) at.push(x);
      const top = z0 + levelHeight - (k < decks - 1 ? slab : 0);
      for (const x of at.reverse()) {
        // A partition stops three cubits short of the near edge of the deck, so that its edge never ends on the deck's own line.
        face(
          [
            [x, inset, z0],
            [x, W, z0],
            [x, W, top],
            [x, inset, top],
          ],
          colour.partition,
        );
      }
    }
  }

  // The left end wall, seen from outside.
  face(
    [
      [0, 0, 0],
      [0, W, 0],
      [0, W, H],
      [0, 0, H],
    ],
    outer ? colour.tarOut : colour.wallOut,
    outLine,
  );
  if (door === 'end') {
    face(
      [
        [0, W / 2 - 5, 0],
        [0, W / 2 + 5, 0],
        [0, W / 2 + 5, 14],
        [0, W / 2 - 5, 14],
      ],
      colour.opening,
      outLine,
    );
  }

  // The near wall, from the cut to the right end, seen from outside.
  face(
    [
      [cut, 0, 0],
      [L, 0, 0],
      [L, 0, H],
      [cut, 0, H],
    ],
    outer ? colour.tarOut : colour.wallOut,
    outLine,
  );
  if (door === 'side') {
    const x = cut + (L - cut) * 0.55;
    face(
      [
        [x, 0, 0],
        [x + 10, 0, 0],
        [x + 10, 0, 14],
        [x, 0, 14],
      ],
      colour.opening,
      outLine,
    );
  }

  // The window: a gap along the top of the walls, under the roof, held up by a post at each end of it.
  const eave = H + gap;
  if (gap > 0) {
    face(
      [
        [cut, 0, H],
        [L, 0, H],
        [L, 0, eave],
        [cut, 0, eave],
      ],
      colour.light,
      null,
    );
    for (const x of [cut, L]) lines.push({ a: project([x, 0, H]), b: project([x, 0, eave]), stroke: edge });
  }

  // The roof rises one cubit towards the middle. It is drawn from the cut to the right end.
  const rise = 1;
  const roofThick = 1.2;
  const ridge = eave + rise;
  const roofOut = outer ? colour.tarOut : colour.roofNear;
  face(
    [
      [cut, W, eave],
      [L, W, eave],
      [L, W / 2, ridge],
      [cut, W / 2, ridge],
    ],
    outer ? colour.tarOut : colour.roofFar,
    outLine,
  );
  face(
    [
      [cut, W / 2, ridge],
      [L, W / 2, ridge],
      [L, 0, eave],
      [cut, 0, eave],
    ],
    roofOut,
    outLine,
  );
  face(
    [
      [cut, 0, eave],
      [cut, W / 2, ridge],
      [cut, W, eave],
      [cut, W, eave - roofThick],
      [cut, W / 2, ridge - roofThick],
      [cut, 0, eave - roofThick],
    ],
    colour.roofCut,
  );
  face(
    [
      [cut, 0, eave - roofThick],
      [L, 0, eave - roofThick],
      [L, 0, eave],
      [cut, 0, eave],
    ],
    outer ? colour.tarOut : colour.roofCut,
    outLine,
  );
  if (door === 'top') {
    const x = cut + (L - cut) * 0.5;
    const y0 = W * 0.08;
    const y1 = W * 0.4;
    const z = (y: number): number => eave + ((y / (W / 2)) * rise);
    face(
      [
        [x, y0, z(y0)],
        [x + 10, y0, z(y0)],
        [x + 10, y1, z(y1)],
        [x, y1, z(y1)],
      ],
      colour.opening,
      outLine,
    );
  }

  // A person and a tree beside the ark, to show its size: filled shapes with no outline. The person is
  // 3.9 cubits tall (about 1.7 m) and stands with the arms down.
  const [px, py] = project([-30, -20, 0]);
  const garment: Pt[] = [
    [px - 0.75, py],
    [px + 0.75, py],
    [px + 0.45, py - 3.2],
    [px - 0.45, py - 3.2],
  ];
  const head: Pt[] = [
    [px - 0.36, py - 3.2],
    [px + 0.36, py - 3.2],
    [px + 0.36, py - 3.9],
    [px - 0.36, py - 3.9],
  ];
  faces.push({ pts: garment, fill: colour.garment, stroke: null }, { pts: head, fill: colour.head, stroke: null });
  const [tx, ty] = project([-72, -6, 0]);
  faces.push({
    pts: [
      [tx - 1.1, ty],
      [tx + 1.1, ty],
      [tx + 0.7, ty - 10],
      [tx - 0.7, ty - 10],
    ],
    fill: colour.trunk,
    stroke: null,
  });
  blobs.push(
    { cx: tx - 4.5, cy: ty - 13, rx: 7, ry: 5.5, fill: colour.crownShade },
    { cx: tx + 4.5, cy: ty - 14, rx: 7.5, ry: 6, fill: colour.crownShade },
    { cx: tx, cy: ty - 17.5, rx: 8, ry: 6.5, fill: colour.crown },
  );

  return { faces, lines, blobs, ghost: !hullSet };
}

const f = (n: number): string => String(Math.round(n * 100) / 100);

function toSegments(scene: Scene): Segment[] {
  const out: Segment[] = [];
  for (const face of scene.faces) {
    if (face.stroke === null) continue;
    const n = face.pts.length;
    for (let i = 0; i < n; i++) {
      const a = face.pts[i] as Pt;
      const b = face.pts[(i + 1) % n] as Pt;
      out.push({ x1: a[0], y1: a[1], x2: b[0], y2: b[1] });
    }
  }
  for (const line of scene.lines) out.push({ x1: line.a[0], y1: line.a[1], x2: line.b[0], y2: line.b[1] });
  return out;
}

function bounds(scene: Scene): { x0: number; y0: number; x1: number; y1: number } {
  let x0 = Infinity;
  let y0 = Infinity;
  let x1 = -Infinity;
  let y1 = -Infinity;
  const take = (x: number, y: number): void => {
    x0 = Math.min(x0, x);
    y0 = Math.min(y0, y);
    x1 = Math.max(x1, x);
    y1 = Math.max(y1, y);
  };
  for (const face of scene.faces) for (const p of face.pts) take(p[0], p[1]);
  for (const b of scene.blobs) {
    take(b.cx - b.rx, b.cy - b.ry);
    take(b.cx + b.rx, b.cy + b.ry);
  }
  return { x0, y0, x1, y1 };
}

const VIEW_BOX: readonly [number, number, number, number] = (() => {
  const b = bounds(buildScene(LARGEST));
  const margin = 4;
  return [Math.floor(b.x0 - margin), Math.floor(b.y0 - margin), Math.ceil(b.x1 - b.x0 + 2 * margin), Math.ceil(b.y1 - b.y0 + 2 * margin)] as const;
})();

/** The drawing of the ark for these design values. A value that is not set is drawn as absent. */
export function arkPlan(design: DesignValues): ArkPlan {
  const scene = buildScene(design);
  const parts: string[] = [];
  for (const face of scene.faces) {
    const points = face.pts.map((p) => `${f(p[0])},${f(p[1])}`).join(' ');
    const stroke = face.stroke === null ? 'stroke="none"' : `stroke="${face.stroke}" stroke-width="1" stroke-linejoin="round" vector-effect="non-scaling-stroke"`;
    parts.push(`<polygon points="${points}" fill="${face.fill}" ${stroke}/>`);
  }
  for (const line of scene.lines) {
    parts.push(
      `<line x1="${f(line.a[0])}" y1="${f(line.a[1])}" x2="${f(line.b[0])}" y2="${f(line.b[1])}" stroke="${line.stroke}" stroke-width="1" vector-effect="non-scaling-stroke"/>`,
    );
  }
  for (const blob of scene.blobs) {
    parts.push(`<ellipse cx="${f(blob.cx)}" cy="${f(blob.cy)}" rx="${f(blob.rx)}" ry="${f(blob.ry)}" fill="${blob.fill}"/>`);
  }
  const [x, y, w, h] = VIEW_BOX;
  // A hull whose size is not (fully) set is drawn faded, with the ground, the person and the tree.
  const svg =
    `<svg xmlns="http://www.w3.org/2000/svg" class="ark-plan" viewBox="${x} ${y} ${w} ${h}" preserveAspectRatio="xMidYMid meet" aria-hidden="true" focusable="false">` +
    `<g${scene.ghost ? ' opacity="0.5"' : ''}>${parts.join('')}</g></svg>`;
  return { viewBox: VIEW_BOX, svg, segments: toSegments(scene) };
}
