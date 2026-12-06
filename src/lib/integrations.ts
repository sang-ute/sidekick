// Integrations as data: the manifest files in /integrations (docs/integrations.md), the ones
// the user added, and their custom MCP servers. The Rust core reads the same files.
import type { Config, Manifest } from "./types";

const BUILTIN_ORDER = ["github", "gmail", "calendar", "youtube", "web"];
const files = (mods: Record<string, Manifest>) => Object.values(mods);

/** Sidekick's own integrations, in the order Settings shows them. */
export const BUILTIN: Manifest[] = files(
  import.meta.glob<Manifest>("../../integrations/builtin/*.json", { eager: true, import: "default" }),
).toSorted((a, b) => BUILTIN_ORDER.indexOf(a.id) - BUILTIN_ORDER.indexOf(b.id));

/** Ready-made manifests the user can add with one click, by name. */
export const CATALOG: Manifest[] = files(
  import.meta.glob<Manifest>("../../integrations/catalog/*.json", { eager: true, import: "default" }),
).toSorted((a, b) => a.name.localeCompare(b.name));

export type Origin = "builtin" | "added" | "server";
export interface Integration extends Manifest {
  origin: Origin;
  on: boolean;
}

export const isOn = (c: Pick<Config, "integrations">, id: string) => c.integrations[id] ?? true;

/** Every integration, like registry::entries: built-ins, added ones, then custom MCP servers. */
export function integrationsOf(c: Config): Integration[] {
  const servers: Manifest[] = Object.entries(c.mcpServers).map(([name, mcp]) => ({ sidekick: 1, id: name, name, connect: { mcp } }));
  return [
    ...BUILTIN.map((m) => ({ ...m, origin: "builtin" as const })),
    ...Object.values(c.addedIntegrations).map((m) => ({ ...m, origin: "added" as const })),
    ...servers.map((m) => ({ ...m, origin: "server" as const })),
  ].map((m) => ({ ...m, on: isOn(c, m.id) }));
}

export type ParsedManifest = { ok: true; manifest: Manifest } | { ok: false; error: string };

/**
 * Reads pasted text as a manifest. Returns null when it isn't one (no "sidekick" key), so the
 * caller can try it as an MCP config instead. The core checks the rest when it's saved.
 */
export function parseManifest(text: string, taken: string[] = []): ParsedManifest | null {
  let v: unknown;
  try { v = JSON.parse(text); } catch { return null; }
  if (!v || typeof v !== "object" || !("sidekick" in v)) return null;
  const m = v as Manifest;
  if (m.sidekick !== 1) return { ok: false, error: "This integration needs a newer Sidekick." };
  if (typeof m.id !== "string" || !/^[a-z0-9][a-z0-9-]{0,31}$/.test(m.id)) return { ok: false, error: "\"id\" must be lowercase letters, digits and -, up to 32 characters." };
  if (typeof m.name !== "string" || !m.name.trim()) return { ok: false, error: "\"name\" is missing." };
  const c = m.connect as Record<string, unknown> | undefined;
  if (!c || !("mcp" in c || "connector" in c)) return { ok: false, error: "\"connect\" must be { \"mcp\": … } or { \"connector\": … }." };
  if (BUILTIN.some((b) => b.id === m.id) || taken.includes(m.id)) return { ok: false, error: `"${m.id}" is already taken. Pick another id.` };
  return { ok: true, manifest: m };
}
