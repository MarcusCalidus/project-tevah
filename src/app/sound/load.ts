import { FileLoader } from 'three';
import type { Load } from './ambience.ts';

/** The game's own loader: three.js's FileLoader, asked for bytes, with a relative address (no `fetch` of our own). */
export const loadBytes: Load = async (address) => {
  const loader = new FileLoader();
  loader.setResponseType('arraybuffer');
  const bytes = await loader.loadAsync(address);
  if (!(bytes instanceof ArrayBuffer)) throw new Error('the answer was not bytes');
  return bytes;
};
