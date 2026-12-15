/**
 * The land's skirt (step 26k, round 2): a flat ring round the land as drawn, out to beyond the camera's far plane, in the tone the
 * land's own margin turns to at its outer edge (shaders.ts `edgeMist`, `uEdge`). Turned to a diagonal at the farthest zooms of the
 * 3D view, the view's corners reached past the margin's end: a wedge of the background with a straight edge where the ground ended.
 * The skirt carries the margin's tone on, so that no end of the ground and no sky shows at any yaw.
 *
 * Its tone is the margin's at its end, written as the margin's shader writes it there (the edge mist's mix comes after the light, the
 * fog and the tone mapping): unlit, unfogged, the same value, so that no seam shows where they meet. It tells nothing: it lies outside
 * the map, where the margin already shows nothing but this tone. One mesh, one material, one draw; it lies in the land's group, so
 * that it goes with the land in the flat planning view.
 */

import { BufferAttribute, BufferGeometry, Mesh, ShaderMaterial } from 'three';
import type { Rect } from './coords.ts';
import { shared } from './shaders.ts';

/** How far the skirt reaches beyond the land as drawn, world units: past the camera's far plane (camera.ts, 200) from any place it can stand. */
export const SKIRT_REACH = 400;
/** How far the skirt reaches in under the margin's outer edge, where the margin already shows only the skirt's tone (world units). */
export const SKIRT_UNDER = 0.3;

/** The ring's bounds: its hole (inside the land as drawn) and its outer edge. */
export function skirtRect(land: Rect): { readonly hole: Rect; readonly outer: Rect } {
  const hole = { x0: land.x0 + SKIRT_UNDER, z0: land.z0 + SKIRT_UNDER, x1: land.x1 - SKIRT_UNDER, z1: land.z1 - SKIRT_UNDER };
  const outer = { x0: land.x0 - SKIRT_REACH, z0: land.z0 - SKIRT_REACH, x1: land.x1 + SKIRT_REACH, z1: land.z1 + SKIRT_REACH };
  return { hole, outer };
}

/**
 * The skirt round `land` (the land as drawn: the map and its margin) at height `y` (a little under the margin's lowest ground along
 * the ring's inner edge, so that it never shows through the land).
 */
export function skirtMesh(land: Rect, y: number): Mesh {
  const { hole: h, outer: o } = skirtRect(land);
  // Eight corners: the outer ring's four, then the hole's four; four quads between them, every triangle facing up.
  const p = [
    [o.x0, o.z0],
    [o.x1, o.z0],
    [o.x1, o.z1],
    [o.x0, o.z1],
    [h.x0, h.z0],
    [h.x1, h.z0],
    [h.x1, h.z1],
    [h.x0, h.z1],
  ] as const;
  const position = new Float32Array(p.length * 3);
  p.forEach(([x, z], i) => position.set([x, y, z], i * 3));
  // Each side: outer i, outer i+1, hole i+1, hole i (counterclockwise seen from above, +y up, so that the faces look up).
  const index: number[] = [];
  for (let i = 0; i < 4; i++) {
    const a = i;
    const b = (i + 1) % 4;
    const c = 4 + ((i + 1) % 4);
    const d = 4 + i;
    index.push(a, d, c, a, c, b);
  }
  const geometry = new BufferGeometry();
  geometry.setAttribute('position', new BufferAttribute(position, 3));
  geometry.setIndex(index);
  geometry.computeBoundingSphere();
  const material = new ShaderMaterial({
    uniforms: { uEdge: shared.uEdge },
    vertexShader: /* glsl */ `void main() { gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
    fragmentShader: /* glsl */ `uniform vec3 uEdge;\nvoid main() { gl_FragColor = vec4(uEdge, 1.0); }`,
    fog: false,
    toneMapped: false,
  });
  const mesh = new Mesh(geometry, material);
  mesh.name = 'skirt';
  mesh.frustumCulled = false;
  mesh.matrixAutoUpdate = false;
  mesh.updateMatrix();
  return mesh;
}
