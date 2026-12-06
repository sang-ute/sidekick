// Notion's hosted MCP server. Sign-in is OAuth: after adding it, press Authorize next to it.
import type { Preset } from "../catalog";

export default {
  id: "notion",
  label: "Notion",
  description: "Search and read your pages and databases, and find to-dos assigned to you.",
  icon: "📓",
  color: "#5f5f5f",
  server: { type: "http", url: "https://mcp.notion.com/mcp", headers: {} },
  docsUrl: "https://developers.notion.com/docs/get-started-with-mcp",
} satisfies Preset;
