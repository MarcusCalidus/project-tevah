import { readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ANIMAL_BODY } from '../../../src/art/herds.ts';
import { HERD_MOVES_FILE, kindOfFile, lodBaseOf } from '../../../src/render/models.ts';

/**
 * No model file is shipped that no code loads (the six still animals were, after the herds took
 * their place, and the end and gap pieces of the fence and the wall from the first asset build). A
 * file under assets/models/ is loaded when it is a kind of the static model library
 * (render/models.ts `kindOfFile`), a herd file (render/herds.ts: `herd_<animal>` of art/herds.ts
 * `ANIMAL_BODY`, its `_lod1`, and the moves), a figure file (render/figures.ts: the family, the
 * villagers and the Nephilim, their moves and props), or a file of the ark (render/ark.ts, `ark_`).
 */

const MODELS = join(process.cwd(), 'assets', 'models');
const names = readdirSync(MODELS)
  .filter((f) => f.endsWith('.glb'))
  .map((f) => f.slice(0, -'.glb'.length));

const herdFiles = new Set([HERD_MOVES_FILE, ...Object.keys(ANIMAL_BODY).flatMap((a) => [`herd_${a}`, `herd_${a}_lod1`])]);
const figureFile = (name: string): boolean => ['figure_moves', 'villager_moves', 'figure_props'].includes(name) || /^(figure|villager|nephilim)_[a-z_]+$/.test(lodBaseOf(name) ?? name);

function loaded(name: string): boolean {
  return kindOfFile(name) !== null || herdFiles.has(name) || figureFile(name) || name.startsWith('ark_');
}

describe('the model files', () => {
  it('are each loaded by some part of the renderer', () => {
    expect(names.length).toBeGreaterThan(50);
    expect(names.filter((n) => !loaded(n))).toEqual([]);
  });

  it('hold no still animal any more', () => {
    expect(names.filter((n) => /^(cattle|sheep|goat)_/.test(n))).toEqual([]);
  });

  it('hold no end or gap piece of a fence or a wall (runs are straight pieces end to end)', () => {
    expect(names.filter((n) => /^(fence|wall)_/.test(n)).sort()).toEqual(['fence_straight', 'wall_straight']);
  });
});
