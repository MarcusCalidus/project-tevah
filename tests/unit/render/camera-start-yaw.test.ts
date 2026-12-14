import { MathUtils } from 'three';
import { describe, expect, it } from 'vitest';
import { CameraDriver, CameraRig, OpeningView, yawOf } from '../../../src/render/camera.ts';
import { hexCentre, mapRect } from '../../../src/render/coords.ts';
import { getMap } from '../../../src/sim/index.ts';

/**
 * The page's `?yaw=<degrees>` (step 26a): the camera starts facing that way, from the first frame and with no turn played, and only
 * where the view may turn. The map builds the opening view and the driver as index.ts does: the opening view with the start's yaw,
 * the driver with it too, and the driver then takes the opening view as the size is set.
 */

const map = getMap();
const rect = mapRect(map);
const home = hexCentre(map, map.home);
const deg = MathUtils.degToRad;

function start(turns: boolean, yaw: number | undefined, width = 1440, height = 900): { opening: OpeningView; driver: CameraDriver; rig: CameraRig } {
  const rig = new CameraRig(rect, () => 0, { turns });
  rig.resize(width, height);
  const opening = new OpeningView(rig, { x: home.x, z: home.z, zoom: 0.53, ...(yaw !== undefined ? { yaw } : {}) });
  const driver = new CameraDriver(rig, { x: home.x, z: home.z, dist: 10, yaw: yaw ?? 0 });
  driver.set(opening.afterResize(driver.state));
  return { opening, driver, rig };
}

describe('the start yaw', () => {
  it('opens facing the asked way at once, at every yaw, with the place and the zoom of the opening view unchanged', () => {
    for (const degrees of [0, 45, 90, 135, 180, 225, 270, 315, 22.5]) {
      const s = start(true, deg(degrees));
      expect(s.driver.yaw, `${degrees}`).toBeCloseTo(deg(degrees), 12);
      expect(MathUtils.radToDeg(yawOf(s.driver.state))).toBeCloseTo(degrees, 9);
      // Nothing is under way: no glide, no eased turn, no held key.
      expect(s.driver.busy).toBe(false);
      expect(s.opening.holding).toBe(true);
      // Still the opening view: home at the middle zoom, within the limits of that yaw.
      expect(s.driver.state.dist).toBeCloseTo(s.rig.clamp({ x: home.x, z: home.z, dist: s.rig.distOf(0.53), yaw: deg(degrees) }).dist, 9);
    }
  });

  it('keeps the yaw when the window is resized while the opening view is held, and after the camera is moved', () => {
    const s = start(true, deg(135));
    s.rig.resize(844, 390);
    s.driver.set(s.opening.afterResize(s.driver.state));
    expect(s.driver.yaw).toBeCloseTo(deg(135), 12);
    s.opening.release();
    s.rig.resize(1180, 820);
    s.driver.set(s.opening.afterResize(s.driver.state));
    expect(s.driver.yaw).toBeCloseTo(deg(135), 12);
  });

  it('does nothing where the view may not turn: the camera faces north and its numbers are those of the opening view without a yaw', () => {
    const plain = start(false, undefined);
    for (const degrees of [45, 90, 180, 270]) {
      const s = start(false, deg(degrees));
      expect(s.driver.yaw).toBe(0);
      expect(yawOf(s.driver.state)).toBe(0);
      expect(s.driver.state).toEqual(plain.driver.state);
      expect(s.opening.opening()).toEqual(plain.opening.opening());
    }
  });

  it('is north without a yaw, with turning on', () => {
    const s = start(true, undefined);
    expect(s.driver.yaw).toBe(0);
  });
});
