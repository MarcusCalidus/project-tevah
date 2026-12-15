/**
 * The one palette of Project Tevah (CONTRIBUTING section 4): earth, forest, tar black and sky.
 * This file holds the only colour literals in `src/`. Every drawing function and the DOM interface
 * take their colours from here.
 *
 * Each named colour is a family with one base tone. Its lighter and darker tones are not picked by
 * hand: `tonesOf` derives them all the same way, by mixing the base towards `paper` (light) or
 * towards `dusk` (shadow). So a lit side and a shaded side always relate to each other the same way,
 * on every drawing.
 */

/** A colour as a 24-bit number, 0xRRGGBB. */
export type Rgb = number;

/** The base tone of every family, with its role. */
const BASE = {
  // The two ends every tone is mixed towards.
  /** Light end of every mix; also the lit edge of a paper layer. */
  paper: 0xfff6dc,
  /** Dark end of every mix and the colour of every cast shadow: a deep blue-brown, never pure black. */
  dusk: 0x1a1e2b,

  // Ground.
  /** `plain`: open meadow, a deep olive grass green (never lime). */
  meadow: 0x6a8540,
  /** `hill`: dry, grassy rises over earth. */
  hill: 0x8f8c4e,
  /** Bare earth: hill flanks, stumps' ground, worn paths, the stain round a tar seep. */
  earth: 0x8f6a43,
  /** Rock showing through on steep hillsides, scree, stones. */
  stone: 0xa39886,
  /** Packed earth of yards and of the levelled building ground. */
  clay: 0xd2ae74,
  /** The river's banks and sand bars. */
  sand: 0xe0c98c,

  // Forest.
  /** Forest floor under resinous trees; also damp grass in hollows. */
  forestFloor: 0x4d6430,
  /** Needles of the conifers. */
  needle: 0x2f6e45,
  /** Bark, trunks, the long sides of logs. */
  bark: 0x5f4634,
  /** Cut wood: the end of a log, the top of a stump. */
  wood: 0xe2b77a,

  // Water.
  /** River and lake water. */
  water: 0x3b8fd0,
  /** Shallow water of a ford. */
  shallows: 0x7cc3e4,
  /** Sky: the interface's open background. */
  sky: 0x9fd2ee,

  // Tar.
  /** Raw tar and the seep of a tar pit. */
  tar: 0x2a2321,

  // Fields.
  /** Ploughed soil of a field. */
  soil: 0x7e5434,
  /** A growing crop. */
  crop: 0x6a9638,
  /** A ripe crop. */
  grain: 0xd9ad4a,

  // Buildings.
  /** Earthen walls of dwellings, the low wall of a settlement. */
  wall: 0xcf9a62,
  /** Roofs of the settlement's dwellings. */
  roof: 0xbfa27a,
  /** Roof of the household's own dwelling, so that home is found at a glance. */
  household: 0xc4553a,
  /** The household's store. */
  store: 0xd9b45e,

  // Interface.
  /** Background of text panels. */
  parchment: 0xf3e7c9,
  /** Text and lines on parchment. */
  ink: 0x3a2c22,
  /** A `threatened` region: a warning, drawn as a light wash with a dashed rim. */
  threat: 0xf0a020,
  /** An `unsafe` region: closed, drawn as a dark wash with a solid rim. */
  unsafe: 0x3a1f2e,
  /** Unexplored hexes: low cloud in a warm, pale grey (a cold grey-blue would read as water). */
  fog: 0xe0d8c8,
  /** The quiet line between hexes. */
  border: 0x2d3a2a,
} as const;

/** Every named colour of the palette. */
export type ColourName = keyof typeof BASE;

/** The roles, in a fixed order (used by tests and by the CSS export). */
export const COLOUR_NAMES = Object.keys(BASE) as readonly ColourName[];

/** The tones of one family, from darkest to lightest. */
export interface Tones {
  readonly deep: Rgb;
  readonly shade: Rgb;
  readonly base: Rgb;
  readonly light: Rgb;
  readonly pale: Rgb;
}

export const TONE_NAMES = ['deep', 'shade', 'base', 'light', 'pale'] as const satisfies readonly (keyof Tones)[];
export type ToneName = (typeof TONE_NAMES)[number];

/** How far each tone is mixed from the base: negative towards `dusk`, positive towards `paper`. */
const TONE_STEPS: Readonly<Record<ToneName, number>> = { deep: -0.42, shade: -0.22, base: 0, light: 0.22, pale: 0.45 };

const channel = (colour: Rgb, shift: number): number => (colour >> shift) & 0xff;

/** Mixes two colours; `t` = 0 gives `a`, 1 gives `b`. */
export function mix(a: Rgb, b: Rgb, t: number): Rgb {
  const k = Math.min(1, Math.max(0, t));
  let out = 0;
  for (const shift of [16, 8, 0]) {
    const v = Math.round(channel(a, shift) + (channel(b, shift) - channel(a, shift)) * k);
    out |= v << shift;
  }
  return out;
}

/** The one function that derives lighter and darker tones: towards `paper` (step > 0) or `dusk` (step < 0). */
export function toneOf(base: Rgb, step: number): Rgb {
  return step >= 0 ? mix(base, BASE.paper, step) : mix(base, BASE.dusk, -step);
}

export function tonesOf(base: Rgb): Tones {
  return {
    deep: toneOf(base, TONE_STEPS.deep),
    shade: toneOf(base, TONE_STEPS.shade),
    base,
    light: toneOf(base, TONE_STEPS.light),
    pale: toneOf(base, TONE_STEPS.pale),
  };
}

/** The palette: every named colour with its derived tones. `PALETTE.needle.light` etc. */
export const PALETTE: Readonly<Record<ColourName, Tones>> = Object.fromEntries(
  COLOUR_NAMES.map((name) => [name, tonesOf(BASE[name])]),
) as Record<ColourName, Tones>;

/**
 * The low mist over unexplored land: the fog tone a little towards its shade, a warm pale cloud like
 * an unwritten part of a map. Lighter and greyer than any ground and warmer than the sky's haze, so
 * that it reads neither as land nor as water, and not as snow.
 */
export const MIST: Rgb = mix(PALETTE.fog.base, PALETTE.fog.shade, 0.25);
/**
 * The mist's banks (step 27, decision 212): their crowns in the fog's own base tone, a warm pale
 * cloud and no lighter (never white), and the hollows between them the same fog most of the way to
 * its shade: about twice the spread the banks had (L* about 74 to 87 against 77 to 85), as those were
 * too faint to see. MIST lies between the two, so the mist as a whole is as light as before.
 */
export const MIST_CROWN: Rgb = PALETTE.fog.base;
export const MIST_HOLLOW: Rgb = mix(PALETTE.fog.base, PALETTE.fog.shade, 0.85);

/** A colour as CSS text, `#rrggbb`. */
export function cssColour(colour: Rgb): string {
  return `#${colour.toString(16).padStart(6, '0')}`;
}

/** A colour with transparency as CSS text, `rgba(r, g, b, a)`. */
export function cssRgba(colour: Rgb, alpha: number): string {
  return `rgba(${channel(colour, 16)}, ${channel(colour, 8)}, ${channel(colour, 0)}, ${Math.min(1, Math.max(0, alpha))})`;
}

/** CSS custom property name of a tone: `--tevah-needle` for the base, `--tevah-needle-light` for the others. */
export function cssVarName(name: ColourName, tone: ToneName = 'base'): string {
  const kebab = name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`);
  return tone === 'base' ? `--tevah-${kebab}` : `--tevah-${kebab}-${tone}`;
}

/** The palette as CSS custom properties, every family with every tone, for the DOM interface. */
export function paletteCssProperties(): Readonly<Record<string, string>> {
  const out: Record<string, string> = {};
  for (const name of COLOUR_NAMES) {
    for (const tone of TONE_NAMES) out[cssVarName(name, tone)] = cssColour(PALETTE[name][tone]);
  }
  return out;
}

/** The same properties as one CSS rule for `:root` (or another selector). */
export function paletteCssText(selector = ':root'): string {
  const lines = Object.entries(paletteCssProperties()).map(([k, v]) => `  ${k}: ${v};`);
  return `${selector} {\n${lines.join('\n')}\n}\n`;
}

// ----- For the 3D materials -----

/** One sRGB channel (0–1) to linear light (0–1), by the sRGB transfer curve. */
export function srgbToLinear(c: number): number {
  return c <= 0.04045 ? c / 12.92 : Math.pow((c + 0.055) / 1.055, 2.4);
}

/** A palette colour for three.js. */
export interface SceneColour {
  /** sRGB as 0xRRGGBB: give it to `new Color(hex)` (three.js treats a hex number as sRGB and converts it). */
  readonly srgb: Rgb;
  /** Linear-light r, g, b, 0–1: for `color.setRGB(r, g, b, LinearSRGBColorSpace)` or a shader uniform. */
  readonly linear: readonly [number, number, number];
}

/** Every tone of every palette colour, in both forms, for the 3D scene. */
export function sceneColours(): Readonly<Record<ColourName, Readonly<Record<ToneName, SceneColour>>>> {
  const out = {} as Record<ColourName, Record<ToneName, SceneColour>>;
  for (const name of COLOUR_NAMES) {
    const tones = {} as Record<ToneName, SceneColour>;
    for (const tone of TONE_NAMES) {
      const c = PALETTE[name][tone];
      tones[tone] = { srgb: c, linear: [srgbToLinear(channel(c, 16) / 255), srgbToLinear(channel(c, 8) / 255), srgbToLinear(channel(c, 0) / 255)] };
    }
    out[name] = tones;
  }
  return out;
}
