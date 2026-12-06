// Test-only preset. The catalog reads ./presets/*.ts one level deep, so files here never ship.
import type { Preset } from "../../catalog";

export default {
  id: "demo-local",
  label: "Demo local",
  description: "A test-only server that runs a command.",
  icon: "🧪",
  color: "#7c5cff",
  server: { type: "stdio", command: "npx", args: ["-y", "demo-mcp", "C:\\My Notes"], env: { DEMO_TOKEN: "" } },
  docsUrl: "https://example.com/docs/demo-local",
} satisfies Preset;
