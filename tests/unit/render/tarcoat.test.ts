/**
 * The surface of the ark's coat of tar (src/render/tarcoat.ts), measured on the kit's own files:
 * seams only where two planks of one course meet, never at a bay border, a corner or the entrance;
 * joints of neighbouring courses never in line (no cross of a joint over a course line, CONTRIBUTING
 * section 3); the same faces, flags and keys on a mirrored bay and on the coat's front; and values
 * that keep the coat a dull, dark tar (never a mirror, darker than the timbers).
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { BufferAttribute, BufferGeometry, MeshStandardMaterial } from 'three';
import type { Mesh, Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { describe, expect, it } from 'vitest';
import { BAY_M, COURSE_H } from '../../../src/art/ark.ts';
import { addTarSeams, copyTarSeams, patchTarShader, setTarSurface, TAR_FLAG, TAR_SURFACE, tarFaces } from '../../../src/render/tarcoat.ts';
import type { TarFace } from '../../../src/render/tarcoat.ts';

/** The coat's geometries of a kit file by node (indexed, with normals and UVs, as the renderer gets them). */
async function coatOf(file: string): Promise<Map<string, BufferGeometry>> {
  const buf = readFileSync(join('assets', 'models', `${file}.glb`));
  const gltf = await new GLTFLoader().parseAsync(buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) as ArrayBuffer, '');
  const out = new Map<string, BufferGeometry>();
  for (const node of [...gltf.scene.children] as Object3D[]) {
    node.traverse((o) => {
      const m = o as Mesh;
      if (m.isMesh && (m.material as MeshStandardMaterial).name === 'tar_coat') out.set(node.name, m.geometry.clone());
    });
  }
  return out;
}

const OUTER = /^tar_out_\d(_door)?$/;

/** Faces with seams, grouped by wall (normal) and course (its foot in U), the courses in order. */
function courses(faces: readonly TarFace[]): Map<string, TarFace[][]> {
  const walls = new Map<string, Map<number, TarFace[]>>();
  for (const f of faces) {
    if (!(f.flags & TAR_FLAG.seams)) continue;
    const wall = f.normal.map((x) => Math.round(x * 20)).join('|');
    const byCourse = walls.get(wall) ?? new Map<number, TarFace[]>();
    // A course by where its foot lies across the wall (to the centimetre).
    const c = Math.round(f.u0 * 100);
    byCourse.set(c, [...(byCourse.get(c) ?? []), f]);
    walls.set(wall, byCourse);
  }
  return new Map([...walls].map(([w, m]) => [w, [...m.entries()].sort((a, b) => a[0] - b[0]).map(([, fs]) => fs)]));
}

/** Where a course has its joints (along V), from the faces' joint flags. */
function jointsOf(course: readonly TarFace[]): number[] {
  const out: number[] = [];
  for (const f of course) {
    if (f.flags & TAR_FLAG.startJoint) out.push(f.v0);
    if (f.flags & TAR_FLAG.endJoint) out.push(f.v1);
  }
  return [...new Set(out.map((v) => Math.round(v * 1000) / 1000))];
}

describe('the coat of tar: seams where planks meet', () => {
  for (const file of ['ark_bay_mid', 'ark_bay_end']) {
    it(`${file}: joints inside the bay only, never in line from course to course`, async () => {
      const nodes = await coatOf(file);
      let checked = 0;
      for (const [node, geo] of nodes) {
        if (!OUTER.test(node)) continue;
        const { faces } = tarFaces(geo, false);
        for (const list of courses(faces).values()) {
          const lo = Math.min(...list.flat().map((f) => f.v0));
          const hi = Math.max(...list.flat().map((f) => f.v1));
          list.forEach((course, i) => {
            const here = jointsOf(course);
            // No joint at the wall's ends in this file (a bay border, where the plank goes on, or a corner).
            for (const v of here) expect(Math.min(Math.abs(v - lo), Math.abs(v - hi)), `${file} ${node}`).toBeGreaterThan(0.05);
            // Every face of the course is flagged at one end at most as the bay's border.
            for (const f of course) if (f.flags & TAR_FLAG.startBorder) expect(f.flags & TAR_FLAG.startJoint).toBe(0);
            const next = list[i + 1];
            if (!next) return;
            for (const v of jointsOf(next)) for (const w of here) expect(Math.abs(v - w), `${file} ${node} course ${i}`).toBeGreaterThan(0.3);
            checked += here.length;
          });
        }
      }
      expect(checked).toBeGreaterThan(20);
    });
  }

  it('a plank laid in courses and cut at its joints has seams at both ends', async () => {
    const geo = (await coatOf('ark_bay_mid')).get('tar_out_2');
    if (!geo) throw new Error('no tar_out_2');
    const { faces } = tarFaces(geo, false);
    const inner = faces.filter((f) => f.flags & TAR_FLAG.startJoint && f.flags & TAR_FLAG.endJoint);
    expect(inner.length).toBeGreaterThan(5);
    // A face is one plank in one course: one course high, at most a bay long.
    for (const f of inner) {
      expect(Math.abs(f.u1 - f.u0 - COURSE_H)).toBeLessThan(0.02);
      expect(f.v1 - f.v0).toBeLessThan(BAY_M);
    }
  });

  it('the low-detail bands get their course lines and drawn joints, and no seam at a bay border', async () => {
    const geo = (await coatOf('ark_bay_mid_lod1')).get('tar_out_1');
    if (!geo) throw new Error('no tar_out_1');
    const { faces } = tarFaces(geo, true);
    const bands = faces.filter((f) => f.flags & TAR_FLAG.band);
    expect(bands.length).toBeGreaterThan(0);
    for (const f of bands) {
      expect(f.flags & TAR_FLAG.seams).toBeTruthy();
      expect(f.flags & (TAR_FLAG.startJoint | TAR_FLAG.endJoint)).toBe(0);
      expect(f.flags & TAR_FLAG.startBorder && f.flags & TAR_FLAG.endBorder).toBeTruthy();
    }
    // The drawn joints move on by bandStep of a plank from course to course (each course's offset strays
    // by up to half of bandJitter, so two courses' by up to bandJitter), and each joint strays by up to
    // half of jointJitter: a joint stays at least a sixth of a plank (over half a metre) clear of every
    // joint of the course below, and a twelfth (about a third of a metre) clear of those two to five
    // courses below, so no joint lines up with one below (half a plank would line up every other course,
    // 0.4 every fifth).
    const step = TAR_SURFACE.bandStep;
    const spread = TAR_SURFACE.bandJitter + TAR_SURFACE.jointJitter;
    const clear = (k: number): number => {
      const d = (k * step) % 1;
      return Math.min(d, 1 - d) - spread;
    };
    expect(clear(1)).toBeGreaterThanOrEqual(1 / 6);
    for (const k of [2, 3, 4, 5]) expect(clear(k), `${k} courses below`).toBeGreaterThanOrEqual(1 / 12);
    expect((1 / 6) * TAR_SURFACE.plank).toBeGreaterThan(0.5);
    expect((1 / 12) * TAR_SURFACE.plank).toBeGreaterThan(0.3);
    // No drawn joint just short of a band's end (a bay border): no sliver of another tone and no seam there.
    expect(TAR_SURFACE.endClear).toBeGreaterThanOrEqual(0.25);
    expect(TAR_SURFACE.endClear).toBeLessThan(TAR_SURFACE.plank / 4);
  });

  it('a mirrored bay and the coat front carry the same faces, flags and keys', async () => {
    const geo = (await coatOf('ark_bay_mid')).get('tar_out_1');
    if (!geo) throw new Error('no tar_out_1');
    addTarSeams(geo, false);
    // The mirror as ark.ts makes it: x flipped, UVs kept.
    const mirror = geo.clone();
    const pos = mirror.getAttribute('position');
    for (let i = 0; i < pos.count; i++) pos.setX(i, -pos.getX(i));
    const nor = mirror.getAttribute('normal');
    for (let i = 0; i < nor.count; i++) nor.setX(i, -nor.getX(i));
    const a = tarFaces(geo, false).faces.map((f) => [f.flags, f.key, f.u0, f.v0]);
    const b = tarFaces(mirror, false).faces.map((f) => [f.flags, f.key, f.u0, f.v0]);
    expect(b).toEqual(a);
    // A piece cut from it (whole triangles, not indexed) gets the attributes of the faces it came from.
    const piece = geo.toNonIndexed();
    for (const name of ['tarSeam', 'tarFace']) piece.deleteAttribute(name);
    copyTarSeams(piece, geo);
    const flat = geo.toNonIndexed();
    for (const name of ['tarSeam', 'tarFace']) {
      const got = piece.getAttribute(name).array;
      const want = flat.getAttribute(name).array;
      expect(got.length).toBe(want.length);
      for (let i = 0; i < want.length; i++) expect(Math.abs((got[i] as number) - (want[i] as number))).toBeLessThan(1e-3);
    }
  });

  it('the corner timbers: their coat looks the same at every join of its steps, from foot to top', async () => {
    // A corner timber's coat comes in the outside coat's three steps (tar_out_1..3), one piece each;
    // the shader must give the pieces one tone, gloss and brush strokes, or the timber reads as spliced.
    let joins = 0;
    for (const [file, banded] of [['ark_bay_end', false], ['ark_bay_end_lod1', true]] as const) {
      const coat = await coatOf(file);
      for (const suffix of ['', '_door']) {
        const steps = [1, 2, 3].map((k) => {
          const geo = coat.get(`tar_out_${k}${suffix}`);
          if (!geo) throw new Error(`no tar_out_${k}${suffix} in ${file}`);
          return tarFaces(geo, banded).faces.filter((f) => f.d !== 0 && !(f.flags & TAR_FLAG.seams));
        });
        // The pieces' upright faces at the corner: a face of step k that meets a face of step k + 1 end
        // to end along the grain (V, which runs down in the loaded file), on one plane and one span across.
        const plane = (f: TarFace): string => [...f.normal.map((x) => Math.round(x * 100)), Math.round(f.d * 1000), Math.round(f.u0 * 1000), Math.round(f.u1 * 1000)].join('|');
        for (let k = 0; k + 1 < steps.length; k++) {
          for (const lo of steps[k] as TarFace[]) {
            const hi = (steps[k + 1] as TarFace[]).find((f) => plane(f) === plane(lo) && Math.min(Math.abs(f.v0 - lo.v1), Math.abs(f.v1 - lo.v0)) < 1e-3);
            if (!hi) continue;
            joins++;
            expect([hi.flags, hi.course], `${file}${suffix} tar_out_${k + 1}|${k + 2} at ${plane(lo)}`).toEqual([lo.flags, lo.course]);
          }
        }
      }
    }
    // four faces a timber (end, side, toward the bay, toward the end wall's middle) in full detail, fewer in low
    expect(joins).toBeGreaterThanOrEqual(2 * 2 * (8 + 3));
  });

  it('a geometry without a coat is left alone', () => {
    const plain = new BufferGeometry();
    plain.setAttribute('position', new BufferAttribute(new Float32Array(9), 3));
    copyTarSeams(plain, new BufferGeometry());
    expect(plain.getAttribute('tarSeam')).toBeUndefined();
  });
});

describe('the coat of tar: a dull, dark coat', () => {
  it('is never a mirror and never a glare, and the pitch in a seam is dull', () => {
    expect(TAR_SURFACE.roughFloor).toBeGreaterThanOrEqual(0.3);
    expect(TAR_SURFACE.roughMin).toBeGreaterThanOrEqual(TAR_SURFACE.roughFloor);
    expect(TAR_SURFACE.roughMax).toBeLessThanOrEqual(0.7);
    expect(TAR_SURFACE.roughMin - TAR_SURFACE.strokeRough / 2).toBeGreaterThanOrEqual(0.25);
    expect(TAR_SURFACE.seamRough).toBeGreaterThan(TAR_SURFACE.roughMax);
  });

  it('stays dark: the lightest plank is at most half as light again as the coat, a seam darker', () => {
    // A plank's own tone, its course's (round 2 of step 27) and its brush strokes, all at their lightest.
    const lightest = (1 + TAR_SURFACE.tone / 2) * (1 + TAR_SURFACE.courseUp) * (1 + TAR_SURFACE.strokeTone / 2);
    expect(lightest).toBeLessThanOrEqual(1.5);
    // The kit's timber is at least eight times as light as its tar (tests/unit/art/ark-tones.test.ts): with
    // the lightest plank the coat stays far below it.
    expect(lightest * 4).toBeLessThan(8);
    expect(TAR_SURFACE.seamDark).toBeGreaterThan(0.3);
    expect(TAR_SURFACE.seamDark + TAR_SURFACE.haloDark).toBeLessThan(1);
    expect(TAR_SURFACE.course).toBe(COURSE_H);
  });

  it('adds its code to the standard shader, all of it only above the low level', () => {
    const shader = {
      vertexShader: '#include <common>\nvoid main() {\n#include <begin_vertex>\n}',
      fragmentShader: '#include <common>\nvoid main() {\n#include <color_fragment>\n#include <roughnessmap_fragment>\n#include <normal_fragment_maps>\n}',
    };
    patchTarShader(shader);
    expect(shader.vertexShader).toContain('attribute vec4 tarSeam;');
    expect(shader.vertexShader).toContain('vTarSeam = tarSeam;');
    expect(shader.fragmentShader).toContain('flat varying vec4 vTarBits;');
    expect(shader.fragmentShader).toContain('roughnessFactor = clamp(');
    // Everything added sits inside the surface's blocks: without the define (low) the shader is the plain one.
    const plain = (code: string): string => code.replace(/#ifdef TEVAH_TAR_SURFACE\n[\s\S]*?\n#endif/g, '');
    expect(plain(shader.vertexShader)).not.toMatch(/tar|vTar/i);
    expect(plain(shader.fragmentShader)).not.toMatch(/tar|vTar|roughnessFactor =/i);
    expect(shader.fragmentShader).toContain('vnoise(vec2(tHull');
    expect(shader.fragmentShader).toContain('normal = normalize(');
    const material = new MeshStandardMaterial();
    setTarSurface(material, true);
    expect(material.defines?.['TEVAH_TAR_SURFACE']).toBe('');
    setTarSurface(material, false);
    expect(material.defines?.['TEVAH_TAR_SURFACE']).toBeUndefined();
  });
});
