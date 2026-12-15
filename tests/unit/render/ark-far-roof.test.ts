/**
 * The far ark's roof shows no streak (step 26n). At the farthest zoom of the map in 3D the finished ark's roof showed a broken
 * pale streak along its ridge (the sweep of 2026-12-15, complete, yaw 315 and 225): the far roof and its coat of tar lay 0.035 m
 * apart and fought for the same pixels. The coat is the roof a little larger every way, so art/ark.ts `farOf` leaves the roof out
 * once the coat stands; this holds the files to what that rests on.
 */
import { describe, expect, it } from 'vitest';
import { Box3 } from 'three';
import type { Mesh } from 'three';
import { kitFile } from './ark-files.ts';

describe("the far ark's roof", () => {
  it('lies whole inside its coat of tar, so the coat alone shows it', async () => {
    const scene = await kitFile('ark_far');
    if (!scene) throw new Error('no ark_far');
    const box = (name: string): Box3 => {
      const node = scene.getObjectByName(name);
      if (!node) throw new Error(`no ${name}`);
      node.updateWorldMatrix(true, true);
      return new Box3().setFromObject(node);
    };
    const roof = box('far_roof');
    const tar = box('far_roof_tar');
    expect(tar.containsBox(roof)).toBe(true);
    // The coat's top over the roof's at every place along the ridge and down to the edges.
    const top = (name: string): Map<string, number> => {
      const out = new Map<string, number>();
      scene.getObjectByName(name)?.traverse((o) => {
        const m = o as Mesh;
        if (!m.isMesh) return;
        const p = m.geometry.getAttribute('position');
        for (let i = 0; i < p.count; i++) {
          const k = Math.abs(p.getZ(i)).toFixed(3);
          out.set(k, Math.max(out.get(k) ?? -Infinity, p.getY(i)));
        }
      });
      return out;
    };
    const roofTop = top('far_roof');
    const tarTop = top('far_roof_tar');
    let looked = 0;
    for (const [z, y] of roofTop) {
      const t = tarTop.get(z);
      if (t === undefined) continue;
      looked++;
      expect(t, `at ${z} across`).toBeGreaterThan(y + 0.02);
    }
    expect(looked).toBeGreaterThanOrEqual(5);
  });
});
