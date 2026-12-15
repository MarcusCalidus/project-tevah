/**
 * The ark's roof in one tone near and far (step 27). The kit's files colour the roof's coat of tar each
 * in their own way: the near files (`ark_bay_mid`, `ark_bay_end`) with darker vertex colours than their
 * low-detail files and the far stand-in (`ark_far`), whose roof came out about half as light again on
 * screen (L* 38 against 27 at 1440 × 900), so the roof grew paler where the far stand-in took the near
 * model's place. The files are not built again for it: when the kit loads, the coat of the low-detail
 * and far roofs is brought to the near roof's mean colour, channel by channel, measured over the faces
 * that look up (the roof's top, by area). What varies within a face stays as the file has it.
 *
 * The tone comes from the near middle bay's roof; if that file did not load, from the near end bay's,
 * and if neither did, from ROOF_UP_TONE, the near roof's tone as measured (`roofTone`).
 *
 * The far stand-in's wall coat (`far_coat`) is not matched, though it has faces that look up: they are
 * the tops of the four corner timbers (squares of half a metre) and sills three centimetres wide along
 * the tops of the walls, inside the roof's outline seen from above. They are the wall coat's, not the
 * roof's, and matching scales a whole geometry, so matching them would darken the far walls to under
 * half: the wall coat's tone near and far is a question of its own, left for a later step.
 */

import type { BufferAttribute, BufferGeometry } from 'three';

/** The mean colour (linear rgb) of a geometry's faces that look up, weighted by their area seen from above; null when it has none or no colours. */
export function upColour(geos: readonly BufferGeometry[]): [number, number, number] | null {
  const sum = [0, 0, 0];
  let area = 0;
  for (const geo of geos) {
    const pos = geo.getAttribute('position');
    const col = geo.getAttribute('color') as BufferAttribute | undefined;
    if (!pos || !col) continue;
    const index = geo.index;
    const count = index ? index.count : pos.count;
    const at = (k: number): number => (index ? index.getX(k) : k);
    for (let t = 0; t + 2 < count; t += 3) {
      const a = at(t);
      const b = at(t + 1);
      const c = at(t + 2);
      const ux = pos.getX(b) - pos.getX(a);
      const uy = pos.getY(b) - pos.getY(a);
      const uz = pos.getZ(b) - pos.getZ(a);
      const wx = pos.getX(c) - pos.getX(a);
      const wy = pos.getY(c) - pos.getY(a);
      const wz = pos.getZ(c) - pos.getZ(a);
      // The normal's upward part times twice the area: the area seen from above, for a face that looks up.
      const ny = uz * wx - ux * wz;
      const len = Math.hypot(uy * wz - uz * wy, ny, ux * wy - uy * wx);
      if (len <= 0 || ny / len < 0.6) continue;
      for (let k = 0; k < 3; k++) sum[k] = (sum[k] as number) + ((col.getComponent(a, k) + col.getComponent(b, k) + col.getComponent(c, k)) / 3) * ny;
      area += ny;
    }
  }
  return area > 0 ? (sum.map((s) => s / area) as [number, number, number]) : null;
}

/**
 * The near roof's tone as measured (linear rgb, upColour of `ark_bay_mid`'s `roof_tar`): what the roofs
 * far off take when neither near bay's file has loaded. ark-roof.test.ts holds it to the kit.
 */
export const ROOF_UP_TONE: readonly [number, number, number] = [0.023305, 0.017142, 0.013637];

/** The tone the roofs far off take: that of the first of `roofs` (the near roofs' coats, in order) that has faces looking up, else ROOF_UP_TONE. */
export function roofTone(...roofs: readonly (readonly BufferGeometry[])[]): readonly [number, number, number] {
  for (const geos of roofs) {
    const c = upColour(geos);
    if (c) return c;
  }
  return ROOF_UP_TONE;
}

/**
 * Scales the vertex colours of `others` (each by itself) so that the mean colour of their faces that look
 * up is `want` (upColour). A geometry with no such faces is left as it is. Returns how many were changed.
 */
export function matchUpColour(want: readonly number[], others: readonly BufferGeometry[]): number {
  let changed = 0;
  for (const geo of new Set(others)) {
    const own = upColour([geo]);
    const col = geo.getAttribute('color') as BufferAttribute | undefined;
    if (!own || !col) continue;
    const scale = own.map((o, k) => (o > 1e-6 ? (want[k] as number) / o : 1));
    for (let i = 0; i < col.count; i++) for (let k = 0; k < 3; k++) col.setComponent(i, k, Math.min(1, col.getComponent(i, k) * (scale[k] as number)));
    col.needsUpdate = true;
    changed++;
  }
  return changed;
}
