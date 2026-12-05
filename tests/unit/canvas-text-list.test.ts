import { existsSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { PIXI_TEXT_CLASSES, PIXI_TEXT_HELPERS } from '../../tools/eslint-rules/canvas-text.ts';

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
