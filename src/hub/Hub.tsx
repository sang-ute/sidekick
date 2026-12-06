// The task hub: every open task, grouped by the app it came from, with a detail pane that
// shows the task and its AI summary.
import { useEffect, useMemo, useRef, useState } from "react";
import { api, shell } from "../lib/api";
import { AppBadge } from "../lib/AppBadge";
import { type AppInfo, appId, appInfo } from "../lib/apps";
import { applyTheme, fmt } from "../lib/dom";
import { subscribe } from "../lib/events";
import { Icon } from "../lib/icons";
import { integrationsOf } from "../lib/integrations";
import type { Config, Task } from "../lib/types";

const ALL = "";
// Built-in apps first, in this order; every other app follows by name.
const ORDER = ["me", "gmail", "github", "calendar", "youtube"];
const rank = (a: AppInfo) => (ORDER.includes(a.id) ? ORDER.indexOf(a.id) : ORDER.length);

type Summary = { state: "loading" } | { state: "error"; message: string };

export function Hub() {
  const [tasks, setTasks] = useState<Task[]>([]);
  const [config, setConfig] = useState<Config | null>(null);
  const [ready, setReady] = useState(false);
  const [app, setApp] = useState(ALL);
  const [search, setSearch] = useState("");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [summaries, setSummaries] = useState<Record<string, Summary>>({});
  const asked = useRef(new Set<string>());

  useEffect(
    () =>
      subscribe({
        hello: (h) => { setTasks(h.tasks); setConfig(h.config); applyTheme(h.config); setReady(true); },
        tasks: setTasks,
        config: (c) => { setConfig(c); applyTheme(c); },
      }),
    [],
  );

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === "Escape") void shell.closeHub(); };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const open = useMemo(() => tasks.filter((t) => !t.done), [tasks]);
  const apps = useMemo(() => {
    const yours = config ? integrationsOf(config).filter((i) => i.origin !== "builtin" && i.on).map((i) => appId(i.id)) : [];
    const ids = new Set([...open.map((t) => appId(t.source)), ...yours]);
    return [...ids].map(appInfo).toSorted((a, b) => rank(a) - rank(b) || a.label.localeCompare(b.label));
  }, [open, config]);
  const count = (id: string) => open.filter((t) => appId(t.source) === id).length;

  const query = search.trim().toLowerCase();
  const shown = open.filter(
    (t) => (app === ALL || appId(t.source) === app) && (!query || `${t.title} ${t.notes}`.toLowerCase().includes(query)),
  );
  const selected = tasks.find((t) => t.id === selectedId) ?? null;

  const summarize = (id: string, fresh: boolean) => {
    asked.current.add(id);
    setSummaries((s) => ({ ...s, [id]: { state: "loading" } }));
    api
      .summarizeTask(id, fresh)
      .then((t) => {
        setTasks((list) => list.map((x) => (x.id === t.id ? t : x)));
        setSummaries((s) => Object.fromEntries(Object.entries(s).filter(([k]) => k !== id)));
      })
      .catch((e: unknown) => setSummaries((s) => ({ ...s, [id]: { state: "error", message: (e as Error).message } })));
  };

  // Opening a task's details writes its summary, once per task while this window is open.
  useEffect(() => {
    if (selected && !selected.summary && !asked.current.has(selected.id)) summarize(selected.id, false);
  }, [selected]);

  if (!ready) return null;
  const sel = selected ? appInfo(selected.source) : null;
  const pending = selected ? summaries[selected.id] : undefined;

  return (
    <>
      <header className="titlebar" data-tauri-drag-region="deep">
        <div className="brand">Task hub</div>
        <button type="button" className="btn" title="Check your apps for new to-dos" onClick={() => api.sync().catch(() => {})}><Icon name="refresh" />Sync</button>
        <button className="win-close" type="button" aria-label="Close task hub" title="Close (Esc)" onClick={() => void shell.closeHub()}><Icon name="close" /></button>
      </header>
      <div className="hub">
        <nav className="hub-apps" aria-label="Apps">
          <button type="button" className="hub-app" aria-pressed={app === ALL} onClick={() => setApp(ALL)}>
            <span className="badge all" aria-hidden="true"><Icon name="inbox" size={13} /></span>
            <span className="hub-app-name">All tasks</span>
            <span className="hub-count">{open.length}</span>
          </button>
          {apps.map((a) => (
            <button type="button" key={a.id} className="hub-app" aria-pressed={app === a.id} onClick={() => setApp(a.id)}>
              <AppBadge app={a} />
              <span className="hub-app-name">{a.label}</span>
              <span className="hub-count">{count(a.id)}</span>
            </button>
          ))}
        </nav>

        <div className="hub-list">
          <input type="search" placeholder="Search tasks…" aria-label="Search tasks" value={search} onChange={(e) => setSearch(e.target.value)} />
          <ul aria-label="Tasks">
            {shown.map((t) => {
              const a = appInfo(t.source);
              return (
                <li key={t.id}>
                  <button type="button" className="hub-row" aria-current={t.id === selectedId} onClick={() => setSelectedId(t.id)}>
                    <AppBadge app={a} />
                    <span className="hub-row-text">
                      <span className="hub-title">{t.title}</span>
                      <span className="hub-sub">{a.label}{t.due ? ` · due ${fmt(t.due)}` : ""}</span>
                    </span>
                  </button>
                </li>
              );
            })}
          </ul>
          <p className="muted hub-empty" hidden={shown.length > 0}>{query ? `No tasks match “${search.trim()}”.` : "Nothing here. Press Sync to check your apps."}</p>
        </div>

        {selected && sel ? (
          <section className="hub-detail" aria-label="Task details">
            <div className="hub-detail-app"><AppBadge app={sel} />{sel.label}</div>
            <h1>{selected.title}</h1>
            <div className="hub-facts">
              <label><input type="checkbox" checked={selected.done} onChange={(e) => api.updateTask(selected.id, { done: e.target.checked }).catch(() => {})} /> Done</label>
              {selected.due && <span>Due {fmt(selected.due)}</span>}
              <span>Added {fmt(selected.createdAt)}</span>
            </div>
            {selected.notes && <p className="hub-notes">{selected.notes}</p>}

            <div className="hub-summary" aria-live="polite">
              <div className="hub-summary-head">
                <span>Summary</span>
                {selected.summary && !pending && <button type="button" className="btn ghost small" onClick={() => summarize(selected.id, true)}>Summarize again</button>}
              </div>
              {pending?.state === "loading" ? (
                <div className="hub-loading" aria-label="Summarizing"><span className="skel" /><span className="skel w85" /><span className="skel w60" /></div>
              ) : pending?.state === "error" ? (
                <p className="hub-error">Couldn&apos;t summarize: {pending.message} <button type="button" className="link" onClick={() => summarize(selected.id, true)}>Try again</button></p>
              ) : (
                <p>{selected.summary}</p>
              )}
            </div>

            <div className="hub-actions">
              {/^https?:\/\//.test(selected.link) && <a className="btn primary" href={selected.link} target="_blank" rel="noopener noreferrer">Open in {sel.label}<Icon name="external" size={14} /></a>}
              <button type="button" className="btn danger" onClick={() => api.deleteTask(selected.id).catch(() => {})}>Remove</button>
            </div>
          </section>
        ) : (
          <section className="hub-detail hub-placeholder"><p className="muted">Pick a task to see its details and an AI summary.</p></section>
        )}
      </div>
    </>
  );
}
