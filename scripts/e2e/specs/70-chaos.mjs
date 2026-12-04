// Chaos: the things users actually do that a happy-path test never tries.
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { chat } from "../lib/app.mjs";

export default (test) => {
  test(
    "a 20,000-character message is sent and answered",
    async (ctx) => {
      const long = "word ".repeat(4000).trim();
      const msgs = await chat(ctx, long, 60000);
      ctx.assert.equal(msgs.at(-1).kind, "bot md");
      ctx.assert.equal(msgs.at(-1).text, `Echo: ${long}`);
    },
    { fakeOnly: true },
  );

  test(
    "emoji, Vietnamese and right-to-left text come back unchanged",
    async (ctx) => {
      const text = "Nhắc tôi gọi mẹ 📞🎉 — مرحبا بالعالم — 日本語";
      const msgs = await chat(ctx, text);
      ctx.assert.equal(msgs.at(-1).text, `Echo: ${text}`);
    },
    { fakeOnly: true },
  );

  test(
    "Claude Code crashing three times in a row recovers every time",
    async (ctx) => {
      for (let i = 0; i < 3; i++) {
        const crash = await chat(ctx, "crash please");
        ctx.assert.match(crash.at(-1).text, /Claude Code stopped \(exit 3\)/);
      }
      ctx.assert.equal((await chat(ctx, "alive?")).at(-1).text, "Echo: alive?");
    },
    { fakeOnly: true },
  );

  test("30 rapid clicks on the mascot leave the app responsive", async (ctx) => {
    await Promise.all(Array.from({ length: 30 }, () => ctx.invoke("toggle_panel")));
    const hello = await ctx.invoke("hello");
    ctx.assert.ok(hello.config, "the core still answers");
    await ctx.invoke("open_panel");
    const p = await ctx.win("panel");
    await ctx.waitFor(async () => (await p.eval("document.visibilityState")) === "visible", {
      what: "the chat window to be visible after open_panel",
    });
  });

  test("opening settings twice at once makes one window", async (ctx) => {
    await Promise.all([ctx.invoke("open_settings"), ctx.invoke("open_settings")]);
    await ctx.win("settings");
    await ctx.sleep(1000);
    const count = await ctx.countWindows("settings");
    ctx.assert.equal(count, 1, `found ${count} settings windows`);
    await ctx.invoke("close_settings");
    ctx.forget("settings");
  });

  test("editing config.json by hand applies live", async (ctx) => {
    const file = join(ctx.dataDir, "config.json");
    const cfg = { ...ctx.readData("config.json"), theme: "dark" };
    writeFileSync(file, JSON.stringify(cfg, null, 2));
    const m = await ctx.win("mascot");
    await ctx.waitFor(async () => (await m.eval("document.documentElement.dataset.theme")) === "dark", {
      what: "the hand-edited theme to apply",
    });
    writeFileSync(file, JSON.stringify({ ...cfg, theme: "system" }, null, 2));
    await ctx.waitFor(async () => !(await m.eval("document.documentElement.dataset.theme")), { what: "theme back" });
  });

  test("a broken hand edit of config.json keeps the app and your settings", async (ctx) => {
    const file = join(ctx.dataDir, "config.json");
    const good = ctx.readData("config.json");
    writeFileSync(file, '{ "theme": "dark", '); // a save interrupted halfway
    await ctx.sleep(2500); // the file watcher polls every second
    const s = await ctx.invoke("settings_get");
    ctx.assert.equal(s.config.effort, good.effort, "settings survived");
    ctx.assert.ok((await ctx.invoke("hello")).config, "the core still answers");
    writeFileSync(file, JSON.stringify(good, null, 2));
  });

  test(
    "a reminder whose time already passed fires at the next check",
    async (ctx) => {
      const text = `missed while asleep (${ctx.runId})`;
      await chat(ctx, `remind me in -30s: ${text}`);
      await ctx.invoke("close_panel");
      const m = await ctx.win("mascot");
      await ctx.waitFor(async () => (await m.texts("#notifier .n-title")).includes(text), {
        timeout: 40000,
        what: "the overdue reminder to fire",
      });
    },
    { fakeOnly: true },
  );
};
