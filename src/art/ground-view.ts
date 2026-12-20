import type { PlayerView } from '../sim/index.ts';

/**
 * What the map's layers read of a view: the land and what stands, grows and lies on it, the regions,
 * the stocks and the ark. Both engines' views have every field of it in the same shape (the season
 * engine's `PlayerView` and the engine in ticks' `RtView`), so the layers that take a `GroundView` are
 * fed by either; the family's figures, which the two engines tell differently, are not part of it.
 */
export type GroundView = Pick<PlayerView, 'season' | 'explored' | 'regions' | 'piles' | 'fields' | 'timber' | 'stock' | 'design' | 'stages' | 'currentStage'>;
