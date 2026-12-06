import type { AppInfo } from "./apps";

/** An app's letters on its color: how every window marks where a task came from. */
export function AppBadge({ app, size }: { app: AppInfo; size?: "sm" | "lg" }) {
  return <span className={size ? `badge ${size}` : "badge"} style={{ background: app.color }} aria-hidden="true">{app.icon}</span>;
}
