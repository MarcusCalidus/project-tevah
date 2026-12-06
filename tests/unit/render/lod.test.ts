import { BoxGeometry, BufferAttribute, MeshStandardMaterial, Vector3 } from 'three';
import { describe, expect, it } from 'vitest';
import { kindOfFile, lodBaseOf, standInLibrary } from '../../../src/render/models.ts';
import type { Model } from '../../../src/render/models.ts';
import { toPalette } from '../../../src/render/recolour.ts';
import { sceneColours } from '../../../src/art/palette.ts';

function model(name: string, materials: MeshStandardMaterial[]): Model {
  return { name, metric: true, size: new Vector3(1, 1, 1), min: new Vector3(), parts: materials.map((material) => ({ geometry: new BoxGeometry(), material })) };
}

describe('low-detail trees (`<model>_lod1` in the manifest)', () => {
  it('reads a low-detail file as the kind of its model, never as a variant of its own', () => {
    expect(lodBaseOf('conifer_pine_a_lod1')).toBe('conifer_pine_a');
    expect(lodBaseOf('conifer_pine_a')).toBeNull();
    expect(kindOfFile('conifer_pine_a_lod1')).toBe('pine');
    expect(kindOfFile('conifer_cypress_young_b_lod1')).toBe('cypressYoung');

    const lib = standInLibrary();
    const bark = new MeshStandardMaterial({ name: 'bark_conifer' });
    const full = model('conifer_pine_a', [bark]);
    const low = model('conifer_pine_a_lod1', [bark]);
    lib.useFiles(
      [
        { kind: 'pine', model: full },
        { kind: 'pine', model: low },
      ],
      [bark],
    );
    expect(lib.variants('pine')).toBe(1);
    expect(lib.get('pine', 0)).toBe(full);
    expect(lib.lod(full)).toEqual({ model: low, fromFile: true });
  });

  it('falls back without a file: the model without its foliage cards, or nothing when it has none', () => {
    const lib = standInLibrary();
    const needles = new MeshStandardMaterial({ name: 'needles' });
    const card = new MeshStandardMaterial({ name: 'cypress_card', alphaTest: 0.5 });
    const tree = model('conifer_cypress_a', [needles, card]);
    const rock = model('rock_boulder_a', [new MeshStandardMaterial({ name: 'rock' })]);
    lib.useFiles(
      [
        { kind: 'cypress', model: tree },
        { kind: 'rock', model: rock },
      ],
      [],
    );
    const core = lib.lod(tree);
    expect(core?.fromFile).toBe(false);
    expect(core?.model.parts.map((p) => p.material.name)).toEqual(['needles']);
    expect(lib.lod(rock)).toBeNull();
  });
});

describe('the model set brought to the palette', () => {
  it('scales a cypress’s needles so their mean is its palette mix, keeping their light and dark', () => {
    const geometry = new BoxGeometry();
    const n = geometry.getAttribute('position').count;
    const colours = new Float32Array(n * 4);
    for (let i = 0; i < n; i++) colours.set([0.01 * (1 + (i % 2)), 0.03 * (1 + (i % 2)), 0.02, 1], i * 4);
    geometry.setAttribute('color', new BufferAttribute(colours, 4));
    toPalette([{ name: 'conifer_cypress_a', parts: [{ geometry, material: new MeshStandardMaterial({ name: 'needles' }) }] }]);
    const c = geometry.getAttribute('color');
    let g = 0;
    for (let i = 0; i < n; i++) g += c.getY(i);
    const s = sceneColours();
    const want = s.needle.deep.linear[1] * 0.3 + s.forestFloor.deep.linear[1] * 0.3 + s.dusk.base.linear[1] * 0.4;
    expect(g / n).toBeCloseTo(want, 5);
    // Lighter vertices stay lighter.
    expect(c.getY(1)).toBeGreaterThan(c.getY(0));
  });

  it('keeps the low-detail cypress core at the needles’ own dark tone, the full core a step towards dusk', () => {
    const mean = (name: string): number => {
      const geometry = new BoxGeometry();
      const n = geometry.getAttribute('position').count;
      const colours = new Float32Array(n * 4);
      for (let i = 0; i < n; i++) colours.set([0.02, 0.04, 0.02, 1], i * 4);
      geometry.setAttribute('color', new BufferAttribute(colours, 4));
      toPalette([{ name, parts: [{ geometry, material: new MeshStandardMaterial({ name: 'needles' }) }] }]);
      const c = geometry.getAttribute('color');
      let g = 0;
      for (let i = 0; i < n; i++) g += c.getY(i);
      return g / n;
    };
    const s = sceneColours();
    expect(mean('conifer_cypress_a_lod1')).toBeCloseTo(s.needle.deep.linear[1] * 0.45 + s.forestFloor.deep.linear[1] * 0.55, 5);
    expect(mean('conifer_cypress_a')).toBeLessThan(mean('conifer_cypress_a_lod1'));
  });
});
