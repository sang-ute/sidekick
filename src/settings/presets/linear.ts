// Linear's hosted MCP server. Sign-in is OAuth: after adding it, press Authorize next to it.
import type { Preset } from "../catalog";

export default {
  id: "linear",
  label: "Linear",
  description: "Issues assigned to you, projects and cycles in your Linear workspace.",
  icon: "📐",
  color: "#5e6ad2",
  server: { type: "http", url: "https://mcp.linear.app/mcp", headers: {} },
  docsUrl: "https://linear.app/docs/mcp",
} satisfies Preset;
