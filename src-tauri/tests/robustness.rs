//! Robustness: what happens to the user's data and to Sidekick's tools when things go
//! wrong at the same time or in the wrong shape. Each test states what the user should get.

mod common;

use common::Mcp;
use serde_json::json;
use sidekick_lib::store::{self, NewTask};
use std::path::Path;

fn new_task(title: String) -> NewTask {
    NewTask { title, ..Default::default() }
}

/// Every file in `dir` whose contents include `needle`.
fn files_containing(dir: &Path, needle: &str) -> Vec<String> {
    std::fs::read_dir(dir)
        .unwrap()
        .filter_map(|e| e.ok())
        .filter(|e| std::fs::read_to_string(e.path()).is_ok_and(|t| t.contains(needle)))
        .map(|e| e.file_name().to_string_lossy().into_owned())
        .collect()
}

#[test]
fn tasks_added_at_the_same_time_are_all_kept() {
    // The app (UI) and Claude's tool process both write tasks.json. Neither may lose the other's task.
    let dir = tempfile::tempdir().unwrap();
    let writers: Vec<_> = (0..8)
        .map(|w| {
            let d = dir.path().to_path_buf();
            std::thread::spawn(move || {
                for i in 0..25 {
                    store::add_task(&d, new_task(format!("writer {w} task {i}")));
                }
            })
        })
        .collect();
    for w in writers {
        w.join().unwrap();
    }
    assert_eq!(store::load_tasks(dir.path()).len(), 200, "concurrent adds lost tasks");
}

#[test]
fn the_app_and_claude_adding_tasks_together_lose_nothing() {
    // The real cross-process case: Claude's MCP server process and the app write the same file.
    let dir = tempfile::tempdir().unwrap();
    let path = dir.path().to_path_buf();
    let mut mcp = Mcp::start_in(dir, "github,youtube");
    mcp.initialize();
    let app = std::thread::spawn({
        let d = path.clone();
        move || {
            for i in 0..40 {
                store::add_task(&d, new_task(format!("from the app {i}")));
            }
        }
    });
    for i in 0..40 {
        mcp.ok("add_task", json!({ "title": format!("from Claude {i}") }));
    }
    app.join().unwrap();
    assert_eq!(store::load_tasks(&path).len(), 80, "app and Claude overwrote each other's tasks");
}

#[test]
fn an_unreadable_task_board_is_not_overwritten() {
    // A half-written or hand-edited tasks.json must never be silently replaced by a new, near-empty one.
    let dir = tempfile::tempdir().unwrap();
    let original = r#"[{"id":"a1","title":"Keep me (hand edit left a trailing comma)",}]"#;
    std::fs::write(dir.path().join("tasks.json"), original).unwrap();
    store::add_task(dir.path(), new_task("new task".into()));
    assert!(
        !files_containing(dir.path(), "Keep me").is_empty(),
        "the user's unreadable tasks.json was overwritten and its contents are gone"
    );
}

#[test]
fn unreadable_reminders_are_not_overwritten() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("reminders.json"), r#"[{"id":"r1","text":"Dentist Friday" "#).unwrap();
    store::add_reminder(dir.path(), "stretch", "2999-01-01T09:00:00Z", None).unwrap();
    assert!(!files_containing(dir.path(), "Dentist Friday").is_empty(), "unreadable reminders.json was overwritten");
}

#[test]
fn unreadable_settings_are_not_overwritten() {
    let dir = tempfile::tempdir().unwrap();
    std::fs::write(dir.path().join("config.json"), r#"{ "theme": "dark", "language": "Tiếng Việt", "#).unwrap();
    let cfg = sidekick_lib::config::load(dir.path());
    sidekick_lib::config::save(dir.path(), &cfg);
    assert!(!files_containing(dir.path(), "Tiếng Việt").is_empty(), "unreadable config.json was overwritten");
}

#[test]
fn the_tool_server_survives_a_malformed_line() {
    // One bad line from the client (here invalid UTF-8) must not end Sidekick's tools for the session.
    let mut mcp = Mcp::start("github,youtube");
    mcp.initialize();
    mcp.send_bytes(b"{\"jsonrpc\":\"2.0\",\"id\":99,\"method\":\"ping\",\"params\":{\"x\":\"\xff\xfe\"}}");
    let reply = mcp.read();
    assert_eq!(reply["error"]["code"], -32700, "the malformed line gets a JSON-RPC parse error");
    assert_eq!(mcp.request("ping", json!({}))["result"], json!({}), "the server stopped after a malformed line");
}

#[test]
fn long_and_unicode_titles_are_kept_whole() {
    let dir = tempfile::tempdir().unwrap();
    let title: String = "Gọi mẹ 📞 ".repeat(40); // 400 chars, multi-byte
    let (t, _) = store::add_task(dir.path(), new_task(title.clone()));
    assert_eq!(t.title.chars().count(), 200, "titles are capped at 200 characters");
    assert!(title.starts_with(&t.title), "the cap cut through a character");
    assert_eq!(store::load_tasks(dir.path())[0].title, t.title);
}
