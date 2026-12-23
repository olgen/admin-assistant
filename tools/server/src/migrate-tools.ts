import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";

/** Runs a tool body and turns its result or error into an MCP result (from index.ts). */
type Run = (fn: () => Promise<unknown>) => Promise<any>;

export function registerMigrationTools(_server: McpServer, _run: Run) {}
