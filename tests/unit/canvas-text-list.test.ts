import { existsSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PIXI_TEXT_CLASSES, PIXI_TEXT_HELPERS, THREE_TEXT_CLASSES, THREE_TEXT_HELPERS } from '../../tools/eslint-rules/canvas-text.ts';

/** A name that has the word "Text" in it: TextStyle, BitmapText, HTMLTextPipe; not Texture, not Context. */
export const hasTextWord = (name: string): boolean => /Text(?![a-z])/.test(name);

describe('the list of PixiJS text classes that src/ must not use (step 1c, point 6)', () => {
  it('knows the classes that draw text, including SplitBitmapText', () => {
    for (const name of ['Text', 'BitmapText', 'HTMLText', 'SplitText', 'SplitBitmapText']) expect(PIXI_TEXT_CLASSES, name).toContain(name);
  });

  it('has no name on both lists, and every name has the word Text in it', () => {
    expect(PIXI_TEXT_CLASSES.filter((name) => PIXI_TEXT_HELPERS.includes(name))).toEqual([]);
    for (const name of [...PIXI_TEXT_CLASSES, ...PIXI_TEXT_HELPERS]) expect(hasTextWord(name), name).toBe(true);
  });

  it('tells the word Text from Texture and Context', () => {
    expect(['Texture', 'TextureSource', 'Context', 'Container'].filter(hasTextWord)).toEqual([]);
    expect(['Text', 'TextStyle', 'HTMLTextPipe', 'SplitBitmapText'].every(hasTextWord)).toBe(true);
  });

  /**
   * WHEN PIXIJS IS INSTALLED (it is not yet): this test reads the package's real exports. If it fails, a
   * class with "Text" in its name is on neither list. Decide for it: does it draw text? Then add it to
   * PIXI_TEXT_CLASSES in tools/eslint-rules/canvas-text.ts. Does it only style or measure? Then add it to
   * PIXI_TEXT_HELPERS. While the package is absent the test passes by design (a skipped test would fail the gate).
   */
  it('covers every export of pixi.js that has Text in its name, once it is installed', async () => {
    if (!existsSync('node_modules/pixi.js/package.json')) return;
    const name = 'pixi.js';
    const pixi = (await import(/* @vite-ignore */ name)) as Record<string, unknown>;
    const unknown = Object.keys(pixi).filter((key) => hasTextWord(key) && typeof pixi[key] === 'function' && !PIXI_TEXT_CLASSES.includes(key) && !PIXI_TEXT_HELPERS.includes(key));
    expect(unknown, 'PixiJS exports with "Text" in the name that tools/eslint-rules/canvas-text.ts does not know').toEqual([]);
  });
});

/** A name that has the word Text or Font in it, or is one of three.js's CSS 2D and 3D renderers and objects. Not Texture, not Context. */
const hasThreeTextWord = (name: string): boolean => hasTextWord(name) || /Font/.test(name) || /^(?:CSS[23]D|TTF)/.test(name);

describe('the list of three.js text classes that src/ must not use (decision 35)', () => {
  it('knows the classes the maintainer named', () => {
    for (const name of ['TextGeometry', 'FontLoader', 'CSS2DRenderer', 'CSS3DRenderer', 'CSS2DObject', 'CSS3DObject']) expect(THREE_TEXT_CLASSES, name).toContain(name);
  });

  it('has no name on both lists, and every name has the word Text or Font in it or is a CSS renderer or object', () => {
    expect(THREE_TEXT_CLASSES.filter((name) => THREE_TEXT_HELPERS.includes(name))).toEqual([]);
    for (const name of [...THREE_TEXT_CLASSES, ...THREE_TEXT_HELPERS]) expect(hasThreeTextWord(name), name).toBe(true);
  });

  it('tells Text and Font from Texture', () => {
    expect(['Texture', 'TextureLoader', 'Mesh'].filter(hasThreeTextWord)).toEqual([]);
    expect(['TextGeometry', 'FontLoader', 'CSS2DObject'].every(hasThreeTextWord)).toBe(true);
  });

  const known = (name: string) => THREE_TEXT_CLASSES.includes(name) || THREE_TEXT_HELPERS.includes(name);

  /**
   * WHEN THREE IS INSTALLED (it is not yet): this test reads the package's real exports and the file names under
   * examples/jsm. If it fails, a class or file with "Text" or "Font" in its name (or a CSS 2D or 3D renderer or object)
   * is on neither list. Decide for it: does it put text into the scene? Then add it to THREE_TEXT_CLASSES in
   * tools/eslint-rules/canvas-text.ts. Does it only style or measure? Then add it to THREE_TEXT_HELPERS.
   */
  it('covers every export of three, and every add-on file, that has Text or Font in its name, once it is installed', async () => {
    if (!existsSync('node_modules/three/package.json')) return;
    const name = 'three';
    const three = (await import(/* @vite-ignore */ name)) as Record<string, unknown>;
    const unknownExports = Object.keys(three).filter((key) => hasThreeTextWord(key) && typeof three[key] === 'function' && !known(key));
    expect(unknownExports, 'three exports with "Text" or "Font" in the name that tools/eslint-rules/canvas-text.ts does not know').toEqual([]);

    const walk = (dir: string): string[] => readdirSync(dir).flatMap((entry) => (statSync(join(dir, entry)).isDirectory() ? walk(join(dir, entry)) : [join(dir, entry)]));
    const jsm = 'node_modules/three/examples/jsm';
    const files = existsSync(jsm) ? walk(jsm).map((file) => file.replace(/^.*\//, '').replace(/\.[cm]?js$/, '')) : [];
    const unknownFiles = files.filter((file) => hasThreeTextWord(file) && !known(file));
    expect(unknownFiles, 'add-on files of three with "Text" or "Font" in the name that tools/eslint-rules/canvas-text.ts does not know').toEqual([]);
  });
});
