import { describe, expect, it } from 'vitest';

import { parsePciListing, PciDiscoveryAdapter } from '../src/infrastructure/pci/discovery.js';
import { PciMcpClient } from '../src/infrastructure/pci/mcp-client.js';

const networkIt = process.env.RUN_PCI_NETWORK_TEST === '1' ? it : it.skip;

describe('PCI MCP network contract (opt-in)', () => {
  networkIt('lists a valid live payload', async () => {
    const adapter = new PciDiscoveryAdapter(new PciMcpClient({ timeoutMs: 30_000 }));
    const payload = await adapter.listNotices();
    const listing = parsePciListing(payload);

    expect(listing.data.length).toBeGreaterThan(0);
  });
});
