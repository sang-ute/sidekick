//! Integrations as data. Every service Sidekick talks to is a manifest (docs/integrations.md):
//! the built-in ones ship in `integrations/builtin/`, the user adds more in Settings, and each
//! custom MCP server counts as one too. `plan` turns the switched-on ones into everything
//! Claude Code needs: allowed and denied tools, MCP servers, prompt lines and sync steps.

use crate::config::{mcp_server, Config, McpServer};
use regex::Regex;
use serde::{Deserialize, Serialize};
use serde_json::Value;
use std::sync::LazyLock;

/// The manifest protocol version this Sidekick reads.
pub const VERSION: u32 = 1;

#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub struct Manifest {
    pub sidekick: u32,
    pub id: String,
    pub name: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub description: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub icon: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub color: String,
    pub connect: Connect,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub read_tools: Vec<String>,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub sync: String,
    #[serde(default, skip_serializing_if = "String::is_empty")]
    pub docs: String,
}

/// Where an integration's tools live.
#[derive(Clone, Debug, Serialize, Deserialize, PartialEq)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub enum Connect {
    /// An MCP server Sidekick starts, named after the integration's id.
    Mcp(McpServer),
    /// A claude.ai connector, by the name claude.ai shows.
    Connector(String),
    /// Sidekick's own tools (built-ins only).
    Sidekick(Vec<String>),
    /// Claude Code's own tools (built-ins only).
    ClaudeCode(Vec<String>),
}

#[derive(Clone, Copy, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub enum Origin {
    Builtin,
    Added,
    Server,
}

/// One integration as the settings window and the hub see it.
#[derive(Clone, Debug, Serialize, PartialEq)]
#[serde(rename_all = "camelCase")]
pub struct Entry {
    #[serde(flatten)]
    pub manifest: Manifest,
    pub origin: Origin,
    pub on: bool,
}

macro_rules! re {
    ($s:expr) => {{
        static R: LazyLock<Regex> = LazyLock::new(|| Regex::new($s).unwrap());
        &*R
    }};
}

static BUILTINS: LazyLock<Vec<Manifest>> = LazyLock::new(|| {
    [
        include_str!("../../integrations/builtin/github.json"),
        include_str!("../../integrations/builtin/gmail.json"),
        include_str!("../../integrations/builtin/calendar.json"),
        include_str!("../../integrations/builtin/youtube.json"),
        include_str!("../../integrations/builtin/web.json"),
    ]
    .iter()
    .map(|s| serde_json::from_str(s).expect("built-in manifest"))
    .collect()
});

pub fn is_builtin(id: &str) -> bool {
    BUILTINS.iter().any(|m| m.id == id)
}

/// Reads and checks a manifest the user added. Built-in-only shapes are refused.
pub fn parse(v: &Value) -> Result<Manifest, String> {
    if let Some(n) = v.get("sidekick").and_then(Value::as_u64) {
        if n > VERSION as u64 {
            return Err(format!("This integration needs a newer Sidekick (manifest version {n})."));
        }
    }
    let mut m: Manifest = serde_json::from_value(v.clone()).map_err(|e| format!("Not a valid integration: {e}"))?;
    let id = m.id.clone();
    let bad = |what: &str| Err(format!("Integration \"{id}\": {what}"));
    if m.sidekick != VERSION {
        return bad("\"sidekick\" must be 1");
    }
    if !re!(r"^[a-z0-9][a-z0-9-]{0,31}$").is_match(&m.id) {
        return Err(format!(
            "Integration id \"{}\" can only use lowercase letters, digits and -, up to 32 characters",
            m.id
        ));
    }
    if m.id == "sidekick" || m.id == "me" || m.id == "other" || is_builtin(&m.id) {
        return bad("that id belongs to Sidekick");
    }
    m.name = m.name.trim().to_string();
    if m.name.is_empty() || m.name.chars().count() > 40 {
        return bad("name must be 1 to 40 characters");
    }
    if m.description.chars().count() > 200 {
        return bad("description can be up to 200 characters");
    }
    if m.icon.chars().count() > 8 {
        return bad("icon must be one emoji or up to two letters");
    }
    if !m.color.is_empty() && !re!(r"^#[0-9a-fA-F]{6}$").is_match(&m.color) {
        return bad("color must look like #1f8ded");
    }
    if m.read_tools.len() > 100
        || (m.read_tools.iter().any(|t| t == "*") && m.read_tools.len() > 1)
        || !m
            .read_tools
            .iter()
            .all(|t| t == "*" || (re!(r"^[A-Za-z0-9_.-]{1,64}$").is_match(t) && !t.starts_with("mcp__")))
    {
        return bad("readTools must be tool names without a prefix, or [\"*\"]");
    }
    if m.sync.chars().count() > 600 {
        return bad("sync can be up to 600 characters");
    }
    if !m.docs.is_empty() && !re!(r"^https://\S{3,300}$").is_match(&m.docs) {
        return bad("docs must be an https link");
    }
    match &m.connect {
        Connect::Mcp(_) => m.connect = Connect::Mcp(mcp_server(&m.id, &v["connect"]["mcp"])?),
        Connect::Connector(name) if re!(r"^[A-Za-z0-9 ._-]{1,40}$").is_match(name) => {}
        Connect::Connector(_) => return bad("connector must be a claude.ai connector name"),
        Connect::Sidekick(_) | Connect::ClaudeCode(_) => {
            return bad("connect must be { \"mcp\": … } or { \"connector\": … }")
        }
    }
    Ok(m)
}

/// A custom MCP server as an integration: no tools allowed until the user approves them.
fn server_manifest(name: &str, server: &McpServer) -> Manifest {
    Manifest {
        sidekick: VERSION,
        id: name.to_string(),
        name: name.to_string(),
        description: String::new(),
        icon: String::new(),
        color: String::new(),
        connect: Connect::Mcp(server.clone()),
        read_tools: vec![],
        sync: "If it has an inbox, mentions, assigned issues or to-dos, add a task for each item that needs me.".into(),
        docs: String::new(),
    }
}

pub fn is_on(cfg: &Config, id: &str) -> bool {
    cfg.integrations.get(id).copied().unwrap_or(true)
}

/// Every integration: built-ins, then the added ones, then custom MCP servers.
pub fn entries(cfg: &Config) -> Vec<Entry> {
    let builtin = BUILTINS.iter().map(|m| (m.clone(), Origin::Builtin));
    let added = cfg.added_integrations.values().map(|m| (m.clone(), Origin::Added));
    let servers = cfg.mcp_servers.iter().map(|(n, s)| (server_manifest(n, s), Origin::Server));
    builtin
        .chain(added)
        .chain(servers)
        .map(|(manifest, origin)| Entry { on: is_on(cfg, &manifest.id), manifest, origin })
        .collect()
}

/// The name Claude Code gives a claude.ai connector's tools.
fn connector_prefix(name: &str) -> String {
    let safe: String = name.chars().map(|c| if c.is_ascii_alphanumeric() || c == '-' { c } else { '_' }).collect();
    format!("mcp__claude_ai_{safe}")
}

fn read_tools(prefix: &str, tools: &[String]) -> Vec<String> {
    tools.iter().map(|t| if t == "*" { prefix.to_string() } else { format!("{prefix}__{t}") }).collect()
}

/// What the switched-on integrations add up to for Claude Code.
#[derive(Debug, Default, PartialEq)]
pub struct Plan {
    pub allowed: Vec<String>,
    pub denied: Vec<String>,
    pub servers: Vec<(String, McpServer)>,
    /// Sidekick tool groups that are off, for `SIDEKICK_DISABLED`.
    pub sidekick_off: Vec<String>,
    /// One "Your tools" line per integration.
    pub tools: Vec<String>,
    /// One sync step per integration that has a `sync` text.
    pub sync: Vec<String>,
    /// Names of the integrations a sync checks.
    pub sync_names: Vec<String>,
}

pub fn plan(cfg: &Config) -> Plan {
    let mut p = Plan::default();
    for Entry { manifest: m, on, .. } in entries(cfg) {
        let id = &m.id;
        if !on {
            match &m.connect {
                Connect::Mcp(_) => p.denied.push(format!("mcp__{id}")),
                Connect::Connector(name) => p.denied.push(connector_prefix(name)),
                Connect::Sidekick(_) => p.sidekick_off.push(id.clone()),
                Connect::ClaudeCode(tools) => p.denied.extend(tools.iter().cloned()),
            }
            continue;
        }
        let what =
            if m.description.is_empty() { "the user's own MCP server.".to_string() } else { m.description.clone() };
        let (how, if_connected) = match &m.connect {
            Connect::Mcp(server) => {
                p.servers.push((id.clone(), server.clone()));
                p.allowed.extend(read_tools(&format!("mcp__{id}"), &m.read_tools));
                (format!(" Its tools are on the MCP server \"{id}\"."), "")
            }
            Connect::Connector(name) => {
                p.allowed.extend(read_tools(&connector_prefix(name), &m.read_tools));
                (
                    " A claude.ai connector: if its tools aren't available, say it needs connecting at claude.ai → Settings → Connectors (or in Sidekick settings → Connections).".to_string(),
                    " (if connected)",
                )
            }
            Connect::Sidekick(tools) => (format!(" Tools: {}.", tools.join(", ")), ""),
            Connect::ClaudeCode(tools) => {
                p.allowed.extend(tools.iter().cloned());
                (String::new(), "")
            }
        };
        p.tools.push(format!("- {}: {what}{how}", m.name));
        if !m.sync.is_empty() {
            p.sync.push(format!(
                "- {}{if_connected}: {} File these tasks with source \"{id}\" and a link when there is one.",
                m.name, m.sync
            ));
            p.sync_names.push(m.name.clone());
        }
    }
    p
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    fn intercom() -> Value {
        json!({
            "sidekick": 1,
            "id": "intercom",
            "name": "Intercom",
            "description": "Customer conversations waiting on your reply.",
            "icon": "💬",
            "color": "#1f8ded",
            "connect": { "mcp": { "type": "http", "url": "https://mcp.intercom.com/mcp" } },
            "readTools": ["search", "fetch"],
            "sync": "Find open conversations assigned to me.",
            "docs": "https://developers.intercom.com/docs/guides/mcp"
        })
    }

    #[test]
    fn the_spec_example_is_a_valid_manifest() {
        let doc = include_str!("../../docs/integrations.md");
        let start = doc.find("```json").unwrap() + 7;
        let end = start + doc[start..].find("```").unwrap();
        let m = parse(&serde_json::from_str(&doc[start..end]).unwrap()).unwrap();
        assert_eq!(m.id, "intercom");
        assert!(matches!(m.connect, Connect::Mcp(McpServer::Http { .. })));
    }

    #[test]
    fn builtins_and_catalog_manifests_load() {
        let ids: Vec<&str> = BUILTINS.iter().map(|m| m.id.as_str()).collect();
        assert_eq!(ids, ["github", "gmail", "calendar", "youtube", "web"]);
        let dir = std::path::Path::new(env!("CARGO_MANIFEST_DIR")).join("../integrations/catalog");
        let mut n = 0;
        for f in std::fs::read_dir(dir).unwrap() {
            let path = f.unwrap().path();
            let v: Value = serde_json::from_slice(&std::fs::read(&path).unwrap()).unwrap();
            let m = parse(&v).unwrap_or_else(|e| panic!("{}: {e}", path.display()));
            assert_eq!(path.file_stem().unwrap(), m.id.as_str(), "file is named after its id");
            assert!(!m.sync.is_empty() && !m.read_tools.is_empty(), "{} syncs with read tools", m.id);
            assert_reads_only(&m);
            n += 1;
        }
        assert!(n >= 4);
        BUILTINS.iter().for_each(assert_reads_only);
    }

    /// A shipped manifest lists each read tool by name: "*" would also allow the service's
    /// write tools (send, reply, trash, create...), which Claude Code then runs without asking.
    fn assert_reads_only(m: &Manifest) {
        const WRITES: [&str; 16] = [
            "send", "reply", "forward", "create", "update", "delete", "trash", "spam", "label", "respond", "move",
            "share", "copy", "post", "edit", "write",
        ];
        for t in &m.read_tools {
            assert_ne!(t, "*", "{} must list its read tools, not \"*\"", m.id);
            let lower = t.to_lowercase();
            assert!(
                !WRITES.iter().any(|w| lower.contains(w)) || lower.starts_with("list_") || lower.starts_with("get_"),
                "{}: {t} looks like a write tool",
                m.id
            );
        }
    }

    #[test]
    fn parse_refuses_what_the_spec_refuses() {
        let with = |k: &str, v: Value| {
            let mut m = intercom();
            m[k] = v;
            parse(&m).unwrap_err()
        };
        assert!(with("typo", json!(1)).contains("unknown field"));
        assert!(with("id", json!("Intercom")).contains("lowercase"));
        assert!(with("id", json!("github")).contains("belongs to Sidekick"));
        assert!(with("color", json!("blue")).contains("color"));
        assert!(with("docs", json!("http://x.com")).contains("https"));
        assert!(with("readTools", json!(["*", "search"])).contains("readTools"));
        assert!(with("readTools", json!(["mcp__intercom__search"])).contains("readTools"));
        assert!(with("sidekick", json!(2)).contains("newer Sidekick"));
        assert!(with("connect", json!({ "sidekick": ["github_inbox"] })).contains("connect must be"));
        assert!(with("connect", json!({ "mcp": { "type": "http", "url": "ftp://x" } })).contains("http(s) URL"));
        assert!(with("connect", json!({ "connector": "A", "mcp": {} })).contains("Not a valid"));
        assert_eq!(parse(&with_connector()).unwrap().connect, Connect::Connector("Intercom".into()));
    }

    fn with_connector() -> Value {
        let mut m = intercom();
        m["connect"] = json!({ "connector": "Intercom" });
        m
    }

    #[test]
    fn plan_follows_the_switches() {
        let mut cfg = Config::default();
        let p = plan(&cfg);
        let mut want: Vec<&str> = vec![
            "mcp__claude_ai_Gmail__search_threads",
            "mcp__claude_ai_Gmail__get_thread",
            "mcp__claude_ai_Gmail__get_message",
            "mcp__claude_ai_Gmail__list_labels",
            "mcp__claude_ai_Gmail__list_drafts",
            "mcp__claude_ai_Gmail__get_draft",
        ];
        want.extend([
            "mcp__claude_ai_Google_Calendar__list_calendars",
            "mcp__claude_ai_Google_Calendar__list_events",
            "mcp__claude_ai_Google_Calendar__search_events",
            "mcp__claude_ai_Google_Calendar__get_event",
            "mcp__claude_ai_Google_Calendar__suggest_time",
        ]);
        want.extend(["WebSearch", "WebFetch"]);
        assert_eq!(p.allowed, want);
        assert!(p.denied.is_empty() && p.sidekick_off.is_empty() && p.servers.is_empty());
        assert_eq!(p.sync_names, ["GitHub", "Gmail", "Google Calendar", "YouTube"]);
        assert!(p.tools[0].starts_with("- GitHub: ") && p.tools[0].ends_with("Tools: github_inbox."));

        for id in ["github", "gmail", "web"] {
            cfg.integrations.insert(id.into(), false);
        }
        let p = plan(&cfg);
        assert_eq!(
            p.allowed,
            [
                "mcp__claude_ai_Google_Calendar__list_calendars",
                "mcp__claude_ai_Google_Calendar__list_events",
                "mcp__claude_ai_Google_Calendar__search_events",
                "mcp__claude_ai_Google_Calendar__get_event",
                "mcp__claude_ai_Google_Calendar__suggest_time"
            ]
        );
        assert_eq!(p.denied, ["mcp__claude_ai_Gmail", "WebSearch", "WebFetch"]);
        assert_eq!(p.sidekick_off, ["github"]);
        assert!(!p.tools.iter().any(|t| t.contains("GitHub") || t.contains("Gmail")));
    }

    #[test]
    fn an_added_manifest_becomes_a_server_tools_and_a_sync_step() {
        let mut cfg = Config::default();
        cfg.added_integrations.insert("intercom".into(), parse(&intercom()).unwrap());
        cfg.added_integrations.insert("acme".into(), {
            let mut m = parse(&with_connector()).unwrap();
            m.id = "acme".into();
            m.name = "Acme Desk".into();
            m.connect = Connect::Connector("Acme Desk".into());
            m.read_tools = vec!["*".into()];
            m
        });
        let p = plan(&cfg);
        assert_eq!(p.servers.len(), 1);
        assert_eq!(p.servers[0].0, "intercom");
        for want in ["mcp__intercom__search", "mcp__intercom__fetch", "mcp__claude_ai_Acme_Desk"] {
            assert!(p.allowed.iter().any(|a| a == want), "{want} allowed");
        }
        assert!(p.sync.iter().any(|s| s.starts_with("- Intercom: Find open conversations")
            && s.ends_with("source \"intercom\" and a link when there is one.")));
        assert!(p.sync.iter().any(|s| s.starts_with("- Acme Desk (if connected): ")));

        cfg.integrations.insert("intercom".into(), false);
        let p = plan(&cfg);
        assert!(p.servers.is_empty(), "a switched-off server isn't started");
        assert!(p.denied.contains(&"mcp__intercom".to_string()));
        assert!(!p.sync_names.contains(&"Intercom".to_string()));
    }

    #[test]
    fn custom_servers_are_integrations_with_no_tools_allowed() {
        let mut cfg = Config::default();
        cfg.mcp_servers
            .insert("fs".into(), McpServer::Stdio { command: "npx".into(), args: vec![], env: Default::default() });
        let p = plan(&cfg);
        assert_eq!(p.servers[0].0, "fs");
        assert!(!p.allowed.iter().any(|a| a.starts_with("mcp__fs")), "approved one by one in Settings");
        assert!(p
            .tools
            .contains(&"- fs: the user's own MCP server. Its tools are on the MCP server \"fs\".".to_string()));
        assert!(p.sync_names.contains(&"fs".to_string()));
        let e = entries(&cfg);
        assert_eq!(e.last().unwrap().origin, Origin::Server);
        let v = serde_json::to_value(&e[0]).unwrap();
        assert_eq!(
            (v["id"].as_str(), v["origin"].as_str(), v["on"].as_bool()),
            (Some("github"), Some("builtin"), Some(true))
        );
    }
}
