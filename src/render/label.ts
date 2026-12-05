import { t } from '../i18n/index.ts';
import type { Params, TextKey } from '../i18n/index.ts';

/**
 * The only way text reaches the map canvas. The renderer draws every visible word
 * through this function, so it always comes from a typed text key that the string
 * check can see. PixiJS `Text`, `BitmapText`, `HTMLText`, `SplitText` and the canvas
 * `fillText` / `strokeText` are forbidden everywhere else in `src/` (ESLint rule
 * `tevah/no-canvas-text`), because no browser test can read text drawn on a canvas.
 *
 * Stub: the renderer step builds the drawing on top of this.
 */
export function label(key: TextKey, params?: Params): string {
  return t(key, params);
}
