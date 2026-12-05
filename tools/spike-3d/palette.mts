/**
 * TEMPORARY palette of the 3D look study. It is NOT the game's palette: the real one is written in
 * `src/art/` by the art agent (CONTRIBUTING section 4: one palette, defined once). If 3D is chosen,
 * this module is deleted and every colour below is read from that palette instead.
 *
 * Colours are linear-free sRGB triples 0..255, grouped by the four families earth, forest, tar
 * black and sky.
 */

export type Rgb = readonly [number, number, number];

export const PALETTE = {
  earth: {
    grass: [110, 142, 62] as Rgb,
    grassLush: [76, 116, 52] as Rgb,
    grassDry: [160, 152, 86] as Rgb,
    hillGrass: [142, 146, 74] as Rgb,
    rock: [138, 128, 112] as Rgb,
    soil: [128, 94, 60] as Rgb,
    soilDark: [92, 66, 44] as Rgb,
    bareEarth: [172, 138, 94] as Rgb,
    tamped: [186, 156, 112] as Rgb,
    wetEarth: [84, 72, 52] as Rgb,
    pebbles: [128, 118, 96] as Rgb,
    sprout: [126, 168, 70] as Rgb,
    crop: [104, 150, 56] as Rgb,
    ripe: [214, 176, 82] as Rgb,
    ripeDark: [176, 136, 60] as Rgb,
    wall: [214, 192, 150] as Rgb,
    wallShade: [184, 160, 120] as Rgb,
    thatch: [150, 116, 70] as Rgb,
    timber: [112, 80, 52] as Rgb,
    doorway: [52, 38, 28] as Rgb,
    stakes: [120, 92, 62] as Rgb,
    cutWood: [206, 170, 116] as Rgb,
  },
  forest: {
    bough: [44, 82, 50] as Rgb,
    boughDeep: [26, 54, 38] as Rgb,
    boughTip: [78, 112, 58] as Rgb,
    bark: [96, 64, 44] as Rgb,
    barkDark: [64, 44, 32] as Rgb,
    floor: [82, 92, 48] as Rgb,
    needles: [112, 92, 58] as Rgb,
    shrub: [58, 88, 46] as Rgb,
  },
  tar: {
    pool: [18, 15, 13] as Rgb,
    stain: [54, 44, 36] as Rgb,
  },
  sky: {
    zenith: [120, 168, 212] as Rgb,
    haze: [204, 220, 226] as Rgb,
    /** Colour of the light from the sky (ambient); kept near grey so shadows do not turn blue. */
    skyLight: [188, 200, 212] as Rgb,
    ground: [120, 104, 80] as Rgb,
    sun: [255, 244, 226] as Rgb,
    waterDeep: [34, 70, 72] as Rgb,
    waterShallow: [70, 104, 86] as Rgb,
    mist: [226, 230, 232] as Rgb,
  },
  overlay: {
    threatened: [226, 168, 52] as Rgb,
    unsafe: [70, 26, 30] as Rgb,
    grid: [36, 32, 22] as Rgb,
    select: [255, 250, 228] as Rgb,
  },
} as const;

/** A palette colour as 0..1 floats (for three.js colours and shader uniforms). */
export function unit(c: Rgb): [number, number, number] {
  return [c[0] / 255, c[1] / 255, c[2] / 255];
}
