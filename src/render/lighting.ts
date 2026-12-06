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
 * Nothing here needs the browser.
 */

export type LightLevel = 'low' | 'medium' | 'high';

/** The intensities of the three lights. */
export interface Light {
  readonly hemi: number;
  readonly fill: number;
  readonly env: number;
}

/**
 * The sun's strength, the hemisphere's, the environment's, and the fill that stands in for the
 * environment (as strong as it: the ratio SKY_FILL / ENV, 6.4, is the one the map had before and is
 * kept). The balance: a strong, warm sun and a weaker shade light
 * whose cool part is the hemisphere's sky (art/light.ts tones), so that lit and shaded faces separate
 * clearly while sunlit flat ground is as light as before (step 13a: sun 3.2, hemisphere 0.15,
 * environment 0.5, fill 3.2 had sunlit ground about 1.6 times as light as shaded ground; now about
 * 1.8 times, and walls facing the sun about 1.8 times as light as walls facing away, from 1.5).
 */
export const SUN = 4.0;
export const HEMI = 0.6;
export const ENV = 0.28;
export const SKY_FILL = 2.2;
/** How long the fill and the environment take to change places, seconds. */
export const LIGHT_FADE = 0.6;

/** The light a level settles in: the environment once the sky's picture is there (not at the low level), else the fill. */
export function lightFor(level: LightLevel, skyReady: boolean): Light {
  return level !== 'low' && skyReady ? { hemi: HEMI, fill: 0, env: ENV } : { hemi: HEMI, fill: SKY_FILL, env: 0 };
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
    if (target.hemi === this.target.hemi && target.fill === this.target.fill && target.env === this.target.env && !instant) return;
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
    this.now = { hemi: mix(this.from.hemi, this.target.hemi), fill: mix(this.from.fill, this.target.fill), env: mix(this.from.env, this.target.env) };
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
