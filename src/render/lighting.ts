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

/** The hemisphere's strength, the environment's, and the fill that stands in for the environment (as strong as it). */
export const HEMI = 0.15;
export const ENV = 0.5;
export const SKY_FILL = 3.2;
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
