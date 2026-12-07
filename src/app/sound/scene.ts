import type { Scene } from './engine.ts';

/**
 * Where the controller learns what is in view of the map, for the ambience (leaves, running water, birds, a herd, the
 * tools of work too far to be seen). The map view answers `sceneInView()` with plain shares in the shape of the engine's
 * `Scene` (a unit test of the map keeps them fitting), so it is passed on as it is. No blow is reported: the renderer
 * reports none yet, and `strike` is not called.
 */
export type SceneSource = () => Scene | undefined;

/** The part of the map view that is read. */
export interface InView {
  sceneInView(): Scene;
}

/** The scene of the map that is mounted now (read through `current`, which says none while there is no map). */
export const sceneOfMap = (current: () => InView | undefined): SceneSource => () => current()?.sceneInView();
