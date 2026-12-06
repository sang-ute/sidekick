// The apps tasks come from: label, icon and color for each app id. Built-in apps and common
// MCP integrations have their own look; any other app id (an MCP server's name) gets one
// made from its name, so a new integration shows up as its own app with no code change.
import type { TaskSource } from "./types";

export interface AppInfo {
  id: string;
  label: string;
  icon: string;
  color: string;
}

const KNOWN: Record<string, Omit<AppInfo, "id">> = {
  me: { label: "My tasks", icon: "✏️", color: "#2f7fd8" },
  gmail: { label: "Gmail", icon: "✉️", color: "#d93025" },
  github: { label: "GitHub", icon: "🐙", color: "#6e40c9" },
  youtube: { label: "YouTube", icon: "▶️", color: "#e62117" },
  calendar: { label: "Calendar", icon: "📅", color: "#1a73e8" },
  notion: { label: "Notion", icon: "📓", color: "#5f5f5f" },
  linear: { label: "Linear", icon: "📐", color: "#5e6ad2" },
  slack: { label: "Slack", icon: "💬", color: "#4a154b" },
  atlassian: { label: "Jira", icon: "🧩", color: "#0c66e4" },
  jira: { label: "Jira", icon: "🧩", color: "#0c66e4" },
  other: { label: "Other", icon: "📎", color: "#7a8796" },
};

/** The same lowercase slug the Rust core uses (store::app_id), so names match ids. */
export function appId(raw: string): string {
  const id = raw.trim().replace(/^claude\.ai /, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, 32).replace(/-+$/, "");
  return id || "other";
}

function hue(id: string): number {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}

export function appInfo(source: TaskSource): AppInfo {
  const id = appId(source);
  const known = KNOWN[id];
  if (known) return { id, ...known };
  const label = id.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  return { id, label, icon: label.charAt(0), color: `hsl(${hue(id)} 55% 45%)` };
}
