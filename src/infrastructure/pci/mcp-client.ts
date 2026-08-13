import { z } from 'zod';

const initialProtocolVersion = '2025-03-26';

const jsonRpcEnvelopeSchema = z
  .object({
    jsonrpc: z.literal('2.0'),
    id: z.union([z.string(), z.number(), z.null()]).optional(),
    result: z.unknown().optional(),
    error: z
      .object({
        code: z.number().int(),
        message: z.string(),
        data: z.unknown().optional(),
      })
      .optional(),
  })
  .strict();

const initializeResultSchema = z
  .object({
    protocolVersion: z.string().min(1),
    capabilities: z.object({}).passthrough(),
    serverInfo: z
      .object({
        name: z.string().min(1),
        version: z.string().min(1),
      })
      .optional(),
  })
  .passthrough();

const toolListResultSchema = z
  .object({
    tools: z.array(
      z
        .object({
          name: z.string().min(1),
          description: z.string().optional(),
          inputSchema: z.object({}).passthrough().optional(),
        })
        .strict(),
    ),
  })
  .strict();

const toolCallResultSchema = z
  .object({
    content: z.array(
      z
        .object({
          type: z.literal('text'),
          text: z.string(),
        })
        .passthrough(),
    ),
    isError: z.boolean().optional(),
  })
  .passthrough();

export class McpClientError extends Error {
  constructor(
    message: string,
    readonly code: string,
    options?: ErrorOptions,
  ) {
    super(message, options);
    this.name = 'McpClientError';
  }
}

export class McpTimeoutError extends McpClientError {
  constructor(timeoutMs: number, options?: ErrorOptions) {
    super(`A solicitação ao MCP excedeu ${timeoutMs}ms.`, 'timeout', options);
    this.name = 'McpTimeoutError';
  }
}

export class McpProtocolError extends McpClientError {
  constructor(message: string, options?: ErrorOptions) {
    super(message, 'protocol_error', options);
    this.name = 'McpProtocolError';
  }
}

export class McpRemoteError extends McpClientError {
  constructor(
    readonly remoteCode: number,
    message: string,
    readonly data: unknown,
  ) {
    super(`O MCP retornou erro ${remoteCode}: ${message}`, 'remote_error');
    this.name = 'McpRemoteError';
  }
}

export type McpClientOptions = {
  endpoint?: string;
  timeoutMs?: number;
  fetchFn?: typeof fetch;
  clientName?: string;
  clientVersion?: string;
};

export type McpTool = z.infer<typeof toolListResultSchema>['tools'][number];

export class PciMcpClient {
  private readonly endpoint: string;
  private readonly timeoutMs: number;
  private readonly fetchFn: typeof fetch;
  private readonly clientName: string;
  private readonly clientVersion: string;
  private nextRequestId = 1;
  private protocolVersion = initialProtocolVersion;
  private sessionId: string | null = null;
  private tools: readonly McpTool[] | null = null;

  constructor(options: McpClientOptions = {}) {
    this.endpoint = options.endpoint ?? 'https://mcp.pciconcursos.com.br/mcp';
    this.timeoutMs = options.timeoutMs ?? 15_000;
    this.fetchFn = options.fetchFn ?? fetch;
    this.clientName = options.clientName ?? 'civil-service-exam-finder';
    this.clientVersion = options.clientVersion ?? '0.1.0';
  }

  async listTools(): Promise<readonly McpTool[]> {
    await this.ensureInitialized();
    if (this.tools === null) {
      const result = await this.request('tools/list', {});
      const parsed = toolListResultSchema.safeParse(result);
      if (!parsed.success) {
        throw new McpProtocolError(
          `Resposta inválida de tools/list: ${z.prettifyError(parsed.error)}`,
        );
      }
      this.tools = parsed.data.tools;
    }

    return this.tools;
  }

  async callTool(name: string, argumentsValue: Record<string, unknown>): Promise<unknown> {
    const tools = await this.listTools();
    if (!tools.some((tool) => tool.name === name)) {
      throw new McpProtocolError(`Ferramenta MCP não encontrada: ${name}`);
    }

    const result = await this.request('tools/call', {
      name,
      arguments: argumentsValue,
    });
    const parsed = toolCallResultSchema.safeParse(result);
    if (!parsed.success) {
      throw new McpProtocolError(
        `Resposta inválida de tools/call: ${z.prettifyError(parsed.error)}`,
      );
    }
    if (parsed.data.isError === true) {
      const message = parsed.data.content.map((content) => content.text).join('\n');
      throw new McpRemoteError(-32000, message || 'A ferramenta MCP falhou.', parsed.data);
    }

    const text = parsed.data.content.find((content) => content.type === 'text')?.text;
    if (text === undefined) {
      throw new McpProtocolError('A ferramenta MCP não retornou conteúdo textual.');
    }

    try {
      return JSON.parse(text) as unknown;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new McpProtocolError(`A ferramenta MCP retornou texto que não é JSON: ${reason}`, {
        cause: error,
      });
    }
  }

  private async ensureInitialized(): Promise<void> {
    if (this.tools !== null) {
      return;
    }

    const result = await this.request(
      'initialize',
      {
        protocolVersion: initialProtocolVersion,
        capabilities: {},
        clientInfo: {
          name: this.clientName,
          version: this.clientVersion,
        },
      },
      initialProtocolVersion,
    );
    const parsed = initializeResultSchema.safeParse(result);
    if (!parsed.success) {
      throw new McpProtocolError(
        `Resposta inválida de initialize: ${z.prettifyError(parsed.error)}`,
      );
    }
    this.protocolVersion = parsed.data.protocolVersion;
    await this.notify('notifications/initialized', {});
  }

  private async request(
    method: string,
    params: Record<string, unknown>,
    protocolVersion = this.protocolVersion,
  ): Promise<unknown> {
    const id = this.nextRequestId++;
    const response = await this.post(
      {
        jsonrpc: '2.0',
        id,
        method,
        params,
      },
      protocolVersion,
    );
    const payload = await this.readJson(response);
    const envelope = jsonRpcEnvelopeSchema.safeParse(payload);
    if (!envelope.success) {
      throw new McpProtocolError(`Envelope JSON-RPC inválido: ${z.prettifyError(envelope.error)}`);
    }
    if (envelope.data.id !== id) {
      throw new McpProtocolError(`ID JSON-RPC inesperado em ${method}.`);
    }
    if (envelope.data.error !== undefined) {
      throw new McpRemoteError(
        envelope.data.error.code,
        envelope.data.error.message,
        envelope.data.error.data,
      );
    }
    if (envelope.data.result === undefined) {
      throw new McpProtocolError(`Resposta JSON-RPC sem result em ${method}.`);
    }
    return envelope.data.result;
  }

  private async notify(
    method: string,
    params: Record<string, unknown>,
    protocolVersion = this.protocolVersion,
  ): Promise<void> {
    await this.post(
      {
        jsonrpc: '2.0',
        method,
        params,
      },
      protocolVersion,
    );
  }

  private async post(payload: Record<string, unknown>, protocolVersion: string): Promise<Response> {
    const timeout = AbortSignal.timeout(this.timeoutMs);
    try {
      const response = await this.fetchFn(this.endpoint, {
        method: 'POST',
        headers: {
          accept: 'application/json, text/event-stream',
          'content-type': 'application/json',
          'mcp-protocol-version': protocolVersion,
          ...(this.sessionId === null ? {} : { 'mcp-session-id': this.sessionId }),
        },
        body: JSON.stringify(payload),
        signal: timeout,
      });
      const responseSessionId = response.headers.get('mcp-session-id');
      if (responseSessionId !== null) {
        this.sessionId = responseSessionId;
      }
      if (!response.ok) {
        throw new McpClientError(`O MCP respondeu HTTP ${response.status}.`, 'http_error');
      }
      return response;
    } catch (error) {
      if (timeout.aborted) {
        throw new McpTimeoutError(this.timeoutMs, { cause: error });
      }
      if (error instanceof McpClientError) {
        throw error;
      }
      const reason = error instanceof Error ? error.message : String(error);
      throw new McpClientError(`Falha de rede ao acessar o MCP: ${reason}`, 'network_error', {
        cause: error,
      });
    }
  }

  private async readJson(response: Response): Promise<unknown> {
    try {
      return (await response.json()) as unknown;
    } catch (error) {
      const reason = error instanceof Error ? error.message : String(error);
      throw new McpProtocolError(`O MCP não retornou JSON válido: ${reason}`, { cause: error });
    }
  }
}
