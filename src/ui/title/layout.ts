/**
 * How the title's picture and its plaque share a window (decisions 185 to 189): a pure function of the window's size, with no DOM, so
 * that the unit tests and the browser tests read the same parts and rules. The picture fills the window (`object-fit: cover`), and
 * where it is cut and where the plaque stands are worked out together, so that the plaque stands only on the part of the picture that
 * is free (the haze, woods and grass of its left part, under the sky), the ark's near end and its entrance stay in view, and the
 * family, the home and the sheep are kept in view as far as the window allows. A window that is not clearly wider than high shows the
 * picture as a band at the top, with the switches in a row under it and the plaque under them. `backdrop.ts` draws it.
 */
/** The picture's own address: `assets/` is the build's root, so the address is relative, as for every file of the game. */
export const TITLE_PICTURE_URL = './textures/title/title_backdrop.webp';
/** Its size in pixels, as it is on record in `assets/manifest.json`. */
export const PICTURE_SIZE = { width: 1920, height: 1080 } as const;

/** A box in fractions of the picture's frame (x from the left, y from the top). */
export interface Part {
  readonly left: number;
  readonly top: number;
  readonly right: number;
  readonly bottom: number;
}

/**
 * Where things lie in the picture, as part A of step 29e measured them and a little round each: at the sizes of the gate nothing of
 * these lies under the plaque or the switches. `men` holds the men with their timber, `home` the house, the yard and the women.
 */
export const PICTURE_PARTS: Readonly<Record<'ark' | 'entrance' | 'men' | 'home' | 'sheep', Part>> = {
  ark: { left: 0.35, top: 0.22, right: 0.975, bottom: 0.51 },
  entrance: { left: 0.44, top: 0.36, right: 0.47, bottom: 0.42 },
  men: { left: 0.3, top: 0.44, right: 0.67, bottom: 0.83 },
  home: { left: 0.65, top: 0.49, right: 1, bottom: 0.74 },
  sheep: { left: 0.24, top: 0.78, right: 0.4, bottom: 0.91 },
};

/**
 * Each person in the picture, one box round each figure with what it holds in its hands (not the beam it carries, which reaches far to
 * the left), measured on the picture itself (`assets/textures/title/title_backdrop.webp`, 1920 by 1080) with a grid of 0.02 laid
 * over it in step 29e's cure round and rounded outwards. The plaque never stands on one of them, nor on the entrance or the home
 * (`HARD_PARTS`); it may stand on grass, timber and, on a window smaller than the gate's phone, on part of the sheep.
 */
export const PICTURE_PEOPLE: readonly Part[] = [
  /** The man walking with a rope, left of the logs. */
  { left: 0.364, top: 0.514, right: 0.386, bottom: 0.582 },
  /** The two at the ark's near end. */
  { left: 0.627, top: 0.44, right: 0.649, bottom: 0.49 },
  /** The man with the beam on his shoulder. */
  { left: 0.461, top: 0.636, right: 0.491, bottom: 0.733 },
  /** The man at the log. */
  { left: 0.521, top: 0.711, right: 0.562, bottom: 0.796 },
  /** The woman standing left of the yard. */
  { left: 0.647, top: 0.62, right: 0.675, bottom: 0.716 },
  /** The woman at the oven. */
  { left: 0.694, top: 0.62, right: 0.725, bottom: 0.69 },
  /** The woman kneeling in front of the house. */
  { left: 0.814, top: 0.652, right: 0.841, bottom: 0.706 },
  /** The woman at the mat. */
  { left: 0.877, top: 0.676, right: 0.91, bottom: 0.756 },
];

/** What the plaque may never cover, at any size of window: every person, the entrance, and the home with its yard. */
export const HARD_PARTS: readonly Part[] = [...PICTURE_PEOPLE, PICTURE_PARTS.entrance, PICTURE_PARTS.home];

/** The plaque's room in the picture: its left part, from the top down to the sheep, left of the ark and the men. */
export const FREE_RIGHT = 0.29;
export const FREE_BOTTOM = 0.775;
/** Kept in view whatever it costs: the ark's near end (its corner at 0.72) and so its entrance. */
const NEAR_END = 0.73;
/** Kept in view where the plaque still has its room: the women at the home (right) and the sheep (bottom). */
const KEEP_RIGHT = 0.912;
const KEEP_BOTTOM = 0.91;
/** The middle of what a band shows: between the entrance and the near end. */
const BAND_FOCUS = 0.585;
/** The height of the switches' row under a band: the 44 px pills, their rim, and the space round them. */
export const SWITCH_ROW = 64;
/** The narrowest plaque that holds its lines (the landscape phone of the gate gives it 226 px). */
const MIN_ROOM = 216;

export interface Rect {
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export interface BackdropLayout {
  /** `side`: the picture fills the window and the plaque stands at its left; `band`: the picture is a band at the top, the plaque under it. */
  readonly mode: 'side' | 'band';
  /** The picture's box on the screen. */
  readonly box: Rect;
  /** Where the picture is drawn inside its box (its offset is the cut at the left and the top). */
  readonly drawn: Rect;
  /** The room the plaque may take, on the screen. */
  readonly room: Rect;
  /** The part of the picture in view, in fractions of its frame. */
  readonly view: Part;
  /** The distance kept from the window's edges (the plaque's, and the switches' at the top right). */
  readonly margin: number;
}

const clamp = (value: number, low: number, high: number): number => Math.min(high, Math.max(low, value));
const round = (value: number): number => Math.round(value * 10) / 10;

/** How the picture and the plaque share a window of this size (CSS pixels). */
export function backdropLayout(width: number, height: number): BackdropLayout {
  const margin = clamp(Math.round(Math.min(width, height) * 0.03), 8, 32);
  // A window that is not clearly wider than high has no left part beside the ark that would hold the plaque.
  return width >= height * 1.2 ? sideLayout(width, height, margin) : bandLayout(width, height, margin);
}

function sideLayout(width: number, height: number, margin: number): BackdropLayout {
  const scale = Math.max(width / PICTURE_SIZE.width, height / PICTURE_SIZE.height);
  const dw = PICTURE_SIZE.width * scale;
  const dh = PICTURE_SIZE.height * scale;
  const slackX = dw - width;
  const slackY = dh - height;
  // The plaque wants this much width before the women at the right may be kept in view; a phone's height has less to give.
  const minWidth = height >= 600 ? 288 : 224;
  const minHeight = Math.min(520, height - 2 * margin);
  const freeRight = FREE_RIGHT * dw;
  let cropX = clamp(Math.min(KEEP_RIGHT * dw - width, freeRight - 1.5 * margin - minWidth), 0, slackX);
  cropX = clamp(Math.max(cropX, NEAR_END * dw - width), 0, slackX);
  const cropY = clamp(Math.min(KEEP_BOTTOM * dh - height, FREE_BOTTOM * dh - 2 * margin - minHeight), 0, slackY);
  // A phone smaller than the one of the gate (844 by 390) gets the narrowest plaque that still holds its lines, even where it then
  // reaches past the free part of the picture; at the sizes of the gate it never does (tests/e2e/rt-title.spec.ts measures it).
  const roomWidth = clamp(freeRight - cropX - 1.5 * margin, Math.min(MIN_ROOM, width - 2 * margin), 440);
  const roomHeight = Math.min(height - 2 * margin, Math.max(FREE_BOTTOM * dh - cropY - 2 * margin, Math.min(300, height - 2 * margin)));
  return {
    mode: 'side',
    box: { left: 0, top: 0, width, height },
    drawn: { left: round(-cropX), top: round(-cropY), width: round(dw), height: round(dh) },
    room: { left: margin, top: margin, width: Math.floor(roomWidth), height: Math.floor(roomHeight) },
    view: { left: cropX / dw, top: cropY / dh, right: (cropX + width) / dw, bottom: (cropY + height) / dh },
    margin,
  };
}

function bandLayout(width: number, height: number, margin: number): BackdropLayout {
  // A third of the window or a little more, or more where the plaque would otherwise stand on a wide empty ground under it.
  const band = Math.round(clamp(Math.max(height * 0.35, height - 640), 160, Math.min(height * 0.5, width * 0.9)));
  const scale = Math.max(width / PICTURE_SIZE.width, band / PICTURE_SIZE.height);
  const dw = PICTURE_SIZE.width * scale;
  const dh = PICTURE_SIZE.height * scale;
  const cropX = clamp(BAND_FOCUS * dw - width / 2, 0, dw - width);
  // A band's sky is too low for the switches: they stand in a row of their own under it, and the plaque under them.
  const roomWidth = Math.min(440, width - 2 * margin);
  const top = band + SWITCH_ROW;
  return {
    mode: 'band',
    box: { left: 0, top: 0, width, height: band },
    drawn: { left: round(-cropX), top: 0, width: round(dw), height: round(dh) },
    room: { left: Math.floor((width - roomWidth) / 2), top, width: Math.floor(roomWidth), height: Math.floor(height - top - margin) },
    view: { left: cropX / dw, top: 0, right: (cropX + width) / dw, bottom: band / dh },
    margin,
  };
}
