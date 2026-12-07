/**
 * What lights the map besides the sun, and how it changes (CONTRIBUTING section 4: nothing flashes;
 * any brightening comes up over at least four tenths of a second).
 *
 * Three lights fill the sun's shade: the hemisphere (sky above, earth below, always the same), the
 * sky's environment (its picture, at the medium and high levels, once it has loaded), and an even
 * fill in the sky's tone that stands in for the environment where it is not there: at the low level
 * always, and at the other levels until the sky's picture has arrived. The fill is as strong as the
 * environment, so the map is lit in its final strength from the first frame it is shown; when the
 * sky arrives, or the level changes, one fades into the other over LIGHT_FADE seconds, also for a
 * player who asks for reduced motion (a change of light is not movement, and a jump would be worse).
 * The low level has a sun and a fill of its own (SUN_LOW, SKY_FILL_LOW), a little stronger, as it
 * settles there for good and has no cast shadow.
 * Nothing here needs the browser.
 */

export type LightLevel = 'low' | 'medium' | 'high';

/** The intensities of the sun and the three lights of the shade. */
export interface Light {
  /** The sun: weaker where the even fill lights the shade (it does not fall off to one side as the sky's picture does). */
  readonly sun: number;
  readonly hemi: number;
  readonly fill: number;
  readonly env: number;
}

/**
 * The sun's strength, the hemisphere's, the environment's, and the fill that stands in for the
 * environment (its strength measured as the environment's: the ratio SKY_FILL / ENV is fixed by
 * `strength`). The balance (step 13a, second round): a strong, warm sun and a weak, cool shade, so
 * that a cast shadow on open ground and a wall turned away from the sun read clearly at every level,
 * with sunlit ground about twice as light as ground in shadow, while the screen as a whole is about
 * as light as before. Where the sky's picture lights the shade (medium and high) the sun is SUN and
 * the shade is the hemisphere and a little environment; where the even fill lights it (the other
 * levels until the sky has arrived) the fill lights faces turned away from the sun as much as those
 * turned to it, so the sun is SUN_FILL_LIT, weaker, to keep the screen as light as before.
 *
 * The low level (step 13b): no shadow map and no sky's picture, so the only thing that tells a face
 * turned to the sun from one turned away is the sun itself, from the south-east as at every level
 * (index.ts places it every frame; before step 13b it was placed only with the shadow map, and at
 * the low level shone straight down, which lit every wall alike). The even fill has no direction, so
 * every face turned away from the sun gets the same light whichever way it faces: no second sun.
 * SUN_LOW and SKY_FILL_LOW are SUN_FILL_LIT and SKY_FILL raised by the same share, so that sunlit
 * walls and roofs are about twice as light as walls turned away (2 to 2.5 times on screen), and the
 * open land, which the sun now meets at a slant, is as light on screen as it was under the overhead
 * sun. The fill's strength (as `strength` counts it) is then a few percent above the other levels',
 * which a change of level fades over LIGHT_FADE like any other.
 */
export const SUN = 5.5;
export const SUN_FILL_LIT = 4.4;
export const HEMI = 0.3;
export const ENV = 0.06;
export const SKY_FILL = 2.3;
/** The low level's sun and fill (see above): SUN_FILL_LIT and SKY_FILL times LOW_RAISE. */
export const LOW_RAISE = 1.24;
export const SUN_LOW = SUN_FILL_LIT * LOW_RAISE;
export const SKY_FILL_LOW = SKY_FILL * LOW_RAISE;
/** How long the fill and the environment take to change places, seconds. */
export const LIGHT_FADE = 0.6;

/** The light a level settles in: the low level's own; else the environment once the sky's picture is there, and the fill until then. */
export function lightFor(level: LightLevel, skyReady: boolean): Light {
  if (level === 'low') return { sun: SUN_LOW, hemi: HEMI, fill: SKY_FILL_LOW, env: 0 };
  return skyReady ? { sun: SUN, hemi: HEMI, fill: 0, env: ENV } : { sun: SUN_FILL_LIT, hemi: HEMI, fill: SKY_FILL, env: 0 };
}

/** How strongly the lights together fill the shade, in the environment's measure (the fill weighs as the environment it stands in for). */
export function strength(l: Light): number {
  return l.hemi + (l.fill * ENV) / SKY_FILL + l.env;
}

/** The lights as they are, moving towards where they settle. */
export class LightFader {
  private from: Light;
  private target: Light;
  private t = 1;
  private now: Light;

  constructor(start: Light) {
    this.from = start;
    this.target = start;
    this.now = start;
  }

  get current(): Light {
    return this.now;
  }

  get settled(): boolean {
    return this.t >= 1;
  }

  /** Sets where the lights go: over LIGHT_FADE seconds from where they are, or at once (`instant`, for a still picture). */
  to(target: Light, instant = false): void {
    if (target.sun === this.target.sun && target.hemi === this.target.hemi && target.fill === this.target.fill && target.env === this.target.env && !instant) return;
    this.from = this.now;
    this.target = target;
    this.t = instant ? 1 : 0;
    if (instant) this.now = target;
  }

  /** Moves on by `dt` seconds; true while still changing. */
  step(dt: number): boolean {
    if (this.t >= 1) return false;
    this.t = Math.min(1, this.t + Math.max(0, dt) / LIGHT_FADE);
    // Smooth at both ends, so neither the start nor the end of the change shows as a step.
    const k = this.t * this.t * (3 - 2 * this.t);
    const mix = (a: number, b: number): number => a + (b - a) * k;
    this.now = { sun: mix(this.from.sun, this.target.sun), hemi: mix(this.from.hemi, this.target.hemi), fill: mix(this.from.fill, this.target.fill), env: mix(this.from.env, this.target.env) };
    return this.t < 1;
  }
}

/** One value that changes by the same kind of fade (the ground's photo detail as it arrives). */
export class Ramp {
  private from: number;
  private target: number;
  private t = 1;
  value: number;

  constructor(start: number) {
    this.from = start;
    this.target = start;
    this.value = start;
  }

  to(target: number, instant = false): void {
    if (target === this.target && !instant) return;
    this.from = this.value;
    this.target = target;
    this.t = instant ? 1 : 0;
    if (instant) this.value = target;
  }

  /** Moves on by `dt` seconds; true while still changing. */
  step(dt: number): boolean {
    if (this.t >= 1) return false;
    this.t = Math.min(1, this.t + Math.max(0, dt) / LIGHT_FADE);
    const k = this.t * this.t * (3 - 2 * this.t);
    this.value = this.from + (this.target - this.from) * k;
    return this.t < 1;
  }
}

/**
 * Shadow softness (the filter's radius in texels of the shadow map): crisp close up, where a texel is
 * a few centimetres and people, jars, doorways and steps should throw clean shadows; soft from the
 * middle zooms out, as before (step 13a). It changes smoothly over the zoom range up to SHADOW_SOFT_UNTIL.
 */
export const SHADOW_SOFT_CLOSE = 1.5;
export const SHADOW_SOFT_FAR = 4;
export const SHADOW_SOFT_UNTIL = 0.4;
/**
 * Bias against shadow acne, in texels of the fitted shadow map: the depth bias, and the normal bias,
 * which grows with the filter's reach. Measured in texels so that, close up, a shadow begins right at
 * a person's feet and a jar's foot and is not shortened (the former fixed normal bias, 0.02 world
 * units or 40 cm, ate most of a jar's shadow and the lower part of everyone's); never more than the
 * former fixed values, never less than a floor that keeps the land's coarse shadow caster
 * (terrain.ts, sunk 0.012 under the land) off the ground it lies under.
 */
export const DEPTH_BIAS_TEXELS = 0.8;
export const NORMAL_BIAS_TEXELS = 1;
export const NORMAL_BIAS_PER_SOFT = 0.5;
export const NORMAL_BIAS_MIN = 0.0025;
export const NORMAL_BIAS_MAX = 0.02;
export const DEPTH_BIAS_MAX = 0.0005;

/**
 * The sun's shadow settings for a fitted shadow map: `texel` is the size of one of its texels on the
 * land (world units), `zoom` the view's zoom (0 closest, 1 farthest), `depthRange` the shadow
 * camera's far minus near (world units). Returns the filter radius (texels), the normal bias (world
 * units) and the depth bias (a share of the depth range, negative as three.js takes it).
 */
export function shadowTuning(texel: number, zoom: number, depthRange: number): { radius: number; normalBias: number; bias: number } {
  const t = Math.min(1, Math.max(0, zoom / SHADOW_SOFT_UNTIL));
  const radius = SHADOW_SOFT_CLOSE + (SHADOW_SOFT_FAR - SHADOW_SOFT_CLOSE) * t * t * (3 - 2 * t);
  const normalBias = Math.min(NORMAL_BIAS_MAX, Math.max(NORMAL_BIAS_MIN, (NORMAL_BIAS_TEXELS + NORMAL_BIAS_PER_SOFT * radius) * Math.max(0, texel)));
  const bias = -Math.min(DEPTH_BIAS_MAX, (DEPTH_BIAS_TEXELS * Math.max(0, texel)) / Math.max(0.01, depthRange));
  return { radius, normalBias, bias };
}
