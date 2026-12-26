#!/usr/bin/env node
import { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import { StdioServerTransport } from "@modelcontextprotocol/sdk/server/stdio.js";
import { z } from "zod";
import { createGitRescue } from "@gitrescue/core";
const api = createGitRescue(process.argv[2] ?? process.cwd());
const server = new McpServer({ name: "gitrescue", version: "0.1.0" });
const annotations = {
  readOnlyHint: true,
  openWorldHint: false,
  destructiveHint: false,
};
function result(data: unknown) {
  const text = JSON.stringify(data);
  if (text.length > 250000) throw Error("Too many results. Narrow the query.");
  return { content: [{ type: "text" as const, text }] };
}
const limit = z.number().int().min(1).max(200).default(30);
server.registerTool(
  "diagnose",
  {
    description: "Read local Git findings and guided next steps",
    annotations,
    inputSchema: {},
  },
  () => result({ findings: api.scan().findings, guide: api.guide() }),
);
server.registerTool(
  "timeline",
  {
    description: "Inspect recent reflog events, oldest first",
    annotations,
    inputSchema: {
      limit,
      ref: z.string().optional(),
      operation: z.string().optional(),
    },
  },
  ({ limit, ...f }) => result(api.timeline(f).slice(-limit)),
);
server.registerTool(
  "candidates",
  {
    description: "Find unreachable commits. Deep mode also runs fsck.",
    annotations,
    inputSchema: { limit, deep: z.boolean().default(false) },
  },
  ({ limit, deep }) => result(api.lost(deep).slice(0, limit)),
);
server.registerTool(
  "plan_recovery",
  {
    description:
      "Preview branch creation only. Execution requires a human using GitRescue CLI.",
    annotations,
    inputSchema: { commit: z.string(), branch: z.string() },
  },
  ({ commit, branch }) =>
    result(api.planRecovery({ type: "commit", commit, branch })),
);
server.registerTool(
  "checkpoints",
  {
    description: "Inspect recovery history",
    annotations,
    inputSchema: { limit },
  },
  ({ limit }) => result(api.history().slice(0, limit)),
);
await server.connect(new StdioServerTransport());
