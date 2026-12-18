import type { UnityWord } from './ids.ts';
import type { GameState } from './types.ts';
import { unityWordOf } from './work.ts';
import { hexStatus } from './world.ts';

/** Section 12: the word for the household's unity (the number is never shown). */
export function unityWord(state: GameState): UnityWord {
  return unityWordOf(state.unity);
}

/** Section 11: whether a hex lies in a `threatened` region (the interface warns before accepting an order there). */
export function isThreatened(state: GameState, hex: number): boolean {
  return hexStatus(state, hex) === 'threatened';
}

export { skillStatus, stageStatus } from './status.ts';
export type { SkillInfo, StageInfo } from './status.ts';
