# Sidekick 2.0: plan and decision trail

Goal: make Sidekick an all-round hub. Any MCP integration can be added freely, tasks are grouped by the
app they came from (Gmail, GitHub, any MCP server), a roomy window shows each task's details and an AI
summary, and it ships as the 2.0 release.

## What 1.1 already has (grounded 2026-12-06)

- Custom MCP servers through a hand-filled form in Settings → Connections (`Settings.tsx:355`), plus
  claude.ai connectors with an Authorize button.
- Tasks carry `source`, a fixed enum of 6 values (`store.rs:10`, `types.ts:3`). Anything else becomes
  `other`, so a task from Notion or Linear loses where it came from.
- The only task UI is the board inside the small chat popup (`Panel.tsx`), a single list with search.
- Sync asks Claude to check GitHub, Gmail and YouTube only (`core.rs:284`). Custom servers are not synced.
- No per-task detail view, no summary field.
- Branch `fix/board-layout` holds 5 commits not yet on `master`.

## Definition of done (falsifiable)

On a test build with the fake Claude Code, all of these hold, and `npm run check` is green:

1. A 1.x `tasks.json` loads unchanged, and every task shows under the right app group. No task lost.
2. Pasting a standard `{"mcpServers": {...}}` snippet in Settings adds the server. It then appears as an
   app in the Hub sidebar and is named in the sync prompt.
3. The fake Claude calls `add_task` with `app: "notion"` and a `summary`. The task lands in the Hub under
   Notion, and its detail pane shows the summary.
4. **Summarize** on a task with no summary fills it in. Running sync twice adds no duplicate.
5. A new e2e spec (`90-hub`) drives the Hub window through 2 to 4 and passes. No console window appears.
6. Version is 2.0.0 in `package.json`, `Cargo.toml` and `tauri.conf.json`. README and screenshots match.

## Rigor: high

The task-file migration touches user data that has no backup, so it is a one-way door. The task data
shape crosses Rust, the MCP schema and the React UI. Gates: failing test first per unit, the migration
test against real 1.x files, the full `npm run check` before each merge, and an arena on the data shape.

## Decisions from the checkpoint (2026-12-06)

- **Hub window**: a new resizable window. The chat popup stays the quick view.
- **AI summary**: per task, on demand. Opening a task's detail pane starts a short summary, like a
  search-engine AI overview. It runs on a cheap model (Haiku, brief style) apart from the chat session,
  and is cached on the task until the task changes. Sync no longer has to write summaries.
- **Presets**: Notion, Linear, Slack, Atlassian (Jira). Each ships in its own PR, in its own file
  (`src/settings/presets/<app>.ts`), found by `import.meta.glob`. Adding a preset touches no shared
  file, so preset PRs never conflict with each other or with other branches.
- **Base**: `release/2.0` stacks on `fix/board-layout`.

Changes to the units below: unit 5 summaries come from the detail pane, not sync. Unit 3 lands the
catalog with no presets. Each preset is its own small PR after it.

## Units, riskiest first

| # | Unit | Check |
|---|---|---|
| 0 | Branch `release/2.0` from `fix/board-layout`. Capture baseline of `npm run check`. | Baseline log saved |
| 1 | **Data shape** (arena). `Task.source` becomes `app`, an open id. Add `summary`, `externalId` (dedup), `meta` (from, repo, labels). An app registry: built-ins plus one app per MCP server, with label, icon, color. Migrate 1.x files on load. | Migration and round-trip tests on real 1.x files |
| 2 | MCP tool server: `add_task` takes any registered app plus `summary` and `externalId`. New `update_task` for summaries. Sync covers every enabled app, custom servers included. | Rust integration test through fake Claude |
| 3 | **Integration catalog** in Settings. Paste any MCP JSON snippet, or pick a preset that pre-fills the form. | UI tests; e2e adds a server |
| 4 | **Hub window** (`hub.html`): app sidebar with counts, task list grouped by app, detail pane. Opens from tray, mascot menu and panel. The chat popup stays the quick view. | UI tests; e2e `90-hub` |
| 5 | **Detail + AI summary**: summaries written at sync time through `add_task`, plus an on-demand Summarize button. | e2e: button fills summary |
| 6 | Notifier and mascot show per-app counts. | UI tests |
| 7 | Release: version bump, README, screenshots, changelog. Tag only on your OK. | `check-tauri-versions`, `npm run check` |

Units 3 and 4 fan out in separate worktrees once unit 2 lands. Everything else runs in order.

## Log

| When | Step | Verdict | Evidence |
|---|---|---|---|
| 2026-12-06 | Grounding and plan | done | this file |
| 2026-12-06 | Baseline | partial | CI green on `fix/board-layout` (run 47403222321). Locally lint, typecheck and 47 UI tests pass. The local Rust baseline ran during my first edit and is not usable, so CI stands in for it. |
| 2026-12-06 | Unit 1 design | arena skipped | Keeping the JSON field name `source` and only opening its values makes 1.x and 2.0 read each other's files. No migration, so no one-way door, so no arena (laziness protocol). `externalId` and `meta` dropped: dedup by link already works, and notes covers context. |
| 2026-12-06 | Units 1+2 | VERIFIED | `e6979cf`. Failing tests first (`app_ids_are_normalized_slugs`, `summaries_are_kept_until_the_task_changes`), then green. MCP test: `claude.ai Notion` lands as `notion`. Sync prompt names custom servers (prompt test). |
| 2026-12-06 | Unit 3 | delegated | Paste-JSON catalog and one-file preset plumbing on branch `feat/2.0-mcp-catalog`, Settings files only. |
| 2026-12-06 | Units 4+5 | see below | Hub window (`hub.html`, `src/hub/`), tray and mascot menu entry, chat popup button. Summary: a separate `claude -p --model haiku --output-format text --max-turns 4` run with the chat's tool permissions, cached on the task. Fake Claude answers it; a bridge test checks it leaves the chat idle. 8 Hub UI tests; breaking the summary trigger fails 2 of them, so they bite. UI 47 → 55, Rust bridge 6 → 7. |
| 2026-12-06 | Units 4+5 e2e | VERIFIED | First run: 6 restart-time failures, caused by my own `cargo test` relinking the test binary without `custom-protocol` mid-run (restarted app loaded `localhost:1420`). Clean rebuild and rerun: 39 passed, 0 failed, including the 4 `90-hub` specs (Notion task grouped, summary `In short: …` shown and saved, MCP server listed as an app, Esc closes). Lesson: never build with cargo while e2e runs. |
| 2026-12-06 | Unit 6 | VERIFIED | `de513ba`. The notifier's task chip opens the hub and its tooltip counts open tasks per app ("2 GitHub, 1 Notion"). UI test added. |
| 2026-12-06 | Unit 3 review | VERIFIED | Subagent branch `feat/2.0-mcp-catalog` (3 commits, `src/settings/` only, diff read) merged as `6ee383f`. UI 56 → 74. Its missing e2e is now covered: `90-hub` pastes a `streamable-http` snippet in Settings, checks it is saved as `type: "http"`, and sees it in the hub. Full e2e 39/39. |
| 2026-12-06 | Presets | ready | Notion, Linear, Slack, Atlassian checked against vendor docs (URLs in each file). Each passes the catalog checks; each goes on its own branch and PR. |
| 2026-12-06 | Version + PRs | done | `21774dc` 2.0.0 in `package.json`, `Cargo.toml`, `Cargo.lock`, `tauri.conf.json` (`package-lock.json` was already stale at 1.0.1 and is left as it was). Final lint, typecheck, 74 UI and all Rust tests green. PRs: #13 (2.0, stacked on #12), presets #14 Notion, #15 Linear, #16 Slack, #17 Jira & Confluence (each on #13). |
| 2026-12-06 | Live summary | VERIFIED | Claude Code 2.1.325, signed in. `90-hub --real-claude`: 6/6. The app's exact summary command on "Review PR #13" read the PR page and returned an accurate 3-sentence summary in 14 s, but ended with a "Sources:" list. Fix: `clean_summary` drops it (test uses that real output). Rerun: fake e2e 39/39, live hub 6/6. |
| 2026-12-06 | Lesson encoded | done | A plain cargo build twice broke e2e runs (windows load `localhost:1420`). `cdp.mjs` now fails at once with "run npm run e2e:build again"; checked on a deliberately mis-built app. |
| 2026-12-06 | Gmail live | VERIFIED after fix | Gmail tools were missing in every run (5 of 5). Ruled out, one at a time: inherited desktop-session env vars, tool search, the connector itself (`claude mcp list`: connected). Cause: `--tools` hides claude.ai connectors (it did not hide `--mcp-config` servers), so 1.x's Gmail and Calendar never worked under Claude Code 2.1.325 either. Dropping `--tools` alone would let the user's own allow rules through, so the flags are now `--permission-mode dontAsk` plus a named deny list (shell, file, background-agent tools), checked live: outside read and a file write refused, Gmail present. Real Gmail task found and summarized in 10 s (4 turns, at the cap, so the cap is now 6). Fake e2e 39/39; live chat 4/4; live hub 4/4 in 3 runs. |
| 2026-12-06 | Stray window | INCONCLUSIVE | 1 of 3 live hub runs logged an untitled `Chrome_WidgetWin_1` from `msedgewebview2.exe` (a WebView2 popup, not a console). Its log was overwritten; 2 reruns clean, never seen in fake runs. |
| 2026-12-06 | Hub screenshots | done | `npm run screenshots` (new `scripts/screenshots.mjs`) seeds made-up tasks in a test copy of the app, opens the hub, selects a PR with a saved summary and saves light and dark shots (1040×680). Refuses to save if an email address is visible. Both images checked by eye; in the README's Task hub section. |
| 2026-12-06 | Release | done | Presets #14–#17 merged into release/2.0; #12 then #13 merged into master after Required checks passed (e2e shards non-blocking; full e2e 39/39 run locally on the same commit). master's tree matched the tested tree (`2f7088a`). Tagged v2.0.0, built by the Release workflow, checksum matches GitHub's digest, published as Latest with release notes. 1.x was never released: tagged v1.1.0 at `c8b9153` (owner's choice over 1.0.0, which had the terminal-popup bug), built and published, not Latest. All release pages and downloads return 200 signed out. |
| 2026-12-06 | Integration manifests | VERIFIED | Owner asked for a unified way to add future services (e.g. Intercom). Integration knowledge sat in ~10 places (a bool per service in `config.rs`, per-service `if`s in the prompt, tool flags, MCP config, sync prompt, Settings, `apps.ts`, TS presets). Now one JSON manifest per integration (`docs/integrations.md`); `registry::plan` derives tools, servers, prompt and sync. 1.x/2.0 `integrations` objects load unchanged (test). Failing test first caught a prefixed `readTools` name being accepted. Rust 49+20, UI 71, lint, e2e 40/40 incl. a pasted manifest reaching the hub and `mcp.json`. Live: on the real Linear connector a listed read tool ran and an unlisted one was refused in `dontAsk`. Catalog presets now carry `readTools`, so they sync without hand-approving tools (in 2.0 they needed Auto-approve). |
| open | Not verified | — | OAuth sign-in to each preset; installing the published installers on a clean PC. |
