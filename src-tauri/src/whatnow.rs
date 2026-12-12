//! "What now?": one open task that fits the time before your next calendar event, and why.
//!
//! Local and instant: it reads the task board and the events the last sync saved
//! (schedule.json), never Claude. Deadlines come first, then whether the task fits the free
//! time, then how long it has waited.

use crate::store::{Event, Task};
use chrono::{DateTime, FixedOffset, NaiveDate};
use serde::Serialize;

type Time = DateTime<FixedOffset>;
/// An event and the time that matters about it (its end while you're in it, else its start).
type Moment<'a> = Option<(&'a Event, Time)>;

#[derive(Clone, Debug, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Pick {
    pub task: Task,
    /// One or two short sentences, e.g. "Due today at 5:00 pm. About 10 min, so it fits before
    /// Standup at 3:00 pm."
    pub reason: String,
    /// The rough size used, in minutes.
    pub minutes: u32,
}

/// A rough size per app, in minutes: there's no estimate on the task itself.
fn size(source: &str) -> u32 {
    match source {
        "gmail" | "slack" => 10,
        "calendar" => 15,
        "youtube" => 20,
        "github" | "notion" | "confluence" => 30,
        "linear" | "jira" | "atlassian" => 45,
        _ => 25,
    }
}

/// An ISO time in `now`'s offset. A bare date means the end of that day.
fn when(s: &str, now: &Time) -> Option<Time> {
    if let Ok(t) = DateTime::parse_from_rfc3339(s) {
        return Some(t.with_timezone(&now.timezone()));
    }
    let day = NaiveDate::parse_from_str(s.get(..10)?, "%Y-%m-%d").ok()?;
    day.and_hms_opt(23, 59, 0)?.and_local_timezone(now.timezone()).single()
}

fn clock(t: &Time) -> String {
    t.format("%-I:%M %P").to_string()
}

/// "today", "tomorrow" or the weekday, relative to `now`.
fn day(t: &Time, now: &Time) -> String {
    match (t.date_naive() - now.date_naive()).num_days() {
        0 => "today".into(),
        1 => "tomorrow".into(),
        -1 => "yesterday".into(),
        _ => t.format("%a %-d %b").to_string(),
    }
}

/// The event you're in now, and the next one to start within 12 hours.
fn calendar<'a>(events: &'a [Event], now: &Time) -> (Moment<'a>, Moment<'a>) {
    let mut current = None;
    let mut next: Moment<'a> = None;
    for e in events {
        let Some(start) = when(&e.start, now) else { continue };
        let end = when(&e.end, now).unwrap_or(start);
        if start <= *now && *now < end {
            current = Some((e, end));
        } else if start > *now && (start - *now).num_hours() < 12 && next.as_ref().is_none_or(|(_, t)| start < *t) {
            next = Some((e, start));
        }
    }
    (current, next)
}

/// The best open task to do now, skipping the ids in `skip` ("Something else").
pub fn pick(tasks: &[Task], events: &[Event], now: Time, skip: &[String]) -> Option<Pick> {
    let (current, next) = calendar(events, &now);
    // Minutes free before the next event: none while you're in one; unbounded with no event.
    let free: Option<i64> = match (current, next) {
        (Some(_), _) => Some(0),
        (None, Some((_, start))) => Some((start - now).num_minutes()),
        (None, None) => None,
    };
    let scored = tasks.iter().filter(|t| !t.done && !skip.contains(&t.id)).map(|t| {
        let minutes = size(&t.source);
        let mut score: i64 = 0;
        let due_part = match t.due.as_deref().and_then(|d| when(d, &now)) {
            Some(d) if d < now => {
                score += 1000;
                format!("Overdue since {} {}", day(&d, &now), clock(&d))
            }
            Some(d) if d.date_naive() == now.date_naive() => {
                score += 800;
                format!("Due today at {}", clock(&d))
            }
            Some(d) if (d - now).num_hours() < 48 => {
                score += 500;
                format!("Due {} at {}", day(&d, &now), clock(&d))
            }
            Some(d) => {
                score += 200 - (d - now).num_days().min(150);
                format!("Due {}", day(&d, &now))
            }
            None => {
                let waited = when(&t.created_at, &now).map_or(0, |c| (now - c).num_days().max(0));
                score += (waited * 5).min(150);
                match waited {
                    0 => "New today".into(),
                    1 => "Waiting since yesterday".into(),
                    n => format!("Waiting {n} days"),
                }
            }
        };
        let fits = free.is_none_or(|f| i64::from(minutes) <= f);
        // A task that does not fit loses, and the bigger it is the more it loses.
        score += if fits { 100 } else { -300 - i64::from(minutes) };
        let time_part = match (current, next) {
            (Some((e, end)), _) => format!("You're in {} until {}, so this is a short one.", e.title, clock(&end)),
            (None, Some((e, start))) if fits => {
                format!("About {minutes} min, so it fits before {} at {}.", e.title, clock(&start))
            }
            (None, Some((e, start))) => format!(
                "About {minutes} min; you have {} min before {} at {}.",
                free.unwrap_or(0),
                e.title,
                clock(&start)
            ),
            (None, None) => format!("About {minutes} min."),
        };
        (score, t, Pick { task: t.clone(), reason: format!("{due_part}. {time_part}"), minutes })
    });
    // Highest score; on a tie the one waiting longest, then by id so the pick is stable.
    scored
        .max_by(|(a, ta, _), (b, tb, _)| {
            a.cmp(b).then_with(|| tb.created_at.cmp(&ta.created_at)).then(tb.id.cmp(&ta.id))
        })
        .map(|(_, _, p)| p)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn now() -> Time {
        DateTime::parse_from_rfc3339("2026-12-14T13:00:00+07:00").unwrap() // a Monday, 1 pm
    }
    fn task(id: &str, source: &str, due: Option<&str>, created: &str) -> Task {
        Task {
            id: id.into(),
            title: format!("Task {id}"),
            notes: String::new(),
            source: source.into(),
            link: String::new(),
            due: due.map(String::from),
            done: false,
            created_at: created.into(),
            done_at: None,
            summary: String::new(),
        }
    }
    fn event(title: &str, start: &str, end: &str) -> Event {
        Event { title: title.into(), start: start.into(), end: end.into() }
    }
    const OLD: &str = "2026-12-01T09:00:00+07:00";

    #[test]
    fn deadlines_come_first_and_the_reason_says_so() {
        let tasks = [
            task("old", "me", None, OLD),
            task("today", "gmail", Some("2026-12-14T17:00:00+07:00"), OLD),
            task("late", "github", Some("2026-12-12T10:00:00+07:00"), OLD),
        ];
        let p = pick(&tasks, &[], now(), &[]).unwrap();
        assert_eq!(p.task.id, "late");
        assert_eq!(p.reason, "Overdue since Sat 12 Dec 10:00 am. About 30 min.");
        let p = pick(&tasks, &[], now(), &["late".into()]).unwrap();
        assert_eq!(p.task.id, "today");
        assert_eq!(p.reason, "Due today at 5:00 pm. About 10 min.");
    }

    #[test]
    fn picks_what_fits_before_the_next_event() {
        let tasks = [task("pr", "github", None, OLD), task("mail", "gmail", None, OLD)];
        let events = [event("Standup", "2026-12-14T13:20:00+07:00", "2026-12-14T13:35:00+07:00")];
        let p = pick(&tasks, &events, now(), &[]).unwrap();
        assert_eq!(p.task.id, "mail");
        assert_eq!(p.reason, "Waiting 13 days. About 10 min, so it fits before Standup at 1:20 pm.");
        // Nothing else fits: still a pick, and the reason is honest about the time.
        let p = pick(&tasks, &events, now(), &["mail".into()]).unwrap();
        assert_eq!(p.reason, "Waiting 13 days. About 30 min; you have 20 min before Standup at 1:20 pm.");
    }

    #[test]
    fn in_a_meeting_it_says_so_and_picks_a_short_one() {
        let tasks = [task("pr", "github", None, OLD), task("mail", "gmail", None, OLD)];
        let events = [event("Lecture", "2026-12-14T12:30:00+07:00", "2026-12-14T14:00:00+07:00")];
        let p = pick(&tasks, &events, now(), &[]).unwrap();
        assert_eq!(p.task.id, "mail", "nothing fits in 0 minutes, so the smallest wins");
        assert!(p.reason.ends_with("You're in Lecture until 2:00 pm, so this is a short one."), "{}", p.reason);
    }

    #[test]
    fn events_far_away_or_unreadable_are_ignored() {
        let tasks = [task("pr", "github", None, "2026-12-14T08:00:00+07:00")];
        let events =
            [event("Tomorrow", "2026-12-15T09:00:00+07:00", "2026-12-15T10:00:00+07:00"), event("Broken", "soon", "")];
        let p = pick(&tasks, &events, now(), &[]).unwrap();
        assert_eq!(p.reason, "New today. About 30 min.");
    }

    #[test]
    fn bare_dates_and_other_offsets_read_in_local_time() {
        let tasks = [task("a", "me", Some("2026-12-15"), OLD), task("b", "me", Some("2026-12-14T08:00:00Z"), OLD)];
        let p = pick(&tasks, &[], now(), &[]).unwrap();
        assert_eq!(p.task.id, "b");
        assert_eq!(p.reason, "Due today at 3:00 pm. About 25 min.");
        let p = pick(&tasks, &[], now(), &["b".into()]).unwrap();
        assert_eq!(p.reason, "Due tomorrow at 11:59 pm. About 25 min.");
    }

    #[test]
    fn nothing_left_means_no_pick() {
        let mut done = task("d", "me", None, OLD);
        done.done = true;
        assert!(pick(&[done], &[], now(), &[]).is_none());
        assert!(pick(&[task("x", "me", None, OLD)], &[], now(), &["x".into()]).is_none());
    }
}
