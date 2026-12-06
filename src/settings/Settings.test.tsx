import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { config, hello, info, options, PRIVATE_EMAIL } from "../test/fixtures";
import { fakeCore } from "../test/tauri";
import { CATALOG } from "../lib/integrations";
import type { Config } from "../lib/types";
import { Settings } from "./Settings";

/** The settings window over a fake core that stores patches like the real one. */
async function open(over: Partial<Config> = {}, handlers: Parameters<typeof fakeCore>[0] = {}) {
  let current = config(over);
  const core = fakeCore({
    hello: () => hello({ config: current }),
    settings_get: () => ({ config: current, defaults: config(), options }),
    settings_patch: (a) => (current = { ...current, ...(a.patch as Partial<Config>) }),
    info: () => info(),
    ...handlers,
  });
  render(<Settings />);
  await screen.findByRole("radio", { name: "System" });
  return { core, user: userEvent.setup(), config: () => current };
}
const panel = (id: string) => document.getElementById(`panel-${id}`)!;
const toast = () => document.querySelector<HTMLElement>(".toast")!;

describe("Settings", () => {
  it("switches tabs with clicks and arrow keys, and remembers the tab", async () => {
    const { user } = await open();
    expect(panel("general").hidden).toBe(false);
    await user.click(screen.getByRole("tab", { name: /About/ }));
    expect(panel("about").hidden).toBe(false);
    expect(panel("general").hidden).toBe(true);
    fireEvent.keyDown(screen.getByRole("tab", { name: /About/ }), { key: "ArrowUp" });
    expect(panel("mascot").hidden).toBe(false);
    fireEvent.keyDown(screen.getByRole("tab", { name: /Mascot/ }), { key: "Home" });
    expect(panel("general").hidden).toBe(false);
    expect(sessionStorage.getItem("sidekick-settings-tab")).toBe("general");
  });

  it("saves a change right away and confirms it", async () => {
    const { core, user, config: saved } = await open();
    await user.click(screen.getByRole("radio", { name: "Dark" }));
    expect(core.called("settings_patch")[0].args).toEqual({ patch: { theme: "dark" } });
    await waitFor(() => expect(toast().textContent).toBe("Saved ✓"));
    expect(saved().theme).toBe("dark");
    expect(screen.getByRole("radio", { name: "Dark" }).getAttribute("aria-checked")).toBe("true");
    expect(document.documentElement.dataset.theme).toBe("dark");
  });

  it("rolls back and shows the core's message when a change is rejected", async () => {
    const { user } = await open({}, { settings_patch: () => Promise.reject("Unknown setting \"x\"") });
    await user.click(screen.getByRole("radio", { name: "Light" }));
    await waitFor(() => expect(toast().textContent).toBe('Unknown setting "x"'));
    expect(toast().className).toContain("err");
    expect(screen.getByRole("radio", { name: "System" }).getAttribute("aria-checked")).toBe("true");
  });

  it("moves through a segmented control with the arrow keys", async () => {
    const { core } = await open();
    fireEvent.keyDown(screen.getByRole("radio", { name: "System" }), { key: "ArrowRight" });
    await waitFor(() => expect(core.called("settings_patch")[0]?.args).toEqual({ patch: { theme: "light" } }));
  });

  it("only saves a keyboard shortcut once it's valid", async () => {
    const { core, user } = await open();
    const field = screen.getByLabelText<HTMLInputElement>(/Keyboard shortcut/);
    await user.clear(field);
    await user.type(field, "banana");
    expect(screen.getByText(/Use modifiers and a key/).hidden).toBe(false);
    await new Promise((r) => setTimeout(r, 800));
    expect(core.called("settings_patch")).toHaveLength(0);
    await user.clear(field);
    await user.type(field, "Control+Alt+K");
    await waitFor(() => expect(core.called("settings_patch").at(-1)?.args).toEqual({ patch: { shortcut: "Control+Alt+K" } }), { timeout: 2000 });
  });

  it("shows account, versions and connectors from the core", async () => {
    const { user } = await open();
    await user.click(screen.getByRole("tab", { name: /AI & account/ }));
    await within(panel("ai")).findByText("Signed in");
    expect(within(panel("ai")).getByText("Claude subscription (claude.ai)")).toBeTruthy();
    expect(within(panel("ai")).getByText("Max")).toBeTruthy();

    await user.click(screen.getByRole("tab", { name: /About/ }));
    const rows = Object.fromEntries(
      Array.from(panel("about").querySelectorAll("dt"), (dt) => [dt.textContent, dt.nextElementSibling?.textContent]),
    );
    expect(rows).toMatchObject({
      Version: "1.0.1",
      Tauri: "2.12.5",
      WebView2: "157.0.3400.80",
      Platform: "Windows 10.0.26200 x86_64",
      "Claude Code": "v2.9.0 (Claude Code)",
      "GitHub CLI": "Signed in as @octocat",
    });

    await user.click(screen.getByRole("tab", { name: /Connections/ }));
    expect(within(panel("connections")).getByText("@octocat")).toBeTruthy();
    expect(within(panel("connections")).getAllByText("Connected").length).toBeGreaterThan(0);
  });

  it("copies diagnostics without the email address", async () => {
    const { user } = await open();
    const writeText = vi.spyOn(navigator.clipboard, "writeText"); // user-event's clipboard
    await user.click(screen.getByRole("tab", { name: /About/ }));
    await within(panel("about")).findByText("2.12.5");
    await user.click(screen.getByRole("button", { name: "Copy diagnostics" }));
    await waitFor(() => expect(writeText).toHaveBeenCalled());
    const text = writeText.mock.calls[0][0];
    expect(text).toContain("Sidekick 1.0.1");
    expect(text).toContain("Claude auth: signed in (Claude subscription (claude.ai), max)");
    expect(text).not.toContain(PRIVATE_EMAIL);
    expect(text).not.toContain("octocat");
  });

  it("adds a custom MCP server and rejects bad input", async () => {
    const { core, user } = await open();
    await user.click(screen.getByRole("tab", { name: /Connections/ }));
    await user.click(screen.getByText("＋ Add server"));
    const form = panel("connections").querySelector<HTMLFormElement>("form.form")!;
    await user.type(within(form).getByPlaceholderText("notion"), "files");
    await user.type(within(form).getByPlaceholderText("npx"), "npx");
    await user.type(within(form).getByPlaceholderText(/server-filesystem/), '-y fs-server "C:\\My Notes"');
    await user.type(within(form).getByPlaceholderText("API_KEY=…"), "1BAD=x");
    await user.click(within(form).getByRole("button", { name: "Add server" }));
    expect(await within(form).findByText(/isn't a valid variable name/)).toBeTruthy();
    expect(core.called("settings_patch")).toHaveLength(0);

    await user.clear(within(form).getByPlaceholderText("API_KEY=…"));
    await user.type(within(form).getByPlaceholderText("API_KEY=…"), "ROOT=C:\\notes");
    await user.click(within(form).getByRole("button", { name: "Add server" }));
    await waitFor(() => expect(core.called("settings_patch")).toHaveLength(1));
    expect(core.called("settings_patch")[0].args).toEqual({
      patch: { mcpServers: { files: { type: "stdio", command: "npx", args: ["-y", "fs-server", "C:\\My Notes"], env: { ROOT: "C:\\notes" } } } },
    });
  });

  describe("pasting a JSON config", () => {
    async function pasteBox(over: Partial<Config> = {}) {
      const s = await open(over);
      await s.user.click(screen.getByRole("tab", { name: /Connections/ }));
      await s.user.click(screen.getByText("＋ Add server"));
      await s.user.click(screen.getByRole("radio", { name: "Paste JSON" }));
      const form = screen.getByRole("textbox", { name: /^JSON/ }).closest("form")!;
      const paste = async (text: string) => {
        await s.user.clear(within(form).getByRole("textbox", { name: /^JSON/ }));
        await s.user.click(within(form).getByRole("textbox", { name: /^JSON/ }));
        await s.user.paste(text);
      };
      return { ...s, form, paste };
    }

    it("adds every server in the snippet in one save", async () => {
      const { core, user, form, paste, config: saved } = await pasteBox({ extraAllowedTools: ["WebSearch"] });
      await paste(JSON.stringify({
        mcpServers: {
          notion: { command: "npx", args: ["-y", "@notionhq/notion-mcp-server"], env: { NOTION_TOKEN: "ntn_1" } },
          linear: { type: "sse", url: "https://mcp.linear.app/sse" },
        },
      }, null, 2));
      const found = within(form).getByRole("list", { name: "Servers to add" });
      expect(within(found).getAllByRole("listitem").map((li) => li.textContent)).toEqual([
        "notionstdionpx -y @notionhq/notion-mcp-server",
        "linearHTTPhttps://mcp.linear.app/sse",
      ]);
      await user.click(within(form).getByRole("checkbox", { name: /Auto-approve/ }));
      await user.click(within(form).getByRole("button", { name: "Add 2 servers" }));

      await waitFor(() => expect(core.called("settings_patch")).toHaveLength(1));
      expect(core.called("settings_patch")[0].args).toEqual({
        patch: {
          mcpServers: {
            notion: { type: "stdio", command: "npx", args: ["-y", "@notionhq/notion-mcp-server"], env: { NOTION_TOKEN: "ntn_1" } },
            linear: { type: "http", url: "https://mcp.linear.app/sse", headers: {} },
          },
          extraAllowedTools: ["WebSearch", "mcp__notion", "mcp__linear"],
        },
      });
      await waitFor(() => expect(toast().textContent).toBe("Added 2 servers. Claude Code is restarting to load them."));
      expect(Object.keys(saved().mcpServers)).toEqual(["notion", "linear"]);
    });

    it("says what is wrong and adds nothing", async () => {
      const { core, form, paste } = await pasteBox({ mcpServers: { notion: { type: "stdio", command: "npx", args: [], env: {} } } });
      const add = () => within(form).getByRole("button", { name: /^Add/ });

      await paste('{"mcpServers": {"github": ');
      expect(within(form).getByText(/^That isn't valid JSON/)).toBeTruthy();
      expect(add()).toHaveProperty("disabled", true);

      await paste('{"github": {"args": ["x"]}}');
      expect(within(form).getByText('"github" needs a "command" (to start it) or a "url" (to connect to it).')).toBeTruthy();

      await paste('{"Notion": {"command": "npx"}}');
      expect(within(form).getByText('A server named "Notion" already exists.')).toBeTruthy();
      expect(add()).toHaveProperty("disabled", true);
      expect(core.called("settings_patch")).toHaveLength(0);
    });

    it("asks for a name when the snippet is a single server", async () => {
      const { core, user, form, paste } = await pasteBox();
      expect(within(form).queryByRole("textbox", { name: /^Name/ })).toBeNull();
      await paste('{"url": "https://example.com/mcp", "headers": {"Authorization": "Bearer abc"}}');
      expect(within(form).getByText("Give the server a name.")).toBeTruthy();
      await user.type(within(form).getByRole("textbox", { name: /^Name/ }), "example");
      expect(within(form).queryByText("Give the server a name.")).toBeNull();
      await user.click(within(form).getByRole("button", { name: "Add server" }));
      await waitFor(() => expect(core.called("settings_patch")).toHaveLength(1));
      expect(core.called("settings_patch")[0].args).toEqual({
        patch: { mcpServers: { example: { type: "http", url: "https://example.com/mcp", headers: { Authorization: "Bearer abc" } } } },
      });
    });
  });

  describe("integrations", () => {
    const notion = CATALOG.find((m) => m.id === "notion")!;
    const intercom = {
      sidekick: 1, id: "intercom", name: "Intercom", icon: "💬", description: "Customer conversations waiting on your reply.",
      connect: { mcp: { type: "http", url: "https://mcp.intercom.com/mcp" } }, readTools: ["search"], sync: "Find open conversations.",
    };

    it("adds a ready-made integration in one click", async () => {
      const { core, user } = await open();
      await user.click(screen.getByRole("tab", { name: /Connections/ }));
      const gallery = within(panel("connections")).getByRole("list", { name: "Ready-made integrations" });
      expect(within(gallery).getAllByRole("listitem").length).toBe(CATALOG.length);
      expect(within(gallery).getByRole("link", { name: "Notion docs" }).getAttribute("href")).toBe(notion.docs);
      await user.click(within(gallery).getByRole("button", { name: /Notion/ }));
      await waitFor(() => expect(core.called("settings_patch")).toHaveLength(1));
      expect(core.called("settings_patch")[0].args).toEqual({ patch: { addedIntegrations: { notion } } });
      await within(gallery).findByText("added");
      const yours = within(panel("connections")).getByRole("list", { name: "Your integrations" });
      expect(within(yours).getByText("Notion")).toBeTruthy();
    });

    it("replaces a custom server added from a 2.0 preset", async () => {
      const { core, user } = await open({ mcpServers: { notion: { type: "http", url: "https://mcp.notion.com/mcp", headers: {} } } });
      await user.click(screen.getByRole("tab", { name: /Connections/ }));
      const gallery = within(panel("connections")).getByRole("list", { name: "Ready-made integrations" });
      await user.click(within(gallery).getByRole("button", { name: /Notion/ }));
      await waitFor(() => expect(core.called("settings_patch")).toHaveLength(1));
      expect(core.called("settings_patch")[0].args).toEqual({ patch: { addedIntegrations: { notion }, mcpServers: {} } });
    });

    it("adds a pasted manifest, switches it off and removes it", async () => {
      const { core, user } = await open();
      vi.spyOn(window, "confirm").mockReturnValue(true);
      await user.click(screen.getByRole("tab", { name: /Connections/ }));
      const add = panel("connections").querySelector<HTMLDetailsElement>("details.add")!;
      add.open = true;
      await user.click(within(add).getByRole("radio", { name: "Paste JSON" }));
      fireEvent.change(within(add).getByRole("textbox", { name: /JSON/ }), { target: { value: JSON.stringify(intercom) } });
      expect(within(add).getByRole("list", { name: "Integration to add" }).textContent).toContain("Intercom");
      await user.click(within(add).getByRole("button", { name: "Add integration" }));
      await waitFor(() => expect(core.called("settings_patch")).toHaveLength(1));
      expect(core.called("settings_patch")[0].args).toEqual({ patch: { addedIntegrations: { intercom } } });

      const yours = within(panel("connections")).getByRole("list", { name: "Your integrations" });
      await user.click(await within(yours).findByRole("checkbox", { name: "Use Intercom" }));
      await waitFor(() => expect(core.called("settings_patch")).toHaveLength(2));
      expect(core.called("settings_patch")[1].args).toEqual({ patch: { integrations: { intercom: false } } });
      await user.click(within(yours).getByRole("button", { name: "Remove" }));
      await waitFor(() => expect(core.called("settings_patch")).toHaveLength(3));
      expect(core.called("settings_patch")[2].args).toEqual({ patch: { addedIntegrations: {}, integrations: {} } });
    });

    it("refuses a manifest whose id is taken", async () => {
      const { user } = await open();
      await user.click(screen.getByRole("tab", { name: /Connections/ }));
      const add = panel("connections").querySelector<HTMLDetailsElement>("details.add")!;
      add.open = true;
      await user.click(within(add).getByRole("radio", { name: "Paste JSON" }));
      fireEvent.change(within(add).getByRole("textbox", { name: /JSON/ }), { target: { value: JSON.stringify({ ...intercom, id: "github" }) } });
      expect(within(add).getByText(/"github" is already taken/)).toBeTruthy();
      expect(within(add).getByRole<HTMLButtonElement>("button", { name: "Add server" }).disabled).toBe(true);
    });
  });

  it("flushes a pending text change and closes on Esc", async () => {
    const { core, user } = await open();
    await user.click(screen.getByRole("tab", { name: /AI & account/ }));
    await user.type(screen.getByLabelText(/Reply language/), "Vietnamese");
    await user.keyboard("{Escape}");
    // Saves run one after another, so the flushed one may still be queued.
    await waitFor(() => expect(core.called("settings_patch").at(-1)?.args).toEqual({ patch: { language: "Vietnamese" } }));
    expect(core.called("close_settings")).toHaveLength(1);
  });
});
