import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { config, hello, notification, reminder, task } from "../test/fixtures";
import { fakeCore } from "../test/tauri";
import type { Hello } from "../lib/types";
import { Mascot } from "./Mascot";

async function open(h: Partial<Hello> = {}, handlers: Parameters<typeof fakeCore>[0] = {}) {
  const core = fakeCore({ hello: () => hello(h), ...handlers });
  render(<Mascot />);
  await waitFor(() => expect(core.called("hello")).toHaveLength(1));
  return { core, user: userEvent.setup() };
}
const pet = () => document.getElementById("pet")!;
const card = () => document.getElementById("notifier")!;

describe("Mascot", () => {
  it("wears a sticky note with the open-task count", async () => {
    await open({ tasks: [task({ id: "a" }), task({ id: "b" }), task({ id: "c", done: true })] });
    const badge = await screen.findByTitle("Show notifications");
    await waitFor(() => expect(badge.textContent).toBe("2"));
    expect(badge.hidden).toBe(false);
  });

  it("counts open tasks per app, and its task chip opens the task hub", async () => {
    const { core, user } = await open({
      tasks: [task({ id: "a", source: "github" }), task({ id: "b", source: "notion" }), task({ id: "c", source: "github" }), task({ id: "d", source: "gmail", done: true })],
    });
    const chip = await within(card()).findByTitle("Open the task hub: 2 GitHub, 1 Notion");
    await user.click(chip);
    expect(core.called("open_hub")).toHaveLength(1);
  });

  it("opens the chat on click, and the menu on right-click", async () => {
    const { core } = await open();
    fireEvent.pointerDown(pet(), { button: 0, screenX: 100, screenY: 100, pointerId: 1 });
    fireEvent.pointerUp(pet(), { button: 0, screenX: 101, screenY: 100, pointerId: 1 });
    fireEvent.contextMenu(pet());
    const cmds = core.calls.map((c) => c.cmd);
    expect(cmds).toEqual(expect.arrayContaining(["pet_drag_start", "pet_drag_end", "toggle_panel", "pet_menu"]));
    expect(cmds).not.toContain("pet_drag_move");
  });

  it("drags instead of opening the chat when the pointer moves", async () => {
    const { core } = await open();
    fireEvent.pointerDown(pet(), { button: 0, screenX: 100, screenY: 100, pointerId: 1 });
    fireEvent.pointerMove(pet(), { screenX: 140, screenY: 90, pointerId: 1 });
    fireEvent.pointerUp(pet(), { button: 0, screenX: 140, screenY: 90, pointerId: 1 });
    expect(core.called("pet_drag_move")[0].args).toEqual({ dx: 40, dy: -10 });
    expect(core.called("toggle_panel")).toHaveLength(0);
  });

  it("changes mood with what Claude is doing", async () => {
    const { core } = await open();
    await core.send("user", "check my github");
    expect(pet().className).toContain("thinking");
    await core.send("tool", "mcp__sidekick__github_inbox");
    expect(pet().className).toContain("fetching");
    await core.send("delta", "You have 2 PRs");
    expect(pet().className).toContain("talking");
    await core.send("done", null);
    expect(pet().className).toContain("happy");
    await core.send("failure", "Claude Code stopped");
    expect(pet().className).toContain("sad");
  });

  it("rings the bell for a due reminder and shows it in the bubble", async () => {
    const { core } = await open();
    await core.send("reminder", reminder({ text: "Drink water" }));
    expect(pet().className).toContain("alert");
    expect(card().hidden).toBe(false);
    expect(within(card()).getByText("Reminder: Drink water")).toBeTruthy();
  });

  it("lists notifications, opens web links, and clears or dismisses them", async () => {
    const { core, user } = await open({
      notifications: [
        notification({ id: "n1", kind: "task", title: "Review PR #12", link: "https://github.com/me/app/pull/12" }),
        notification({ id: "n2", kind: "sync", title: "Sync done: 3 new tasks", link: "javascript:alert(1)" }),
      ],
    });
    const items = () => Array.from(card().querySelectorAll(".n-item .n-title"), (t) => t.textContent);
    await waitFor(() => expect(items()).toEqual(["Review PR #12", "Sync done: 3 new tasks"]));
    const links = card().querySelectorAll(".n-list a");
    expect(links).toHaveLength(1);
    expect(links[0].getAttribute("href")).toBe("https://github.com/me/app/pull/12");

    await user.click(within(card()).getAllByTitle("Dismiss")[1]);
    expect(core.called("notification_delete")[0].args).toEqual({ id: "n2" });
    expect(items()).toEqual(["Review PR #12"]);
    await user.click(within(card()).getByText("Clear"));
    expect(core.called("notifications_clear")).toHaveLength(1);
    expect(items()).toEqual([]);
  });

  it("pops the bubble up for new notifications only when that's switched on", async () => {
    const { core } = await open({ config: config({ notifier: { autoShow: false, hideAfterSeconds: 12 } }) });
    await core.send("notify", notification({ id: "x", title: "Quiet" }));
    expect(card().hidden).toBe(true);
    await core.send("config", config());
    await core.send("notify", notification({ id: "y", title: "Loud" }));
    expect(card().hidden).toBe(false);
  });

  it("only nudges for quiet levels, and marks the badge until the card opens", async () => {
    const { core, user } = await open();
    expect(document.querySelector<HTMLButtonElement>(".tasks-badge")?.hidden).toBe(true); // no tasks, nothing new
    await core.send("notify", notification({ id: "g", kind: "info", title: "FYI", level: "glance" }));
    expect(card().hidden).toBe(true);
    await waitFor(() => expect(pet().className).toContain("glance"));
    await core.send("notify", notification({ id: "p", kind: "task", title: "Held", level: "posture", held: true }));
    expect(card().hidden).toBe(true);
    await waitFor(() => expect(pet().className).toContain("perk"));
    const fresh = screen.getByTitle("Show notifications (2 new)");
    expect(fresh.className).toContain("fresh");
    await user.click(fresh);
    expect(card().hidden).toBe(false);
    expect(screen.queryByTitle(/new\)/)).toBeNull();
  });

  it("pops the card up for card-level news, even with auto-show off (the core already decided)", async () => {
    const { core } = await open({ config: config({ notifier: { autoShow: false, hideAfterSeconds: 12 } }) });
    await core.send("notify", notification({ id: "c", kind: "task", title: "New task", level: "card" }));
    expect(card().hidden).toBe(false);
  });

  it("says what waited once the user is free again", async () => {
    const { core } = await open();
    await core.send("released", 3);
    expect(card().hidden).toBe(true);
    expect(within(card()).getByText("While you were busy, 3 updates waited. Hover to see.")).toBeTruthy();
    await waitFor(() => expect(pet().className).toContain("glance"));
  });

  it("tells the shell which parts catch the mouse (the rest clicks through)", async () => {
    const { core } = await open();
    await waitFor(() => expect(core.called("pet_hit_rects").length).toBeGreaterThan(0));
    expect(Array.isArray(core.called("pet_hit_rects")[0].args.rects)).toBe(true);
  });

  it("looks sad and says so when Claude Code is missing", async () => {
    await open({ status: { state: "missing", model: null, connectors: [] } });
    await waitFor(() => expect(pet().className).toContain("sad"));
    expect(within(card()).getByText(/can't find Claude Code/)).toBeTruthy();
  });
});

describe("Mascot: snooze", () => {
  it("snoozes a reminder from the bubble", async () => {
    const { core, user } = await open({
      notifications: [
        notification({ id: "r1", kind: "reminder", title: "Drink water" }),
        notification({ id: "s1", kind: "sync", title: "Sync done" }),
      ],
    });
    const items = () => Array.from(card().querySelectorAll(".n-item .n-title"), (t) => t.textContent);
    await waitFor(() => expect(items()).toEqual(["Drink water", "Sync done"]));
    expect(card().querySelectorAll(".n-snooze")).toHaveLength(1); // only reminders can be snoozed
    await user.click(within(card()).getByRole("button", { name: "10 min", hidden: true }));
    expect(core.called("reminder_snooze")[0].args).toEqual({ id: "r1", minutes: 10 });
    expect(items()).toEqual(["Sync done"]);
  });
});

describe("Mascot: What now?", () => {
  const pr = task({ id: "pr", title: "Review PR #12", source: "github", link: "https://github.com/me/app/pull/12" });
  const mail = task({ id: "mail", title: "Reply to Dana", source: "gmail" });

  it("shows one task and why, and passes it over for something else", async () => {
    const picks = [
      { task: pr, reason: "Due today at 5:00 pm. About 30 min.", minutes: 30 },
      { task: mail, reason: "Waiting 3 days. About 10 min.", minutes: 10 },
      null,
    ];
    const { core, user } = await open({}, { what_now: () => picks.shift() ?? null });
    await core.shell("what-now", null);
    await waitFor(() => expect(within(card()).getByText("Review PR #12")).toBeTruthy());
    expect(card().hidden).toBe(false);
    expect(within(card()).getByText("Due today at 5:00 pm. About 30 min.")).toBeTruthy();

    await user.click(within(card()).getByText("Something else"));
    await waitFor(() => expect(within(card()).getByText("Reply to Dana")).toBeTruthy());
    expect(core.called("what_now")[1].args).toEqual({ skip: ["pr"] });

    await user.click(within(card()).getByText("Something else"));
    await waitFor(() => expect(within(card()).getByText(/Nothing open on your board/)).toBeTruthy());
    expect(core.called("what_now")[2].args).toEqual({ skip: ["pr", "mail"] });
  });

  it("starts the task by opening its link, or marks it done", async () => {
    const { core, user } = await open({}, { what_now: () => ({ task: pr, reason: "Why", minutes: 30 }) });
    await user.click(within(card()).getByText("What now?"));
    await user.click(await within(card()).findByText("Start"));
    expect(core.called("open_url")[0].args).toEqual({ url: "https://github.com/me/app/pull/12" });
    expect(card().hidden).toBe(true);

    await user.click(within(card()).getByText("What now?"));
    await user.click(await within(card()).findByText("Done"));
    expect(core.called("task_update")[0].args).toEqual({ id: "pr", done: true });
    expect(within(card()).getByText("Nice, one down.")).toBeTruthy();
  });
});

describe("Mascot: Sit With Me", () => {
  const mail = task({ id: "mail", title: "Reply to Dana", source: "gmail", link: "https://mail.google.com/x" });
  const running = { taskId: "mail", title: "Reply to Dana", link: "", startedAt: Date.now(), endsAt: Date.now() + 10 * 60_000, due: false };

  it("starts a session from the pick, sits, and ends it as done", async () => {
    const { core, user } = await open({}, {
      what_now: () => ({ task: mail, reason: "Why", minutes: 10 }),
      session_start: () => running,
    });
    await user.click(within(card()).getByText("What now?"));
    await user.click(await within(card()).findByText("Sit with me"));
    expect(core.called("session_start")[0].args).toEqual({ taskId: "mail", minutes: 10 });
    expect(core.called("open_url")[0].args).toEqual({ url: "https://mail.google.com/x" });
    await waitFor(() => expect(pet().className).toContain("sitting"));
    expect(within(card()).getByText("Sitting with you")).toBeTruthy();
    expect(within(card()).getByText(/10 min left/)).toBeTruthy();

    await user.click(within(card()).getByText("Done"));
    expect(core.called("session_end")[0].args).toEqual({ done: true });
    expect(pet().className).not.toContain("sitting");
    expect(within(card()).getByText("Nice work, that's one down.")).toBeTruthy();
  });

  it("asks how it went when the time is up, and can add 10 minutes", async () => {
    const { core, user } = await open({ session: running }, { session_extend: () => ({ ...running, due: false }) });
    await waitFor(() => expect(pet().className).toContain("sitting"));
    await core.send("session", { ...running, due: true });
    expect(card().hidden).toBe(false);
    expect(within(card()).getByText("Time's up. How did it go?")).toBeTruthy();
    expect(pet().className).not.toContain("sitting");
    await user.click(within(card()).getByText("10 more min"));
    expect(core.called("session_extend")[0].args).toEqual({ minutes: 10 });
    await waitFor(() => expect(within(card()).getByText("Sitting with you")).toBeTruthy());
    await user.click(within(card()).getByText("Stop"));
    expect(core.called("session_end")[0].args).toEqual({ done: false });
  });
});
