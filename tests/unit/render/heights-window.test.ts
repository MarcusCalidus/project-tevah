import { describe, expect, it } from "vitest";
import { getMap, rtEngine } from "../../../src/sim/index.ts";
import { mapRect } from "../../../src/render/coords.ts";
import { fieldsFor, shownHex } from "../../../src/render/explored.ts";
import { plainOf } from "../../../src/render/fields.ts";
import type { GroundFields } from "../../../src/render/fields.ts";
import { HeightGrid } from "../../../src/render/heights.ts";
import { RtSync } from "../../../src/render/rt-view.ts";
import type { GroundView } from "../../../src/art/ground-view.ts";
import { tickRunDriver } from "../../../tools/campaign/tick-driver.ts";
import { policyOf } from "./rt-harness.ts";

/**
 * Step 25b, round 2: when land opens while the clock runs, the land's shape is worked out again only
 * within reach of what changed (heights.ts `reveal` with a change: the hexes opened, the mist's
 * picture before and now, the fields' pieces sampled again). The land must be, vertex for vertex,
 * the land revealed whole on a grid made afresh: on three seeds of the careful player at every change
 * of the shown land, on the map's own ground rectangle (render/index.ts: the map and 2 round it), at
 * the low level's step.
 */

const map = getMap();
const r = mapRect(map);
const rect = { x0: r.x0 - 2, z0: r.z0 - 2, x1: r.x1 + 2, z1: r.z1 + 2 };
const STEP = 0.1;

describe("the land revealed only within reach of what changed (heights.ts)", () => {
  for (const seed of [1, 3, 5]) {
    it(`seed ${seed}, 12 seasons: at every change of the land, the same heights as revealed whole`, () => {
      const sync = new RtSync(map);
      const grid = HeightGrid.forMap(map, rect, STEP);
      let shownNow: (h: number) => boolean = () => false;
      let before: GroundFields | null = null;
      let changes = 0;
      let smaller = 0;
      const earlier: GroundView[] = [];
      const step = (ground: GroundView, label: string): void => {
        const next = (h: number): boolean => shownHex(map, ground, h);
        const opened = map.hexes
          .filter((h) => shownNow(h.index) !== next(h.index))
          .map((h) => h.index);
        const now = fieldsFor(map, ground);
        const first = changes === 0;
        grid.reveal(
          map,
          next,
          plainOf(now),
          first ? undefined : { hexes: opened, before, now },
        );
        const w = grid.lastWindow;
        if (
          w &&
          (w.x1 - w.x0) * (w.z1 - w.z0) <
            0.5 * (rect.x1 - rect.x0) * (rect.z1 - rect.z0)
        )
          smaller++;
        shownNow = next;
        before = now;
        changes++;
        // Afresh: the map's land sampled now (with the pieces as now shown), revealed whole.
        const fresh = HeightGrid.forMap(map, rect, STEP);
        fresh.reveal(map, next, plainOf(now));
        let differ = 0;
        for (let k = 0; k < fresh.data.length; k++)
          if (fresh.data[k] !== grid.data[k]) differ++;
        expect(differ, `seed ${seed}, ${label}: vertices that differ`).toBe(0);
      };
      const session = tickRunDriver(policyOf("reference"), () => ({
        tick: (_b, after) => {
          const view = rtEngine.view(after);
          const due = sync.next(view);
          const ground = sync.ground;
          if (!ground || !(due.mist || due.washes)) return;
          if (changes % 6 === 3) earlier.push(ground);
          step(ground, `tick ${view.tick}`);
        },
      })).open(seed, 12);
      for (let i = 0; i < 12; i++)
        if (session.advance().status !== "playing") break;
      expect(changes).toBeGreaterThan(10);
      // A return to an earlier year (render/index.ts `landFrom`, the published map's and the clock's
      // alike): land that was shown is hidden again, only within reach of it (round 4).
      const back = changes;
      for (const g of [...earlier].reverse().slice(0, 2))
        step(g, `back to an earlier view (${earlier.indexOf(g)})`);
      expect(changes - back).toBe(Math.min(2, earlier.length));
      expect(earlier.length).toBeGreaterThan(0);
      expect(smaller).toBeGreaterThan(changes / 2);
    }, 600_000);
  }
});
