#!/usr/bin/env node
// Screenshots of the hub, task board and settings for the README, from the real app with sample data.
//
//   npm run e2e:build      # the test build (frontend embedded, fake Claude Code)
//   npm run screenshots    # writes the hub, task board and Connections shots, light and dark
//
// Runs a test copy of the app with its own temporary data folder and WebView2 profile, so
// an installed Sidekick and your real data are left alone. The tasks are made up; the
// script refuses to save a picture that shows an email address.
import { spawn, execFileSync } from "node:child_process";
import { existsSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { tmpdir } from "node:os";
import { dirname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { connect, sleep, waitFor } from "./e2e/lib/cdp.mjs";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const app = join(root, "src-tauri/target/debug/sidekick.exe");
const out = join(root, "docs/screenshots");
if (!existsSync(app)) {
  console.error(`No app at ${app}\nBuild it first: npm run e2e:build`);
  process.exit(1);
}

const hoursAgo = (h) => new Date(Date.now() - h * 3_600_000).toISOString();
const inHours = (h) => new Date(Date.now() + h * 3_600_000).toISOString();
const task = (id, source, title, extra = {}) => ({
  id, title, notes: "", source, link: "", due: null, done: false, createdAt: hoursAgo(5), doneAt: null, ...extra,
});
const SELECTED = "Review PR #12: dark mode toggle";
const tasks = [
  task("g1", "github", SELECTED, {
    link: "https://github.com/example/portfolio/pull/12",
    notes: "Review requested · portfolio-website",
    summary:
      "A pull request that adds a dark mode toggle to the site header and saves the choice between visits. Two files changed and the checks pass. It is waiting on your review before it can merge, so read the CSS changes and approve or leave comments.",
  }),
  task("g2", "github", "Fix flaky login test (#41)", { link: "https://github.com/example/portfolio/issues/41" }),
  task("m1", "gmail", "Reply to Prof. Tran about the capstone schedule", { due: inHours(26), link: "https://mail.google.com/" }),
  task("m2", "gmail", "Send the signed internship form", { due: inHours(50) }),
  task("n1", "notion", "Fill in the sprint retro doc", { link: "https://www.notion.so/" }),
  task("l1", "linear", "ENG-88: paginate the search API", { link: "https://linear.app/" }),
  task("y1", "youtube", "Watch: Rust in 100 seconds", { link: "https://www.youtube.com/" }),
  task("c1", "calendar", "Prepare slides for Thursday's demo", { due: inHours(70) }),
  task("me1", "me", "Renew student ID card"),
];

const dataDir = mkdtempSync(join(tmpdir(), "sidekick-shots-"));
writeFileSync(join(dataDir, "tasks.json"), JSON.stringify(tasks, null, 2));
writeFileSync(join(dataDir, "config.json"), JSON.stringify({ theme: "light", mascotVisible: false, notifier: { autoShow: false, hideAfterSeconds: 12 } }));

const port = await new Promise((ok) => {
  const s = createServer();
  s.listen(0, "127.0.0.1", () => {
    const free = s.address().port;
    s.close(() => ok(free));
  });
});
const proc = spawn(app, [], {
  env: {
    ...process.env,
    SIDEKICK_TEST: "1",
    SIDEKICK_DATA: dataDir,
    SIDEKICK_DEVTOOLS_PORT: String(port),
    SIDEKICK_FAKE_CLAUDE: "1",
    SIDEKICK_CLAUDE_PATH: app,
    SIDEKICK_OPEN: "hub,panel,settings",
  },
  stdio: "ignore",
  windowsHide: true,
});

const EMAIL = /[\w.+-]+@[\w-]+\.[\w.]+/;
try {
  const hub = await connect(port, "hub.html", 60000);
  const row = `[...document.querySelectorAll(".hub-row")].find((r) => r.querySelector(".hub-title").textContent === ${JSON.stringify(SELECTED)})`;
  await waitFor(() => hub.eval(`!!${row}`), { what: "the sample tasks in the hub" });
  await hub.eval(`${row}.click(), true`);
  await waitFor(() => hub.eval(`!!document.querySelector(".hub-summary p")?.textContent`), { what: "the summary" });
  for (const theme of ["light", "dark"]) {
    await hub.invoke("settings_patch", { patch: { theme } });
    await waitFor(async () => (await hub.eval(`document.documentElement.dataset.theme || ""`)) === theme, { what: `the ${theme} theme` });
    await sleep(400); // let the theme transition settle
    const text = await hub.eval("document.body.innerText");
    if (EMAIL.test(text)) throw new Error(`an email address is visible in the ${theme} shot; not saving it`);
    console.log(await hub.screenshot(join(out, `hub-${theme}.png`)));
  }
  hub.close();

  // The chat window's task board and the settings' Connections tab, in both themes.
  const panel = await connect(port, /\/\/tauri\.localhost\/(index\.html)?([?#].*)?$/, 60000);
  await waitFor(() => panel.eval(`document.querySelectorAll(".notes .note").length > 3`), { what: "the task board" });
  const settings = await connect(port, "settings.html", 60000);
  await waitFor(() => settings.exists("#tab-connections"), { what: "the settings window" });
  await settings.click("#tab-connections");
  for (const theme of ["light", "dark"]) {
    await settings.invoke("settings_patch", { patch: { theme } });
    await waitFor(async () => (await panel.eval(`document.documentElement.dataset.theme || ""`)) === theme, { what: `the ${theme} theme` });
    await sleep(400);
    for (const { win, name } of [{ win: panel, name: "tasks" }, { win: settings, name: "settings-connections" }]) {
      if (EMAIL.test(await win.eval("document.body.innerText"))) throw new Error(`an email address is visible in ${name}; not saving it`);
      console.log(await win.screenshot(join(out, `${name}-${theme}.png`)));
    }
  }
  panel.close();
  settings.close();
} finally {
  try {
    execFileSync(join(process.env.SystemRoot || "C:\\Windows", "System32", "taskkill.exe"), ["/T", "/F", "/PID", String(proc.pid)], { stdio: "ignore" });
  } catch {
    // already gone
  }
  await sleep(500);
  rmSync(dataDir, { recursive: true, force: true });
}
