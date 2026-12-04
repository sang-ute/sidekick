//! Chat history that survives restarts: the replay buffer the windows show, saved to
//! `history.json` with streamed text merged into one item per run, plus Claude Code's
//! session id so the conversation itself continues after a restart.

use crate::files::{read_json, write_json};
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::path::{Path, PathBuf};

/// Items kept on disk. The oldest go first, starting at a user message.
pub const MAX_ITEMS: usize = 400;

#[derive(Default, Serialize, Deserialize, PartialEq, Debug)]
#[serde(rename_all = "camelCase")]
pub struct Saved {
    pub items: Vec<Value>,
    pub session_id: Option<String>,
}

fn file(dir: &Path) -> PathBuf {
    dir.join("history.json")
}

/// Merges runs of `delta` items into one, and keeps at most `MAX_ITEMS`, cutting at a
/// `user` item so a replay never starts in the middle of an answer.
pub fn compact(items: &[Value]) -> Vec<Value> {
    let mut out: Vec<Value> = Vec::with_capacity(items.len());
    for item in items {
        let is_delta = item["type"] == "delta";
        if let (true, Some(last)) = (is_delta, out.last_mut()) {
            if last["type"] == "delta" {
                let joined = format!("{}{}", last["data"].as_str().unwrap_or(""), item["data"].as_str().unwrap_or(""));
                last["data"] = Value::String(joined);
                continue;
            }
        }
        out.push(item.clone());
    }
    if out.len() > MAX_ITEMS {
        let from = out.len() - MAX_ITEMS;
        let start = out[from..].iter().position(|i| i["type"] == "user").map(|p| from + p).unwrap_or(from);
        out.drain(..start);
    }
    out
}

pub fn load(dir: &Path) -> Saved {
    read_json(&file(dir)).unwrap_or_default()
}

pub fn save(dir: &Path, items: &[Value], session_id: Option<String>) {
    let _ = write_json(&file(dir), &Saved { items: compact(items), session_id });
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn ev(t: &str, d: Value) -> Value {
        json!({ "type": t, "data": d })
    }

    #[test]
    fn streamed_text_is_saved_as_one_item() {
        let items = [
            ev("user", json!("hi")),
            ev("delta", json!("Hel")),
            ev("delta", json!("lo!")),
            ev("tool", json!("mcp__sidekick__add_task")),
            ev("delta", json!("Done")),
            ev("done", Value::Null),
        ];
        assert_eq!(
            compact(&items),
            vec![
                ev("user", json!("hi")),
                ev("delta", json!("Hello!")),
                ev("tool", json!("mcp__sidekick__add_task")),
                ev("delta", json!("Done")),
                ev("done", Value::Null),
            ]
        );
    }

    #[test]
    fn long_histories_are_cut_at_a_user_message() {
        let mut items = vec![];
        for i in 0..300 {
            items.push(ev("user", json!(format!("q{i}"))));
            items.push(ev("note", json!("n")));
            items.push(ev("done", Value::Null));
        }
        let kept = compact(&items);
        assert!(kept.len() <= MAX_ITEMS);
        assert_eq!(kept[0]["type"], "user", "a replay starts at a question, not mid-answer");
        assert_eq!(kept.last().unwrap()["type"], "done");
    }

    #[test]
    fn saves_and_loads_with_the_session() {
        let dir = tempfile::tempdir().unwrap();
        assert_eq!(load(dir.path()), Saved::default());
        save(
            dir.path(),
            &[ev("user", json!("hi")), ev("delta", json!("a")), ev("delta", json!("b"))],
            Some("s-1".into()),
        );
        let back = load(dir.path());
        assert_eq!(back.items, vec![ev("user", json!("hi")), ev("delta", json!("ab"))]);
        assert_eq!(back.session_id.as_deref(), Some("s-1"));
    }
}
