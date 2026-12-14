import type { MusicFiles } from '../../audio/engine/album.ts';
import type { RecordedState } from '../../audio/engine/recorded.ts';
import type { Segment } from '../../audio/engine/segment.ts';
import type { TapePiece } from '../../audio/engine/tape.ts';
import type { Recording, Scene } from '../../audio/engine/scene.ts';

/**
 * What the controller asks of the sound engine (`Audio` in `src/audio/index.ts`, made by `createAudio()` in `main.ts`, which
 * hands it to `createSound`: the compiler checks there that the engine has all of this, with these types). It is written
 * out here, and the types come from the engine's files that do not touch Web Audio, so that the controller's sound
 * logic and its tests are compiled without the browser's types (as the sound engine's own parts that are tested alone).
 */
export type { MusicFiles, RecordedState, Recording, Scene, Segment, TapePiece };

export interface AmbientFiles {
  readonly layers: readonly Recording[];
  read(layer: Recording): Promise<ArrayBuffer>;
}

export interface Engine {
  unlock(): Promise<void>;
  playMusic(id: string, options?: { readonly loop?: boolean }): void;
  stopMusic(options?: { readonly fadeMs?: number }): void;
  playRotation(ids: readonly string[], options?: { readonly pauseMs?: number }): void;
  playSound(id: string): void;
  playInterlude(id: string, options?: { readonly loop?: boolean }): void;
  endInterlude(): void;
  /** Milliseconds the piece in between `id` lasts as it was last begun (its recording or its score); nothing before it is known. */
  interludeMs(id: string): number | undefined;
  setScene(scene: Scene | undefined): void;
  hold(): void;
  release(): void;
  prepare(ids: readonly string[]): void;
  /** The album's recordings from now on (`createSeam` in recorded.ts), or with nothing handed in, the synthesized scores. */
  useRecorded(files: MusicFiles | undefined): void;
  /** This build and device have recordings to play (`createSeam`): the context is then made at their rate. */
  expectRecordings(): void;
  recorded(): RecordedState;
  useAmbience(recordings: AmbientFiles | undefined): void;
  setVolume(volume: number): void;
  pause(): Promise<void>;
  resume(): Promise<void>;
}

export { VOLUME_SETTLED_S } from '../../audio/engine/volume.ts';
export { FRAME_SAMPLES, SEGMENT_RATE } from '../../audio/engine/segment.ts';
