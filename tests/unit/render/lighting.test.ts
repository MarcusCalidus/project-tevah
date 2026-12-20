import { describe, expect, it } from 'vitest';
import { DEPTH_BIAS_MAX, ENV, EXPOSURE, EXPOSURE_LOW, exposureFor, FILL_WALL, FOLIAGE_LIT, FOLIAGE_SKY, FOLIAGE_TINT, FOLIAGE_TINT_UNDER, foliageExtra, HEMI, HEMI_WALL, LIGHT_FADE, LightFader, lightFor, NORMAL_BIAS_MAX, NORMAL_BIAS_MIN, Ramp, SHADOW_INTENSITY, shadowTuning, SHADOW_SOFT_CLOSE, SHADOW_SOFT_FAR, SKY_FILL, SKY_FILL_LOW, strength, SUN } from '../../../src/render/lighting.ts';
import type { Light, LightLevel } from '../../../src/render/lighting.ts';
import { BOUNCE_TONE, SKY_FILL_TONE, SKY_SHADE_TONE, SUN_FROM, SUN_TONE } from '../../../src/art/light.ts';
import { PALETTE, srgbToLinear } from '../../../src/art/palette.ts';
import { foliageChunk } from '../../../src/render/shaders.ts';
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
    // Step 27: `strength` is the light the shade's lights give a wall turned from the sun (lighting.ts HEMI_WALL,
    // FILL_WALL, ENV_WALL), so the fill is as strong as the sky's picture it stands in for in fact, not by a count.
    const sky = strength({ sun: 0, hemi: HEMI, fill: 0, env: ENV });
    for (const level of levels) expect(strength(lightFor(level, false))).toBeCloseTo(strength(lightFor(level, true)), 9);
    for (const level of ['medium', 'high'] as const) expect(strength(lightFor(level, false))).toBeCloseTo(sky, 9);
    // The low level never takes the sky's picture: one light from the first frame on.
    expect(lightFor('low', true)).toEqual(lightFor('low', false));
    // Its fill is a little stronger (lighting.ts, step 13b), never so much that a change of level rises by more
    // than 2 % in a frame at 10 frames a second (the browser test of map-heavy.spec.ts, which would allow
    // up to about 8 % in all); this test holds it under 5 %.
    const low = strength(lightFor('low', false));
    expect(low).toBeGreaterThanOrEqual(sky);
    expect(low / sky).toBeLessThan(1.05);
    // The fill stands in for the environment, as strong as it.
    expect(strength({ sun: 0, hemi: 0, fill: SKY_FILL, env: 0 })).toBeCloseTo(strength({ sun: 0, hemi: 0, fill: 0, env: ENV }), 9);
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

  /*
   * Step 27: the low level has an exposure of its own (EXPOSURE_LOW), and the map moves the tone mapping's
   * exposure by a Ramp beside the lights (index.ts settleLights): a change of level fades it over
   * LIGHT_FADE as it fades the lights, and sets it at once only where it sets the lights at once (a still
   * picture).
   */
  for (const [from, to] of [['high', 'low'], ['low', 'medium'], ['medium', 'low'], ['low', 'high']] as const) {
    for (const dt of [1 / 60, 1 / 20, 0.1]) {
      it(`fades the exposure with the lights from ${from} to ${to}, ${Math.round(1 / dt)} frames a second`, () => {
        const lights = new LightFader(lightFor(from, true));
        const exposure = new Ramp(exposureFor(from));
        lights.to(lightFor(to, true));
        exposure.to(exposureFor(to));
        // Nothing moves before the first frame.
        expect(exposure.value).toBe(exposureFor(from));
        const whole = Math.abs(EXPOSURE_LOW - EXPOSURE);
        expect(whole).toBeGreaterThan(0);
        let frames = 0;
        let last = exposure.value;
        for (;;) {
          const movingLights = lights.step(dt);
          const moving = exposure.step(dt);
          // Both are on the way together, and settle in the same frame.
          expect(moving).toBe(movingLights);
          // No step larger than the lights' own bound: the whole change times dt / LIGHT_FADE, times the ease's steepest slope.
          expect(Math.abs(exposure.value - last)).toBeLessThanOrEqual((whole * 1.5 * dt) / LIGHT_FADE + 1e-9);
          last = exposure.value;
          frames++;
          if (!moving) break;
        }
        expect(frames).toBeGreaterThanOrEqual(Math.ceil(LIGHT_FADE / dt) - 1);
        expect(exposure.value).toBe(exposureFor(to));
        expect(lights.current).toEqual(lightFor(to, true));
      });
    }
  }

  it('sets the exposure at once only where it sets the lights at once', () => {
    for (const instant of [false, true]) {
      const lights = new LightFader(lightFor('high', true));
      const exposure = new Ramp(exposureFor('high'));
      lights.to(lightFor('low', true), instant);
      exposure.to(exposureFor('low'), instant);
      expect(exposure.value === exposureFor('low')).toBe(instant);
      expect(lights.current.fill === lightFor('low', true).fill).toBe(instant);
      expect(lights.settled).toBe(instant);
    }
  });

  it('takes at least four tenths of a second', () => {
    expect(LIGHT_FADE).toBeGreaterThanOrEqual(0.4);
  });
});

/** A palette colour in linear light. */
const lin = (c: Rgb): [number, number, number] => [srgbToLinear(((c >> 16) & 255) / 255), srgbToLinear(((c >> 8) & 255) / 255), srgbToLinear((c & 255) / 255)];
const luma = (c: readonly number[]): number => 0.2126 * (c[0] as number) + 0.7152 * (c[1] as number) + 0.0722 * (c[2] as number);

/**
 * The light a face with normal (east, up, south) gets, as three.js adds it up (each term times the
 * surface's colour and 1 / π): the sun by the angle to it (none in a cast shadow, lighting.ts
 * SHADOW_INTENSITY), the even fill in its tone (art/light.ts SKY_FILL_TONE), the hemisphere between its
 * earth and its sky tone; the strengths those the level settles in (`lightFor`) without the sky's
 * picture (its share is as small as the fill's, lighting.ts ENV_WALL).
 */
function faceLight(level: LightLevel, n: { east: number; up: number; south: number }, shadowed = false): [number, number, number] {
  const l = Math.hypot(SUN_FROM.east, SUN_FROM.up, SUN_FROM.south);
  const cos = shadowed ? 0 : Math.max(0, (n.east * SUN_FROM.east + n.up * SUN_FROM.up + n.south * SUN_FROM.south) / l);
  const sun = lin(SUN_TONE);
  const fill = lin(SKY_FILL_TONE);
  const at = lightFor(level, false);
  const w = 0.5 * n.up + 0.5;
  const sky = lin(SKY_SHADE_TONE);
  const bounce = lin(BOUNCE_TONE);
  return [0, 1, 2].map((i) => (sun[i] as number) * at.sun * cos + (fill[i] as number) * at.fill + ((bounce[i] as number) + ((sky[i] as number) - (bounce[i] as number)) * w) * at.hemi) as [number, number, number];
}
const lowLight = (n: { east: number; up: number; south: number }): [number, number, number] => faceLight('low', n);

/** L* of a relative luminance (0 to 1). */
const lstar = (y: number): number => (y > 216 / 24389 ? 116 * Math.cbrt(y) - 16 : (24389 / 27) * y);
/** Relative luminance of an L*. */
const lum = (l: number): number => ((l + 16) / 116) ** 3;
/** CIE Lab of a linear rgb (D65). */
const labOf = (r: readonly number[]): [number, number, number] => {
  const [R, G, B] = r as [number, number, number];
  const f = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
  const fx = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.9505);
  const fy = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
  const fz = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.089);
  return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
};

describe('a warm sun and a cool shade that is not black (art/light.ts, step 13a; step 27)', () => {
  it('takes its colours from the palette: the sun warm, the sky in the shade cool', () => {
    const sun = lin(SUN_TONE);
    const sky = lin(SKY_SHADE_TONE);
    expect(sun[0]).toBeGreaterThan(sun[2]);
    expect(sky[2]).toBeGreaterThan(sky[0]);
  });

  /*
   * Step 27: a face turned from the sun keeps its colour and its detail. Measured on the map at 1440 × 900
   * in step 27 (`docs/progress.md`): a plastered wall in shade is 45 to 75 % of its L* in the sun, the ark's timber wall
   * at least 40 %. Worked out here from the lights alone, for surfaces that read L* 27 (the home's plaster)
   * to 55 (the ark's timber) in the sun.
   */
  for (const level of ['low', 'medium', 'high'] as const) {
    it(`lights a wall turned from the sun at the ${level} level clearly darker than a sunlit one, never black, and cooler`, () => {
      const lit = faceLight(level, { east: 0, up: 0, south: 1 });
      const away = faceLight(level, { east: 0, up: 0, south: -1 });
      const share = luma(away) / luma(lit);
      for (const litL of [27, 40, 55]) {
        const shadeL = lstar(lum(litL) * share);
        expect(shadeL / litL, `a surface of L* ${litL} in the sun`).toBeGreaterThanOrEqual(0.43);
        expect(shadeL / litL, `a surface of L* ${litL} in the sun`).toBeLessThanOrEqual(0.75);
      }
      // The face in the sun is warmer (less blue for its red) than the face in the shade.
      expect(lit[2] / lit[0]).toBeLessThan((away[2] / away[0]) * 0.85);
    });
  }

  /*
   * Step 27, round 2: shade is the same brown as the sun shows, darker and a touch cooler, never greener
   * or yellower. The sky's tone had more green than red in linear light (a cyan-grey), and shaded wood,
   * mud and earth leaned olive: hue angles 6 to 11 degrees yellower than in the sun, measured on the map.
   * Worked out here for the palette's browns, on a wall turned from the sun and on level ground in a cast
   * shadow: the hue angle (CIE Lab) within 8 degrees of the sunlit one, never towards yellow by more than
   * a trace, and b* no larger a share of the chroma than in the sun.
   */
  it('keeps a brown in the shade the same brown: no olive, no yellow cast', () => {
    const sky = lin(SKY_SHADE_TONE);
    // The sky in the shade has less green than red: a cyan light turns brown olive.
    expect(sky[1] / sky[0]).toBeLessThanOrEqual(1);
    const lab = (r: readonly number[]): [number, number, number] => {
      const [R, G, B] = r as [number, number, number];
      const f = (t: number): number => (t > 216 / 24389 ? Math.cbrt(t) : ((24389 / 27) * t + 16) / 116);
      const fx = f((0.4124 * R + 0.3576 * G + 0.1805 * B) / 0.9505);
      const fy = f(0.2126 * R + 0.7152 * G + 0.0722 * B);
      const fz = f((0.0193 * R + 0.1192 * G + 0.9505 * B) / 1.089);
      return [116 * fy - 16, 500 * (fx - fy), 200 * (fy - fz)];
    };
    const hue = (c: readonly number[]): number => (Math.atan2(c[2] as number, c[1] as number) * 180) / Math.PI;
    const bc = (c: readonly number[]): number => (c[2] as number) / Math.hypot(c[1] as number, c[2] as number);
    for (const level of ['medium', 'high'] as const) {
      const lit = faceLight(level, { east: 0, up: 0, south: 1 });
      const away = faceLight(level, { east: 0, up: 0, south: -1 });
      const ground = faceLight(level, { east: 0, up: 1, south: 0 });
      const shadow = faceLight(level, { east: 0, up: 1, south: 0 }, true);
      for (const [name, tone] of [['wall', PALETTE.wall.base], ['wood', PALETTE.wood.base], ['earth', PALETTE.earth.base], ['clay', PALETTE.clay.base]] as const) {
        const a = lin(tone);
        const under = (light: readonly number[]): [number, number, number] => lab(a.map((x, i) => x * (light[i] as number) * 0.25));
        for (const [sun, shade, what] of [[under(lit), under(away), 'a wall'], [under(ground), under(shadow), 'level ground']] as const) {
          const dh = hue(shade) - hue(sun);
          expect(dh, `${name}, ${what} at the ${level} level`).toBeLessThanOrEqual(1);
          expect(dh, `${name}, ${what} at the ${level} level`).toBeGreaterThanOrEqual(-8);
          expect(bc(shade), `${name}, ${what} at the ${level} level`).toBeLessThanOrEqual(bc(sun) + 0.002);
        }
      }
    }
  });

  /*
   * Step 27, round 3: the light between and through the needles (lighting.ts FOLIAGE_SKY) came in the sky's
   * blue-grey, and the crowns facing north went pale and dusty: worked out here, their shaded faces up to
   * 11 degrees bluer than the sunlit ones. It comes now in the foliage's own colour as the sun shows it, and
   * only on the faces turned from the sun. A palette green under it keeps its hue (within 4 degrees of its
   * sunlit face; 3.5 at most now) and its chroma for its lightness (C* / L* at least 95 % of the sunlit
   * face's, and at most 1.35 times it; 1.01 to 1.29 now, richest on the underside, which the earth's warm
   * bounce lights as it lights any surface).
   */
  it('keeps a crown’s green in its shade: its hue and chroma, where the sky’s tone alone would turn it blue-grey', () => {
    const hue = (c: readonly number[]): number => (Math.atan2(c[2] as number, c[1] as number) * 180) / Math.PI;
    const sat = (c: readonly number[]): number => Math.hypot(c[1] as number, c[2] as number) / (c[0] as number);
    const l = Math.hypot(SUN_FROM.east, SUN_FROM.up, SUN_FROM.south);
    const toSun = { east: SUN_FROM.east / l, up: SUN_FROM.up / l, south: SUN_FROM.south / l };
    let skyToneTurns = 0;
    for (const level of ['medium', 'high'] as const) {
      for (const tone of [PALETTE.needle.base, PALETTE.needle.light, PALETTE.needle.shade, PALETTE.forestFloor.base, PALETTE.meadow.base]) {
        const a = lin(tone);
        /** On screen (before the tone mapping): the sun's share and the shade's, and the foliage's extra in its own tone or, as in round 2, in the sky's. */
        const seen = (n: { east: number; up: number; south: number }, skyTone = false): [number, number, number] => {
          const cos = Math.max(0, n.east * toSun.east + n.up * toSun.up + n.south * toSun.south);
          const all = faceLight(level, n);
          const shade = faceLight(level, n, true);
          const direct = a.map((x, i) => (x * ((all[i] as number) - (shade[i] as number))) / Math.PI);
          const indirect = a.map((x, i) => (x * (shade[i] as number)) / Math.PI);
          const extra = skyTone ? indirect.map((x) => x * (FOLIAGE_SKY - 1)) : foliageExtra(a, indirect, cos);
          return labOf(direct.map((d, i) => d + (indirect[i] as number) + (extra[i] as number)));
        };
        const lit = seen(toSun);
        for (const n of [{ east: -toSun.east, up: -toSun.up, south: -toSun.south }, { east: -toSun.east, up: 0.3, south: -toSun.south }, { east: -1, up: 0, south: 0 }]) {
          const away = seen(n);
          const what = `${tone.toString(16)} at the ${level} level, facing ${JSON.stringify(n)}`;
          expect(Math.abs(hue(away) - hue(lit)), what).toBeLessThanOrEqual(4);
          expect(sat(away) / sat(lit), what).toBeGreaterThanOrEqual(0.95);
          expect(sat(away) / sat(lit), what).toBeLessThanOrEqual(1.35);
          // The extra in the sky's tone (round 2) would not keep the hue.
          if (Math.abs(hue(seen(n, true)) - hue(lit)) > 4) skyToneTurns++;
        }
      }
    }
    expect(skyToneTurns).toBeGreaterThan(0);
    // Mostly where the sun does not reach: a face turned to the sun takes FOLIAGE_LIT of the extra.
    const a = lin(PALETTE.needle.base);
    const ind = [0.1, 0.1, 0.1];
    expect(luma(foliageExtra(a, ind, 1))).toBeCloseTo((FOLIAGE_SKY - 1) * FOLIAGE_LIT * 0.1, 9);
    expect(luma(foliageExtra(a, ind, 0))).toBeCloseTo((FOLIAGE_SKY - 1) * 0.1, 9);
    expect(FOLIAGE_LIT).toBeLessThan(0.5);
    // The shader writes the same tints and shares (shaders.ts FOLIAGE_GLSL).
    const chunk = foliageChunk();
    for (const t of [FOLIAGE_TINT, FOLIAGE_TINT_UNDER]) expect(chunk).toContain(t.map((x) => x.toFixed(6)).join(', '));
    expect(chunk).toContain(`${(FOLIAGE_SKY - 1).toFixed(3)} * fW`);
    expect(chunk).toContain(`mix(1.0, ${FOLIAGE_LIT.toFixed(3)}, fToSun)`);
  });

  it('lights a cast shadow on open land by the sky alone, as a face turned away is, and keeps it clearly readable', () => {
    expect(SHADOW_INTENSITY).toBe(1);
    for (const level of ['medium', 'high'] as const) {
      const top = faceLight(level, { east: 0, up: 1, south: 0 });
      const shadow = faceLight(level, { east: 0, up: 1, south: 0 }, true);
      // Ground in a cast shadow at a quarter to a little under half of the sunlit ground's light (on screen about 60 to 70 % of its L*).
      expect(luma(shadow) / luma(top)).toBeGreaterThan(0.25);
      expect(luma(shadow) / luma(top)).toBeLessThan(0.45);
    }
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

  it('keeps the low level’s screen about as light as before step 27, by its exposure, with the balance of the other levels', () => {
    // Before step 27 the low level's lights were the sun at 5.456, the fill at 2.852 and the hemisphere at 0.3 in the
    // sky's light tone, under the exposure 0.88; the open land on screen (fixture late, home, 1440 × 900) was L* 62.
    const old = [0, 1, 2].map((i) => {
      const pale = lin(PALETTE.sky.pale);
      const paper = lin(PALETTE.paper.base);
      const fill = (pale[i] as number) + ((paper[i] as number) - (pale[i] as number)) * 0.25;
      const l = Math.hypot(SUN_FROM.east, SUN_FROM.up, SUN_FROM.south);
      return (lin(SUN_TONE)[i] as number) * 5.456 * (SUN_FROM.up / l) + fill * 2.852 + (lin(PALETTE.sky.light)[i] as number) * 0.3;
    });
    const now = luma(lowLight({ east: 0, up: 1, south: 0 })) * EXPOSURE_LOW;
    // The tone mapping bends the brightest values down, so the exposure makes up a little more than the light lost.
    expect(now / (luma(old) * 0.88)).toBeGreaterThan(0.85);
    expect(now / (luma(old) * 0.88)).toBeLessThan(1.15);
    expect(exposureFor('low')).toBe(EXPOSURE_LOW);
    for (const level of ['medium', 'high'] as const) expect(exposureFor(level)).toBe(EXPOSURE);
  });

  /*
   * Step 27: the low level's sun is the others' (SUN), its shade as strong (`strength`), and its exposure its
   * own (EXPOSURE_LOW 1.45 against 0.88), which keeps its screen about as light as before the step. A sunlit
   * face there is so lighter than at the other levels: 1.65 times the light before the tone mapping, and
   * after it (three.js NeutralToneMapping, ported below) 13 to 30 % more L* for the palette's ground, wall
   * and needle tones, on level ground and on walls facing the sun (measured in step 27). This caps it: no
   * sunlit face at the low level more than LOW_SUNLIT_MORE lighter in L* than at the medium and high levels.
   */
  it('keeps a sunlit face at the low level no more than a third lighter than at the other levels', () => {
    const LOW_SUNLIT_MORE = 0.33;
    /** three.js NeutralToneMapping (tonemapping_pars_fragment), for linear rgb at an exposure. */
    const neutral = (c: readonly number[], exposure: number): number[] => {
      let col = c.map((x) => x * exposure);
      const low = Math.min(...col);
      const offset = low < 0.08 ? low - 6.25 * low * low : 0.04;
      col = col.map((v) => v - offset);
      const peak = Math.max(...col);
      if (peak < 0.76) return col;
      const d = 0.24;
      const newPeak = 1 - (d * d) / (peak + d - 0.76);
      col = col.map((v) => (v * newPeak) / peak);
      const g = 1 - 1 / (0.15 * (peak - newPeak) + 1);
      return col.map((v) => v + (newPeak - v) * g);
    };
    let worst = 0;
    for (const n of [{ east: 0, up: 1, south: 0 }, { east: 0, up: 0, south: 1 }, { east: 1, up: 0, south: 0 }, { east: 0.62, up: 0.66, south: 0.55 }]) {
      for (const tone of ['meadow', 'hill', 'earth', 'stone', 'clay', 'sand', 'wall', 'roof', 'needle', 'crop'] as const) {
        const a = lin(PALETTE[tone].base);
        // On screen: the face's light times its colour over π (three.js's Lambert), exposed and tone mapped.
        const seen = (level: LightLevel): number => lstar(luma(neutral(faceLight(level, n).map((x, i) => (x * (a[i] as number)) / Math.PI), exposureFor(level))));
        for (const level of ['medium', 'high'] as const) worst = Math.max(worst, seen('low') / seen(level) - 1);
      }
    }
    expect(worst).toBeGreaterThan(0);
    expect(worst).toBeLessThanOrEqual(LOW_SUNLIT_MORE);
    // Before the tone mapping: the exposures' ratio, the light being the same.
    expect(luma(faceLight('low', { east: 0, up: 1, south: 0 })) / luma(faceLight('high', { east: 0, up: 1, south: 0 }))).toBeLessThan(1.01);
  });

  it('gives the sun one strength at every level, with the sky’s picture or the fill', () => {
    for (const level of ['low', 'medium', 'high'] as const) for (const sky of [false, true]) expect(lightFor(level, sky).sun).toBe(SUN);
    expect(lightFor('low', false).fill).toBe(SKY_FILL_LOW);
    // The fill weighs as the sky's picture it stands in for: small beside the hemisphere.
    expect(SKY_FILL * FILL_WALL).toBeLessThan(HEMI * HEMI_WALL * 0.1);
    // The fade takes the lights along: nothing steps when the sky arrives.
    const f = new LightFader(lightFor('high', false));
    f.to(lightFor('high', true));
    let last = f.current.fill;
    while (f.step(1 / 60)) {
      expect(last - f.current.fill).toBeLessThanOrEqual((SKY_FILL * 1.5) / 60 / LIGHT_FADE + 1e-9);
      last = f.current.fill;
    }
    expect(f.current).toEqual(lightFor('high', true));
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
