// The task hub: tasks grouped by the app they came from, MCP servers as apps, and a task's
// details with its AI summary. Works whatever other specs ran before it in the same shard.
import { chat, openPanel } from "../lib/app.mjs";

const appButton = (label) =>
  `[...document.querySelectorAll(".hub-apps .hub-app")].find((b) => b.querySelector(".hub-app-name").textContent === ${JSON.stringify(label)})`;
const row = (title) =>
  `[...document.querySelectorAll(".hub-row")].find((r) => r.querySelector(".hub-title").textContent === ${JSON.stringify(title)})`;

export default (test) => {
  test("opens from the chat window and groups a task under the app it came from", async (ctx) => {
    const { assert, waitFor } = ctx;
    const title = `Fill in the sprint doc (${ctx.runId})`;
    if (ctx.fake) await chat(ctx, `add notion task: ${title}`);
    else await ctx.invoke("task_add", { title }); // a real Claude decides the app itself
    const p = await openPanel(ctx);
    await p.click('.actions button[title="Open the task hub"]');
    const h = await ctx.win("hub");
    await waitFor(() => h.exists(".hub-apps"), { what: "the task hub" });
    if (ctx.fake) {
      await waitFor(() => h.eval(`!!${appButton("Notion")}`), { what: "Notion in the app list" });
      await h.eval(`${appButton("Notion")}.click(), true`);
    }
    await waitFor(() => h.eval(`!!${row(title)}`), { what: "the task in the list" });
    assert.equal(await h.eval(`${row(title)}.querySelector(".hub-sub").textContent.split(" · ")[0]`), ctx.fake ? "Notion" : "My tasks");
  });

  test("opening a task's details writes its AI summary, and it is kept", async (ctx) => {
    const { assert, waitFor } = ctx;
    const h = await ctx.win("hub");
    const title = `Fill in the sprint doc (${ctx.runId})`;
    await h.eval(`${appButton("All tasks")}.click(), true`);
    await waitFor(() => h.eval(`!!${row(title)}`), { what: "the task in All tasks" });
    await h.eval(`${row(title)}.click(), true`);
    await waitFor(() => h.eval(`document.querySelector(".hub-detail h1")?.textContent === ${JSON.stringify(title)}`), { what: "the task's details" });
    const summary = await waitFor(
      () => h.eval(`(() => { const p = document.querySelector(".hub-summary p:not(.hub-error)"); return p && p.textContent; })()`),
      { timeout: 90000, what: "the AI summary" },
    );
    if (ctx.fake) assert.equal(summary, `In short: ${title}.`);
    assert.equal(ctx.readData("tasks.json").find((t) => t.title === title).summary, summary, "saved on the task");
    assert.ok(!(await h.exists(".hub-error")), "no summary error");
  });

  test("a server pasted as JSON in Settings shows in the hub as an app, before it has tasks", async (ctx) => {
    const { assert, waitFor } = ctx;
    const servers = ctx.readData("config.json")?.mcpServers || {};
    await ctx.invoke("open_settings");
    const s = await ctx.win("settings");
    await waitFor(() => s.exists("#tab-connections"), { what: "the settings window" });
    await s.click("#tab-connections");
    await s.eval(`(() => { const d = document.querySelector("details.card.add"); d.open = true; d.dispatchEvent(new Event("toggle")); return true; })()`);
    await s.clickText(".add-mode label", "Paste JSON");
    const paste = "details.card.add form.form:last-of-type";
    await s.type(`${paste} textarea`, JSON.stringify({ mcpServers: { "acme-tracker": { type: "streamable-http", url: "https://acme.test/mcp" } } }));
    await waitFor(() => s.eval(`!document.querySelector(${JSON.stringify(paste)} + " button[type=submit]").disabled`), { what: "the snippet to be accepted" });
    await s.eval(`document.querySelector(${JSON.stringify(paste)}).requestSubmit(), true`);
    try {
      await waitFor(() => ctx.readData("config.json")?.mcpServers?.["acme-tracker"], { what: "the server saved" });
      assert.deepEqual(ctx.readData("config.json").mcpServers["acme-tracker"], { type: "http", url: "https://acme.test/mcp", headers: {} });
      const h = await ctx.win("hub");
      await waitFor(() => h.eval(`!!${appButton("Acme Tracker")}`), { what: "Acme Tracker in the app list" });
    } finally {
      await ctx.invoke("settings_patch", { patch: { mcpServers: servers } });
      await ctx.invoke("close_settings");
      ctx.forget("settings");
    }
  });

  test("a pasted integration manifest shows in the hub with its own name and icon, and Claude Code gets its server", async (ctx) => {
    const { assert, waitFor } = ctx;
    const before = ctx.readData("config.json")?.addedIntegrations || {};
    const manifest = {
      sidekick: 1, id: "intercom", name: "Intercom", icon: "💬", color: "#1f8ded",
      connect: { mcp: { type: "http", url: "https://mcp.intercom.test/mcp" } },
      readTools: ["search", "fetch"], sync: "Find open conversations assigned to me.",
    };
    await ctx.invoke("open_settings");
    const s = await ctx.win("settings");
    await waitFor(() => s.exists("#tab-connections"), { what: "the settings window" });
    await s.click("#tab-connections");
    await s.eval(`(() => { const d = document.querySelector("details.card.add"); d.open = true; d.dispatchEvent(new Event("toggle")); return true; })()`);
    await s.clickText(".add-mode label", "Paste JSON");
    const paste = "details.card.add form.form:last-of-type";
    await s.type(`${paste} textarea`, JSON.stringify(manifest));
    await waitFor(() => s.eval(`document.querySelector(${JSON.stringify(paste)} + " button[type=submit]").textContent === "Add integration"`), { what: "the manifest to be recognized" });
    await s.eval(`document.querySelector(${JSON.stringify(paste)}).requestSubmit(), true`);
    try {
      await waitFor(() => ctx.readData("config.json")?.addedIntegrations?.intercom, { what: "the integration saved" });
      assert.equal(ctx.readData("config.json").addedIntegrations.intercom.name, "Intercom");
      const h = await ctx.win("hub");
      await waitFor(() => h.eval(`!!${appButton("Intercom")}`), { what: "Intercom in the app list" });
      assert.equal(await h.eval(`${appButton("Intercom")}.querySelector(".hub-badge").textContent`), "💬");
      await waitFor(() => ctx.readData("mcp.json")?.mcpServers?.intercom, { what: "Intercom's server in Claude Code's MCP config" });
      assert.equal(ctx.readData("mcp.json").mcpServers.intercom.url, "https://mcp.intercom.test/mcp");
    } finally {
      await ctx.invoke("settings_patch", { patch: { addedIntegrations: before } });
      await ctx.invoke("close_settings");
      ctx.forget("settings");
    }
  });

  test("Esc closes the hub, and done tasks leave it", async (ctx) => {
    const { waitFor } = ctx;
    const title = `Fill in the sprint doc (${ctx.runId})`;
    const id = ctx.readData("tasks.json").find((t) => t.title === title).id;
    await ctx.invoke("task_delete", { id });
    const h = await ctx.win("hub");
    await waitFor(() => h.eval(`!${row(title)}`), { what: "the removed task to leave the list" });
    await h.eval(`window.dispatchEvent(new KeyboardEvent("keydown", { key: "Escape" })), true`);
    ctx.forget("hub");
    await waitFor(async () => !(await ctx.hasWindow("hub")), { what: "the hub to close" });
  });
};
