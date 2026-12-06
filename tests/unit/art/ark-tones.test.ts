/**
 * The kit's far and low-detail parts show tar only where tar is laid (the far shell, floor, gap and
 * roof are timber; only the coat's own parts are tar), and the plan draws tar parts at the opening
 * zoom and at the far zoom exactly where the view has tar laid, at every quality level.
 *
 * How the files are read: each node's primitives give their material by name and their vertex colours
 * (COLOR_0, linear, as the exporter writes them); a part's tone is the mean luminance of its vertex
 * colours (Rec. 709 weights), compared with the luminance of the palette's own `wood` and `tar` tones
 * (src/art/palette.ts) turned linear the same way. The materials carry no colour of their own: the tone
 * is in the vertex colours.
 */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { arkPlan, stepNode } from '../../../src/art/ark.ts';
import type { ArkPiece } from '../../../src/art/ark.ts';
import { PALETTE, srgbToLinear } from '../../../src/art/palette.ts';
import { fixtureState, getMap, playerView } from '../../../src/sim/index.ts';

const map = getMap();

/**
 * The zoom from which src/render/ark.ts draws the far stand-ins, read from its source (the renderer's
 * module needs the browser's DOM, which the unit tests do not load).
 */
const RENDER_ARK = readFileSync(join('src', 'render', 'ark.ts'), 'utf8');
const ARK_FAR_FROM = Number(/export const ARK_FAR_FROM = ([0-9.]+);/.exec(RENDER_ARK)?.[1] ?? NaN);

interface Glb {
  nodes: { name: string; mesh?: number }[];
  meshes: { primitives: { material: number; attributes: Record<string, number> }[] }[];
  materials: { name: string }[];
  accessors: { bufferView: number; byteOffset?: number; componentType: number; count: number; type: string; normalized?: boolean }[];
  bufferViews: { byteOffset?: number }[];
}

function read(file: string): { json: Glb; bin: Buffer } {
  const b = readFileSync(join('assets', 'models', `${file}.glb`));
  const len = b.readUInt32LE(12);
  const json = JSON.parse(b.subarray(20, 20 + len).toString()) as Glb;
  return { json, bin: b.subarray(20 + len + 8) };
}

/** Mean luminance of a primitive's vertex colours (linear). */
function meanLum(g: { json: Glb; bin: Buffer }, accessor: number): number {
  const a = g.json.accessors[accessor];
  if (!a) throw new Error('no accessor');
  const off = (g.json.bufferViews[a.bufferView]?.byteOffset ?? 0) + (a.byteOffset ?? 0);
  const k = a.type === 'VEC4' ? 4 : 3;
  const size = a.componentType === 5126 ? 4 : a.componentType === 5123 ? 2 : 1;
  const max = a.normalized ? (size === 2 ? 65535 : 255) : 1;
  const at = (i: number): number => (size === 4 ? g.bin.readFloatLE(off + i * 4) : size === 2 ? g.bin.readUInt16LE(off + i * 2) : g.bin.readUInt8(off + i)) / max;
  let sum = 0;
  for (let v = 0; v < a.count; v++) sum += 0.2126 * at(v * k) + 0.7152 * at(v * k + 1) + 0.0722 * at(v * k + 2);
  return sum / a.count;
}

const lumOf = (rgb: number): number => 0.2126 * srgbToLinear(((rgb >> 16) & 0xff) / 255) + 0.7152 * srgbToLinear(((rgb >> 8) & 0xff) / 255) + 0.0722 * srgbToLinear((rgb & 0xff) / 255);
const WOOD = lumOf(PALETTE.wood.base);
const TAR = lumOf(PALETTE.tar.base);
/** Parts that stand for tar laid: the coats and the far coats. */
const TAR_WORK = /^(tar_out|tar_in|roof_tar|far_coat|far_roof_tar)/;
const TIMBER = new Set(['wood_adzed', 'wood_end']);

describe('the far and low-detail parts are tarred only where tar is laid', () => {
  for (const file of ['ark_far', 'ark_bay_mid_lod1', 'ark_bay_end_lod1']) {
    it(`${file}: timber parts pale as the palette's wood, tar parts dark as its tar`, () => {
      const g = read(file);
      let timber = 0;
      let tar = 0;
      for (const node of g.json.nodes) {
        if (node.mesh === undefined) continue;
        for (const p of g.json.meshes[node.mesh]?.primitives ?? []) {
          const material = g.json.materials[p.material]?.name ?? '';
          const colour = p.attributes['COLOR_0'];
          if (colour === undefined) throw new Error(`${node.name}: no vertex colours`);
          const lum = meanLum(g, colour);
          if (material === 'tar_coat') {
            // Tar only in the parts that stand for tar laid, and as dark as the palette's tar.
            expect(TAR_WORK.test(node.name), `${file} ${node.name} is tarred`).toBe(true);
            expect(lum).toBeLessThan(TAR * 4);
            tar++;
          } else {
            // Every part of untarred work carries no tar at all.
            if (!TAR_WORK.test(node.name)) expect(material).not.toBe('tar_coat');
            if (TIMBER.has(material)) {
              expect(lum, `${file} ${node.name} is pale timber`).toBeGreaterThan(WOOD * 0.35);
              expect(lum).toBeGreaterThan(TAR * 8);
              timber++;
            }
          }
          if (TAR_WORK.test(node.name)) expect(material, `${file} ${node.name}`).toBe('tar_coat');
        }
      }
      expect(timber).toBeGreaterThan(0);
      expect(tar).toBeGreaterThan(0);
    });
  }
});

describe('tar drawn where the view has it laid, at the opening and the far zoom, at every quality level', () => {
  const isTar = (p: ArkPiece): boolean => TAR_WORK.test(stepNode(p.node));

  it('uses the far stand-ins from one zoom at every level, beyond the opening view', () => {
    expect(ARK_FAR_FROM).toBeGreaterThan(0.53);
    expect(ARK_FAR_FROM).toBeLessThanOrEqual(0.8);
    // No other threshold for one level: the far set is chosen by zoom alone.
    expect(RENDER_ARK).not.toMatch(/ARK_FAR_FROM_LOW/);
    expect(RENDER_ARK).toMatch(/const far = zoom >= ARK_FAR_FROM;/);
  });

  for (const f of ['early', 'midgame', 'late', 'complete'] as const) {
    it(`${f}`, () => {
      const v = playerView(fixtureState(f));
      const plan = arkPlan(map, v);
      if (!plan) throw new Error('no plan');
      const coating = v.stages.find((s) => s.stage === 'coating');
      const window = v.stages.find((s) => s.stage === 'window');
      const sides = v.design.coating_sides;
      const outside = sides === 'outside' || sides === 'both';
      const inside = sides === 'inside' || sides === 'both';
      const laid = (coating?.built ?? 0) > 0;
      for (const level of ['low', 'medium', 'high'] as const) {
        for (const zoom of [0.53, 0.8]) {
          // The set every level draws at this zoom (src/render/ark.ts): the far one from ARK_FAR_FROM.
          const drawn = zoom >= ARK_FAR_FROM ? plan.far : plan.pieces;
          const tar = drawn.filter(isTar);
          if (!laid) expect(tar, `${f} ${level} ${zoom}`).toEqual([]);
          for (const p of tar) {
            const n = stepNode(p.node);
            if (n.startsWith('tar_out') || n === 'far_coat') expect(outside).toBe(true);
            if (n.startsWith('tar_in')) expect(inside).toBe(true);
            if (n.startsWith('roof_tar') || n === 'far_roof_tar') expect(outside && (window?.built ?? 0) > 0).toBe(true);
          }
          // The outer coat shows where every course of it is laid, from near and from afar.
          const allOut = outside && coating?.finished === true;
          if (allOut) expect(drawn.some((p) => stepNode(p.node).startsWith('tar_out') || p.node === 'far_coat')).toBe(true);
        }
      }
    });
  }
});
