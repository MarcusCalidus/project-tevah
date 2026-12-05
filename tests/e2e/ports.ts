import { PORT_OFFSETS, portBase } from '../../tools/lib/ports.ts';

/**
 * Two servers run during the browser tests:
 *  - the deployed build (`dist/`, exactly what the gate built and CI publishes) on `port`;
 *  - the pseudo-language build (`dist-e2e/`, the same source built with `--mode e2e`) on `port + 1`.
 * Only the specs that need `?lang=xx` use the second one.
 * The base port comes from TEVAH_PORT_BASE, or from the path of the checkout (tools/lib/ports.ts), so that two
 * checkouts can run the gate at once. A server that is already running there is never reused.
 */
export const port = portBase() + PORT_OFFSETS.deployed;
export const deployedUrl = `http://127.0.0.1:${port}`;
export const pseudoUrl = `http://127.0.0.1:${portBase() + PORT_OFFSETS.pseudo}`;
