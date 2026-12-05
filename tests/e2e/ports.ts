/**
 * Two servers run during the browser tests:
 *  - the deployed build (`dist/`, exactly what the gate built and CI publishes) on `port`;
 *  - the pseudo-language build (`dist-e2e/`, the same source built with `--mode e2e`) on `port + 1`.
 * Only the specs that need `?lang=xx` use the second one.
 * A different base port can be set with TEVAH_E2E_PORT; a server that is already running there is never reused.
 */
export const port = Number(process.env['TEVAH_E2E_PORT'] ?? 4173);
export const deployedUrl = `http://127.0.0.1:${port}`;
export const pseudoUrl = `http://127.0.0.1:${port + 1}`;
