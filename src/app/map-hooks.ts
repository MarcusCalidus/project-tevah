import { isMarksDemo } from '../render/marks-demo.ts';
import type { MarksDemo } from '../render/marks-demo.ts';
import type { QualityName } from '../render/quality.ts';

/**
 * The fixture map page's hooks in its address (map-page.ts says what each does). Apart from the
 * page itself, so that a unit test reads them without the renderer and the DOM.
 */

export interface MapHooks {
  readonly still: boolean;
  /** The view may turn (`turn=1`); off by default until step 26. */
  readonly turn: boolean;
  readonly quality: QualityName | undefined;
  readonly hex: number | undefined;
  readonly toward: number | undefined;
  readonly zoom: number | undefined;
  /** `yaw=<degrees>`: the camera starts facing that way (0 north, 90 east, clockwise seen from above), wrapped into [0, 360); the map takes it only with `turn=1`. */
  readonly yaw: number | undefined;
  /** The new marks at fixed places (`marks=demo|water|mist`), for pictures and tests; none by default. */
  readonly marks: MarksDemo | undefined;
  /**
   * `rtmap=1` (step 25b, a test hook): the map alone, fed by the game in real time on memory stores
   * (src/app/rt-map-page.ts), with the same `window.__tevahRt` as `?rt=1`. Never reads or writes a save.
   */
  readonly rtmap: boolean;
}

export function parseMapHooks(search: string): MapHooks {
  const params = new URLSearchParams(search);
  const q = params.get('quality');
  const hex = params.get('hex');
  const toward = params.get('toward');
  const zoom = params.get('zoom');
  const yaw = params.get('yaw');
  const marks = params.get('marks');
  return {
    still: params.get('still') === '1',
    turn: params.get('turn') === '1',
    quality: q === 'low' || q === 'medium' || q === 'high' ? q : undefined,
    hex: hex !== null && /^\d{1,4}$/.test(hex) ? Number(hex) : undefined,
    toward: toward !== null && /^\d{1,4}$/.test(toward) ? Number(toward) : undefined,
    zoom: zoom !== null && /^(0|1|0?\.\d{1,4})$/.test(zoom) ? Number(zoom) : undefined,
    yaw: yaw !== null && /^-?\d{1,5}(\.\d{1,4})?$/.test(yaw) ? (((Number(yaw) % 360) + 360) % 360) : undefined,
    marks: isMarksDemo(marks) ? marks : undefined,
    rtmap: params.get('rtmap') === '1',
  };
}
