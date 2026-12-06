// The quick-win features on the real app: due dates, search, snooze, chat history across a
// restart, and the mascot's spot remembered per monitor.
import { boardTitles, chat, CHAT_TAB, openPanel, TASKS_TAB } from "../lib/app.mjs";

export default (test) => {
  test("a task gets a due date from the board", async (ctx) => {
    const p = await openPanel(ctx);
    await p.click(TASKS_TAB);
    const title = `Hand in essay (${ctx.runId})`;
    await p.type(".task-add input:first-child", title);
    await p.type(".due-input", "2030-01-15T09:30");
    await p.click(".add-btn");
    await ctx.waitFor(async () => (await boardTitles(p)).includes(title), { what: "the task on the board" });
    const saved = ctx.readData("tasks.json").find((t) => t.title === title);
    ctx.assert.equal(saved.due, new Date(2030, 0, 15, 9, 30).toISOString(), "saved as that local time");
    const meta = await p.eval(`[...document.querySelectorAll(".note")].find((n) => n.textContent.includes(${JSON.stringify(title)})).querySelector(".meta").textContent`);
    ctx.assert.match(meta, /due /);
  });

  test("the board's add box and search box keep a usable size", async (ctx) => {
    const p = await openPanel(ctx);
    await p.click(TASKS_TAB);
    await ctx.waitFor(() => p.visible(".task-search"), { what: "the search box (shown once there are tasks)" });
    const box = (sel) => p.eval(`(() => { const r = document.querySelector(${JSON.stringify(sel)}).getBoundingClientRect(); return { w: Math.round(r.width), h: Math.round(r.height) }; })()`);
    const title = await box(".task-add input:first-child");
    ctx.assert.ok(title.w >= 180, `the title box is wide enough to read what you type, got ${title.w}px`);
    const search = await box(".task-search");
    ctx.assert.ok(search.h <= title.h + 2, `the search box is one line tall like the title box (${title.h}px), got ${search.h}px`);
    ctx.assert.ok(!(await p.visible(".due-input")), "the due date waits until you start a task");
    await p.type(".task-add input:first-child", "Pay rent");
    await ctx.waitFor(() => p.visible(".due-input"), { what: "the due date field" });
    const due = await box(".due-input");
    ctx.assert.ok(due.w >= 170, `the due date field fits a full date and time, got ${due.w}px`);
    await p.type(".task-add input:first-child", "");
  });

  test("search narrows the board", async (ctx) => {
    const p = await openPanel(ctx);
    await p.click(TASKS_TAB);
    await p.type(".task-add input:first-child", `Buy oat milk (${ctx.runId})`);
    await p.click(".add-btn");
    await ctx.waitFor(async () => (await boardTitles(p)).some((t) => t.startsWith("Buy oat milk")), { what: "second task" });
    await p.type(".task-search", "oat milk");
    await ctx.waitFor(async () => {
      const shown = await boardTitles(p);
      return shown.length === 1 && shown[0].startsWith("Buy oat milk");
    }, { what: "only the matching task" });
    await p.type(".task-search", "zebra");
    await ctx.waitFor(() => p.visible(".no-match"), { what: "the no-match message" });
    await p.type(".task-search", "");
  });

  test(
    "a reminder that fired can be snoozed from the bubble",
    async (ctx) => {
      const text = `stand up (${ctx.runId})`;
      await chat(ctx, `remind me in 10s: ${text}`);
      await ctx.invoke("close_panel");
      const m = await ctx.win("mascot");
      await ctx.waitFor(async () => (await m.texts("#notifier .n-title")).includes(text), {
        timeout: 40000,
        what: "the reminder to fire",
      });
      await m.eval(`[...document.querySelectorAll("#notifier .n-item")].find((i) => i.textContent.includes(${JSON.stringify(text)})).querySelector(".n-snooze button").click(), true`);
      const snoozed = await ctx.waitFor(() => (ctx.readData("reminders.json") || []).find((r) => r.text === text), {
        what: "a new reminder for later",
      });
      const inMinutes = (Date.parse(snoozed.dueAt) - Date.now()) / 60000;
      ctx.assert.ok(inMinutes > 9 && inMinutes <= 10, `due in about 10 minutes, got ${inMinutes.toFixed(1)}`);
      ctx.assert.ok(!(await m.texts("#notifier .n-title")).includes(text), "the notification went away");
    },
    { fakeOnly: true },
  );

  test(
    "the chat and Claude's session survive a restart",
    async (ctx) => {
      const first = await chat(ctx, "session?");
      const before = first.at(-1).text; // "Session <id>, resumed: false"
      const id = before.replace(/^Session /, "").split(",")[0];
      await ctx.restart();
      const p = await openPanel(ctx);
      await p.click(CHAT_TAB);
      const log = await p.texts(".log .msg");
      ctx.assert.ok(log.includes(before), "the earlier answer is still in the chat after the restart");
      const after = await chat(ctx, "session?");
      ctx.assert.equal(after.at(-1).text, `Session ${id}, resumed: true`, "Claude continues the same conversation");
    },
    { fakeOnly: true },
  );

  test("the mascot comes back where you left it", async (ctx) => {
    await ctx.invoke("pet_drag_start");
    await ctx.invoke("pet_drag_move", { dx: -300, dy: -150 });
    await ctx.invoke("pet_drag_end");
    const shell = ctx.readData("shell.json");
    ctx.assert.ok(shell.lastMonitor, "remembers which monitor");
    ctx.assert.ok(shell.petAnchors?.[shell.lastMonitor], "and the spot on that monitor");
    const spot = await (await ctx.win("mascot")).eval("[window.screenX, window.screenY]");
    await ctx.restart();
    const back = await (await ctx.win("mascot")).eval("[window.screenX, window.screenY]");
    ctx.assert.ok(Math.abs(back[0] - spot[0]) <= 2 && Math.abs(back[1] - spot[1]) <= 2, `was ${spot}, now ${back}`);
  });
};
