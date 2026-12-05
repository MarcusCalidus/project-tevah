import { createServer } from 'node:net';

/**
 * node tools/lib/port-free.ts <port>...   exits 1 with a message when a port is in use.
 * The browser tests' config runs it first, so that a taken port ends in a message that names the way out
 * and not in a bare "already used".
 */
const ports = process.argv.slice(2).map(Number);
let taken: number | undefined;
for (const port of ports) {
  const free = await new Promise<boolean>((resolve) => {
    const server = createServer();
    server.once('error', () => resolve(false));
    server.listen(port, '127.0.0.1', () => server.close(() => resolve(true)));
  });
  if (!free) {
    taken = port;
    break;
  }
}
if (taken !== undefined) {
  console.error(`Port ${taken} is in use. The gate's servers need ${ports.join(', ')}. Set TEVAH_PORT_BASE=<number> (a free base; it uses the base and the next two ports) and run again (docs/development.md, "Ports").`);
  process.exit(1);
}
