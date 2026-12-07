import { describe, expect, it } from 'vitest';
import { BatchedMesh, BoxGeometry, Matrix4, MeshBasicMaterial, Vector3 } from 'three';
import { keepInBounds, rebound } from '../../../src/render/bounds.ts';

/** A batch with one box drawn at the origin, its bounds made as the first frame makes them. */
function batch(): { mesh: BatchedMesh; geometry: number } {
  const mesh = new BatchedMesh(16, 1000, 2000, new MeshBasicMaterial());
  const geometry = mesh.addGeometry(new BoxGeometry(1, 1, 1));
  mesh.setMatrixAt(mesh.addInstance(geometry), new Matrix4());
  mesh.computeBoundingSphere();
  return { mesh, geometry };
}

describe('the bounds of batched meshes (render/bounds.ts)', () => {
  it('are made again when an instance is placed outside them (a pile placed after the first frame is drawn)', () => {
    const { mesh, geometry } = batch();
    const far = new Vector3(40, 0, 0);
    expect(mesh.boundingSphere?.containsPoint(far)).toBe(false);
    mesh.setMatrixAt(mesh.addInstance(geometry), new Matrix4().makeTranslation(far));
    keepInBounds(mesh, far.x, far.y, far.z);
    // The renderer makes dropped bounds again before culling (three.js Frustum.intersectsObject).
    expect(mesh.boundingSphere).toBeNull();
    mesh.computeBoundingSphere();
    expect(mesh.boundingSphere?.containsPoint(far)).toBe(true);
  });

  it('are kept when an instance lies well inside them', () => {
    const { mesh } = batch();
    const before = mesh.boundingSphere;
    keepInBounds(mesh, 0, 0, 0, 0.1);
    expect(mesh.boundingSphere).toBe(before);
  });

  it('take in a second station set up after the first frame (the ark’s gear, rebound after an update)', () => {
    const { mesh, geometry } = batch();
    const second = new Vector3(-25, 0, 3);
    mesh.setMatrixAt(mesh.addInstance(geometry), new Matrix4().makeTranslation(second));
    expect(mesh.boundingSphere?.containsPoint(second)).toBe(false);
    rebound([mesh]);
    expect(mesh.boundingSphere?.containsPoint(second)).toBe(true);
  });
});
