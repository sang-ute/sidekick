import { describe, expect, it } from "vitest";
import { loadPresets, PRESETS, type Preset } from "./catalog";
import { parseMcpSnippet } from "./mcpImport";
import local from "./presets/__fixtures__/local";
import remote from "./presets/__fixtures__/remote";

describe("preset catalog", () => {
  it("loads each preset file's default export, ordered by label", () => {
    const fromFiles = loadPresets(import.meta.glob<Preset>("./presets/__fixtures__/*.ts", { eager: true, import: "default" }));
    expect(fromFiles).toEqual([local, remote]);
    expect(loadPresets({ "./presets/b.ts": remote, "./presets/a.ts": local }).map((p) => p.id)).toEqual(["demo-local", "demo-remote"]);
  });

  it("keeps the test fixtures out of the shipped presets", () => {
    expect(PRESETS.filter((p) => p.id === local.id || p.id === remote.id)).toEqual([]);
  });

  // Runs on the fixtures too, so the checks are exercised before the first real preset lands.
  it.each([...PRESETS, local, remote].map((p) => [p.id, p] as const))("preset %s is complete and its server can be added", (_, p) => {
    expect(parseMcpSnippet(JSON.stringify({ [p.id]: p.server }))).toMatchObject({ ok: true, servers: [{ name: p.id, server: p.server }] });
    expect(p.label.trim()).not.toBe("");
    expect(p.description.trim()).not.toBe("");
    expect(p.icon.trim()).not.toBe("");
    expect(p.color).toMatch(/^#[0-9a-f]{6}$/i);
    expect(new URL(p.docsUrl).protocol).toBe("https:");
  });

  it("gives every preset its own id", () => {
    const ids = PRESETS.map((p) => p.id.toLowerCase());
    expect(new Set(ids).size).toBe(ids.length);
  });
});
