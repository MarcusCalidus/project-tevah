/**
 * The look of the two region states on the map, now that no hex is shown (decision 156): a soft wash
 * over the region's land, with no rim line and no dashes along its outline. Where each wash lies,
 * how soft its edge is and the threatened wash's patches are worked out in render/fields.ts; this
 * file holds what they look like, from the one palette.
 *
 * `threatened` and `unsafe` differ in pattern and in lightness, not only in hue, so that a player who
 * does not tell colours apart still tells them apart:
 *   - threatened: a light amber wash broken into soft patches (strong in the patches, faint between);
 *   - unsafe: a dark, even wash, the tar's warm near-black (never purple), which also darkens what stands there.
 * Both are still: nothing pulses. A change of state comes and goes over at least four tenths of a
 * second (render/overlay.ts).
 *
 * No DOM here: the unit tests read it.
 */

import { mix, PALETTE } from './palette.ts';
import type { Rgb } from './palette.ts';

/**
 * The threatened wash's colour: a pale amber (the warning's tone mixed towards paper), so threatened
 * land is clearly paler than the land round it, also in grey (before the cure round of step 24 it was
 * the warning's base tone, which left light grass and ripe grain no paler).
 */
export const THREAT_WASH: Rgb = PALETTE.threat.pale;
/** How strongly the threatened wash covers the ground in its patches (between them, the patches' low share of it). */
export const THREAT_STRENGTH = 0.4;

/**
 * The threatened wash's look, in three versions for the maintainer to choose from pictures (the
 * third round of step 24; the default stays T1 until he chooses, render/washstyle.ts):
 *   - colour: what it lays on the land; strength: how strongly, well inside the region in its
 *     patches (between them, `patch.low` of it, never less);
 *   - patch: the soft mottling: a noise of `cells` per world unit, its soft step `soft` (narrower is
 *     clearer), from `low` to 1;
 *   - rim, rimFade: how much stronger it is just inside its edge (a share of the byte), over how far.
 * T1 is the cured look: pale and even. T2 has the amber's colour back and a clear soft mottling.
 * T3 is laid on as a painter's wash is: its colour pools along its edge and fades inward, with
 * broad soft blooms inside, so it reads as a tint on the land and not as a kind of ground.
 */
export interface ThreatLook {
  readonly colour: Rgb;
  readonly strength: number;
  readonly patch: { readonly cells: number; readonly low: number; readonly soft: readonly [number, number] };
  readonly rim: number;
  readonly rimFade: number;
}
export type ThreatStyle = 't1' | 't2' | 't3';
export const THREAT_LOOKS: Readonly<Record<ThreatStyle, ThreatLook>> = {
  t1: { colour: THREAT_WASH, strength: THREAT_STRENGTH, patch: { cells: 1.9, low: 0.7, soft: [-0.25, 0.35] }, rim: 0.1, rimFade: 0.2 },
  t2: { colour: mix(PALETTE.threat.light, PALETTE.threat.pale, 0.6), strength: 0.75, patch: { cells: 2.4, low: 0.67, soft: [-0.06, 0.16] }, rim: 0.1, rimFade: 0.2 },
  t3: { colour: PALETTE.threat.pale, strength: 0.5, patch: { cells: 1.2, low: 0.8, soft: [-0.2, 0.3] }, rim: 0.4, rimFade: 0.45 },
};

/** The unsafe wash's colour: dark and warm, the tar's near-black. */
export const UNSAFE_WASH: Rgb = PALETTE.tar.base;
/** How strongly the unsafe wash covers the ground, evenly, and how far it first drains the ground's colour towards grey. */
export const UNSAFE_STRENGTH = 0.55;
export const UNSAFE_GREY = 0.6;

/** How much an unsafe region darkens the things that stand in it (trees, houses, people), towards the wash's colour. */
export const UNSAFE_DARKEN = 0.55;

/** The planning view draws the washes a little stronger: its flat colours are lighter than the lit land. */
export const PLANNING_WASH_BOOST = 1.15;
