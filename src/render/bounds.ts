/**
 * Bounds of batched meshes (the ark's gear, the map's objects). A BatchedMesh keeps the bounding
 * sphere it was first drawn with, and the renderer culls the whole batch by it: an instance placed
 * later outside it (a station set up, a pile in a later season) would never be drawn. These make the
 * bounds again when that happens.
 */

import { Vector3 } from 'three';
import type { BatchedMesh } from 'three';

const probe = new Vector3();

/** Drops a batch's bounds when a point lies outside them (or near their edge): they are made again before the next frame is culled. */
export function keepInBounds(mesh: BatchedMesh, x: number, y: number, z: number, margin = 0.5): void {
  const sphere = mesh.boundingSphere;
  if (sphere && sphere.distanceToPoint(probe.set(x, y, z)) > -margin) {
    mesh.boundingSphere = null;
    mesh.boundingBox = null;
  }
}

/** Makes every batch's bounds again from what it holds now. */
export function rebound(batches: Iterable<BatchedMesh>): void {
  for (const b of batches) {
    b.computeBoundingBox();
    b.computeBoundingSphere();
  }
}
