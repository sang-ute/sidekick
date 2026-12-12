// The desktop pet and its notifier (a chat-bubble mini dashboard). Reacts to what Claude
// Code is doing; the Rust shell handles dragging, click-through and opening windows.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type PointerEvent as RPointerEvent } from "react";
import { api, shell } from "../lib/api";
import { appInfo } from "../lib/apps";
import { Icon, type IconName } from "../lib/icons";
import { ago, applyTheme, until } from "../lib/dom";
import { onShell, subscribe } from "../lib/events";
import type { Config, Pick, Reminder, Session, SidekickNotification, Task } from "../lib/types";

const MOODS = ["idle", "thinking", "fetching", "talking", "happy", "alert", "sad", "sleeping"] as const;
type Mood = (typeof MOODS)[number];
const FETCH_TOOL = /github|youtube|gmail|calendar|claude_ai|web|fetch|search/i;
const KIND_ICON: Record<string, IconName> = { reminder: "bell", sync: "refresh", task: "pin", error: "alert", info: "info" };
const SCALE: Record<string, number> = { small: 0.8, medium: 1, large: 1.25 };
const DEFAULTS = { sleepAfterMinutes: 10, notifier: { autoShow: true, hideAfterSeconds: 12 } };

// Set by the shell for screenshots: a mood name, or "notifier" (sample data, card stays open).
const DEMO: string = (window as unknown as { __SIDEKICK_DEMO__?: string | null }).__SIDEKICK_DEMO__ || "";
const demoMood = (MOODS as readonly string[]).includes(DEMO) ? (DEMO as Mood) : null;

function applyScale(c: Partial<Config> | null) {
  document.documentElement.style.setProperty("--scale", String(SCALE[c?.mascotSize || "medium"] || 1));
}

export function Mascot() {
  // ---------- state ----------
  const [mood, setMoodState] = useState<Mood>(demoMood || "idle");
  const [hop, setHop] = useState(false);
  const [cue, setCue] = useState<"" | "perk" | "glance">(""); // a quiet nudge instead of a pop-up
  const [pick, setPick] = useState<Pick | "none" | null>(null); // "What now?" answer, while the card is open
  const [unseen, setUnseen] = useState(0);
  const [session, setSessionState] = useState<Session | null>(null); // Sit With Me // notifications that arrived without opening the card
  const [dragging, setDragging] = useState(false);
  const [tasks, setTasks] = useState<Task[]>([]);
  const [reminders, setReminders] = useState<Reminder[]>([]);
  const [notifications, setNotifications] = useState<SidekickNotification[]>([]);
  const [skin, setSkin] = useState<string | null>(null);
  const [cardOpen, setCardOpen] = useState(false);
  const [line, setLineText] = useState("");
  const [lineHidden, setLineHidden] = useState(true);
  const [nStatus, setNStatus] = useState("");
  const [, setTick] = useState(0); // re-render relative times

  // Mutable values the event handlers read (they're set up once).
  const r = useRef({
    mood: demoMood || "idle",
    config: null as Partial<Config> | null,
    panelOpen: false,
    cardOpen: false,
    overCard: false,
    lastActivity: Date.now(),
    replyPreview: "",
    dragging: false,
    session: null as Session | null,
    skipped: [] as string[], // tasks passed over with "Something else"
    timers: { mood: 0, hide: 0, line: 0, hover: 0, cue: 0 },
    drag: null as null | { x: number; y: number; moved: boolean },
  }).current;
  const petRef = useRef<HTMLDivElement>(null);
  const eyesRef = useRef<SVGGElement>(null);
  const cardRef = useRef<HTMLElement>(null);
  const badgeRef = useRef<HTMLButtonElement>(null);

  // ---------- behaviour (stable functions over the refs) ----------
  const ctl = useMemo(() => {
    const notifierCfg = () => ({ ...DEFAULTS.notifier, ...r.config?.notifier });
    const setMood = (next: Mood, ms?: number) => {
      if (demoMood && next !== demoMood) return; // demo locks the mood
      clearTimeout(r.timers.mood);
      r.mood = next;
      setMoodState(next);
      if (next !== "sleeping") r.lastActivity = Date.now();
      if (ms) r.timers.mood = window.setTimeout(() => setMood("idle"), ms);
    };
    const scheduleHide = () => {
      clearTimeout(r.timers.hide);
      if (DEMO === "notifier") return;
      const secs = notifierCfg().hideAfterSeconds || 12;
      r.timers.hide = window.setTimeout(() => { if (!r.overCard) hideNotifier(); }, secs * 1000);
    };
    const showNotifier = () => {
      if (r.panelOpen && DEMO !== "notifier") return; // the chat window is open beside us
      r.cardOpen = true;
      setCardOpen(true);
      setUnseen(0);
      scheduleHide();
    };
    const hideNotifier = () => {
      clearTimeout(r.timers.hide);
      if (DEMO === "notifier") return;
      r.cardOpen = false;
      setCardOpen(false);
      setLine("");
      setPick(null);
      r.skipped = [];
    };
    /** Short message at the top of the card (greeting, reply preview, busy status). */
    const setLine = (text: string, { show = false, ms = 0 } = {}) => {
      clearTimeout(r.timers.line);
      setLineText(text);
      setLineHidden(!text);
      if (text && show) showNotifier();
      if (text && ms) r.timers.line = window.setTimeout(() => setLineHidden(true), ms);
    };
    /** Kit's body says "something's here" without opening the card. */
    const nudge = (kind: "perk" | "glance") => {
      clearTimeout(r.timers.cue);
      setCue("");
      requestAnimationFrame(() => setCue(kind)); // restart the animation
      r.timers.cue = window.setTimeout(() => setCue(""), 2400);
      if (!r.cardOpen) setUnseen((u) => u + 1);
    };
    const addNotification = (n: SidekickNotification) => {
      if (!n || !n.id) return;
      setNotifications((list) => [n, ...list.filter((x) => x.id !== n.id)].slice(0, 50));
      // The core decides how loud (attention.rs); older cores only knew autoShow.
      const level = n.level ?? (notifierCfg().autoShow ? "card" : "glance");
      if (level === "posture") nudge("perk");
      else if (level === "glance") nudge("glance");
      else showNotifier(); // card, or bell: the reminder event rings it
    };
    /** "What now?": ask the core for one task; `another` passes over the one shown. */
    const whatNow = async (another?: string) => {
      if (another) r.skipped = [...r.skipped, another];
      else r.skipped = [];
      setLine("");
      let p: Pick | null = null;
      try {
        p = await api.whatNow(r.skipped);
      } catch {
        p = null;
      }
      setPick(p ?? "none");
      showNotifier();
      if (p) setMood("happy", 1500);
    };
    const setSession = (x: Session | null) => {
      r.session = x;
      setSessionState(x);
      if (x?.due) {
        setMood("idle");
        showNotifier(); // the debrief: the user asked for this moment
      }
    };
    /** Sit With Me on the picked task: open it, then Kit works beside you. */
    const sitWith = async (p: Pick) => {
      try {
        setSession(await api.sessionStart(p.task.id, p.minutes));
      } catch {
        return;
      }
      setPick(null);
      setLine("I'll sit with you. Notifications wait until we're done.", { ms: 5000 });
      if (/^https?:\/\//.test(p.task.link)) api.openUrl(p.task.link).catch(() => {});
    };
    const endSession = (done: boolean) => {
      setSession(null);
      if (done) setMood("happy", 1500);
      setLine(done ? "Nice work, that's one down." : "Okay, stopping here.", { ms: 4000 });
      if (!DEMO) api.sessionEnd(done).catch(() => {});
    };
    const released = (count: number) => {
      if (!count) return;
      nudge("glance");
      setLine(`While you were busy, ${count} ${count === 1 ? "update" : "updates"} waited. Hover to see.`);
    };
    const applyConfig = (c: Partial<Config> | null) => {
      r.config = c || {};
      applyTheme(c as Config);
      applyScale(c);
    };
    return { setMood, showNotifier, hideNotifier, setLine, addNotification, released, whatNow, setSession, sitWith, endSession, applyConfig };
  }, [r]);

  // ---------- idle life: hop now and then, nap after `sleepAfterMinutes` ----------
  useEffect(() => {
    const id = window.setInterval(() => {
      const sleepMin = (r.config?.sleepAfterMinutes ?? DEFAULTS.sleepAfterMinutes) || 0;
      const sitting = r.session && !r.session.due; // Kit stays awake while it works beside you
      if (r.mood === "idle" && !sitting && sleepMin > 0 && Date.now() - r.lastActivity > sleepMin * 60_000) {
        ctl.setMood("sleeping");
        return;
      }
      if (r.mood === "idle" && Math.random() < 0.35) {
        setHop(false);
        requestAnimationFrame(() => setHop(true)); // restart the animation
      }
    }, 20_000);
    return () => clearInterval(id);
  }, [ctl, r]);

  // ---------- eyes follow the cursor (offset comes from the shell) ----------
  useEffect(() => onShell<{ dx: number; dy: number }>("pet-cursor", ({ dx, dy }) => {
    if (r.mood === "sleeping") {
      if (Math.hypot(dx, dy) < 120) ctl.setMood("idle"); // wake up when you come close
      return;
    }
    const d = Math.hypot(dx, dy) || 1;
    const k = Math.min(1, d / 300);
    const x = (dx / d) * 4 * k;
    const y = (dy / d) * 3 * k - (r.mood === "thinking" ? 3 : 0);
    if (eyesRef.current) eyesRef.current.style.transform = `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px)`;
  }), [ctl, r]);

  // ---------- "What now?" from the right-click menu ----------
  useEffect(() => onShell<null>("what-now", () => void ctl.whatNow()), [ctl]);

  // ---------- chat window open/closed ----------
  useEffect(() => onShell<boolean>("panel-state", (open) => {
    r.panelOpen = open;
    if (open) ctl.hideNotifier();
  }), [ctl, r]);

  // ---------- refresh relative times while the card is open ----------
  useEffect(() => {
    const id = window.setInterval(() => { if (r.cardOpen) setTick((t) => t + 1); }, 30_000);
    return () => clearInterval(id);
  }, [r]);

  // ---------- react to Claude Code (or play the demo) ----------
  useEffect(() => {
    if (DEMO) {
      const min = 60_000;
      const iso = (offset: number) => new Date(Date.now() + offset).toISOString();
      ctl.applyConfig({});
      setTasks([{ id: "a", source: "github", done: false }, { id: "b", source: "github", done: false }, { id: "c", source: "gmail", done: false }, { id: "d", source: "me", done: true }] as Task[]);
      setReminders([{ id: "r1", text: "Stand up and stretch", dueAt: iso(25 * min), repeat: "none", createdAt: iso(0) }]);
      setNotifications([
        { id: "n1", kind: "reminder", title: "Drink some water", body: "Reminder you set at 14:05", link: "", at: iso(-2 * min) },
        { id: "n2", kind: "sync", title: "Sync done: 3 new tasks", body: "2 GitHub issues, 1 email needs a reply", link: "", at: iso(-18 * min) },
        { id: "n3", kind: "task", title: "Review PR #12 in portfolio-website", body: "GitHub · review requested", link: "https://github.com/", at: iso(-40 * min) },
        { id: "n4", kind: "error", title: "Gmail isn't connected", body: "Connect it at claude.ai → Settings → Connectors", link: "", at: iso(-3 * 60 * min) },
      ]);
      if (DEMO === "notifier") {
        ctl.setLine("Good morning! You have 3 tasks and a reminder in 25 minutes.");
        ctl.showNotifier();
      }
      return undefined;
    }
    const greet = window.setTimeout(() => ctl.setLine("Hi! Click me to chat, drag me anywhere, hover for your dashboard.", { show: true, ms: 8000 }), 800);
    const unsubscribe = subscribe({
      hello: (h) => {
        ctl.applyConfig(h.config);
        setTasks(h.tasks || []);
        setReminders(h.reminders || []);
        setNotifications(h.notifications || []);
        ctl.setSession(h.session ?? null);
        if (h.skin) api.skin().then(setSkin).catch(() => {});
        if (h.status?.state === "missing") {
          ctl.setMood("sad");
          ctl.setLine("I can't find Claude Code. Is it installed and signed in?", { show: true });
        }
      },
      config: (c) => ctl.applyConfig(c),
      tasks: (l) => setTasks(l || []),
      reminders: (l) => setReminders(l || []),
      notifications: (l) => setNotifications(l || []),
      notify: (n) => ctl.addNotification(n),
      released: (count) => ctl.released(count),
      session: (x) => ctl.setSession(x),
      user: () => {
        r.replyPreview = "";
        ctl.setMood("thinking");
        setNStatus("Thinking…");
        if (!r.panelOpen) ctl.setLine("Thinking…");
      },
      tool: (name) => {
        const fetching = FETCH_TOOL.test(name || "");
        ctl.setMood(fetching ? "fetching" : "thinking");
        setNStatus(fetching ? "Fetching data…" : "Working…");
        if (!r.panelOpen && r.cardOpen) ctl.setLine(fetching ? "Fetching data…" : "Working on it…");
      },
      delta: (t) => {
        r.replyPreview += t;
        if (r.mood !== "talking") { ctl.setMood("talking"); setNStatus("Answering…"); }
      },
      done: () => {
        setNStatus("");
        ctl.setMood("happy", 1500);
        // If the chat is closed, show the start of the answer in the card.
        const text = r.replyPreview.trim();
        if (!r.panelOpen && text) ctl.setLine(text.length > 140 ? text.slice(0, 137) + "…" : text, { show: true });
        else ctl.setLine("");
      },
      failure: (msg) => {
        setNStatus("");
        ctl.setMood("sad", 4000);
        if (!r.panelOpen) {
          const m = msg || "Something went wrong.";
          ctl.setLine(m.length > 120 ? m.slice(0, 117) + "…" : m, { show: true });
        }
      },
      reminder: (rem) => {
        ctl.setMood("alert", 15000);
        ctl.setLine(`Reminder: ${rem.text}`, { show: true });
      },
      status: (s) => { if (s.state === "missing") ctl.setMood("sad"); },
    });
    return () => { clearTimeout(greet); unsubscribe(); };
  }, [ctl, r]);

  // ---------- click-through: tell the shell which parts catch the mouse ----------
  const lastRects = useRef("");
  useLayoutEffect(() => {
    const report = () => {
      const rects: { x: number; y: number; w: number; h: number }[] = [];
      for (const el of [petRef.current, badgeRef.current, cardRef.current]) {
        if (!el || el.hidden) continue;
        const b = el.getBoundingClientRect();
        if (b.width && b.height) rects.push({ x: b.left, y: b.top, w: b.width, h: b.height });
      }
      const key = JSON.stringify(rects.map((x) => [x.x, x.y, x.w, x.h].map(Math.round)));
      if (key !== lastRects.current) {
        lastRects.current = key;
        shell.hitRects(rects).catch(() => {});
      }
    };
    report();
    const id = window.setInterval(report, 500); // follows size changes and the pop-in animation
    window.addEventListener("resize", report);
    return () => { clearInterval(id); window.removeEventListener("resize", report); };
  });

  // ---------- pointer: hover shows the card, drag moves, click opens the chat ----------
  const onPointerEnter = () => {
    clearTimeout(r.timers.hover);
    r.timers.hover = window.setTimeout(() => { if (!r.dragging && !r.cardOpen) ctl.showNotifier(); }, 600);
  };
  const onPointerLeave = () => clearTimeout(r.timers.hover);
  const onPointerDown = (e: RPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    clearTimeout(r.timers.hover);
    r.drag = { x: e.screenX, y: e.screenY, moved: false };
    e.currentTarget.setPointerCapture(e.pointerId);
    void shell.dragStart();
  };
  const onPointerMove = (e: RPointerEvent<HTMLDivElement>) => {
    const d = r.drag;
    if (!d) return;
    const dx = e.screenX - d.x;
    const dy = e.screenY - d.y;
    if (!d.moved && Math.hypot(dx, dy) < 5) return;
    d.moved = true;
    r.dragging = true;
    setDragging(true);
    void shell.dragMove(dx, dy);
  };
  const onPointerUp = (e: RPointerEvent<HTMLDivElement>) => {
    const d = r.drag;
    if (!d) return;
    r.drag = null;
    r.dragging = false;
    setDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
    void shell.dragEnd();
    if (!d.moved) {
      if (r.mood === "sleeping" || r.mood === "alert") ctl.setMood("idle");
      ctl.hideNotifier();
      void shell.togglePanel();
    }
  };

  // ---------- derived ----------
  const openTasks = tasks.filter((t) => !t.done);
  const openCount = openTasks.length;
  // "2 GitHub, 1 Gmail": the open tasks per app, biggest first.
  const byApp = new Map<string, number>();
  for (const t of openTasks) byApp.set(appInfo(t.source).label, (byApp.get(appInfo(t.source).label) ?? 0) + 1);
  const perApp = [...byApp]
    .toSorted((a, b) => b[1] - a[1])
    .map(([label, n]) => `${n} ${label}`)
    .join(", ");
  const nextReminder = reminders.map((x) => x.dueAt).filter((d) => new Date(d).getTime() > Date.now() - 60_000).toSorted()[0];
  const lastSync = notifications.find((n) => n.kind === "sync");
  const petClass = ["pet", mood, hop && "hop", cue, session && !session.due && "sitting", dragging && "dragging", skin && "has-skin"].filter(Boolean).join(" ");

  const dismiss = (id: string) => {
    setNotifications((l) => l.filter((n) => n.id !== id));
    if (!DEMO) api.deleteNotification(id).catch(() => {}); // the core's `notifications` event confirms
  };
  const snooze = (id: string, minutes: number) => {
    setNotifications((l) => l.filter((n) => n.id !== id));
    if (!DEMO) api.snoozeReminder(id, minutes).catch(() => {}); // the core re-sends notifications + reminders
  };

  return (
    <>
      {/* Notifier: a chat-bubble mini dashboard above the mascot */}
      <section
        id="notifier"
        ref={cardRef}
        className="notifier"
        aria-live="polite"
        hidden={!cardOpen}
        onMouseEnter={() => { r.overCard = true; clearTimeout(r.timers.hide); }}
        onMouseLeave={() => {
          r.overCard = false;
          if (r.cardOpen && DEMO !== "notifier") {
            const secs = { ...DEFAULTS.notifier, ...r.config?.notifier }.hideAfterSeconds || 12;
            clearTimeout(r.timers.hide);
            r.timers.hide = window.setTimeout(() => { if (!r.overCard) ctl.hideNotifier(); }, secs * 1000);
          }
        }}
      >
        <header className="n-head">
          <svg className="n-avatar" viewBox="0 0 24 24" aria-hidden="true">
            {/* Kit's head, outlined like the pet */}
            <g transform="translate(-4.8 -0.9) scale(0.28)">
              <path className="n-avatar-body" d="M35 46 Q25 22 29 11 Q38 15 55 33 Z" />
              <path className="n-avatar-body" d="M85 46 Q95 22 91 11 Q82 15 65 33 Z" />
              <ellipse className="n-avatar-body" cx="60" cy="56" rx="34" ry="29" />
              <circle className="n-avatar-eye" cx="47" cy="61" r="5" />
              <circle className="n-avatar-eye" cx="73" cy="61" r="5" />
              <path className="n-avatar-spark" d="M60 26 Q61.6 34.4 70 36 Q61.6 37.6 60 46 Q58.4 37.6 50 36 Q58.4 34.4 60 26Z" />
            </g>
          </svg>
          <strong className="n-name">Sidekick</strong>
          <span className="n-status">{nStatus}</span>
          <button className="n-icon" type="button" title="Settings" aria-label="Settings" onClick={() => { ctl.hideNotifier(); void shell.openSettings(); }}><Icon name="gear" size={14} /></button>
          <button className="n-icon" type="button" title="Hide" aria-label="Hide" onClick={() => ctl.hideNotifier()}><Icon name="close" size={14} /></button>
        </header>

        <p className="n-line" hidden={lineHidden}>{line}</p>

        {session && !pick && (
          <div className="n-pick" aria-label="Sit with me">
            <span className="n-pick-app">{session.due ? "Time's up. How did it go?" : "Sitting with you"}</span>
            <strong className="n-pick-title">{session.title}</strong>
            {!session.due && (
              <p className="n-pick-reason">
                {Math.max(1, Math.ceil((session.endsAt - Date.now()) / 60_000))} min left. Notifications wait until we're done.
              </p>
            )}
            <div className="n-pick-actions">
              <button className="n-btn primary" type="button" onClick={() => ctl.endSession(true)}>Done</button>
              {session.due && (
                <button className="n-btn" type="button" onClick={() => { if (!DEMO) api.sessionExtend(10).then(ctl.setSession).catch(() => {}); }}>10 more min</button>
              )}
              <button className="n-btn" type="button" onClick={() => ctl.endSession(false)}>{session.due ? "Stop for now" : "Stop"}</button>
            </div>
          </div>
        )}

        {pick && (
          <div className="n-pick" aria-label="What now?">
            {pick === "none" ? (
              <p className="n-pick-reason">Nothing open on your board. Enjoy the break.</p>
            ) : (
              <>
                <span className="n-pick-app">{appInfo(pick.task.source).label}</span>
                <strong className="n-pick-title">{pick.task.title}</strong>
                <p className="n-pick-reason">{pick.reason}</p>
                <div className="n-pick-actions">
                  <button className="n-btn primary" type="button" onClick={() => {
                    const link = pick.task.link;
                    ctl.hideNotifier();
                    if (DEMO) return;
                    if (/^https?:\/\//.test(link)) api.openUrl(link).catch(() => {});
                    else void shell.openHub();
                  }}>Start</button>
                  <button className="n-btn" type="button" onClick={() => {
                    if (!DEMO) api.updateTask(pick.task.id, { done: true }).catch(() => {});
                    setPick(null);
                    ctl.setMood("happy", 1500);
                    ctl.setLine("Nice, one down.", { ms: 4000 });
                  }}>Done</button>
                  <button className="n-btn" type="button" onClick={() => void ctl.sitWith(pick)}>Sit with me</button>
                  <button className="n-btn" type="button" onClick={() => void ctl.whatNow(pick.task.id)}>Something else</button>
                </div>
              </>
            )}
          </div>
        )}

        <div className="n-stats">
          <button className="chip" type="button" title={perApp ? `Open the task hub: ${perApp}` : "Open the task hub"} onClick={() => { ctl.hideNotifier(); void shell.openHub(); }}>
            <Icon name="list" size={12} /><b>{openCount}</b> <span>{openCount === 1 ? "task" : "tasks"}</span>
          </button>
          <span className="chip" title="Next reminder"><Icon name="bell" size={12} /><b>{nextReminder ? until(nextReminder) : "none"}</b></span>
          <span className="chip" title="Last sync"><Icon name="refresh" size={12} /><b>{lastSync ? ago(lastSync.at) : "never"}</b></span>
        </div>

        <ul className="n-list">
          {notifications.slice(0, 30).map((n) => {
            const kind = KIND_ICON[n.kind] ? n.kind : "info";
            const hasLink = typeof n.link === "string" && /^https?:\/\//.test(n.link);
            const content = (
              <>
                <span className="n-ico"><Icon name={KIND_ICON[n.kind] || KIND_ICON.info} size={14} /></span>
                <span className="n-text">
                  <span className="n-title">{n.title || ""}</span>
                  {n.body && <span className="n-body">{n.body}</span>}
                </span>
                <span className="n-time">{n.at ? ago(n.at) : ""}</span>
              </>
            );
            return (
              <li key={n.id} className="n-item" data-kind={kind}>
                {hasLink ? (
                  <a className="n-row" href={n.link} target="_blank" rel="noopener noreferrer">{content}</a>
                ) : (
                  <button className="n-row" type="button" onClick={() => { ctl.hideNotifier(); void shell.openPanel(); }}>{content}</button>
                )}
                <button className="n-x" type="button" title="Dismiss" onClick={(e) => { e.preventDefault(); e.stopPropagation(); dismiss(n.id); }}><Icon name="close" size={12} /></button>
                {n.kind === "reminder" && (
                  <div className="n-snooze">
                    <span>Snooze</span>
                    <button type="button" onClick={() => snooze(n.id, 10)}>10 min</button>
                    <button type="button" onClick={() => snooze(n.id, 60)}>1 hour</button>
                  </div>
                )}
              </li>
            );
          })}
        </ul>
        <p className="n-empty" hidden={notifications.length > 0}>No notifications yet. I'll pin news here.</p>

        <footer className="n-foot">
          <button className="n-btn" type="button" onClick={() => void ctl.whatNow()}>What now?</button>
          <button className="n-btn primary" type="button" onClick={() => { ctl.hideNotifier(); void shell.openPanel(); }}>Open chat</button>
          <button
            className="n-btn"
            type="button"
            disabled={notifications.length === 0}
            onClick={() => { setNotifications([]); if (!DEMO) api.clearNotifications().catch(() => {}); }}
          >Clear</button>
        </footer>
      </section>

      <div
        id="pet"
        ref={petRef}
        className={petClass}
        title="Click to chat · drag to move · right-click for menu"
        onPointerEnter={onPointerEnter}
        onPointerLeave={onPointerLeave}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onContextMenu={(e) => { e.preventDefault(); void shell.showMenu(); }}
        onAnimationEnd={(e) => { if (e.animationName === "hop") setHop(false); }}
      >
        <svg viewBox="0 0 120 124" width="120" height="124" aria-hidden="true">
          {/* "Kit", drawn like an ink sketch: outlined flat shapes, a wobbly line that "boils" */}
          <defs>
            <filter id="sketch1" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves={2} seed={1} /><feDisplacementMap in="SourceGraphic" scale={2.4} /></filter>
            <filter id="sketch2" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves={2} seed={7} /><feDisplacementMap in="SourceGraphic" scale={2.4} /></filter>
            <filter id="sketch3" x="-20%" y="-20%" width="140%" height="140%"><feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves={2} seed={13} /><feDisplacementMap in="SourceGraphic" scale={2.4} /></filter>
          </defs>
          <path className="shadow" d="M38 115 Q60 112.5 82 115" />

          <g className="body">
            <g className="waves">
              <circle cx="60" cy="36" r="9" /><circle cx="60" cy="36" r="9" /><circle cx="60" cy="36" r="9" />
            </g>

            {/* tail and legs sit behind the torso, so they never come loose when they move */}
            <path className="fur tail" d="M50 107 C36 112 16 108 13 92 C11 82 10 72 17 67 C23 63 31 68 29 76 C28 81 24 84 24 88 C24 94 32 98 46 96 Z" />
            <ellipse className="leg legL" cx="49" cy="106.5" rx="7.5" ry="5" />
            <ellipse className="leg legR" cx="71" cy="106.5" rx="7.5" ry="5" />
            <ellipse className="fur torso" cx="60" cy="92" rx="23" ry="17" />

            <g className="head">
              <path className="fur ear earL" d="M35 46 Q25 22 29 11 Q38 15 55 33 Z" />
              <path className="fur ear earR" d="M85 46 Q95 22 91 11 Q82 15 65 33 Z" />
              <ellipse className="fur" cx="60" cy="56" rx="34" ry="29" />

              <circle className="spark-glow" cx="60" cy="36" r="10" />
              <path className="spark" d="M60 28.5 Q61.2 34.8 67.5 36 Q61.2 37.2 60 43.5 Q58.8 37.2 52.5 36 Q58.8 34.8 60 28.5Z" />

              <ellipse className="cheek" cx="39" cy="68" rx="4" ry="2.3" />
              <ellipse className="cheek" cx="81" cy="68" rx="4" ry="2.3" />

              <g className="eyes" ref={eyesRef}>
                <g className="eye"><ellipse cx="47" cy="60" rx="3.2" ry="4" /></g>
                <g className="eye"><ellipse cx="73" cy="60" rx="3.2" ry="4" /></g>
                <path className="lid lidL" d="M42.5 61 Q47 56.5 51.5 61" />
                <path className="lid lidR" d="M68.5 61 Q73 56.5 77.5 61" />
              </g>
              <path className="brow browL" d="M42.5 52.5 Q47 51.5 50.5 49.5" />
              <path className="brow browR" d="M77.5 52.5 Q73 51.5 69.5 49.5" />

              <path className="nose" d="M58 65.5 Q60 65 62 65.5 L60 67.6 Z" />
              <path className="mouth smile" d="M55.5 70.5 Q60 74.5 64.5 70.5" />
              <path className="mouth hmm" d="M56 72.5 Q60 73.2 64 70.6" />
              <ellipse className="mouth talk" cx="60" cy="72.5" rx="3.4" ry="3" />
              <path className="mouth sad" d="M56 74 Q60 70.5 64 74" />
              <ellipse className="mouth oh" cx="60" cy="72.5" rx="2.2" ry="2.7" />
              <path className="mouth grin" d="M55 70.2 Q60 71.4 65 70.2 Q64.5 76.2 60 76.4 Q55.5 76.2 55 70.2 Z" />
            </g>

            {/* reminder bell, behind the paw that grips it */}
            <g className="bell">
              <circle cx="92.5" cy="74.5" r="2.2" className="bell-ring-top" />
              <path d="M85.5 88 Q85.5 77 92.5 77 Q99.5 77 99.5 88 L101.5 91 L83.5 91 Z" className="bell-body" />
              <circle cx="92.5" cy="93.3" r="1.9" className="bell-clapper" />
            </g>
            <ellipse className="arm armL" cx="38.5" cy="90" rx="5" ry="8" />
            <ellipse className="arm armR" cx="81.5" cy="90" rx="5" ry="8" />

            <g className="data">
              <circle cx="60" cy="36" r="2.3" /><circle cx="60" cy="36" r="2" />
              <circle cx="60" cy="36" r="2.3" /><circle cx="60" cy="36" r="1.8" />
            </g>
            <g className="rings">
              <path d="M105 79 Q109 85 105 91" /><path d="M109 75 Q115 85 109 95" />
            </g>
          </g>

          {/* "!" pop for reminders */}
          <g className="exclaim">
            <circle cx="13" cy="26" r="8.5" />
            <rect x="11.6" y="20.4" width="2.8" height="7" rx="1.4" />
            <circle cx="13" cy="30.8" r="1.6" />
          </g>

          <g className="zzz"><text x="101" y="36">z</text><text x="110" y="22">z</text></g>
          <g className="dots"><circle cx="100" cy="32" r="2.4" /><circle cx="107" cy="23" r="3" /><circle cx="114" cy="13" r="3.6" /></g>
        </svg>
        {/* custom skin: mascot.png / .gif / .webp in the data folder */}
        <img className="skin" alt="" src={skin || undefined} hidden={!skin} />
        <button
          ref={badgeRef}
          className={unseen ? "tasks-badge fresh" : "tasks-badge"}
          type="button"
          title={unseen ? `Show notifications (${unseen} new)` : "Show notifications"}
          hidden={openCount === 0 && unseen === 0}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => { e.stopPropagation(); if (r.cardOpen) ctl.hideNotifier(); else ctl.showNotifier(); }}
        >{openCount || ""}</button>
      </div>
    </>
  );
}
