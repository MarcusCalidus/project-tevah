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
 * The threatened wash's look, in three versions for the maintainer to choose from pictures. All three
 * follow his answer of 2026-12-08 (decision 208): a pale tint with the amber's colour back and a soft
 * pattern, paler than the land round it so that it is seen without colour too, clearly amber and
 * mottled, so that it reads as a state laid on the land; none is a drawn edge or a ribbon, none the
 * even pale straw of the cured look. They differ in how strong the amber is, how coarse the mottling
 * and how the edge is feathered:
 *   - colour: what it lays on the land; strength: how strongly, well inside the region in its
 *     patches (between them, `patch.low` of it, never less);
 *   - patch: the soft mottling: a noise of `cells` per world unit (fewer is coarser), its soft step
 *     `soft` (narrower is clearer), from `low` to 1;
 *   - rim, rimFade: how much stronger it is just inside its edge (a share of the byte), over how far:
 *     a tenth at most, as the unsafe wash has (WASH_RIM), so the edge is found; never enough to read
 *     as a drawn edge (at most 3 L* over its strength within, tested);
 *   - feather, featherFade: how much weaker it comes in at its edge with safe land, easing to its full
 *     strength over `featherFade` (world units) past where it has risen: a softer, feathered edge. It
 *     is full again within the bend's reach of the edge (render/fields.ts WASH_REACH: at most 0.064),
 *     so the wash's rule holds as before.
 * T1: lighter amber, fine mottling, a plain edge. T2 (drawn unless the page asks for another,
 * render/washstyle.ts): middle amber, middle mottling, a slightly feathered edge. T3: strong amber,
 * coarse mottling, a broader feather and no lift at its edge.
 */
export interface ThreatLook {
  readonly colour: Rgb;
  readonly strength: number;
  readonly patch: { readonly cells: number; readonly low: number; readonly soft: readonly [number, number] };
  readonly rim: number;
  readonly rimFade: number;
  readonly feather: number;
  readonly featherFade: number;
}
export type ThreatStyle = 't1' | 't2' | 't3';
export const THREAT_LOOKS: Readonly<Record<ThreatStyle, ThreatLook>> = {
  t1: { colour: mix(PALETTE.threat.light, PALETTE.threat.pale, 0.62), strength: 0.64, patch: { cells: 3.4, low: 0.72, soft: [-0.15, 0.25] }, rim: 0.1, rimFade: 0.2, feather: 0, featherFade: 0.06 },
  t2: { colour: mix(PALETTE.threat.light, PALETTE.threat.pale, 0.6), strength: 0.72, patch: { cells: 2.2, low: 0.68, soft: [-0.14, 0.24] }, rim: 0.1, rimFade: 0.2, feather: 0.15, featherFade: 0.04 },
  t3: { colour: mix(PALETTE.threat.light, PALETTE.threat.pale, 0.55), strength: 0.82, patch: { cells: 1.3, low: 0.66, soft: [-0.2, 0.3] }, rim: 0, rimFade: 0.2, feather: 0.35, featherFade: 0.06 },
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
