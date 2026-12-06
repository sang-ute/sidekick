// Atlassian's Rovo MCP server (Jira and Confluence), the OAuth endpoint Atlassian recommends
// for interactive clients. After adding it, press Authorize next to it.
import type { Preset } from "../catalog";

export default {
  id: "atlassian",
  label: "Jira & Confluence",
  description: "Jira issues assigned to you and Confluence pages, through Atlassian's Rovo MCP server.",
  icon: "🧩",
  color: "#0c66e4",
  server: { type: "http", url: "https://mcp.atlassian.com/v1/mcp/authv2", headers: {} },
  docsUrl: "https://support.atlassian.com/atlassian-ai-gateway/docs/use-rovo-mcp-with-other-supported-mcp-clients/",
} satisfies Preset;
