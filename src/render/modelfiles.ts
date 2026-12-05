/**
 * Loading the model set's files (see models.ts for what a model is and assets.ts for where the files
 * come from). Needs the browser: the textures are measured on a canvas.
 */

import { BufferAttribute, Mesh } from 'three';
import type { BufferGeometry, Material, Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { toPalette } from './recolour.ts';
import type { Catalog, TextureStore } from './assets.ts';
import { dressMaterial } from './assets.ts';
import { boxOf, kindOfFile } from './models.ts';
import type { Model, ModelKind, ModelPart } from './models.ts';

/** Turns a loaded glTF scene into parts: each mesh's geometry with its transform baked in. */
export function partsOf(root: Object3D): ModelPart[] {
  const parts: ModelPart[] = [];
  root.updateMatrixWorld(true);
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    const materials = Array.isArray(o.material) ? (o.material as Material[]) : [o.material as Material];
    const geo = (o.geometry as BufferGeometry).clone();
    geo.applyMatrix4(o.matrixWorld);
    if (materials.length === 1) parts.push({ geometry: geo, material: materials[0] as Material });
    else {
      for (const group of geo.groups) {
        const g = geo.clone();
        const index = g.index;
        if (index) g.setIndex(Array.from(index.array).slice(group.start, group.start + group.count));
        g.clearGroups();
        parts.push({ geometry: g, material: materials[group.materialIndex ?? 0] as Material });
      }
    }
  });
  return parts;
}

/**
 * The same attributes on every part of the files (indexed; position, normal, uv, a four-channel
 * colour), so that all parts with one material can share one batch.
 */
function batchable(geo: BufferGeometry): BufferGeometry {
  const count = geo.getAttribute('position').count;
  if (!geo.index) geo.setIndex(Array.from({ length: count }, (_, i) => i));
  if (!geo.getAttribute('normal')) geo.computeVertexNormals();
  if (!geo.getAttribute('uv')) geo.setAttribute('uv', new BufferAttribute(new Float32Array(count * 2), 2));
  const colour = geo.getAttribute('color');
  if (!colour || colour.itemSize !== 4 || !(colour.array instanceof Uint16Array)) {
    const out = new Uint16Array(count * 4).fill(65535);
    if (colour) for (let i = 0; i < count; i++) for (let k = 0; k < Math.min(4, colour.itemSize); k++) out[i * 4 + k] = Math.round(Math.min(1, Math.max(0, colour.getComponent(i, k))) * 65535);
    geo.setAttribute('color', new BufferAttribute(out, 4, true));
  }
  for (const name of Object.keys(geo.attributes)) if (!['position', 'normal', 'uv', 'color'].includes(name)) geo.deleteAttribute(name);
  geo.computeBoundingBox();
  geo.computeBoundingSphere();
  return geo;
}

/**
 * Loads the model files the catalog names (all of them, or without the kinds in `skip`). Parts
 * that use a material of the same name share one material, dressed once with its texture set and
 * prepared by `prepare` (with the texture's mean luminance). A file that fails is left out; the
 * stand-in of its kind stays.
 */
export async function loadModels(catalog: Catalog, store: TextureStore, skip: ReadonlySet<ModelKind>, prepare: (material: Material, mean: number | null) => void): Promise<{ loaded: { kind: ModelKind; model: Model }[]; materials: Material[]; bytes: number }> {
  const loader = new GLTFLoader();
  const shared = new Map<string, Material>();
  const dressing = new Map<string, Promise<void>>();
  const loaded: { kind: ModelKind; model: Model }[] = [];
  const jobs = [...catalog.models].map(async ([name, url]) => {
    const kind = kindOfFile(name);
    if (!kind || skip.has(kind)) return;
    try {
      const gltf = await loader.loadAsync(url);
      const parts = partsOf(gltf.scene).map((p) => {
        const key = p.material.name || p.material.uuid;
        let m = shared.get(key);
        if (!m) {
          m = p.material;
          shared.set(key, m);
          const material = m;
          dressing.set(
            key,
            dressMaterial(material, store).then((d) => {
              prepare(material, d ? d.mean : null);
              material.needsUpdate = true;
            }),
          );
        } else if (m !== p.material) p.material.dispose();
        return { geometry: batchable(p.geometry), material: m };
      });
      loaded.push({ kind, model: { parts, metric: true, name, ...boxOf(parts) } });
    } catch {
      // The stand-in stays for this kind; the map still works.
    }
  });
  await Promise.all(jobs);
  await Promise.all(dressing.values());
  toPalette(loaded.flatMap((l) => l.model.parts));
  // Variants in the manifest's order, whatever order the files arrived in.
  const order = [...catalog.models.keys()];
  loaded.sort((a, b) => order.indexOf(a.model.name ?? '') - order.indexOf(b.model.name ?? ''));
  return { loaded, materials: [...shared.values()], bytes: 0 };
}
