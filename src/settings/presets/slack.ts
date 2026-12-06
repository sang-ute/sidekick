// Slack's hosted MCP server. Sign-in is OAuth, and a workspace admin may need to approve it.
import type { Preset } from "../catalog";

export default {
  id: "slack",
  label: "Slack",
  description: "Mentions, DMs and threads that need your reply. Your workspace admin may need to approve it.",
  icon: "💬",
  color: "#4a154b",
  server: { type: "http", url: "https://mcp.slack.com/mcp", headers: {} },
  docsUrl: "https://docs.slack.dev/ai/slack-mcp-server/",
} satisfies Preset;
