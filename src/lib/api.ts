// Typed calls into the Rust core (Tauri commands). Every call rejects with an Error
// carrying the core's message, like the old HTTP API did.
import { invoke } from "@tauri-apps/api/core";
import type { Config, Hello, Info, Pick, Reminder, Session, SettingsResponse, Task } from "./types";

async function call<T>(cmd: string, args?: Record<string, unknown>): Promise<T> {
  try {
    return await invoke<T>(cmd, args);
  } catch (e) {
    throw new Error(typeof e === "string" ? e : e instanceof Error ? e.message : String(e), { cause: e });
  }
}

export const api = {
  // chat
  hello: () => call<Hello>("hello"),
  chat: (text: string) => call<void>("chat", { text }),
  reset: () => call<void>("reset"),
  sync: () => call<void>("sync"),
  // tasks & reminders
  tasks: () => call<Task[]>("tasks_list"),
  /** `due` is an ISO time (with offset), or undefined for no due date. */
  addTask: (title: string, due?: string) => call<{ task: Task; duplicate: boolean }>("task_add", { title, due }),
  updateTask: (id: string, patch: { done?: boolean; title?: string }) => call<Task>("task_update", { id, ...patch }),
  deleteTask: (id: string) => call<boolean>("task_delete", { id }),
  /** The task's AI summary: the saved one, or a new one (always new with fresh). */
  summarizeTask: (id: string, fresh = false) => call<Task>("task_summarize", { id, fresh }),
  /** One open task to do now, or null when the board is empty; `skip` holds the ids passed over. */
  whatNow: (skip: string[] = []) => call<Pick | null>("what_now", { skip }),
  /** Sit With Me: start, add time, or end (`done` also ticks the task off). */
  sessionStart: (taskId: string, minutes: number) => call<Session>("session_start", { taskId, minutes }),
  sessionExtend: (minutes: number) => call<Session>("session_extend", { minutes }),
  sessionEnd: (done: boolean) => call<void>("session_end", { done }),
  reminders: () => call<Reminder[]>("reminders_list"),
  deleteReminder: (id: string) => call<boolean>("reminder_delete", { id }),
  /** Snooze a reminder that just fired, by its notification id. */
  snoozeReminder: (id: string, minutes: number) => call<Reminder>("reminder_snooze", { id, minutes }),
  // notifications
  clearNotifications: () => call<void>("notifications_clear"),
  deleteNotification: (id: string) => call<boolean>("notification_delete", { id }),
  // settings & info
  settings: () => call<SettingsResponse>("settings_get"),
  patchSettings: (patch: Partial<Config> | Record<string, unknown>) => call<Config>("settings_patch", { patch }),
  info: () => call<Info>("info"),
  skin: () => call<string | null>("skin"),
  // account & connections
  claudeLogin: (method: "claudeai" | "console") => call<void>("claude_login", { method }),
  claudeLogout: () => call<unknown>("claude_logout"),
  claudeRestart: () => call<void>("claude_restart"),
  githubLogin: () => call<void>("github_login"),
  mcpLogin: (name: string) => call<void>("mcp_login", { name }),
  open: (target: "connectors" | "dataFolder") => call<void>("open_target", { target }),
  openUrl: (url: string) => call<void>("open_url", { url }),
};

// Window controls (the desktop shell).
export const shell = {
  togglePanel: () => call<void>("toggle_panel"),
  openPanel: () => call<void>("open_panel"),
  closePanel: () => call<void>("close_panel"),
  openSettings: () => call<void>("open_settings"),
  closeSettings: () => call<void>("close_settings"),
  openHub: () => call<void>("open_hub"),
  closeHub: () => call<void>("close_hub"),
  dragStart: () => call<void>("pet_drag_start"),
  dragMove: (dx: number, dy: number) => call<void>("pet_drag_move", { dx, dy }),
  dragEnd: () => call<void>("pet_drag_end"),
  hitRects: (rects: { x: number; y: number; w: number; h: number }[]) => call<void>("pet_hit_rects", { rects }),
  showMenu: () => call<void>("pet_menu"),
};
