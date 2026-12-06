// Ready-made integrations for Settings → Connections. Each preset is one file in ./presets
// (see presets/README.md), so adding one touches no shared file.
import type { McpServerConfig } from "../lib/types";

export interface Preset {
  /** The name the server is added under: letters, numbers, - and _. */
  id: string;
  label: string;
  description: string;
  /** One emoji. */
  icon: string;
  /** Hex, like #2f7fd8. Tints the icon tile. */
  color: string;
  server: McpServerConfig;
  docsUrl: string;
}

/** Presets from glob-imported modules' default exports, ordered by label. */
export const loadPresets = (modules: Record<string, Preset>): Preset[] =>
  Object.values(modules).toSorted((a, b) => a.label.localeCompare(b.label));

export const PRESETS = loadPresets(import.meta.glob<Preset>("./presets/*.ts", { eager: true, import: "default" }));
