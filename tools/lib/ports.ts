import { resolve } from 'node:path';

/**
 * The ports that the gate's servers use, so that two checkouts (two git worktrees, two agents) can run
 * `npm run gate` at the same time without meeting on one port.
 *
 *   base + 0   the deployed build (`dist/`) for the browser tests
 *   base + 1   the pseudo-language build (`dist-e2e/`) for the browser tests
 *   base + 2   the preview server of the checkpoint script, in its unit test
 *
 * `TEVAH_PORT_BASE` sets the base (the old name `TEVAH_E2E_PORT` still works). Without it the base is taken from
 * the path of the checkout: a number from 4200 to 9190 in steps of 10 (not 5000 or 7000, which macOS uses), so two checkouts differ unless their
 * paths hash to the same slot (then set the variable in one of them). A server is never reused: if a port is
 * taken, the run stops and says so.
 */

export const PORT_OFFSETS = { deployed: 0, pseudo: 1, checkpoint: 2 } as const;

/** The checkout's own folder: where `tools/lib` lives, two levels up. */
const CHECKOUT = resolve(import.meta.dirname, '..', '..');

export function defaultPortBase(checkout: string = CHECKOUT): number {
  let hash = 0;
  for (const char of checkout) hash = (hash * 31 + char.codePointAt(0)!) % 1_000_003;
  const base = 4200 + (hash % 500) * 10;
  // macOS services listen on 5000 and 7000 (AirPlay Receiver); never start there.
  return base === 5000 || base === 7000 ? base + 10 : base;
}

export function portBase(env: Readonly<Record<string, string | undefined>> = process.env, checkout: string = CHECKOUT): number {
  const given = env['TEVAH_PORT_BASE'] ?? env['TEVAH_E2E_PORT'];
  if (given === undefined || given === '') return defaultPortBase(checkout);
  const port = Number(given);
  if (!Number.isInteger(port) || port < 1024 || port > 65_000) throw new Error(`TEVAH_PORT_BASE must be a whole number from 1024 to 65000, not "${given}".`);
  return port;
}
