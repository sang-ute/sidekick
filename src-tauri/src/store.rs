//! Task board and reminders, stored as JSON in the data folder. Shared by the app
//! (UI, scheduler) and the MCP mode (Claude), which run as different processes.

#[cfg(test)]
use crate::files::write_json;
use crate::files::{iso_from_ms, new_id, now_iso, parse_ms, read_json, update_json};
use serde::{Deserialize, Serialize};
use std::path::{Path, PathBuf};

/// The apps Sidekick knows by name. A task's `source` can also be any other app id, such as the
/// name of one of the user's MCP servers, so a task from Notion stays under Notion.
pub const BUILT_IN_APPS: [&str; 6] = ["me", "gmail", "github", "youtube", "calendar", "other"];

/// An app id: a lowercase slug of up to 32 characters. A claude.ai connector name like
/// "claude.ai Linear" becomes "linear", the same app as a local Linear server.
pub fn app_id(raw: &str) -> String {
    let raw = raw.trim();
    let raw = raw.strip_prefix("claude.ai ").unwrap_or(raw);
    let mut id = String::new();
    for c in raw.chars().flat_map(char::to_lowercase) {
        if c.is_ascii_alphanumeric() {
            id.push(c);
        } else if !id.is_empty() && !id.ends_with('-') {
            id.push('-');
        }
    }
    let id: String = id.chars().take(32).collect();
    let id = id.trim_end_matches('-');
    if id.is_empty() {
        "other".into()
    } else {
        id.into()
    }
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Task {
    pub id: String,
    pub title: String,
    #[serde(default)]
    pub notes: String,
    #[serde(default = "me")]
    pub source: String,
    #[serde(default)]
    pub link: String,
    #[serde(default)]
    pub due: Option<String>,
    #[serde(default)]
    pub done: bool,
    #[serde(default)]
    pub created_at: String,
    #[serde(default)]
    pub done_at: Option<String>,
    /// A short AI summary, written when the task's details are first opened. Cleared when the
    /// title changes, so it never describes an older version of the task.
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub summary: String,
}
fn me() -> String {
    "me".into()
}

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Reminder {
    pub id: String,
    pub text: String,
    pub due_at: String,
    #[serde(default = "none")]
    pub repeat: String,
    #[serde(default)]
    pub created_at: String,
}
fn none() -> String {
    "none".into()
}

fn tasks_file(dir: &Path) -> PathBuf {
    dir.join("tasks.json")
}
fn reminders_file(dir: &Path) -> PathBuf {
    dir.join("reminders.json")
}
fn schedule_file(dir: &Path) -> PathBuf {
    dir.join("schedule.json")
}
fn trunc(s: &str, n: usize) -> String {
    s.chars().take(n).collect()
}
fn is_http(s: &str) -> bool {
    s.starts_with("http://") || s.starts_with("https://")
}

// ---------- tasks ----------
pub fn load_tasks(dir: &Path) -> Vec<Task> {
    read_json(&tasks_file(dir)).unwrap_or_default()
}

#[derive(Default)]
pub struct NewTask {
    pub title: String,
    pub notes: Option<String>,
    pub source: Option<String>,
    pub link: Option<String>,
    pub due: Option<String>,
}

/// Adds a task, unless an open task with the same link is already there (syncs run daily).
pub fn add_task(dir: &Path, input: NewTask) -> (Task, bool) {
    let link = input.link.unwrap_or_default();
    update_json(&tasks_file(dir), |list: &mut Vec<Task>| {
        if !link.is_empty() {
            if let Some(dup) = list.iter().find(|t| t.link == link && !t.done) {
                return (dup.clone(), true);
            }
        }
        let task = Task {
            id: new_id(6),
            title: trunc(&input.title, 200),
            notes: trunc(&input.notes.unwrap_or_default(), 500),
            source: input.source.as_deref().map_or_else(me, app_id),
            link: if is_http(&link) { link.clone() } else { String::new() },
            due: input.due.as_deref().and_then(parse_ms).map(iso_from_ms),
            done: false,
            created_at: now_iso(),
            done_at: None,
            summary: String::new(),
        };
        list.push(task.clone());
        (task, false)
    })
}

pub fn update_task(dir: &Path, id: &str, done: Option<bool>, title: Option<&str>) -> Option<Task> {
    update_json(&tasks_file(dir), |list: &mut Vec<Task>| {
        let t = list.iter_mut().find(|t| t.id == id)?;
        if let Some(d) = done {
            t.done = d;
            t.done_at = if d { Some(now_iso()) } else { None };
        }
        if let Some(title) = title.map(str::trim).filter(|s| !s.is_empty()) {
            if t.title != trunc(title, 200) {
                t.summary.clear();
            }
            t.title = trunc(title, 200);
        }
        Some(t.clone())
    })
}

pub fn set_summary(dir: &Path, id: &str, summary: &str) -> Option<Task> {
    update_json(&tasks_file(dir), |list: &mut Vec<Task>| {
        let t = list.iter_mut().find(|t| t.id == id)?;
        t.summary = trunc(summary.trim(), 1000);
        Some(t.clone())
    })
}

pub fn remove_task(dir: &Path, id: &str) -> bool {
    update_json(&tasks_file(dir), |list: &mut Vec<Task>| {
        let before = list.len();
        list.retain(|t| t.id != id);
        list.len() != before
    })
}

/// Drop finished tasks older than a week so the board stays small.
pub fn prune_tasks(dir: &Path) {
    let cutoff = chrono::Utc::now().timestamp_millis() - 7 * 86_400_000;
    update_json(&tasks_file(dir), |list: &mut Vec<Task>| {
        list.retain(|t| !t.done || t.done_at.as_deref().and_then(parse_ms).unwrap_or(0) > cutoff)
    });
}

// ---------- schedule: calendar events the last sync saw, for "What now?" ----------
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
pub struct Event {
    pub title: String,
    /// ISO 8601 with offset.
    pub start: String,
    #[serde(default)]
    pub end: String,
}

pub fn load_schedule(dir: &Path) -> Vec<Event> {
    read_json(&schedule_file(dir)).unwrap_or_default()
}

/// Replaces the saved events. Events without a title or a readable start are dropped.
pub fn save_schedule(dir: &Path, events: Vec<Event>) -> usize {
    let events: Vec<Event> =
        events.into_iter().filter(|e| !e.title.trim().is_empty() && parse_ms(&e.start).is_some()).take(100).collect();
    update_json(&schedule_file(dir), |list: &mut Vec<Event>| *list = events.clone());
    events.len()
}

// ---------- reminders ----------
pub fn load_reminders(dir: &Path) -> Vec<Reminder> {
    read_json(&reminders_file(dir)).unwrap_or_default()
}

pub fn add_reminder(dir: &Path, text: &str, due_at: &str, repeat: Option<&str>) -> Option<Reminder> {
    let due = parse_ms(due_at)?;
    let r = Reminder {
        id: new_id(6),
        text: text.to_string(),
        due_at: iso_from_ms(due),
        repeat: match repeat {
            Some("daily") => "daily".into(),
            Some("weekly") => "weekly".into(),
            _ => "none".into(),
        },
        created_at: now_iso(),
    };
    update_json(&reminders_file(dir), |list: &mut Vec<Reminder>| list.push(r.clone()));
    Some(r)
}

pub fn remove_reminder(dir: &Path, id: &str) -> bool {
    update_json(&reminders_file(dir), |list: &mut Vec<Reminder>| {
        let before = list.len();
        list.retain(|r| r.id != id);
        list.len() != before
    })
}

/// Reminders due now. Repeating ones move to their next time (skipping ones missed while
/// the PC was off); one-off ones are removed.
pub fn take_due_reminders(dir: &Path, now_ms: i64) -> Vec<Reminder> {
    update_json(&reminders_file(dir), |list: &mut Vec<Reminder>| {
        let mut due = vec![];
        let mut keep = vec![];
        for r in list.drain(..) {
            let at = parse_ms(&r.due_at).unwrap_or(i64::MAX);
            if at > now_ms {
                keep.push(r);
                continue;
            }
            due.push(r.clone());
            let step = match r.repeat.as_str() {
                "daily" => 86_400_000,
                "weekly" => 7 * 86_400_000,
                _ => continue,
            };
            let mut next = at;
            while next <= now_ms {
                next += step;
            }
            keep.push(Reminder { due_at: iso_from_ms(next), ..r });
        }
        *list = keep;
        due
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tmp(name: &str) -> PathBuf {
        let d = std::env::temp_dir().join(format!("sidekick-store-{name}-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&d);
        std::fs::create_dir_all(&d).unwrap();
        d
    }

    #[test]
    fn tasks_dedupe_by_link_and_update() {
        let d = tmp("tasks");
        let (a, dup) = add_task(
            &d,
            NewTask {
                title: "Review PR".into(),
                source: Some("github".into()),
                link: Some("https://x/1".into()),
                ..Default::default()
            },
        );
        assert!(!dup);
        let (b, dup2) =
            add_task(&d, NewTask { title: "again".into(), link: Some("https://x/1".into()), ..Default::default() });
        assert!(dup2);
        assert_eq!(a.id, b.id);
        let (c, _) = add_task(
            &d,
            NewTask {
                title: "odd".into(),
                source: Some("weird".into()),
                link: Some("javascript:x".into()),
                ..Default::default()
            },
        );
        assert_eq!(c.source, "weird", "any app id is kept, so a task from a new integration keeps its app");
        assert_eq!(c.link, "");
        assert!(update_task(&d, &a.id, Some(true), None).unwrap().done);
        assert!(remove_task(&d, &c.id));
        assert_eq!(load_tasks(&d).len(), 1);
        let _ = std::fs::remove_dir_all(d);
    }

    #[test]
    fn reminders_fire_and_repeat() {
        let d = tmp("rem");
        let now = chrono::Utc::now().timestamp_millis();
        add_reminder(&d, "once", &iso_from_ms(now - 1000), None).unwrap();
        add_reminder(&d, "daily", &iso_from_ms(now - 3 * 86_400_000 - 1000), Some("daily")).unwrap();
        add_reminder(&d, "later", "2999-01-01T00:00:00+07:00", None).unwrap();
        assert!(add_reminder(&d, "bad", "tomorrow-ish", None).is_none());
        let due = take_due_reminders(&d, now);
        assert_eq!(due.len(), 2);
        let left = load_reminders(&d);
        assert_eq!(left.len(), 2);
        let daily = left.iter().find(|r| r.text == "daily").unwrap();
        assert!(parse_ms(&daily.due_at).unwrap() > now);
        let _ = std::fs::remove_dir_all(d);
    }

    #[test]
    fn app_ids_are_normalized_slugs() {
        assert_eq!(app_id("Notion"), "notion");
        assert_eq!(app_id("claude.ai Linear"), "linear");
        assert_eq!(app_id("my server_2"), "my-server-2");
        assert_eq!(app_id("  "), "other");
        assert_eq!(app_id("<script>"), "script");
        assert_eq!(app_id(&"x".repeat(80)).len(), 32);
    }

    #[test]
    fn summaries_are_kept_until_the_task_changes() {
        let d = tmp("summary");
        let (t, _) =
            add_task(&d, NewTask { title: "Reply to Ana".into(), source: Some("gmail".into()), ..Default::default() });
        assert_eq!(t.summary, "");
        let s = set_summary(&d, &t.id, "Ana asks to move the meeting to Friday.").unwrap();
        assert_eq!(s.summary, "Ana asks to move the meeting to Friday.");
        assert_eq!(load_tasks(&d)[0].summary, s.summary, "saved");
        assert_eq!(update_task(&d, &t.id, Some(true), None).unwrap().summary, s.summary, "ticking off keeps it");
        assert_eq!(update_task(&d, &t.id, None, Some("Reply to Ana today")).unwrap().summary, "", "renaming clears it");
        assert!(set_summary(&d, "missing", "x").is_none());
        let _ = std::fs::remove_dir_all(d);
    }

    #[test]
    fn reads_0x_files() {
        let d = tmp("compat");
        std::fs::write(d.join("tasks.json"), r#"[{"id":"a1","title":"T","notes":"","source":"gmail","link":"","due":null,"done":false,"createdAt":"2026-11-15T17:24:58.872Z","doneAt":null}]"#).unwrap();
        assert_eq!(load_tasks(&d)[0].source, "gmail");
        let _ = std::fs::remove_dir_all(d);
    }

    #[test]
    fn ticking_off_and_back_and_renaming() {
        let d = tmp("update");
        let (t, _) = add_task(&d, NewTask { title: "Draft CV".into(), ..Default::default() });
        assert_eq!(t.source, "me");
        let done = update_task(&d, &t.id, Some(true), None).unwrap();
        assert!(done.done && done.done_at.is_some());
        let undone = update_task(&d, &t.id, Some(false), Some("Draft CV v2")).unwrap();
        assert!(!undone.done && undone.done_at.is_none());
        assert_eq!(undone.title, "Draft CV v2");
        assert!(update_task(&d, "missing", Some(true), None).is_none());
        assert!(!remove_task(&d, "missing"));
        // A done task with the same link doesn't block adding it again.
        let (a, _) =
            add_task(&d, NewTask { title: "PR".into(), link: Some("https://x/2".into()), ..Default::default() });
        update_task(&d, &a.id, Some(true), None).unwrap();
        let (_, dup) =
            add_task(&d, NewTask { title: "PR".into(), link: Some("https://x/2".into()), ..Default::default() });
        assert!(!dup);
        let _ = std::fs::remove_dir_all(d);
    }

    #[test]
    fn old_finished_tasks_are_pruned() {
        let d = tmp("prune");
        let now = chrono::Utc::now().timestamp_millis();
        let task = |id: &str, done: bool, done_ago_days: i64| Task {
            id: id.into(),
            title: id.into(),
            notes: String::new(),
            source: "me".into(),
            link: String::new(),
            due: None,
            done,
            created_at: now_iso(),
            done_at: done.then(|| iso_from_ms(now - done_ago_days * 86_400_000)),
            summary: String::new(),
        };
        write_json(&tasks_file(&d), &[task("open", false, 0), task("recent", true, 2), task("old", true, 9)]).unwrap();
        prune_tasks(&d);
        let ids: Vec<String> = load_tasks(&d).into_iter().map(|t| t.id).collect();
        assert_eq!(ids, ["open", "recent"]);
        let _ = std::fs::remove_dir_all(d);
    }

    #[test]
    fn weekly_reminders_skip_missed_weeks() {
        let d = tmp("weekly");
        let now = chrono::Utc::now().timestamp_millis();
        let first = now - 15 * 86_400_000; // missed two weeks while the PC was off
        let r = add_reminder(&d, "review goals", &iso_from_ms(first), Some("weekly")).unwrap();
        assert_eq!(r.repeat, "weekly");
        assert_eq!(take_due_reminders(&d, now).len(), 1, "fires once, not once per missed week");
        let next = parse_ms(&load_reminders(&d)[0].due_at).unwrap();
        assert_eq!(next, first + 3 * 7 * 86_400_000);
        assert!(take_due_reminders(&d, now).is_empty());
        assert!(remove_reminder(&d, &r.id));
        assert!(load_reminders(&d).is_empty());
        let _ = std::fs::remove_dir_all(d);
    }
}
