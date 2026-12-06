import { describe, expect, it } from "vitest";
import { nameError, parseMcpSnippet } from "./mcpImport";

const parse = (snippet: unknown, opts?: Parameters<typeof parseMcpSnippet>[1]) =>
  parseMcpSnippet(typeof snippet === "string" ? snippet : JSON.stringify(snippet, null, 2), opts);
const errorOf = (snippet: unknown, opts?: Parameters<typeof parseMcpSnippet>[1]) => {
  const r = parse(snippet, opts);
  if (r.ok) throw new Error(`expected an error, got ${JSON.stringify(r.servers)}`);
  return r.error;
};

describe("parseMcpSnippet", () => {
  it("reads an mcpServers block with local and remote servers", () => {
    const r = parse({
      mcpServers: {
        notion: { command: "npx", args: ["-y", "@notionhq/notion-mcp-server"], env: { NOTION_TOKEN: "ntn_1" } },
        files: { type: "stdio", command: " uvx ", cwd: "C:\\ignored" },
        linear: { type: "sse", url: "https://mcp.linear.app/sse" },
        github: { type: "streamable-http", url: "https://api.githubcopilot.com/mcp/", headers: { Authorization: "Bearer abc" } },
        sentry: { url: "https://mcp.sentry.dev/mcp" },
        stripe: { type: "streamableHttp", url: "https://mcp.stripe.com" },
      },
    });
    expect(r).toEqual({
      ok: true,
      needsName: false,
      servers: [
        { name: "notion", server: { type: "stdio", command: "npx", args: ["-y", "@notionhq/notion-mcp-server"], env: { NOTION_TOKEN: "ntn_1" } } },
        { name: "files", server: { type: "stdio", command: "uvx", args: [], env: {} } },
        { name: "linear", server: { type: "http", url: "https://mcp.linear.app/sse", headers: {} } },
        { name: "github", server: { type: "http", url: "https://api.githubcopilot.com/mcp/", headers: { Authorization: "Bearer abc" } } },
        { name: "sentry", server: { type: "http", url: "https://mcp.sentry.dev/mcp", headers: {} } },
        { name: "stripe", server: { type: "http", url: "https://mcp.stripe.com", headers: {} } },
      ],
    });
  });

  it("reads a bare map, VS Code's servers block and a snippet without its outer braces", () => {
    const fs = { name: "fs", server: { type: "stdio", command: "npx", args: ["fs"], env: {} } };
    expect(parse({ fs: { command: "npx", args: ["fs"] } })).toEqual({ ok: true, needsName: false, servers: [fs] });
    expect(parse({ servers: { fs: { type: "stdio", command: "npx", args: ["fs"] } }, inputs: [] })).toEqual({ ok: true, needsName: false, servers: [fs] });
    expect(parse('"fs": { "command": "npx", "args": ["fs"] }')).toEqual({ ok: true, needsName: false, servers: [fs] });
    expect(parse('"mcpServers": { "fs": { "command": "npx", "args": ["fs"] } }')).toEqual({ ok: true, needsName: false, servers: [fs] });
  });

  it("asks for a name when the snippet is one server", () => {
    const remote = { url: "https://example.com/mcp", headers: { "X-Api-Key": "k" } };
    expect(parse(remote)).toEqual({ ok: false, needsName: true, error: "Give the server a name." });
    expect(parse(remote, { name: " example " })).toEqual({
      ok: true,
      needsName: true,
      servers: [{ name: "example", server: { type: "http", url: "https://example.com/mcp", headers: { "X-Api-Key": "k" } } }],
    });
    expect(parse({ command: "npx" }, { name: "x" })).toMatchObject({ ok: true, needsName: true });
    expect(parse({ type: "stdio" })).toEqual({ ok: false, needsName: true, error: 'This server needs a "command", like npx.' });
  });

  it("explains JSON it can't read", () => {
    expect(errorOf("")).toMatch(/Paste the JSON/);
    expect(errorOf('{"mcpServers": {"notion": ')).toMatch(/^That isn't valid JSON: /);
    expect(errorOf("[1, 2]")).toMatch(/Paste a JSON object/);
    expect(errorOf({ mcpServers: [] })).toMatch(/"mcpServers" should be an object/);
    expect(errorOf({ mcpServers: {} })).toMatch(/no servers/);
  });

  it("names the server that is missing a command or a url", () => {
    expect(errorOf({ mcpServers: { ok: { command: "npx" }, github: { args: ["x"] } } })).toBe(
      '"github" needs a "command" (to start it) or a "url" (to connect to it).',
    );
    expect(errorOf({ a: { type: "stdio", url: "https://x.dev" } })).toMatch(/^"a" needs a "command"/);
    expect(errorOf({ a: { type: "http", command: "npx" } })).toMatch(/^"a" needs a "url"/);
    expect(errorOf({ a: { command: "npx", url: "https://x.dev" } })).toMatch(/^"a" has both a "command" and a "url"/);
    expect(errorOf({ a: { type: "websocket", url: "wss://x.dev" } })).toMatch(/^"a" has type "websocket"/);
    expect(errorOf({ a: { url: "example.com/mcp" } })).toMatch(/^"a" needs a full http\(s\) URL/);
    expect(errorOf({ a: { url: "ftp://example.com" } })).toMatch(/^"a" needs a full http\(s\) URL/);
    expect(errorOf({ a: "npx fs" })).toMatch(/^"a" should be an object/);
  });

  it("rejects arguments, env and headers Claude Code can't use", () => {
    expect(errorOf({ a: { command: "npx", args: "-y fs" } })).toMatch(/"args" should be a list of strings/);
    expect(errorOf({ a: { command: "npx", args: ["--port", 3000] } })).toMatch(/"args" should be a list of strings/);
    expect(errorOf({ a: { command: "npx", env: ["X=1"] } })).toMatch(/"env" should be an object/);
    expect(errorOf({ a: { command: "npx", env: { "1BAD": "x" } } })).toBe('"a": "1BAD" isn\'t a valid variable name.');
    expect(errorOf({ a: { command: "npx", env: { PORT: 3000 } } })).toMatch(/"PORT" should be text/);
    expect(errorOf({ a: { url: "https://x.dev", headers: { "Bad Header": "x" } } })).toMatch(/"Bad Header" isn't a valid header name/);
  });

  it("refuses a name that is taken, reserved, repeated or malformed", () => {
    expect(errorOf({ Notion: { command: "npx" } }, { taken: ["notion"] })).toBe('A server named "Notion" already exists.');
    expect(errorOf({ url: "https://x.dev" }, { name: "NOTION", taken: ["notion"] })).toMatch(/already exists/);
    expect(errorOf({ sidekick: { command: "npx" } })).toMatch(/"sidekick" is taken/);
    expect(errorOf({ notion: { command: "npx" }, NOTION: { command: "npx" } })).toBe('"NOTION" is in the snippet twice.');
    expect(errorOf({ "my server": { command: "npx" } })).toMatch(/^"my server" won't work as a name/);
  });
});

describe("nameError", () => {
  it("accepts a fresh name and refuses the rest", () => {
    expect(nameError("my-server_2", ["notion"])).toBeNull();
    expect(nameError("", [])).toMatch(/Give the server a name/);
    expect(nameError("x".repeat(41), [])).toMatch(/won't work as a name/);
  });
});
