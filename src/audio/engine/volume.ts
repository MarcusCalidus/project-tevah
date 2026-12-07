/**
 * The time constant of the volume's fall or rise, in seconds: `setVolume` moves the level toward its target with
 * `setTargetAtTime` at this rate (`mixer.ts`). It lives here, free of Web Audio, so that the controller can wait for
 * a fall to end before it stops the clock.
 */
export const VOLUME_TIME_CONSTANT = 0.03;

/**
 * How long after `setVolume(0)` the level is below -60 dB (the exponential fall: ln(1000) time constants), so that the
 * clock may be stopped without cutting a wave off at an audible level.
 */
export const VOLUME_SETTLED_S = VOLUME_TIME_CONSTANT * Math.log(1000);
