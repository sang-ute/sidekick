// Test-only preset. The catalog reads ./presets/*.ts one level deep, so files here never ship.
import type { Preset } from "../../catalog";

export default {
  id: "demo-remote",
  label: "Demo remote",
  description: "A test-only server reached by URL.",
  icon: "🛰️",
  color: "#1d7f47",
  server: { type: "http", url: "https://example.com/mcp", headers: { "X-Api-Key": "" } },
  docsUrl: "https://example.com/docs/demo-remote",
} satisfies Preset;
