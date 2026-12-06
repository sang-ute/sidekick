# Integrations: one file per service

An integration teaches Sidekick a new service: where its tools live, which of them are safe to
use without asking, what counts as "needs me" during a sync, and how its tasks look in the hub.
It is one JSON file, a **manifest**. Sidekick's own integrations (GitHub, Gmail, Google Calendar,
YouTube, web) are manifests too, so a manifest you write works the same as a built-in one.

Add one in **Settings → Connections → Add integration**: paste the manifest and press **Add**.
Share one by sending the file. Remove one from the same list.

## Example: Intercom

```json
{
  "sidekick": 1,
  "id": "intercom",
  "name": "Intercom",
  "description": "Customer conversations waiting on your reply.",
  "icon": "💬",
  "color": "#1f8ded",
  "connect": { "mcp": { "type": "http", "url": "https://mcp.intercom.com/mcp" } },
  "readTools": ["search", "fetch", "search_conversations", "get_conversation", "search_contacts", "get_contact"],
  "sync": "Find open conversations assigned to me that are waiting on my reply. Add one task per conversation, titled with the customer and the topic.",
  "docs": "https://developers.intercom.com/docs/guides/mcp"
}
```

After adding it, press **Authorize** next to Intercom to sign in.

## Fields

| Field | Required | What it is |
|---|---|---|
| `sidekick` | yes | The protocol version. Always `1` for now. |
| `id` | yes | The app id: lowercase letters, digits and `-`, up to 32 characters. Tasks from this service carry it, so the hub groups them under this integration. |
| `name` | yes | Shown in Settings, the hub and the notifier. Up to 40 characters. |
| `description` | no | One line for Settings, and for Claude: what this integration is good for. |
| `icon` | no | One emoji, or up to two letters. Default: the first letter of `name`. |
| `color` | no | `#rrggbb`, tints the icon. Default: a color made from the id. |
| `connect` | yes | Where the tools live. One of the shapes below. |
| `readTools` | no | Tools Claude may use without asking, by name without a prefix. List only tools that read. `["*"]` allows every tool of the service. Anything not listed is refused. |
| `sync` | no | What a sync should look for, in plain words. Without it the service is still available in chat, but syncs skip it. |
| `docs` | no | An `https` link to the service's setup guide. |

Unknown fields are refused, so a typo is caught instead of ignored.

### `connect`

- `{ "mcp": { "type": "http", "url": "…", "headers": {…} } }`: a remote MCP server.
- `{ "mcp": { "type": "stdio", "command": "…", "args": […], "env": {…} } }`: a local MCP server.
- `{ "connector": "Intercom" }`: a claude.ai connector, by the name claude.ai shows. Connect it at
  claude.ai → Settings → Connectors first.

Sidekick's built-in manifests also use `{ "sidekick": [tools] }` (its own tools) and
`{ "claudeCode": [tools] }` (Claude Code's web tools). Added manifests can't.

## What Sidekick does with a manifest

- **Tools.** An `mcp` server is started as `<id>`. Only `readTools` are allowed; Claude Code runs in
  `dontAsk` mode, so every other tool of the service is refused, never asked about. To allow more,
  add them under Settings → Connections → Auto-approved tools.
- **Sync.** Each switched-on integration with a `sync` text becomes one step of the sync, and its
  tasks are filed under `id`.
- **Look.** `name`, `icon` and `color` are used wherever the service's tasks appear.
- **Switch.** Every integration has an on/off switch in Settings. Off means its tools are denied
  and syncs skip it.

## Rules

- An `id` can't reuse a built-in integration's id or the name of a server added under Custom MCP
  servers.
- Secrets go in `headers` or `env` and stay in your `config.json` on this PC. Leave them out of a
  manifest you share.
- Version `1` will keep working. A future version adds fields under a new `sidekick` number.
