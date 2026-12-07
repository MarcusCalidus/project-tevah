import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { describe, expect, it } from 'vitest';

/** A stand-in for the browser's audio context: it unpacks as it is told to. */
interface Unpacker {
  decodeAudioData(bytes: ArrayBuffer): unknown;
}

// Loaded by its path: the module's types need the browser's library, which the tests are checked without.
const { decode } = (await import(pathToFileURL(join(process.cwd(), 'src', 'audio', 'engine', 'decode.ts')).href)) as {
  decode(context: Unpacker, bytes: ArrayBuffer): Promise<unknown>;
};

describe('the one place where a recording is unpacked', () => {
  it('hands the bytes it was given to the browser, once, and gives back the sound', async () => {
    const sound = { length: 3 };
    const seen: ArrayBuffer[] = [];
    const bytes = new ArrayBuffer(16);
    const result = await decode(
      {
        decodeAudioData: (given) => {
          seen.push(given);
          return Promise.resolve(sound);
        },
      },
      bytes,
    );
    expect(result).toBe(sound);
    expect(seen).toHaveLength(1);
    expect(seen[0]).toBe(bytes);
  });

  it('gives nothing for bytes that cannot be unpacked, whichever way the browser says so: the caller counts it', async () => {
    await expect(decode({ decodeAudioData: () => Promise.reject(new Error('no sound')) }, new ArrayBuffer(4))).resolves.toBeUndefined();
    const throws: Unpacker = {
      decodeAudioData: () => {
        throw new TypeError('detached');
      },
    };
    await expect(decode(throws, new ArrayBuffer(4))).resolves.toBeUndefined();
    // A browser that answers with nothing at all.
    await expect(decode({ decodeAudioData: () => undefined }, new ArrayBuffer(4))).resolves.toBeUndefined();
  });
});
