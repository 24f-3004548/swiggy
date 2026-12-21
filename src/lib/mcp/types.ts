/** Provider-neutral view of an MCP connection, so fixtures can stand in for a live server. */

export type McpToolDefinition = {
  name: string;
  description?: string;
  inputSchema: unknown;
  annotations?: { readOnlyHint?: boolean; destructiveHint?: boolean } | null;
};

export type McpCallResult = {
  isError?: boolean;
  structuredContent?: unknown;
  content?: unknown;
};

export interface McpSession {
  listTools(): Promise<McpToolDefinition[]>;
  callTool(name: string, args: Record<string, unknown>, timeoutMs: number): Promise<McpCallResult>;
  close(): Promise<void>;
}

export type McpCapabilities = {
  /** Allowlisted, read-only tools this server actually offers, with usable inputs. */
  searchTool: string | null;
  /** Tools present but refused, with the reason. For diagnostics only. */
  refused: { name: string; reason: string }[];
};
