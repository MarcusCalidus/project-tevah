/**
 * The one place where recorded sound is unpacked (CONTRIBUTING section 4; decisions 110 and 138). It is handed
 * the bytes of a file and gives back the sound. It reads nothing, knows no path and makes no request: whoever
 * calls it was handed the bytes, in the game by the controller, which reads the game's own files.
 *
 * `tests/unit/audio/rules.test.ts` names this file and its one call: the call anywhere else in the game's
 * source fails there, and so does a request anywhere in `src/audio`, here too.
 */

/**
 * The sound in `bytes`, at the sample rate of the context, or nothing if it could not be unpacked (not a sound
 * this browser knows, or no memory for it). Nothing is thrown and nothing is tried again here: whoever called
 * takes it as a recording that cannot be had. For the ambience that is a layer that stays silent and is `failed`.
 * The bytes are used up by this.
 */
export async function decode(context: BaseAudioContext, bytes: ArrayBuffer): Promise<AudioBuffer | undefined> {
  try {
    return await context.decodeAudioData(bytes);
  } catch {
    return undefined;
  }
}
