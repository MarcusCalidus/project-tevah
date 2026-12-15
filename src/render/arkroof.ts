/**
 * The ark's roof in one tone near and far (step 27). The kit's files colour the roof's coat of tar each
 * in their own way: the near files (`ark_bay_mid`, `ark_bay_end`) with darker vertex colours than their
 * low-detail files and the far stand-in (`ark_far`), whose roof came out about half as light again on
 * screen (L* 38 against 27 at 1440 × 900), so the roof grew paler where the far stand-in took the near
 * model's place. The files are not built again for it: when the kit loads, the coat of the low-detail
 * and far roofs is brought to the near roof's mean colour, channel by channel, measured over the faces
 * that look up (the roof's top, by area). What varies within a face stays as the file has it.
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
 * Scales the vertex colours of `others` (each by itself) so that the mean colour of their faces that look
 * up is `target`'s (upColour). A geometry with no such faces, or none in the target, is left as it is.
 * Returns how many were changed.
 */
export function matchUpColour(target: readonly BufferGeometry[], others: readonly BufferGeometry[]): number {
  const want = upColour(target);
  if (!want) return 0;
  let changed = 0;
  for (const geo of new Set(others)) {
    if (target.includes(geo)) continue;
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
