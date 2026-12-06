// The apps tasks come from: label, icon and color for each app id. Integrations bring their
// own look (their manifests); any other app id gets one made from its name, so a new
// integration shows up as its own app with no code change.
import { BUILTIN, CATALOG } from "./integrations";
import type { Config, Manifest, TaskSource } from "./types";

export interface AppInfo {
  id: string;
  label: string;
  icon: string;
  color: string;
}
type Look = Omit<AppInfo, "id">;

function hue(id: string): number {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}
const look = (m: Manifest): Look => ({ label: m.name, icon: m.icon || m.name.charAt(0).toUpperCase(), color: m.color || `hsl(${hue(m.id)} 55% 45%)` });

const KNOWN: Record<string, Look> = {
  ...Object.fromEntries([...CATALOG, ...BUILTIN].map((m) => [m.id, look(m)])),
  calendar: { ...look(BUILTIN.find((m) => m.id === "calendar")!), label: "Calendar" },
  me: { label: "My tasks", icon: "Me", color: "#2a6fdb" },
  jira: { label: "Jira", icon: "J", color: "#0c66e4" },
  other: { label: "Other", icon: "O", color: "#7a766e" },
};
let added: Record<string, Look> = {};

/** Gives the user's added integrations their look in this window (called on each config). */
export function registerApps(c: Partial<Config> | null | undefined) {
  added = Object.fromEntries(Object.values(c?.addedIntegrations ?? {}).map((m) => [m.id, look(m)]));
}

/** The same lowercase slug the Rust core uses (store::app_id), so names match ids. */
export function appId(raw: string): string {
  const id = raw.trim().replace(/^claude\.ai /, "").toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-+/, "").slice(0, 32).replace(/-+$/, "");
  return id || "other";
}

export function appInfo(source: TaskSource): AppInfo {
  const id = appId(source);
  const known = added[id] ?? KNOWN[id];
  if (known) return { id, ...known };
  const label = id.split("-").map((w) => w.charAt(0).toUpperCase() + w.slice(1)).join(" ");
  return { id, label, icon: label.charAt(0), color: `hsl(${hue(id)} 55% 45%)` };
}
