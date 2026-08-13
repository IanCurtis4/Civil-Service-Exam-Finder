import { describe, expect, it } from 'vitest';

import {
  McpRemoteError,
  McpTimeoutError,
  PciMcpClient,
} from '../src/infrastructure/pci/mcp-client.js';

type RecordedRequest = {
  body: Record<string, unknown>;
  protocolVersion: string | null;
  sessionId: string | null;
};

function createFetchSequence(responses: Array<Response | (() => Response)>) {
  const requests: RecordedRequest[] = [];
  const fetchFn: typeof fetch = async (_input, init) => {
    requests.push({
      body: JSON.parse(String(init?.body)) as Record<string, unknown>,
      protocolVersion: new Headers(init?.headers).get('mcp-protocol-version'),
      sessionId: new Headers(init?.headers).get('mcp-session-id'),
    });
    const next = responses.shift();
    if (next === undefined) {
      throw new Error('requisição MCP inesperada');
    }
    return typeof next === 'function' ? next() : next;
  };

  return { fetchFn, requests };
}

describe('PciMcpClient', () => {
  it('initializes, discovers listar_concursos, and parses its JSON text response', async () => {
    const { fetchFn, requests } = createFetchSequence([
      new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          result: {
            protocolVersion: '2025-06-18',
            capabilities: {},
            serverInfo: { name: 'PCI', version: '1.0.0' },
          },
        }),
        { headers: { 'mcp-session-id': 'session-123' } },
      ),
      new Response(null, { status: 202 }),
      new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          result: {
            tools: [
              {
                name: 'listar_concursos',
                description: 'Lista concursos',
                inputSchema: { type: 'object' },
              },
            ],
          },
        }),
      ),
      new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 3,
          result: {
            content: [{ type: 'text', text: '{"data":[]}' }],
          },
        }),
      ),
    ]);
    const client = new PciMcpClient({ fetchFn });

    await expect(client.callTool('listar_concursos', {})).resolves.toEqual({ data: [] });

    expect(requests.map((request) => request.body.method)).toEqual([
      'initialize',
      'notifications/initialized',
      'tools/list',
      'tools/call',
    ]);
    expect(requests.map((request) => request.protocolVersion)).toEqual([
      '2025-03-26',
      '2025-06-18',
      '2025-06-18',
      '2025-06-18',
    ]);
    expect(requests.slice(1).every((request) => request.sessionId === 'session-123')).toBe(true);
  });

  it('surfaces a JSON-RPC error as a typed error', async () => {
    const { fetchFn } = createFetchSequence([
      new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 1,
          result: { protocolVersion: '2025-06-18', capabilities: {} },
        }),
      ),
      new Response(null, { status: 202 }),
      new Response(
        JSON.stringify({
          jsonrpc: '2.0',
          id: 2,
          error: { code: -32601, message: 'Method not found' },
        }),
      ),
    ]);
    const client = new PciMcpClient({ fetchFn });

    await expect(client.listTools()).rejects.toBeInstanceOf(McpRemoteError);
  });

  it('surfaces an expired request timeout as a typed error', async () => {
    const fetchFn: typeof fetch = async (_input, init) =>
      new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener('abort', () => {
          reject(new DOMException('The operation was aborted.', 'AbortError'));
        });
      });
    const client = new PciMcpClient({ fetchFn, timeoutMs: 1 });

    await expect(client.listTools()).rejects.toBeInstanceOf(McpTimeoutError);
  });
});
