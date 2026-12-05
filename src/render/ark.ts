/**
 * The seam for the ark (decision 79: it stands at the people's scale, about 134 m long for the
 * commanded design, on the ark's row of the footprint, from the east end at the `ark` hex westwards).
 *
 * The ark arrives as a kit of models from the art agent; until then this layer draws nothing, and
 * the building ground shows the ark's outline in pegs and lines (objects.ts, placement.ts
 * `arkOutline`). When the kit is in, this layer builds the ark from:
 *   - the design in the view (`view.design`: length, width and height in cubits, decks, the
 *     entrance's side, the window gap), at 0.445 m to the cubit (placement.ts `CUBIT`);
 *   - the stages in the view (`view.stages`, `view.currentStage`): what is built, and how far;
 *   - the building ground (ground.ts `buildingGround`): its `eastX` and `rowY` place the hull.
 * It stays within `group`, takes the shared object shading (shaders.ts `patchObject`), casts and
 * receives shadows like everything else, and is drawn only on explored land (explored.ts; the
 * footprint is explored from the start).
 */

import { Group } from 'three';
import type { GameMap, PlayerView } from '../sim/index.ts';

export class ArkLayer {
  readonly group = new Group();
  private readonly map: GameMap;

  constructor(map: GameMap) {
    this.map = map;
    this.group.name = 'ark';
  }

  /** Brings the ark in line with a view. Nothing yet: the kit of models is still to come. */
  update(view: PlayerView): void {
    void view;
    void this.map;
  }

  dispose(): void {
    this.group.clear();
  }
}
