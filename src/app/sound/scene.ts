import type { Scene } from './engine.ts';

/**
 * Where the controller learns what is in view of the map, for the ambience (leaves, running water, birds, a herd, the
 * tools of work too far to be seen). The map will offer a report of its view (`sceneInView()` on the map view, the
 * same shape as the engine's `Scene`); this is the one place that reads it. Until the map has it, there is no scene,
 * and the ambience is silent. No blow is reported either: the renderer reports none yet (`strike` is not called).
 */
export type SceneSource = () => Scene | undefined;

/** The scene of the map in view, or none. To be filled in when the map's report is there. */
export const sceneInView: SceneSource = () => undefined;
