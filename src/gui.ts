#!/usr/bin/env node

import { startLocalWebServer } from './web-server.js';

const server = await startLocalWebServer();
process.stdout.write(`Interface local disponível em ${server.url}\n`);

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.once(signal, () => {
    void server.close().finally(() => process.exit(0));
  });
}
