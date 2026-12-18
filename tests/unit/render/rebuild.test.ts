/**
 * The map built step by step equals the map built fresh (the second review of step 24, blockers 1
 * and 2, and point S3): over the fixtures in their order and three seeded campaigns played forward (in
 * real time since step 32d's review),
 * after each new view every field's berm (its vertices), its stones, the crop rows and the land's
 * heights are those of a map built fresh from the same view; and nothing of a berm, its stones or the
 * rows is drawn where the mist as drawn may lie (render/explored.ts shownAt). The readers of the
 * plots are run in both orders: whoever asks first takes no change away from the others. The berms
 * and stones are also kept as the object layer keeps them, built again only where a hex's key
 * changed (render/objects.ts hexBuildKey; the third review, S-1): what the layer keeps must equal
 * the map built fresh too.
 */
import { describe, expect, it } from 'vitest';
import { familyLayout } from '../../../src/art/family.ts';
import { worldCentre } from '../../../src/art/hex.ts';
import { fieldEdgeLayout, onFieldBank } from '../../../src/art/placement.ts';
import { showPlots } from '../../../src/art/plots.ts';
import { BermCache, bermStones, clearPieces } from '../../../src/render/berms.ts';
import { mapRect } from '../../../src/render/coords.ts';
import { Crops } from '../../../src/render/crops.ts';
import { fieldsFor, shownAt, shownHex } from '../../../src/render/explored.ts';
import { plainOf } from '../../../src/render/fields.ts';
import { HeightGrid } from '../../../src/render/heights.ts';
import { hexBuildKey } from '../../../src/render/objects.ts';
import { groundOf } from '../../../src/render/rt-view.ts';
import type { GroundView } from '../../../src/render/rt-view.ts';
import { FIXTURES, getMap, playerView, rt, rtEngine } from '../../../src/sim/index.ts';
import type { GameMap, PlayerView } from '../../../src/sim/index.ts';
import { fixtureState } from '../../../src/sim/fixtures.ts';
import { CAREFUL } from '../../../tools/campaign/rt-policy.ts';
import { playRun } from '../../../tools/campaign/run.ts';
import { tickRunDriver } from '../../../tools/campaign/tick-driver.ts';

/** A map of its own: the plots keep their state per map. */
const freshMap = (): GameMap => JSON.parse(JSON.stringify(getMap())) as GameMap;

/** What is drawn of the fields and the land for one view, on one map with its own layers. */
class Built {
  readonly map = freshMap();
  readonly heights: HeightGrid;
  readonly crops: Crops;
  readonly berms = new BermCache();
  /** As the object layer keeps a field's berm and stones: its own cache, asked only when the hex's key changed. */
  readonly layerBerms = new BermCache();
  private readonly kept = new Map<number, { key: string; berm: number[]; stones: number[] }>();
  /** With `v`, built fresh for that view: the plots set first, then the land sampled from them. */
  constructor(v?: GroundView) {
    const r = mapRect(this.map);
    if (v) showPlots(this.map, (h) => shownHex(this.map, v, h));
    this.heights = HeightGrid.forMap(this.map, { x0: r.x0 - 1, z0: r.z0 - 1, x1: r.x1 + 1, z1: r.z1 + 1 }, 0.05);
    if (!v) this.heights.reveal(this.map, () => true);
    this.crops = new Crops(this.map, this.heights);
  }

  show(v: Shown, familyFirst: boolean): void {
    // Another reader of the plots, before the land or after: the family's layout of the turn-based page sets them from its own view
    // (art/family.ts). The page in real time lays out no family from the plots; there the other reader is the plots set as that layout
    // sets them (`showPlots` with the hexes the view shows), so that whoever asks first still takes no change away from the land.
    const other = (): void => {
      if (v.kind === 'turn') familyLayout(this.map, v.view, 'auto', {});
      else showPlots(this.map, (h) => shownHex(this.map, v.view, h));
    };
    if (familyFirst) other();
    this.heights.reveal(this.map, (h) => shownHex(this.map, v.view, h), plainOf(fieldsFor(this.map, v.view)));
    if (!familyFirst) other();
    this.crops.set(new Map(this.map.fields.map((f) => [f, 'growing'])), (h) => shownHex(this.map, v.view, h), 128);
  }

  /**
   * Each shown field's berm vertices (world), its stones, and the rows' vertices; and the berm and the
   * stones as the object layer would hold them now (`layer`), which builds a field again only when
   * its key changed since the view before.
   */
  drawn(v: GroundView): { berms: Map<number, number[]>; stones: Map<number, number[]>; layer: Map<number, { berm: number[]; stones: number[] }>; rows: number[] } {
    const berms = new Map<number, number[]>();
    const stones = new Map<number, number[]>();
    const layer = new Map<number, { berm: number[]; stones: number[] }>();
    const ground = (x: number, z: number): number => this.heights.at(x, z);
    for (const f of this.map.fields) {
      if (!shownHex(this.map, v, f)) {
        this.kept.delete(f);
        continue;
      }
      const c = worldCentre(f % this.map.cols, Math.floor(f / this.map.cols));
      const build = (cache: BermCache): { berm: number[]; stones: number[] } => {
        const pieces = clearPieces(fieldEdgeLayout(this.map, f), (x, z) => shownAt(this.map, v, x, z));
        const g = cache.get(f, pieces, ground, { x: c.x, z: c.y }).geometry;
        const pos = g?.getAttribute('position');
        const out: number[] = [];
        if (pos) for (let i = 0; i < pos.count; i++) out.push(pos.getX(i) + c.x, pos.getY(i), pos.getZ(i) + c.y);
        return { berm: out, stones: bermStones(pieces, f).flatMap((s) => [s.x, ground(s.x, s.z), s.z, s.r]) };
      };
      const direct = build(this.berms);
      berms.set(f, direct.berm);
      stones.set(f, direct.stones);
      const key = hexBuildKey(this.map, v, f, 0, undefined, undefined);
      let kept = this.kept.get(f);
      if (!kept || kept.key !== key) {
        kept = { key, ...build(this.layerBerms) };
        this.kept.set(f, kept);
      }
      layer.set(f, kept);
    }
    return { berms, stones, layer, rows: Array.from(this.crops.mesh.geometry.getAttribute('position')?.array ?? []) };
  }
}

/** A view as the map takes it: the turn-based page's (a fixture), or the ground of a view of the game in real time, as the page makes it. */
type Shown = { readonly kind: 'turn'; readonly view: PlayerView } | { readonly kind: 'rt'; readonly view: GroundView };

const S = rt.SEASON_TICKS;

/**
 * Views of campaigns played in real time (step 32d's review, item 6: the season engine that played seeds 11, 23 and 47 forward is
 * gone; the engine in real time plays them now, with the harness's careful player). One view every `every` seasons up to `upTo`, each
 * at another season of the year and another moment of the season, made as the page makes the map's input (`groundOf(view)`,
 * render/rt-view.ts).
 */
function played(seed: number, every: number, upTo: number): Shown[] {
  const out: Shown[] = [];
  const at = (k: number): number => (k * every + (k % 4)) * S + 150 + 100 * (k % 3);
  playRun(
    tickRunDriver(CAREFUL, () => ({
      tick(_before, after) {
        if (after.tick === at(out.length)) out.push({ kind: 'rt', view: groundOf(rtEngine.view(after)) });
      },
    })),
    seed,
    upTo,
  );
  return out;
}

const close = (a: readonly number[], b: readonly number[], what: string): void => {
  expect(a.length, what).toBe(b.length);
  let worst = 0;
  for (let i = 0; i < a.length; i++) worst = Math.max(worst, Math.abs((a[i] as number) - (b[i] as number)));
  expect(worst, what).toBeLessThan(1e-6);
};

const runs: { name: string; views: Shown[] }[] = [
  { name: 'the fixtures', views: FIXTURES.map((f): Shown => ({ kind: 'turn', view: playerView(fixtureState(f)) })) },
  ...[11, 23, 47].map((seed) => ({ name: `seed ${seed} in real time`, views: played(seed, 8, 64 * 2) })),
];

describe('the map built step by step', () => {
  for (const { name, views } of runs) {
    for (const familyFirst of [false, true]) {
      it(`equals the map built fresh, and draws nothing in the mist: ${name}${familyFirst ? ', the family laid out first' : ''}`, () => {
        expect(views.length).toBeGreaterThanOrEqual(name === 'the fixtures' ? 8 : 16);
        const step = new Built();
        let fields = 0;
        for (const [k, shown] of views.entries()) {
          const v = shown.view;
          step.show(shown, familyFirst);
          const fresh = new Built(v);
          fresh.show(shown, false);
          close(Array.from(step.heights.data), Array.from(fresh.heights.data), `${name} view ${k}: heights`);
          const a = step.drawn(v);
          const b = fresh.drawn(v);
          for (const [f, verts] of b.berms) {
            close(a.berms.get(f) ?? [], verts, `${name} view ${k}: berm of ${f}`);
            close(a.stones.get(f) ?? [], b.stones.get(f) ?? [], `${name} view ${k}: stones of ${f}`);
            // What the object layer would still hold of it (built again only where its key changed).
            close(a.layer.get(f)?.berm ?? [], verts, `${name} view ${k}: berm of ${f} as the layer keeps it`);
            close(a.layer.get(f)?.stones ?? [], b.stones.get(f) ?? [], `${name} view ${k}: stones of ${f} as the layer keeps them`);
            fields++;
            // Nothing of it in the mist (the berm's vertices, its stones).
            const misty: string[] = [];
            for (let i = 0; i < verts.length; i += 3) if (!shownAt(step.map, v, verts[i] as number, verts[i + 2] as number)) misty.push(`${(verts[i] as number).toFixed(3)},${(verts[i + 2] as number).toFixed(3)}`);
            const st = b.stones.get(f) ?? [];
            for (let i = 0; i < st.length; i += 4) if (!shownAt(step.map, v, st[i] as number, st[i + 2] as number)) misty.push(`stone ${(st[i] as number).toFixed(3)}`);
            expect(misty, `${name} view ${k}: berm of ${f} in the mist`).toEqual([]);
          }
          close(a.rows, b.rows, `${name} view ${k}: the rows`);
        }
        expect(fields).toBeGreaterThan(5);
      });
    }
  }
});

describe('the family’s check for a field’s bank (art/placement.ts onFieldBank), step by step', () => {
  it('answers as on a map built fresh for each fixture in turn: exploring open land beside a field shows its berm there', () => {
    const map = freshMap();
    let checked = 0;
    for (const name of FIXTURES) {
      const v = playerView(fixtureState(name));
      showPlots(map, (h) => shownHex(map, v, h));
      const fresh = freshMap();
      showPlots(fresh, (h) => shownHex(fresh, v, h));
      for (const f of map.fields) {
        const c = worldCentre(f % map.cols, Math.floor(f / map.cols));
        for (let y = c.y - 0.9; y <= c.y + 0.9; y += 0.03) {
          for (let x = c.x - 0.9; x <= c.x + 0.9; x += 0.03) {
            expect(onFieldBank(map, x, y), `${name} field ${f} at ${x.toFixed(2)}, ${y.toFixed(2)}`).toBe(onFieldBank(fresh, x, y));
            checked++;
          }
        }
      }
    }
    expect(checked).toBeGreaterThan(10000);
  }, 300000);
});
