import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { appId, appInfo } from "../lib/apps";
import type { Hello, Task } from "../lib/types";
import { config, hello, task } from "../test/fixtures";
import { fakeCore } from "../test/tauri";
import { Hub } from "./Hub";

const tasks: Task[] = [
  task({ id: "a", title: "Review PR #12", source: "github", link: "https://github.com/me/app/pull/12" }),
  task({ id: "b", title: "Reply to Ana", source: "gmail", notes: "about Friday" }),
  task({ id: "c", title: "Fill in the sprint doc", source: "notion", summary: "Saved summary." }),
  task({ id: "d", title: "Old one", source: "gmail", done: true, doneAt: "2026-11-16T09:00:00.000Z" }),
];

async function open(h: Partial<Hello> = {}, handlers: Parameters<typeof fakeCore>[0] = {}) {
  const core = fakeCore({
    hello: () => hello({ tasks, ...h }),
    task_summarize: ({ id }) => ({ ...tasks.find((t) => t.id === id)!, summary: `Summary of ${String(id)}.` }),
    ...handlers,
  });
  render(<Hub />);
  await screen.findByRole("navigation", { name: "Apps" });
  return { core, user: userEvent.setup() };
}
const sidebar = () => screen.getByRole("navigation", { name: "Apps" });
const listTitles = () => within(screen.getByRole("list", { name: "Tasks" })).queryAllByRole("button").map((b) => b.querySelector(".hub-title")?.textContent);

describe("apps", () => {
  it("matches the Rust core's app ids and names any other app from its id", () => {
    expect(appId("claude.ai Linear")).toBe("linear");
    expect(appId("my server_2")).toBe("my-server-2");
    expect(appId("  ")).toBe("other");
    expect(appInfo("gmail").label).toBe("Gmail");
    const custom = appInfo("acme-tracker");
    expect(custom.label).toBe("Acme Tracker");
    expect(custom.icon).toBe("A");
  });
});

describe("Hub", () => {
  it("groups open tasks by the app they came from, with counts", async () => {
    await open();
    const nav = within(sidebar());
    expect(nav.getByRole("button", { name: /All tasks\s*3/ })).toBeTruthy();
    expect(nav.getByRole("button", { name: /Gmail\s*1/ })).toBeTruthy();
    expect(nav.getByRole("button", { name: /GitHub\s*1/ })).toBeTruthy();
    expect(nav.getByRole("button", { name: /Notion\s*1/ })).toBeTruthy();
    expect(listTitles()).toEqual(["Review PR #12", "Reply to Ana", "Fill in the sprint doc"]);
  });

  it("lists every MCP server as an app, even before it has tasks", async () => {
    await open({ config: config({ mcpServers: { "acme-tracker": { type: "http", url: "https://acme.test/mcp", headers: {} } } }) });
    expect(within(sidebar()).getByRole("button", { name: /Acme Tracker\s*0/ })).toBeTruthy();
  });

  it("filters by app and by search", async () => {
    const { user } = await open();
    await user.click(within(sidebar()).getByRole("button", { name: /Gmail/ }));
    expect(listTitles()).toEqual(["Reply to Ana"]);
    await user.click(within(sidebar()).getByRole("button", { name: /All tasks/ }));
    await user.type(screen.getByRole("searchbox"), "sprint");
    expect(listTitles()).toEqual(["Fill in the sprint doc"]);
  });

  it("opens a task's details and writes its AI summary", async () => {
    const { core, user } = await open();
    await user.click(screen.getByRole("button", { name: /Reply to Ana/ }));
    const detail = screen.getByRole("region", { name: "Task details" });
    expect(within(detail).getByRole("heading", { name: "Reply to Ana" })).toBeTruthy();
    expect(within(detail).getByText("about Friday")).toBeTruthy();
    expect(await within(detail).findByText("Summary of b.")).toBeTruthy();
    expect(core.called("task_summarize")).toEqual([{ cmd: "task_summarize", args: { id: "b", fresh: false } }]);
  });

  it("shows a saved summary, and asks for a new one on request", async () => {
    const { core, user } = await open();
    await user.click(screen.getByRole("button", { name: /Fill in the sprint doc/ }));
    const detail = screen.getByRole("region", { name: "Task details" });
    expect(within(detail).getByText("Saved summary.")).toBeTruthy();
    expect(core.called("task_summarize")).toHaveLength(0);
    await user.click(within(detail).getByRole("button", { name: "Summarize again" }));
    expect(await within(detail).findByText("Summary of c.")).toBeTruthy();
    expect(core.called("task_summarize")[0].args).toEqual({ id: "c", fresh: true });
  });

  it("says why a summary failed", async () => {
    const { user } = await open({}, { task_summarize: () => { throw "Claude Code isn't installed"; } });
    await user.click(screen.getByRole("button", { name: /Review PR #12/ }));
    expect(await screen.findByText(/Couldn't summarize: Claude Code isn't installed/)).toBeTruthy();
  });

  it("ticks off and removes a task from its details, and follows live updates", async () => {
    const { core, user } = await open();
    await user.click(screen.getByRole("button", { name: /Review PR #12/ }));
    const detail = screen.getByRole("region", { name: "Task details" });
    await user.click(within(detail).getByRole("checkbox", { name: "Done" }));
    expect(core.called("task_update")[0].args).toEqual({ id: "a", done: true });
    await user.click(within(detail).getByRole("button", { name: "Remove" }));
    expect(core.called("task_delete")[0].args).toEqual({ id: "a" });
    await core.send("tasks", tasks.filter((t) => t.id !== "a"));
    await waitFor(() => expect(listTitles()).toEqual(["Reply to Ana", "Fill in the sprint doc"]));
    expect(screen.queryByRole("region", { name: "Task details" })).toBeNull();
  });
});
