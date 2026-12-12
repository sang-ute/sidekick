//! Kit earns its interruptions: how loudly each notification may reach you.
//!
//! Four steps, quietest first: `posture` (Kit's body shows it), `glance` (Kit looks up and the
//! badge gets a dot), `card` (the notifier pops up) and `bell` (Kit rings, plus a Windows toast).
//! Reminders you set never wait. Everything else is held, as `posture`, while Windows says you
//! are busy (a fullscreen app, a game, presenting), and pop-ups are capped per day.

use serde::Serialize;

/// Cards (pop-ups) per day before the rest only get a glance.
pub const DAILY_CARDS: u32 = 8;

#[derive(Clone, Copy, Debug, PartialEq, Eq, PartialOrd, Ord, Serialize)]
#[serde(rename_all = "lowercase")]
pub enum Level {
    Posture,
    Glance,
    Card,
    Bell,
}

impl Level {
    pub fn as_str(self) -> &'static str {
        match self {
            Level::Posture => "posture",
            Level::Glance => "glance",
            Level::Card => "card",
            Level::Bell => "bell",
        }
    }
}

/// What Windows says about the user right now.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Focus {
    Free,
    /// A fullscreen app or game, presenting, or away (locked, screen saver).
    Busy,
}

/// Pop-ups shown today.
#[derive(Default, Debug)]
pub struct Budget {
    day: String,
    cards: u32,
}

/// How loud a notification of `kind` may be. `held` means it waits for the user to be free.
pub fn decide(kind: &str, focus: Focus, auto_show: bool, budget: &mut Budget, today: &str) -> (Level, bool) {
    if kind == "reminder" {
        return (Level::Bell, false); // the user asked for this moment: never held
    }
    if focus == Focus::Busy {
        return (Level::Posture, true);
    }
    let wanted = match kind {
        "task" | "sync" | "error" => Level::Card,
        _ => Level::Glance,
    };
    if wanted < Level::Card || !auto_show {
        return (wanted.min(Level::Glance), false);
    }
    if budget.day != today {
        *budget = Budget { day: today.into(), cards: 0 };
    }
    if budget.cards >= DAILY_CARDS {
        return (Level::Glance, false);
    }
    budget.cards += 1;
    (Level::Card, false)
}

/// Reads Windows' own "is now a good time?" signal, the one Windows uses for its toasts.
#[cfg(windows)]
pub fn focus() -> Focus {
    #[link(name = "shell32")]
    extern "system" {
        fn SHQueryUserNotificationState(state: *mut i32) -> i32;
    }
    let mut state = 0i32;
    // SAFETY: the call only writes one i32 through a valid pointer.
    if unsafe { SHQueryUserNotificationState(&mut state) } != 0 {
        return Focus::Free; // unknown: behave as before
    }
    from_quns(state)
}

#[cfg(not(windows))]
pub fn focus() -> Focus {
    Focus::Free
}

/// QUERY_USER_NOTIFICATION_STATE, from shellapi.h.
fn from_quns(state: i32) -> Focus {
    match state {
        // QUNS_NOT_PRESENT (locked, screen saver), QUNS_BUSY (fullscreen app),
        // QUNS_RUNNING_D3D_FULL_SCREEN (game), QUNS_PRESENTATION_MODE
        1..=4 => Focus::Busy,
        _ => Focus::Free, // accepts notifications, quiet time, an app's own state
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn run(kinds: &[&str], focus: Focus) -> Vec<(Level, bool)> {
        let mut b = Budget::default();
        kinds.iter().map(|k| decide(k, focus, true, &mut b, "2026-12-12")).collect()
    }

    #[test]
    fn reminders_ring_even_when_busy() {
        assert_eq!(run(&["reminder"], Focus::Busy), [(Level::Bell, false)]);
    }

    #[test]
    fn everything_else_waits_while_busy() {
        let got = run(&["task", "sync", "error", "info"], Focus::Busy);
        assert!(got.iter().all(|&g| g == (Level::Posture, true)), "{got:?}");
    }

    #[test]
    fn news_pops_up_and_small_things_only_get_a_glance() {
        assert_eq!(run(&["task", "info"], Focus::Free), [(Level::Card, false), (Level::Glance, false)]);
    }

    #[test]
    fn pop_ups_stop_after_the_daily_budget_and_come_back_tomorrow() {
        let mut b = Budget::default();
        let levels: Vec<Level> =
            (0..DAILY_CARDS + 2).map(|_| decide("task", Focus::Free, true, &mut b, "2026-12-12").0).collect();
        assert_eq!(levels.iter().filter(|&&l| l == Level::Card).count() as u32, DAILY_CARDS);
        assert_eq!(levels.last(), Some(&Level::Glance));
        assert_eq!(decide("task", Focus::Free, true, &mut b, "2026-12-13").0, Level::Card);
    }

    #[test]
    fn auto_show_off_means_no_pop_ups_and_spends_no_budget() {
        let mut b = Budget::default();
        assert_eq!(decide("sync", Focus::Free, false, &mut b, "d").0, Level::Glance);
        assert_eq!(b.cards, 0);
    }

    #[test]
    fn windows_states_map_to_busy_or_free() {
        assert_eq!(from_quns(4), Focus::Busy); // presenting
        assert_eq!(from_quns(3), Focus::Busy); // fullscreen game
        assert_eq!(from_quns(5), Focus::Free);
        assert_eq!(from_quns(7), Focus::Free);
    }
}
