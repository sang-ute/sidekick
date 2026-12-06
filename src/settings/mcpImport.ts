// Reads the MCP config snippet a server's README gives you into Sidekick's server configs.
// Accepts {"mcpServers": {...}} (VS Code's {"servers": {...}} too), a bare {name: server} map,
// or one server object, which the caller names.
import type { McpServerConfig } from "../lib/types";

export interface NamedServer {
  name: string;
  server: McpServerConfig;
}
/** needsName: the snippet is a single server without a name, so the caller asks for one. */
export type ImportResult =
  | { ok: true; servers: NamedServer[]; needsName: boolean }
  | { ok: false; error: string; needsName: boolean };

type Json = Record<string, unknown>;
const isObject = (v: unknown): v is Json => typeof v === "object" && v !== null && !Array.isArray(v);

const KEYS = {
  env: { re: /^[A-Za-z_][A-Za-z0-9_]*$/, noun: "variable name", example: '{"API_KEY": "…"}' },
  headers: { re: /^[A-Za-z0-9-]+$/, noun: "header name", example: '{"Authorization": "Bearer …"}' },
};

/** Why `key` can't be an environment variable or header name, or null when it can. */
export function keyError(kind: keyof typeof KEYS, key: string): string | null {
  return KEYS[kind].re.test(key) ? null : `"${key}" isn't a valid ${KEYS[kind].noun}.`;
}

/** Why `name` can't name a new server, or null when it can. Names are compared ignoring case. */
export function nameError(name: string, taken: readonly string[]): string | null {
  if (!name) return "Give the server a name.";
  if (!/^[A-Za-z0-9_-]{1,40}$/.test(name)) return `"${name}" won't work as a name. Use letters, numbers, - and _ (up to 40).`;
  if (name.toLowerCase() === "sidekick") return '"sidekick" is taken by Sidekick\'s own tools.';
  if (taken.some((t) => t.toLowerCase() === name.toLowerCase())) return `A server named "${name}" already exists.`;
  return null;
}

export function parseMcpSnippet(text: string, { name = "", taken = [] }: { name?: string; taken?: readonly string[] } = {}): ImportResult {
  let needsName = false;
  try {
    const root = readJson(text);
    needsName = isObject(root) && ["command", "url", "type"].some((k) => typeof root[k] === "string");
    const entries = needsName ? [[name.trim(), root] as const] : Object.entries(serverMap(root));
    if (!entries.length) throw new Error("There are no servers in that snippet.");
    const servers: NamedServer[] = [];
    for (const [n, raw] of entries) {
      const server = readServer(raw, needsName && !n ? "This server" : `"${n}"`);
      const problem = servers.some((s) => s.name.toLowerCase() === n.toLowerCase()) ? `"${n}" is in the snippet twice.` : nameError(n, taken);
      if (problem) throw new Error(problem);
      servers.push({ name: n, server });
    }
    return { ok: true, servers, needsName };
  } catch (e) {
    return { ok: false, error: (e as Error).message, needsName };
  }
}

function readJson(text: string): unknown {
  const t = text.trim();
  if (!t) throw new Error("Paste the JSON from the server's README.");
  try {
    return JSON.parse(t);
  } catch (e) {
    try {
      return JSON.parse(`{${t}}`); // READMEs often show only the inside: "name": { ... }
    } catch {
      throw new Error(`That isn't valid JSON: ${(e as Error).message}`);
    }
  }
}

function serverMap(root: unknown): Json {
  if (!isObject(root)) throw new Error('Paste a JSON object, like {"mcpServers": {...}}.');
  const key = ["mcpServers", "servers"].find((k) => k in root);
  if (!key) return root;
  if (!isObject(root[key])) throw new Error(`"${key}" should be an object that maps names to servers.`);
  return root[key];
}

function readServer(raw: unknown, who: string): McpServerConfig {
  if (!isObject(raw)) throw new Error(`${who} should be an object with a "command" or a "url".`);
  if (transport(raw, who) === "http") {
    const url = typeof raw.url === "string" ? raw.url.trim() : "";
    if (!url) throw new Error(`${who} needs a "url".`);
    if (!isHttpUrl(url)) throw new Error(`${who} needs a full http(s) URL, like https://example.com/mcp.`);
    return { type: "http", url, headers: stringMap(raw.headers, "headers", who) };
  }
  const command = typeof raw.command === "string" ? raw.command.trim() : "";
  if (!command) throw new Error(`${who} needs a "command", like npx.`);
  const args = raw.args ?? [];
  if (!Array.isArray(args) || !args.every((a) => typeof a === "string")) throw new Error(`${who}: "args" should be a list of strings.`);
  return { type: "stdio", command, args, env: stringMap(raw.env, "env", who) };
}

/** stdio or http. Remote servers may say "http", "sse" or "streamable-http"; all are saved as http. */
function transport(raw: Json, who: string): "stdio" | "http" {
  if (raw.type === undefined) {
    const hasCommand = raw.command !== undefined;
    const hasUrl = raw.url !== undefined;
    if (hasCommand && hasUrl) throw new Error(`${who} has both a "command" and a "url". Keep the one you want.`);
    if (!hasCommand && !hasUrl) throw new Error(`${who} needs a "command" (to start it) or a "url" (to connect to it).`);
    return hasUrl ? "http" : "stdio";
  }
  const type = typeof raw.type === "string" ? raw.type.toLowerCase().replace(/[-_]/g, "") : "";
  if (type === "stdio") return "stdio";
  if (["http", "sse", "streamablehttp"].includes(type)) return "http";
  throw new Error(`${who} has type ${JSON.stringify(raw.type)}. Sidekick supports stdio, http, sse and streamable-http.`);
}

function stringMap(value: unknown, kind: keyof typeof KEYS, who: string): Record<string, string> {
  const map = value ?? {};
  if (!isObject(map)) throw new Error(`${who}: "${kind}" should be an object, like ${KEYS[kind].example}.`);
  for (const [k, v] of Object.entries(map)) {
    const bad = keyError(kind, k);
    if (bad) throw new Error(`${who}: ${bad}`);
    if (typeof v !== "string") throw new Error(`${who}: the value of "${k}" should be text in quotes.`);
  }
  return map as Record<string, string>;
}

function isHttpUrl(s: string) {
  try {
    return /^https?:$/.test(new URL(s).protocol);
  } catch {
    return false;
  }
}
