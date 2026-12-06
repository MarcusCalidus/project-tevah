import { Group, Matrix4, Quaternion, Vector3 } from 'three';
import type { ShaderMaterial } from 'three';
import { afterEach, describe, expect, it } from 'vitest';
import { BROAD_SPOT, CONTACT_STRENGTH, contactFalloff, contactLevel, ContactShadows, PERSON_SPOT, setContactLevel } from '../../../src/render/contact.ts';
import { HeightGrid } from '../../../src/render/heights.ts';
import { tone } from '../../../src/render/standins.ts';

/** A sloping piece of land: rising to the east and, less, to the south. */
const land = (): HeightGrid => new HeightGrid({ x0: -2, z0: -2, x1: 2, z1: 2 }, 0.05, undefined, (x, z) => 0.2 + 0.1 * x + 0.04 * z);

describe('contact shadows (contact.ts)', () => {
  afterEach(() => setContactLevel(false));

  it('is a filled soft disc: darkest in the middle, falling steadily to nothing at the edge, never a ring', () => {
    expect(contactFalloff(0)).toBe(1);
    expect(contactFalloff(1)).toBe(0);
    expect(contactFalloff(1.5)).toBe(0);
    let last = contactFalloff(0);
    for (let i = 1; i <= 200; i++) {
      const v = contactFalloff(i / 200);
      // Never rises again away from the middle (a ring would).
      expect(v).toBeLessThanOrEqual(last);
      last = v;
    }
    // Soft: half way out it is well under the middle's darkness, and it fades out, not cut off.
    expect(contactFalloff(0.5)).toBeLessThan(0.65);
    expect(contactFalloff(0.95)).toBeLessThan(0.02);
  });

  it('is darker where the sun casts no shadows (the low level), lighter where it does', () => {
    setContactLevel(false);
    expect(contactLevel()).toBe(CONTACT_STRENGTH.withoutShadows);
    setContactLevel(true);
    expect(contactLevel()).toBe(CONTACT_STRENGTH.withShadows);
    expect(CONTACT_STRENGTH.withShadows).toBeLessThan(CONTACT_STRENGTH.withoutShadows);
    // Never black: even in the middle the ground shows through.
    expect(CONTACT_STRENGTH.withoutShadows).toBeLessThanOrEqual(0.7);
  });

  it('is drawn in the palette’s shadow colour, writes no depth and lies above the land with a polygon offset', () => {
    const c = new ContactShadows(land());
    const m = c.mesh.material as ShaderMaterial;
    expect((m.uniforms['uColour'] as { value: { getHex(): number } }).value.getHex()).toBe(tone('dusk', 'base').getHex());
    expect(m.transparent).toBe(true);
    expect(m.depthWrite).toBe(false);
    expect(m.polygonOffset).toBe(true);
    expect(m.polygonOffsetFactor).toBeLessThan(0);
    expect(c.mesh.castShadow).toBe(false);
    c.dispose();
  });

  it('lies under the feet on the land’s height, tilted to its slope, and follows a walker', () => {
    const h = land();
    const c = new ContactShadows(h);
    c.set('people', [
      { x: 0.1, z: 0.2, ...PERSON_SPOT },
      { x: -0.3, z: 0.4, ...BROAD_SPOT, yaw: 1 },
    ]);
    expect(c.count).toBe(2);
    const a = c.spotAt(0);
    expect(a?.x).toBeCloseTo(0.1, 6);
    expect(a?.z).toBeCloseTo(0.2, 6);
    // A hair above the land: never under it, never visibly off it.
    expect((a?.y ?? 0) - h.at(0.1, 0.2)).toBeGreaterThan(0);
    expect((a?.y ?? 0) - h.at(0.1, 0.2)).toBeLessThan(0.003);
    // Tilted with the slope: the patch's up is the land's normal (rising east and south: leaning west and north).
    const m = new Matrix4();
    c.mesh.getMatrixAt(0, m);
    const q = new Quaternion();
    m.decompose(new Vector3(), q, new Vector3());
    const up = new Vector3(0, 1, 0).applyQuaternion(q);
    expect(up.x).toBeLessThan(0);
    expect(up.z).toBeLessThan(0);
    expect(up.y).toBeGreaterThan(0.9);
    // A walker's patch follows.
    c.move('people', 1, 0.5, -0.5, 2);
    const b = c.spotAt(1);
    expect(b?.x).toBeCloseTo(0.5, 6);
    expect(b?.z).toBeCloseTo(-0.5, 6);
    expect((b?.y ?? 0) - h.at(0.5, -0.5)).toBeGreaterThan(0);
    c.dispose();
  });

  it('keeps groups apart: one group is replaced or cleared without touching the others', () => {
    const c = new ContactShadows(land());
    c.set('people', [{ x: 0, z: 0, ...PERSON_SPOT }]);
    c.set('hex:12', [
      { x: 1, z: 1, rx: 0.02, rz: 0.04 },
      { x: 1.1, z: 1, rx: 0.02, rz: 0.04 },
    ]);
    expect(c.count).toBe(3);
    c.set('hex:12', [{ x: 1, z: 1, rx: 0.02, rz: 0.04 }]);
    expect(c.count).toBe(2);
    c.clear('hex:12');
    expect(c.count).toBe(1);
    expect(c.spotAt(0)?.x).toBeCloseTo(0, 6);
    c.clear('nobody');
    expect(c.count).toBe(1);
    c.dispose();
  });

  it('grows past its first capacity and stays where it was added', () => {
    const parent = new Group();
    const c = new ContactShadows(land(), 2);
    parent.add(c.mesh);
    const many = Array.from({ length: 40 }, (_, i) => ({ x: -1 + i * 0.05, z: 0, ...PERSON_SPOT }));
    c.set('herd', many);
    expect(c.count).toBe(40);
    expect(c.mesh.parent).toBe(parent);
    expect(parent.children).toHaveLength(1);
    expect(c.spotAt(39)?.x).toBeCloseTo(-1 + 39 * 0.05, 6);
    c.dispose();
    expect(parent.children).toHaveLength(0);
  });

  it('is broader under a Nephilim than under anyone else, and about a person’s footprint', () => {
    expect(BROAD_SPOT.rx).toBeGreaterThan(PERSON_SPOT.rx);
    expect(BROAD_SPOT.rz).toBeGreaterThan(PERSON_SPOT.rz);
    // Half extents in world units (a hex is 20 m): well under a metre, so it stays under the feet.
    for (const s of [PERSON_SPOT, BROAD_SPOT]) {
      expect(s.rx * 20).toBeLessThan(1);
      expect(s.rz * 20).toBeLessThan(1);
    }
  });
});
