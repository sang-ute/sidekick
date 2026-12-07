// The apps tasks come from: label, icon and color for each app id. Integrations bring their
// own look (their manifests); any other app id gets one made from its name, so a new
// integration shows up as its own app with no code change.
import { siAtlassian, siConfluence, siGithub, siGmail, siGooglecalendar, siJira, siLinear, siNotion, siYoutube } from "simple-icons";
import type { SimpleIcon } from "simple-icons";
import type { IconName } from "./icons";
import { BUILTIN, CATALOG } from "./integrations";
import { SLACK_LOGO } from "./slackLogo";
import type { Config, Manifest, TaskSource } from "./types";

export interface AppInfo {
  id: string;
  label: string;
  /** Letters, for an app with no logo (one the user added). */
  icon: string;
  color: string;
  /** The brand's official mark: an SVG path on a logoBox × logoBox grid (24 by default). */
  logo?: string;
  logoBox?: number;
  /** For sources that aren't a brand: one of Sidekick's line icons. */
  glyph?: IconName;
}
type Look = Omit<AppInfo, "id">;

function hue(id: string): number {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) % 360;
  return h;
}
const look = (m: Manifest): Look => ({ label: m.name, icon: m.icon || m.name.charAt(0).toUpperCase(), color: m.color || `hsl(${hue(m.id)} 55% 45%)` });

type Mark = Pick<SimpleIcon, "path" | "hex"> & { box?: number };

/** Official marks by app id, in the brand's own color: Simple Icons (CC0), and Slack's own file. */
const LOGOS: Record<string, Mark> = {
  github: siGithub,
  gmail: siGmail,
  calendar: siGooglecalendar,
  youtube: siYoutube,
  notion: siNotion,
  linear: siLinear,
  atlassian: siAtlassian,
  jira: siJira,
  confluence: siConfluence,
  slack: SLACK_LOGO,
};
const branded = (l: Look, m: Mark): Look => ({ ...l, logo: m.path, logoBox: m.box, color: `#${m.hex}` });

const KNOWN: Record<string, Look> = {
  ...Object.fromEntries([...CATALOG, ...BUILTIN].map((m) => [m.id, look(m)])),
  calendar: { ...look(BUILTIN.find((m) => m.id === "calendar")!), label: "Calendar" },
  web: { ...look(BUILTIN.find((m) => m.id === "web")!), glyph: "globe" },
  me: { label: "My tasks", icon: "Me", color: "#2a6fdb", glyph: "user" },
  jira: { label: "Jira", icon: "J", color: "#0c66e4" },
  confluence: { label: "Confluence", icon: "C", color: "#172b4d" },
  other: { label: "Other", icon: "O", color: "#7a766e", glyph: "inbox" },
};
for (const [id, si] of Object.entries(LOGOS)) if (KNOWN[id]) KNOWN[id] = branded(KNOWN[id], si);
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
