//! Sit With Me: Kit works beside you on one task for a set time.
//!
//! While a session runs, notifications are held as if Windows said you were busy (reminders
//! still ring). When the time is up Kit asks how it went: done, more time, or stop.

use serde::Serialize;

/// Shortest and longest session, in minutes.
const MIN: u32 = 5;
const MAX: u32 = 120;

#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Session {
    pub task_id: String,
    pub title: String,
    pub link: String,
    /// Milliseconds since the Unix epoch.
    pub started_at: i64,
    pub ends_at: i64,
    /// The time is up and Kit has asked how it went.
    pub due: bool,
}

fn ms(minutes: u32) -> i64 {
    i64::from(minutes.clamp(MIN, MAX)) * 60_000
}

impl Session {
    pub fn new(task_id: &str, title: &str, link: &str, minutes: u32, now: i64) -> Session {
        Session {
            task_id: task_id.into(),
            title: title.into(),
            link: link.into(),
            started_at: now,
            ends_at: now + ms(minutes),
            due: false,
        }
    }

    /// Holding notifications: until the time is up.
    pub fn holding(&self, now: i64) -> bool {
        now < self.ends_at
    }

    /// True once, when the time runs out: the moment to ask how it went.
    pub fn check_due(&mut self, now: i64) -> bool {
        if self.due || self.holding(now) {
            return false;
        }
        self.due = true;
        true
    }

    /// More time, counted from now if the session was already over.
    pub fn extend(&mut self, minutes: u32, now: i64) {
        self.ends_at = self.ends_at.max(now) + ms(minutes);
        self.due = false;
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const NOW: i64 = 1_800_000_000_000;
    const MIN_MS: i64 = 60_000;

    #[test]
    fn holds_until_the_time_is_up_then_asks_once() {
        let mut s = Session::new("t1", "Reply to Dana", "", 25, NOW);
        assert!(s.holding(NOW + 24 * MIN_MS));
        assert!(!s.check_due(NOW + 24 * MIN_MS));
        assert!(!s.holding(NOW + 25 * MIN_MS));
        assert!(s.check_due(NOW + 25 * MIN_MS));
        assert!(!s.check_due(NOW + 26 * MIN_MS), "asked once");
    }

    #[test]
    fn length_stays_between_5_minutes_and_2_hours() {
        assert_eq!(Session::new("t", "x", "", 1, NOW).ends_at, NOW + 5 * MIN_MS);
        assert_eq!(Session::new("t", "x", "", 600, NOW).ends_at, NOW + 120 * MIN_MS);
    }

    #[test]
    fn more_time_counts_from_now_once_over() {
        let mut s = Session::new("t", "x", "", 10, NOW);
        s.extend(10, NOW + 2 * MIN_MS);
        assert_eq!(s.ends_at, NOW + 20 * MIN_MS, "still running: added to the end");
        assert!(s.check_due(NOW + 30 * MIN_MS));
        s.extend(10, NOW + 30 * MIN_MS);
        assert_eq!(s.ends_at, NOW + 40 * MIN_MS, "over: counted from now");
        assert!(!s.due && s.holding(NOW + 35 * MIN_MS));
    }
}
