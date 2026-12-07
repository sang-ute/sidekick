import type { AppInfo } from "./apps";
import { Icon } from "./icons";

/** An app's official mark on its brand color: how every window marks where a task came from.
 *  Sources that aren't a brand get a line icon; an app the user added keeps its letters. */
export function AppBadge({ app, size }: { app: AppInfo; size?: "sm" | "lg" }) {
  const mark = app.logo ? (
    <svg viewBox={`0 0 ${app.logoBox ?? 24} ${app.logoBox ?? 24}`} aria-hidden="true"><path d={app.logo} /></svg>
  ) : app.glyph ? (
    <Icon name={app.glyph} />
  ) : (
    app.icon
  );
  return <span className={size ? `badge ${size}` : "badge"} style={{ background: app.color }} aria-hidden="true">{mark}</span>;
}
