import { describe, expect, it } from 'vitest';
import { ENV, HEMI, LIGHT_FADE, LightFader, lightFor, Ramp, SKY_FILL, strength } from '../../../src/render/lighting.ts';
import type { Light, LightLevel } from '../../../src/render/lighting.ts';

/** How much the light may rise from one frame to the next, as a share of what it was. */
const SMALL_SHARE = 0.02;

/**
 * The lights frame by frame, as the map drives them (index.ts: settles on lightFor(level, sky) when the
 * sky arrives or the level changes, steps every frame): with the sky arriving late or never, and a
 * change of level on the way.
 */
function run(levels: readonly LightLevel[], skyAt: number | null, changeAt: number, dt: number): { frames: Light[]; level: LightLevel; sky: boolean } {
  let level = levels[0] as LightLevel;
  let sky = false;
  const lights = new LightFader(lightFor(level, false));
  const frames: Light[] = [lights.current];
  for (let f = 1; f < 400; f++) {
    if (skyAt !== null && f === skyAt && level !== 'low') {
      sky = true;
      lights.to(lightFor(level, sky));
    }
    if (f === changeAt && levels[1]) {
      level = levels[1];
      // A level that uses the sky has it once it was loaded (or loads it: it arrives at skyAt + 60).
      lights.to(lightFor(level, sky));
    }
    if (skyAt !== null && f === changeAt + 60 && level !== 'low' && !sky) {
      sky = true;
      lights.to(lightFor(level, sky));
    }
    lights.step(dt);
    frames.push(lights.current);
  }
  return { frames, level, sky };
}

describe('the light never steps (lighting.ts, CONTRIBUTING section 4)', () => {
  const levels: LightLevel[] = ['low', 'medium', 'high'];
  const cases: { name: string; levels: LightLevel[] }[] = [
    ...levels.map((l) => ({ name: l, levels: [l] })),
    ...levels.flatMap((a) => levels.filter((b) => b !== a).map((b) => ({ name: `${a} then ${b}`, levels: [a, b] }))),
  ];

  it('is in its final strength from the first frame, at every level, whether the sky comes or not', () => {
    for (const level of levels) {
      expect(strength(lightFor(level, false))).toBeCloseTo(strength(lightFor(level, true)), 9);
      expect(strength(lightFor(level, false))).toBeCloseTo(HEMI + ENV, 9);
    }
    // The fill stands in for the environment, as strong as it.
    expect(strength({ hemi: 0, fill: SKY_FILL, env: 0 })).toBeCloseTo(ENV, 9);
  });

  for (const c of cases) {
    for (const skyAt of [null, 40, 200]) {
      for (const dt of [1 / 60, 1 / 20, 0.1]) {
        it(`${c.name}, the sky ${skyAt === null ? 'never coming' : `coming at frame ${skyAt}`}, ${Math.round(1 / dt)} frames a second`, () => {
          const { frames, level, sky } = run(c.levels, skyAt, 150, dt);
          for (let i = 1; i < frames.length; i++) {
            const a = frames[i - 1] as Light;
            const b = frames[i] as Light;
            // The sum of what lights the shade never rises by more than a small share.
            expect(strength(b) - strength(a)).toBeLessThanOrEqual(strength(a) * SMALL_SHARE);
            // Each light changes over the fade, never at once: at most its whole change times dt / LIGHT_FADE, times the ease's steepest slope.
            for (const k of ['hemi', 'fill', 'env'] as const) {
              const whole = k === 'fill' ? SKY_FILL : k === 'env' ? ENV : HEMI;
              expect(Math.abs(b[k] - a[k])).toBeLessThanOrEqual((whole * 1.5 * dt) / LIGHT_FADE + 1e-9);
            }
          }
          // In the end exactly the light a fresh start at the last level has.
          expect(frames[frames.length - 1]).toEqual(lightFor(level, sky));
        });
      }
    }
  }

  it('fades the ground’s photo detail in the same way', () => {
    const r = new Ramp(0);
    r.to(1);
    let last = 0;
    let steps = 0;
    while (r.step(1 / 60)) {
      expect(r.value - last).toBeLessThanOrEqual((1.5 / 60) / LIGHT_FADE + 1e-9);
      last = r.value;
      steps++;
    }
    expect(steps).toBeGreaterThanOrEqual(Math.floor(0.4 * 60) - 1);
    expect(r.value).toBe(1);
  });

  it('takes at least four tenths of a second', () => {
    expect(LIGHT_FADE).toBeGreaterThanOrEqual(0.4);
  });
});
