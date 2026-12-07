import { describe, expect, it } from 'vitest';
import { DEPTH_BIAS_MAX, ENV, HEMI, LIGHT_FADE, LightFader, lightFor, NORMAL_BIAS_MAX, NORMAL_BIAS_MIN, Ramp, shadowTuning, SHADOW_SOFT_CLOSE, SHADOW_SOFT_FAR, SKY_FILL, SKY_FILL_LOW, strength, SUN, SUN_FILL_LIT, SUN_LOW } from '../../../src/render/lighting.ts';
import type { Light, LightLevel } from '../../../src/render/lighting.ts';
import { BOUNCE_TONE, SKY_SHADE_TONE, SUN_FROM, SUN_TONE } from '../../../src/art/light.ts';
import { PALETTE, srgbToLinear } from '../../../src/art/palette.ts';
import type { Rgb } from '../../../src/art/palette.ts';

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
    for (const level of levels) expect(strength(lightFor(level, false))).toBeCloseTo(strength(lightFor(level, true)), 9);
    for (const level of ['medium', 'high'] as const) expect(strength(lightFor(level, false))).toBeCloseTo(HEMI + ENV, 9);
    // The low level never takes the sky's picture: one light from the first frame on.
    expect(lightFor('low', true)).toEqual(lightFor('low', false));
    // Its fill is a little stronger (lighting.ts, step 13b), never so much that a change of level rises by more
    // than 2 % in a frame at 10 frames a second (the browser test of map-heavy.spec.ts, which would allow
    // up to about 8 % in all); this test holds it under 5 %.
    const low = strength(lightFor('low', false));
    expect(low).toBeGreaterThanOrEqual(HEMI + ENV);
    expect(low / (HEMI + ENV)).toBeLessThan(1.05);
    // The fill stands in for the environment, as strong as it.
    expect(strength({ sun: 0, hemi: 0, fill: SKY_FILL, env: 0 })).toBeCloseTo(ENV, 9);
  });

  // Every light a level settles in: the largest change of each light between two of them.
  const settled = levels.flatMap((l) => [lightFor(l, false), lightFor(l, true)]);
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
            for (const k of ['sun', 'hemi', 'fill', 'env'] as const) {
              const whole = Math.max(...settled.map((x) => x[k])) - Math.min(...settled.map((x) => x[k]));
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

/** A palette colour in linear light. */
const lin = (c: Rgb): [number, number, number] => [srgbToLinear(((c >> 16) & 255) / 255), srgbToLinear(((c >> 8) & 255) / 255), srgbToLinear((c & 255) / 255)];
const luma = (c: readonly number[]): number => 0.2126 * (c[0] as number) + 0.7152 * (c[1] as number) + 0.0722 * (c[2] as number);

/**
 * The light a face with normal (east, up, south) gets at the low level, as three.js adds it up: the
 * sun by the angle to it, the even fill, the hemisphere between its earth and its sky tone. The
 * fill's tone is the one index.ts gives it (the pale sky a quarter of the way to paper), the
 * strengths those the low level settles in (`lightFor`).
 */
function lowLight(n: { east: number; up: number; south: number }): [number, number, number] {
  const l = Math.hypot(SUN_FROM.east, SUN_FROM.up, SUN_FROM.south);
  const cos = Math.max(0, (n.east * SUN_FROM.east + n.up * SUN_FROM.up + n.south * SUN_FROM.south) / l);
  const sun = lin(SUN_TONE);
  const pale = lin(PALETTE.sky.pale);
  const paper = lin(PALETTE.paper.base);
  const fill = pale.map((v, i) => v + ((paper[i] as number) - v) * 0.25);
  const at = lightFor('low', false);
  const w = 0.5 * n.up + 0.5;
  const sky = lin(SKY_SHADE_TONE);
  const bounce = lin(BOUNCE_TONE);
  return [0, 1, 2].map((i) => (sun[i] as number) * at.sun * cos + (fill[i] as number) * at.fill + ((bounce[i] as number) + ((sky[i] as number) - (bounce[i] as number)) * w) * at.hemi) as [number, number, number];
}

describe('a warm sun and a cool shade (art/light.ts, step 13a)', () => {
  it('takes its colours from the palette: the sun warm, the sky in the shade cool', () => {
    const sun = lin(SUN_TONE);
    const sky = lin(SKY_SHADE_TONE);
    expect(sun[0]).toBeGreaterThan(sun[2]);
    expect(sky[2]).toBeGreaterThan(sky[0]);
  });

  it('separates lit and shaded faces at the low level, by how light they are and by their colour, with no cast shadow at all', () => {
    const lit = lowLight({ east: 0, up: 0, south: 1 });
    const away = lowLight({ east: 0, up: 0, south: -1 });
    const top = lowLight({ east: 0, up: 1, south: 0 });
    // A wall facing the sun is about twice as light as one facing away, a roof a little more (step 13b: 2 to 2.5).
    expect(luma(lit) / luma(away)).toBeGreaterThan(1.8);
    expect(luma(lit) / luma(away)).toBeLessThan(2.5);
    expect(luma(top) / luma(away)).toBeGreaterThan(1.9);
    expect(luma(top) / luma(away)).toBeLessThan(2.5);
    // The face in the sun is warmer (less blue for its red) than the face in the shade.
    expect(lit[2] / lit[0]).toBeLessThan((away[2] / away[0]) * 0.85);
    // And the shade is never dark: the sky lights it with more than a third of what lights the ground.
    expect(luma(away) / luma(top)).toBeGreaterThan(0.35);
  });

  it('has one sun at the low level: every face turned away from it gets the same light, whichever way it faces', () => {
    const away = [
      { east: 0, up: 0, south: -1 },
      { east: -1, up: 0, south: 0 },
      { east: -Math.SQRT1_2, up: 0, south: -Math.SQRT1_2 },
    ].map((n) => luma(lowLight(n)));
    for (const a of away) expect(a).toBeCloseTo(away[0] as number, 9);
    // Every face the sun reaches is lighter than all of them.
    for (const n of [
      { east: 1, up: 0, south: 0 },
      { east: 0, up: 0, south: 1 },
      { east: 0, up: 1, south: 0 },
      { east: -0.3, up: 0.9, south: -0.3 },
    ])
      expect(luma(lowLight(n))).toBeGreaterThan(away[0] as number);
  });

  it('keeps the open land at the low level about as light as when its sun shone straight down (before step 13b)', () => {
    // Then: SUN_FILL_LIT straight down on the land, SKY_FILL and HEMI as now. The land is seldom flat and
    // often tilted towards the sun and the viewer, so on screen it measured within a few percent.
    const pale = lin(PALETTE.sky.pale);
    const paper = lin(PALETTE.paper.base);
    const fill = pale.map((v, i) => v + ((paper[i] as number) - v) * 0.25);
    const then = [0, 1, 2].map((i) => (lin(SUN_TONE)[i] as number) * SUN_FILL_LIT + (fill[i] as number) * SKY_FILL + (lin(SKY_SHADE_TONE)[i] as number) * HEMI);
    const now = luma(lowLight({ east: 0, up: 1, south: 0 }));
    expect(now / luma(then)).toBeGreaterThan(0.88);
    expect(now / luma(then)).toBeLessThan(1.05);
  });

  it('gives the sun its full strength where the sky’s picture lights the shade, a weaker one where the even fill does', () => {
    for (const level of ['medium', 'high'] as const) expect(lightFor(level, true).sun).toBe(SUN);
    for (const level of ['medium', 'high'] as const) expect(lightFor(level, false).sun).toBe(SUN_FILL_LIT);
    expect(SUN_FILL_LIT).toBeLessThan(SUN);
    // The low level's own, raised with its fill by the same share (lighting.ts, step 13b), and no stronger than the full sun.
    expect(lightFor('low', false).sun).toBe(SUN_LOW);
    expect(lightFor('low', false).fill).toBe(SKY_FILL_LOW);
    expect(SUN_LOW / SUN_FILL_LIT).toBeCloseTo(SKY_FILL_LOW / SKY_FILL, 9);
    expect(SUN_LOW).toBeLessThanOrEqual(SUN);
    // The fade takes the sun along with the shade: no step when the sky arrives.
    const f = new LightFader(lightFor('high', false));
    f.to(lightFor('high', true));
    let last = f.current.sun;
    while (f.step(1 / 60)) {
      expect(f.current.sun - last).toBeLessThanOrEqual(((SUN - SUN_FILL_LIT) * 1.5) / 60 / LIGHT_FADE + 1e-9);
      last = f.current.sun;
    }
    expect(f.current.sun).toBe(SUN);
  });
});

describe('the sun’s shadow fitted to the view (lighting.ts shadowTuning)', () => {
  it('is crisp close up and soft from the middle zooms out, changing smoothly', () => {
    expect(shadowTuning(0.002, 0, 8).radius).toBeCloseTo(SHADOW_SOFT_CLOSE, 9);
    expect(shadowTuning(0.01, 0.53, 20).radius).toBeCloseTo(SHADOW_SOFT_FAR, 9);
    expect(SHADOW_SOFT_CLOSE).toBeLessThan(SHADOW_SOFT_FAR);
    let last = shadowTuning(0.004, 0, 10).radius;
    for (let i = 1; i <= 100; i++) {
      const r = shadowTuning(0.004, i / 100, 10).radius;
      expect(r).toBeGreaterThanOrEqual(last);
      expect(r - last).toBeLessThan(0.2);
      last = r;
    }
  });

  it('keeps a person’s shadow at the feet close up: the biases are a few centimetres, not the former 40', () => {
    // Close up at the high level a texel is about 0.002 world units (4 cm).
    const close = shadowTuning(0.002, 0, 8);
    expect(close.normalBias).toBeLessThan(0.005);
    expect(close.normalBias).toBeGreaterThanOrEqual(NORMAL_BIAS_MIN);
    expect(-close.bias * 8).toBeLessThan(0.004);
    expect(close.bias).toBeLessThan(0);
  });

  it('never goes beyond the former fixed biases far out, and never below the floor', () => {
    for (const texel of [0.0005, 0.002, 0.01, 0.05, 0.2]) {
      for (const zoom of [0, 0.3, 0.6, 1]) {
        const t = shadowTuning(texel, zoom, 30);
        expect(t.normalBias).toBeLessThanOrEqual(NORMAL_BIAS_MAX);
        expect(t.normalBias).toBeGreaterThanOrEqual(NORMAL_BIAS_MIN);
        expect(-t.bias).toBeLessThanOrEqual(DEPTH_BIAS_MAX);
        expect(t.bias).toBeLessThanOrEqual(0);
      }
    }
  });
});
