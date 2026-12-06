# Integration presets

A preset is a ready-made MCP server in **Settings → Connections**. When the user picks one, Sidekick fills in the **Add server** form with it. The user adds any keys, then presses **Add server**.

Each preset is one file in this folder. `src/settings/catalog.ts` loads every `./presets/*.ts` file with `import.meta.glob`, so a new preset touches no other file. The gallery shows presets in label order, and only when at least one exists.

## Add a preset

1. Create `src/settings/presets/<id>.ts`, named after the server, for example `acme.ts`.
2. Default-export a `Preset`:

	```ts
	import type { Preset } from "../catalog";

	export default {
		id: "acme",
		label: "Acme",
		description: "Reads and updates your Acme projects.",
		icon: "🚀",
		color: "#2f7fd8",
		server: {
			type: "stdio",
			command: "npx",
			args: ["-y", "@acme/mcp-server"],
			env: { ACME_API_KEY: "" },
		},
		docsUrl: "https://example.com/acme-mcp",
	} satisfies Preset;
	```

3. Run `npm run test:ui`.

## Fields

- `id` is the name the server is added under. Use letters, numbers, `-` and `_`, up to 40 characters. Each preset needs its own `id`.
- `label` and `description` show on the gallery card.
- `icon` is one emoji. `color` is a hex color, like `#2f7fd8`, that tints the icon tile.
- `server` is an `McpServerConfig` from `src/lib/types.ts`. A local server has `type: "stdio"`, `command`, `args` and `env`. A remote server has `type: "http"`, `url` and `headers`.
- Leave each secret as an empty string, like `ACME_API_KEY: ""`. The user types it into the form.
- `docsUrl` is an `https` link to the server's setup guide. The card links to it.

## Checks

`src/settings/catalog.test.ts` runs on every preset. It fails when a field is empty, `color` isn't a hex color, `docsUrl` isn't `https`, two presets share an `id`, or the server would be refused if the user pasted it as JSON.

## Test fixtures

`__fixtures__/` holds two test-only presets, one local and one remote. The glob reads only this folder, not its subfolders, so the fixtures never ship. `src/settings/Settings.test.tsx` mocks `src/settings/catalog.ts` to show them in the gallery.
