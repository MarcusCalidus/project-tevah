import { readdirSync, readFileSync } from 'node:fs';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { AnimationMixer } from 'three';
import type { AnimationClip, Object3D } from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';
import { clone } from 'three/examples/jsm/utils/SkeletonUtils.js';
import { dragFromWalk, HAIR_JOINTS, withoutHair } from '../../../src/render/figures.ts';

/**
 * The joints of long hair down the back (step 26j, decision 218) are on three figures only, and the
 * movements turn them. The renderer plays a movement with the hair's tracks on a body that has the
 * joints and without them on every other body (figures.ts `withoutHair`), so three.js never warns of a
 * track whose joint it cannot find.
 */

async function glb(name: string): Promise<{ scene: Object3D; animations: AnimationClip[] }> {
  const b = readFileSync(`assets/models/${name}.glb`);
  return new GLTFLoader().parseAsync(b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength) as ArrayBuffer, '');
}

const FIGURES = readdirSync('assets/models')
  .filter((f) => /^(figure|villager)_.*\.glb$/.test(f) && !/_(moves|props)\.glb$/.test(f))
  .map((f) => f.replace(/\.glb$/, ''));

describe("the hair's tracks (figures.ts withoutHair)", () => {
  afterEach(() => vi.restoreAllMocks());

  it('the movements turn both joints of the hair, and withoutHair leaves out exactly those tracks', async () => {
    for (const file of ['figure_moves', 'villager_moves']) {
      for (const clip of (await glb(file)).animations) {
        const joints = clip.tracks.map((t) => t.name.slice(0, t.name.lastIndexOf('.')));
        for (const j of HAIR_JOINTS) expect(joints, `${file} ${clip.name}`).toContain(j);
        const bare = withoutHair(clip);
        expect(bare.tracks.length, `${file} ${clip.name}`).toBe(clip.tracks.length - HAIR_JOINTS.length);
        expect(bare.duration).toBe(clip.duration);
      }
    }
  });

  it('every figure plays every movement, and the pull, without a warning from three.js', async () => {
    const clips = [...(await glb('figure_moves')).animations, ...(await glb('villager_moves')).animations];
    const walk = clips.find((c) => c.name === 'walk') as AnimationClip;
    clips.push(dragFromWalk(walk));
    const warn = vi.spyOn(console, 'warn');
    for (const file of FIGURES) {
      const root = clone((await glb(file)).scene);
      const hair = HAIR_JOINTS.every((j) => root.getObjectByName(j) !== undefined);
      const mixer = new AnimationMixer(root);
      for (const clip of clips) {
        const action = mixer.clipAction(hair ? clip : withoutHair(clip));
        action.play();
        mixer.update(0.1);
        action.stop();
      }
    }
    expect(warn.mock.calls.map((c) => String(c[0]))).toEqual([]);
  });
});
