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

import { BOUNCE_TONE, SKY_FILL_TONE, SKY_SHADE_TONE, SUN_TONE } from '../art/light.ts';
import { PALETTE, srgbToLinear } from '../art/palette.ts';
import type { Rgb } from '../art/palette.ts';

export type LightLevel = 'low' | 'medium' | 'high';

/** The intensities of the sun and the three lights of the shade. */
export interface Light {
  readonly sun: number;
  readonly hemi: number;
  readonly fill: number;
  readonly env: number;
}

/**
 * The balance (step 27). The hemisphere is the sky that lights the shade: a face turned from the sun
 * keeps its colour and its detail, clearly darker than in the sun and cooler, as the sky lights it and
 * the sun is warm. With the sun and the sky's picture it was tuned (steps 13a and 13b) for a camera
 * that looked north, with the sun behind it; the view turns since step 26k, and half the world was
 * seen as silhouettes. The cause, measured in step 27 (`docs/progress.md`; L* of named patches at 1440 × 900,
 * high, still): a face turned from the sun was lit by the hemisphere at 0.3 and the sky's picture at 0.06
 * only, about a fifteenth of what the sun gives a lit wall, which left a plastered wall in shade at
 * about L* 3 against 27 in the sun; the sky's picture at 0.06 gives a wall turned from the sun about a
 * fiftieth of the light the even fill gave at 2.3, which `strength` counted as equal; and the shadow's
 * intensity of 0.8, which leaves a fifth of the sun in a cast shadow, never reaches a face turned away.
 *
 * Now: the sun a little weaker and the hemisphere about four times stronger, so that a sunlit face is
 * as light as before (within about one L*) and a face turned away gets about a quarter to a third of
 * a sunlit wall's light; a cast shadow is lit by the sky alone (index.ts sets the shadow's intensity to
 * SHADOW_INTENSITY), as a turned face is, and reads as clearly as before. The fill stands in for the
 * sky's picture at the picture's true strength (ENV_WALL against FILL_WALL), so it is small, and the
 * sun is the same with the fill as with the picture. The low level has the same lights with its own
 * fill, a little stronger (it settles there for good and has no cast shadow), and is lit as the others
 * are: its screen is made as light as it was by the exposure (EXPOSURE_LOW), which changes nothing
 * in the balance of light and shade.
 */
export const SUN = 4.25;
/**
 * The hemisphere's strength. Round 2 of step 27 gave the sky and the bounce darker tones (art/light.ts
 * SKY_SHADE_TONE and BOUNCE_TONE, luma 0.30 and 0.13 against 0.77 and 0.29 before); this strength keeps
 * a wall turned from the sun as light as before (HEMI x HEMI_WALL as with 1.27 and the old tones), and the
 * sky's own share, which lights a cast shadow on open land, within about 5 %.
 */
export const HEMI = 3.15;
export const ENV = 0.06;
/** The share of the sun a cast shadow takes away: all of it, so a cast shadow is lit by the sky as a face turned from the sun is. */
export const SHADOW_INTENSITY = 1;

/**
 * How much more of the sky's light needles and leaf cards take than a solid surface (shaders.ts
 * TEVAH_FOLIAGE, FOLIAGE_GLSL): light passes between and through them, so a crown's side turned from the
 * sun and the inside of a stand of trees stay green instead of going black (step 27). The conifers' bark
 * takes it too: a trunk stands inside the crowns' shade, where the light between the trees reaches it (the
 * trunks were the larger part of what stayed under L* 8 in a stand of trees). The extra share comes in the
 * foliage's own colour as the sun shows it, not in the sky's blue-grey (FOLIAGE_TINT, `foliageExtra`), and
 * falls where the sun does not: a face turned to the sun or lit by it takes FOLIAGE_LIT of it (none), one
 * turned away and in shade all of it. With the extra in the sky's tone on every face (step 27, round 2)
 * the crowns facing north went pale and dusty. At 2 the share of a stand of trees under L* 8 is 2 to 3 %
 * (7 to 12 % without the extra) and the sunlit crowns are within 3 L* of how they were before step 27,
 * measured in step 27 (`docs/progress.md`).
 */
export const FOLIAGE_SKY = 2;
/** The share of the foliage's extra light (FOLIAGE_SKY) that a face turned to the sun, or lit by it fully, still takes. */
export const FOLIAGE_LIT = 0;

/** A palette tone in linear light. */
const linear = (c: Rgb): [number, number, number] => [srgbToLinear(((c >> 16) & 255) / 255), srgbToLinear(((c >> 8) & 255) / 255), srgbToLinear((c & 255) / 255)];
/**
 * The light the foliage's extra share comes in (linear, only its colour counts): the sun's tone, so that a
 * crown's shaded side keeps the hue and chroma its sunlit side has; for the bark under the crowns the sun's
 * tone through the needles (PALETTE.needle), as light that came through them.
 */
export const FOLIAGE_TINT: readonly [number, number, number] = linear(SUN_TONE);
export const FOLIAGE_TINT_UNDER: readonly [number, number, number] = linear(SUN_TONE).map((x, i) => x * (linear(PALETTE.needle.base)[i] as number)) as [number, number, number];

/**
 * The foliage's extra light (shaders.ts FOLIAGE_GLSL, the same worked out here for the tests), linear:
 * `albedo` the foliage's colour, `indirect` the light it gives back from the sky (irradiance times albedo
 * over pi), `toSun` how much the face is turned to the sun and lit by it (0 to 1; the shader takes the
 * larger of the face's cosine to the sun and its share of the sun's full light). The extra has the luma
 * of (FOLIAGE_SKY - 1) times `indirect`, less towards the sun, and the colour of `albedo` under `tint`.
 */
export function foliageExtra(albedo: readonly number[], indirect: readonly number[], toSun: number, tint: readonly number[] = FOLIAGE_TINT): number[] {
  const luma = (c: readonly number[]): number => 0.2126 * (c[0] as number) + 0.7152 * (c[1] as number) + 0.0722 * (c[2] as number);
  const t = albedo.map((a, i) => Math.max(a, 1e-4) * (tint[i] as number));
  const w = 1 + (FOLIAGE_LIT - 1) * Math.min(1, Math.max(0, toSun));
  const k = ((FOLIAGE_SKY - 1) * w * luma(indirect)) / luma(t);
  return t.map((x) => x * k);
}

/** A palette colour's luminance in linear light. */
function lumaOf(c: Rgb): number {
  const ch = (s: number): number => srgbToLinear(((c >> s) & 0xff) / 255);
  return 0.2126 * ch(16) + 0.7152 * ch(8) + 0.0722 * ch(0);
}

/**
 * What one unit of each light gives a wall turned from the sun, as three.js adds it up (the Lambert
 * term's 1 / π included; times the surface's own colour): the hemisphere half sky, half earth; the
 * fill its tone; and the sky's picture its cosine-weighted mean on such a wall, ENV_WALL, measured on
 * the picture with its sun tamed as assets.ts tames it (sky-light.test.ts holds the number to the file).
 */
export const HEMI_WALL = (lumaOf(SKY_SHADE_TONE) + lumaOf(BOUNCE_TONE)) / 2 / Math.PI;
export const FILL_WALL = lumaOf(SKY_FILL_TONE) / Math.PI;
export const ENV_WALL = 0.2;
/** The fill that stands in for the sky's picture: as strong on a wall turned from the sun. */
export const SKY_FILL = (ENV * ENV_WALL) / FILL_WALL;
/** The low level's own fill: SKY_FILL raised by LOW_RAISE. */
export const LOW_RAISE = 1.24;
export const SKY_FILL_LOW = SKY_FILL * LOW_RAISE;
/** The tone mapping's exposure, and the low level's, under which its screen is as light as it was before step 27. */
export const EXPOSURE = 0.88;
export const EXPOSURE_LOW = 1.45;

/** The light a level settles in: the low level's own; else the environment once the sky's picture is there, and the fill until then. */
export function lightFor(level: LightLevel, skyReady: boolean): Light {
  if (level === 'low') return { sun: SUN, hemi: HEMI, fill: SKY_FILL_LOW, env: 0 };
  return skyReady ? { sun: SUN, hemi: HEMI, fill: 0, env: ENV } : { sun: SUN, hemi: HEMI, fill: SKY_FILL, env: 0 };
}

/** The exposure a level settles in. */
export function exposureFor(level: LightLevel): number {
  return level === 'low' ? EXPOSURE_LOW : EXPOSURE;
}

/** How strongly the lights together fill the shade: the light they give a wall turned from the sun (times its own colour). */
export function strength(l: Light): number {
  return l.hemi * HEMI_WALL + l.fill * FILL_WALL + l.env * ENV_WALL;
}

/** How long the fill and the environment take to change places, seconds. */
export const LIGHT_FADE = 0.6;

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
