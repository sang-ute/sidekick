# Sidekick

A cute desktop companion for Windows that runs on **your own Claude Code login** (Pro/Max plan).
No API key. A little blue mascot lives on your screen: it blinks, watches your cursor, hops around,
naps when you're away, thinks while Claude works, sends out signal waves while it fetches your data,
and rings a bell when a reminder is due. Click it to chat.

![Sidekick: the task board and the mascot with its notifier](docs/screenshots/hero.png)

![The mascot's moods: idle, handling a request, fetching data, answering, reminding, napping](docs/screenshots/mascot-moods.png)

Built with **Tauri 2 (Rust)** and **React + TypeScript**: a ~2 MB installer, low memory use, and
no local network port.

## Install

Requirement: Claude Code installed and signed in (run `claude` in a terminal once).

1. Download **Sidekick_<version>_x64-setup.exe** from [Releases](../../releases) and run it.
   Windows SmartScreen may warn because the app isn't code-signed: click **More info → Run anyway**.
2. Sidekick starts right away, and from then on at every Windows login.

**Upgrading from 0.x:** uninstall the old Sidekick first (Windows Settings → Apps → Sidekick), so
only one copy starts at login. Your tasks, reminders, notifications and settings carry over: 1.0
uses the same data folder (`%APPDATA%\Sidekick`) and file formats.

## Use it

- **Click the mascot** to open or close the chat. **Drag** it anywhere. It remembers its spot on each monitor, so it's back where you left it after you dock or undock a laptop. **Right-click** it for the menu.
- **What now?** (on the bubble, or in the right-click menu) picks one open task and says why: deadlines first, then what fits before your next calendar event (the daily sync saves today's and tomorrow's events). **Start** opens it, **Done** ticks it off, **Something else** picks another. It runs locally and instantly, without asking Claude.
- **Sit with me** (on the pick) opens the task and Kit works beside you for about as long as it should take (5 minutes to 2 hours). Notifications wait until you are done; reminders still ring. When the time is up Kit asks how it went: **Done**, **10 more min** or **Stop for now**.
- **Ctrl+Shift+Space** toggles the chat from anywhere; **Esc** closes it.
- Try: *"remind me in 2 minutes to drink water"*, *"every weekday at 9 remind me to check job boards"*. When a reminder goes off, **snooze** it from the bubble for 10 minutes or an hour.
- The chat **survives restarts**: after a reboot it's still there, and Claude continues the same conversation.

<p><img src="docs/screenshots/chat-dark.png" width="320" alt="Chat window in dark mode with a formatted answer from Claude Code"></p>

## Notifier

A chat-bubble mini dashboard above the mascot. It pops up when something happens (a reminder fires,
a sync finishes, Claude pins a new task) and when you hover the mascot. It shows your open tasks, the
next reminder and the last sync, plus a list of recent notifications you can open or dismiss.

Kit earns its interruptions. Reminders you set always ring. Other news pops up at most 8 times a
day; after that, and for small things, Kit just glances up and puts a dot on its badge. While
Windows says you are busy (a fullscreen app, a game, presenting), everything but reminders waits:
Kit only perks its ears, and tells you what waited once you are free.

![The notifier in light and dark mode](docs/screenshots/notifier.png)

## Settings

Click ⚙ (chat window or notifier), or right-click the mascot → **Settings…**

| Tab | What's there |
|---|---|
| General | Theme (system / light / dark), start with Windows, keyboard shortcut, daily sync time |
| AI & Account | Claude Code sign-in (Claude subscription or Anthropic Console), model, effort, response style, reply language |
| Connections | Every integration's on-off switch, ready-made integrations (Notion, Linear, Slack, Jira), pasting your own manifest, claude.ai connectors (authorize), your own MCP servers, auto-approved tools, YouTube channels |
| Mascot & notifications | Show/hide, size, nap timer, notifier behaviour, custom mascot image |
| About | Versions, Claude Code path, data folder, copy diagnostics |

Sidekick runs on Claude Code, so it uses Claude models only.

| | |
|---|---|
| ![General settings](docs/screenshots/settings-general.png) | ![AI and account settings](docs/screenshots/settings-ai.png) |
| ![Connections settings](docs/screenshots/settings-connections-dark.png) | ![Mascot and alerts settings](docs/screenshots/settings-mascot.png) |

## Task board

The chat window opens on **Tasks**, a list of things you need to do. Each task is marked with the app it came from.

- Add your own, with an optional due date, tick them off, or remove them. The search box narrows the board by title and notes. Finished tasks fold away and are cleared after a week.
- **Sync** asks Claude Code to check every switched-on integration (GitHub, Gmail, YouTube, and any you add) and pin anything that needs you,
  with a link to open it. A sync also runs every day at the time set in Settings (default 08:30),
  or right after login if the PC was off at that time.
- Claude can manage the board from chat too: *"add a task to email my professor"*, *"what's on my plate?"*.
- The mascot carries a little sticky note with your open-task count.

<p><img src="docs/screenshots/tasks-light.png" width="320" alt="Task board with tasks from Gmail, Calendar, GitHub, Notion and Linear"></p>

## Task hub

A roomy window for everything on your plate. Open it from the tray, the mascot's menu, the expand button
in the chat window or the task chip in the notifier.

![The task hub: apps with counts, the task list, and a pull request with its AI summary](docs/screenshots/hub-light.png)

- **Grouped by app.** The sidebar lists every app your tasks come from, with counts: Gmail, GitHub,
  YouTube, Calendar, your own tasks, and every MCP server or connector you add (a Notion task stays
  under Notion). A new MCP server shows up there right away, before it has any tasks.
- **Details and an AI summary.** Click a task to see its notes, due date and a link to open it in its
  app. The first time you open it, Sidekick writes a short summary, like a search engine's AI overview:
  a separate quick Claude Code run on Haiku, with the same read-only access as the chat, so it can open
  the email or issue behind the task. The summary is saved on the task; **Summarize again** refreshes it.
- Search, tick off and remove tasks from the hub, too.

<p><img src="docs/screenshots/hub-dark.png" width="640" alt="The task hub in dark mode"></p>

## Connections

| Service | How | Setup |
|---|---|---|
| GitHub | Your `gh` CLI login (read-only): PRs waiting for your review, assigned issues, your PRs, notifications | `gh auth login` once |
| Gmail, Google Calendar | claude.ai connectors, used by Claude Code | claude.ai → Settings → Connectors → connect them |
| YouTube | Public channel feeds, no account needed | Say *"follow @fireship on YouTube"* |
| Notion, Linear, Slack, Jira & Confluence | Their hosted MCP servers, read tools only | Settings → Connections → click one, then **Authorize** |
| Anything else | An integration manifest: one JSON file | Settings → Connections → Add server → **Paste JSON** |

### Add any service yourself

Every integration, built-in ones included, is a small JSON **manifest**: where the service's tools
live (an MCP server or a claude.ai connector), which of them only read and are safe to use without
asking, what a sync should look for, and the name, icon and color its tasks get in the hub. Here is
Intercom:

```json
{
  "sidekick": 1,
  "id": "intercom",
  "name": "Intercom",
  "icon": "IC",
  "connect": { "mcp": { "type": "http", "url": "https://mcp.intercom.com/mcp" } },
  "readTools": ["search", "fetch", "search_conversations", "get_conversation"],
  "sync": "Find open conversations assigned to me that are waiting on my reply."
}
```

Paste it in Settings → Connections → Add server → **Paste JSON**, and Intercom gets its own switch,
its own sync step and its own group in the hub. The full format is in
[docs/integrations.md](docs/integrations.md). To ship one with Sidekick, add a file to
`integrations/catalog/` in its own pull request; a test checks every file there.

Sidekick never sends, deletes or changes anything unless you ask in the chat.

## Design

Every window uses one look, "Paper": warm neutrals, ink text, hairline rules and a single blue, so
the mascot is the boldest thing on screen. Colors are defined once in `src/lib/tokens.css`, each
with its light and dark value, and symbols are line icons from `src/lib/icons.tsx`. Apps are marked
with their letters on their color, taken from their integration manifest. `npm run lint` runs
`scripts/check-ui.mjs`, which fails on a color written anywhere else or an emoji in the UI.

## Custom mascot

Put an image named `mascot.png`, `mascot.gif` or `mascot.webp` (about 120×120, transparent background,
up to 5 MB) in the data folder (right-click mascot → Open data folder) and restart. It gets the same
hops, jumps and naps as the built-in one.

## How it works

```
Windows login
 └─ Sidekick.exe  (Rust, Tauri 2)
     ├─ core: chat history, notifications, task board, reminders (checked every 15 s), daily sync
     │    ├─ claude -p  (your Claude Code login, one long-lived session)
     │         ├─ Sidekick.exe --mcp   → reminders, task board, GitHub, YouTube tools
     │         ├─ WebSearch, WebFetch
     │         └─ your claude.ai connectors (Gmail, Calendar, Drive… once authorized on claude.ai)
     │    └─ claude -p --model haiku  (one short run per task summary, apart from the chat)
     └─ windows (React + TypeScript in WebView2): mascot + notifier, chat, task hub, settings; tray icon
```

The windows talk to the Rust core over Tauri's built-in IPC. There is no local web server, so no
port that other programs or web pages could reach.

## Safety defaults

- No network server; the UI can only call Sidekick's own commands (Tauri capabilities), not the
  file system or shell. The content security policy only allows Sidekick's own scripts.
- Claude Code runs in `dontAsk` mode: it uses only Sidekick's tools, web search and page reading, the
  Gmail and Calendar connectors you switch on, and tools you approve in Settings. Anything else is
  refused, never asked. Shell, file access and background agents are denied by name, which also wins
  over any allow rule in your own Claude Code settings.
- Links in chat, tasks and notifications open in your normal browser, never inside Sidekick.

## Config file

Everything in Settings is saved to `%APPDATA%\Sidekick\config.json` and applied right away
(changes to model, effort, style, language, tools or MCP servers restart Claude Code, keeping the chat).
Editing the file by hand also works; Sidekick picks the change up within a couple of seconds.

## Develop

Requirements: Node 22+, Rust 1.100 (via rustup) and the Microsoft C++ Build Tools with the Windows SDK.

```bash
npm install
npm run dev        # run with hot reload (Vite + Tauri)
npm run build      # release build + installer → src-tauri/target/release/bundle/nsis/
npm run check      # everything CI runs: lint, types, unit, integration and end-to-end tests
npm run format     # format the Rust code (rustfmt)
npm run icon       # redraw the app icon and regenerate the Windows icons
npm run screenshots  # retake the task hub screenshots (after npm run e2e:build)
```

### Tests

| Command | What it checks |
|---|---|
| `npm run lint` | UI and scripts with oxlint (type-aware, warnings fail); Rust with rustfmt and clippy |
| `npm run typecheck` | TypeScript |
| `npm run test:ui` | Vitest + Testing Library: the chat panel, mascot and settings windows, markdown safety, the bridge to the Rust core (faked with Tauri's own IPC mocks) |
| `npm run test:rust` | Rust unit tests, plus integration tests that run the real `sidekick --mcp` server and the real Claude Code bridge against a fake Claude Code |
| `npm run e2e:build`, then `npm run e2e` | End to end: a test copy of the app (its own data folder and WebView2 profile, a fake Claude Code) driven through its real windows. It also fails if any console or terminal window appears. Results, screenshots and logs go to `e2e-artifacts/`. It runs next to an installed Sidekick without touching it. Add `-- --real-claude` to use your signed-in Claude Code instead. |

The fake Claude Code (`src-tauri/src/fake_claude.rs`) speaks Claude Code's stream-json protocol and calls Sidekick's real MCP server, so tests cover the whole chat → tool → task board → notification path without a login. It's behind the `test-support` Cargo feature: release builds never include it.

### CI/CD

All on GitHub Actions' free tier. Sidekick is a desktop app, so there's no server or cloud infrastructure to provision (and no Terraform).

- **CI** (`.github/workflows/ci.yml`), on pull requests and pushes to `master`. All jobs start at once and the test suites are sharded, so a run takes about as long as the slowest shard:

  | Job | Runner | What it runs |
  |---|---|---|
  | `lint` | Linux | Type check, oxlint, rustfmt, actionlint, and security audits of the npm packages and Rust crates the app ships |
  | `ui-tests` ×2 | Linux | Vitest, split with `--shard` |
  | `clippy` | Windows | Rust lint |
  | `rust-tests` | Windows | Rust unit and integration tests |
  | `e2e` ×3 | Windows | Builds the app and runs a third of the end-to-end specs (`npm run e2e -- --shard 2/3`); each shard uploads its own `e2e-artifacts` |
  | `required` | Linux | Passes only if `lint`, every `ui-tests` shard, `clippy` and `rust-tests` passed |

  `rust-tests` and `e2e` build with the same features and share one build cache. To change a shard count, edit that job's `shard` list.
- **Required checks:** a ruleset on `master` requires the **Required checks** job to pass before a pull request can merge, and blocks force pushes and deleting `master`. End-to-end tests run on every PR and report their result, but don't block the merge.
- **Release** (`.github/workflows/release.yml`): bump the version in `package.json`, `src-tauri/Cargo.toml` and `src-tauri/tauri.conf.json`, then push a matching tag (`git tag v1.2.3 && git push origin v1.2.3`). It tests, builds the installer and creates a **draft** GitHub release with the installer and its SHA-256. You review and publish it.
- **Dependabot** opens weekly grouped updates for npm, Cargo and the workflow actions. Third-party actions are pinned to exact commits.
- **Cost:** the repository is public, so GitHub Actions minutes are free and unlimited. The Rust toolchain version for CI is set once at the top of each workflow (`RUST_VERSION`).

| Path | Role |
|---|---|
| `src-tauri/src/core.rs` | Chat history, notification feed, sync, scheduler, file watching, settings, info |
| `src-tauri/src/claude.rs` | Runs and talks to the Claude Code CLI (`stream-json` mode), system prompt |
| `src-tauri/src/mcp.rs` | Sidekick's MCP tool server (`Sidekick.exe --mcp`, JSON-RPC over stdio) |
| `src-tauri/src/shell.rs` | Windows, click-through, eye tracking, dragging, tray, menus, shortcut, autostart, theme |
| `src-tauri/src/commands.rs` | Commands the UI calls |
| `src-tauri/src/config.rs` | Settings defaults, choices and validation |
| `src-tauri/src/store.rs` | Tasks and reminders storage |
| `src-tauri/src/registry.rs` | Integration manifests: checks them and turns the switched-on ones into Claude Code's tools, MCP servers, prompt and sync steps |
| `integrations/` | The manifests: `builtin/` (GitHub, Gmail, Calendar, YouTube, web) and `catalog/` (one-click ones) |
| `src-tauri/src/integrations.rs` | GitHub (via `gh`) and YouTube (RSS) readers |
| `src/panel/` | Chat + task board window (React) |
| `src/hub/` | Task hub window: apps sidebar, task list, details and AI summary (React) |
| `src/lib/integrations.ts`, `src/lib/apps.ts` | The same manifests in the UI; each app's name, icon and color (any other app id gets its own) |
| `src/mascot/` | The mascot (SVG + CSS animations, moods) and the notifier (React) |
| `src/settings/` | Settings window (React) |
| `src/lib/` | Typed bridge to the Rust commands, live events, markdown, shared types |
| `src-tauri/src/fake_claude.rs` | Stand-in Claude Code for tests (`test-support` feature only) |
| `src-tauri/tests/` | Integration tests: MCP server, Claude Code bridge |
| `src/**/*.test.ts(x)`, `src/test/` | UI tests and their fake Rust core |
| `scripts/e2e/` | End-to-end runner, DevTools driver, window watcher, specs |
| `.github/` | CI, release and Dependabot configuration |

## Roadmap

- [ ] Smarter heartbeat: nudge during the day only when something urgent arrives
- [ ] Approve or deny a tool the moment Claude asks for it
- [ ] Telegram channel to message it from your phone
- [ ] More mascot moods and outfits
