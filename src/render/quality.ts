/**
 * Quality levels of the map and a cautious guess of the right one for a device. The guess errs low:
 * a phone gets `low`, a tablet `medium`, a desktop with a real graphics chip `high`. A software
 * renderer (no graphics chip, as in headless test browsers) gets `low`. The interface may change the
 * level at any time with `MapView.setQuality`.
 */

export const QUALITY_NAMES = ['low', 'medium', 'high'] as const;
export type QualityName = (typeof QUALITY_NAMES)[number];

export interface Quality {
  readonly name: QualityName;
  /** Side of the sun's shadow map in texels; 0 for no cast shadows. */
  readonly shadowMap: number;
  /** Share of the trees of a full stand that are drawn (the rest are left out, the drawn ones a little fuller). */
  readonly treeShare: number;
  /** Bough masses per tree as a share of the full number, and whether close trees get the finer geometry. */
  readonly treeDetail: 'coarse' | 'fine';
  /** Largest device pixel ratio the canvas is drawn at. */
  readonly pixelRatioCap: number;
  /** The water's slow shimmer (always off for reduced motion and for still pictures). */
  readonly shimmer: boolean;
  /**
   * Whether the mist's slow drift gets frames of its own while mist is in view (a few a second): at the
   * high level only, since mist is in view nearly always and each frame draws the whole map. Without
   * them it drifts only in frames drawn for something else. Always still for reduced motion.
   */
  readonly mistFrames: boolean;
  /** Ground texture: pixels per hex width of the refined colour picture. */
  readonly groundScale: number;
  /** Spacing of the terrain mesh's vertices, world units. */
  readonly meshStep: number;
  /** Whether a sharper picture of the ground is painted round the view when it comes close. */
  readonly closeDetail: boolean;
  /** Multisampling of the canvas (fixed when the map is mounted). */
  readonly antialias: boolean;
  /**
   * Share of the ground's dressing that is drawn: grass patches at this share, the rest (ferns,
   * rocks, old stumps, reeds, pebbles) at its square root.
   */
  readonly groundCover: number;
  // The herds (render/herds.ts).
  /** How many herd animals move at once at most, the nearest in view; the others hold still. */
  readonly herdAnimate: number;
}

export const QUALITIES: Readonly<Record<QualityName, Quality>> = {
  low: { name: 'low', shadowMap: 0, treeShare: 0.6, treeDetail: 'coarse', pixelRatioCap: 1.25, shimmer: false, mistFrames: false, groundScale: 64, meshStep: 0.1, closeDetail: false, antialias: false, groundCover: 0.3, herdAnimate: 4 },
  medium: { name: 'medium', shadowMap: 1024, treeShare: 0.85, treeDetail: 'fine', pixelRatioCap: 1.5, shimmer: true, mistFrames: false, groundScale: 96, meshStep: 0.07, closeDetail: true, antialias: true, groundCover: 0.7, herdAnimate: 8 },
  high: { name: 'high', shadowMap: 2048, treeShare: 1, treeDetail: 'fine', pixelRatioCap: 2, shimmer: true, mistFrames: true, groundScale: 128, meshStep: 0.05, closeDetail: true, antialias: true, groundCover: 1, herdAnimate: 12 },
};

export function isQualityName(value: unknown): value is QualityName {
  return typeof value === 'string' && (QUALITY_NAMES as readonly string[]).includes(value);
}

/** What the guess looks at; read from the browser by `deviceFacts`. */
export interface DeviceFacts {
  /** The graphics renderer's name, if the browser tells it. */
  readonly renderer: string;
  readonly coarsePointer: boolean;
  /** The screen's shorter side in CSS pixels. */
  readonly shortSide: number;
  readonly cores: number;
  /** Device memory in GB, if the browser tells it (0 if not). */
  readonly memory: number;
  readonly maxTexture: number;
}

/** The cautious guess. */
/** Whether the browser draws with a software renderer (no graphics chip): it can afford no animation of the family. */
export function softwareRenderer(f: DeviceFacts): boolean {
  return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(f.renderer);
}

/** A phone held in the hand: a touch screen whose shorter side is under 600 CSS pixels (an iPad in Slide Over has a wide screen and is none). The sound uses it too. */
export function isPhoneFacts(f: DeviceFacts): boolean {
  return f.coarsePointer && f.shortSide < 600;
}

export function guessQuality(f: DeviceFacts): QualityName {
  if (softwareRenderer(f)) return 'low';
  if (f.maxTexture > 0 && f.maxTexture < 4096) return 'low';
  if (isPhoneFacts(f)) return 'low';
  if (f.memory > 0 && f.memory <= 3) return 'low';
  if (f.coarsePointer) return 'medium';
  if ((f.cores > 0 && f.cores <= 4) || (f.memory > 0 && f.memory <= 4)) return 'medium';
  if (/intel|mali|adreno|powervr/i.test(f.renderer) && !/arc/i.test(f.renderer)) return 'medium';
  return 'high';
}
