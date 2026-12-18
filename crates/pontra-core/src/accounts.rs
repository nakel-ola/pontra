//! Who is signed in to each account, from the tool's own CLI.
//!
//! Pontra never reads a login token: it asks `claude auth status --json` or
//! `codex login status`, with the account's config folder.

use std::path::Path;

use serde::Deserialize;
use tokio::process::Command;

use crate::agent_command::cli_path;
use crate::store::Tool;

#[derive(Debug, Clone, Default, PartialEq, Eq)]
pub struct SignIn {
    pub signed_in: bool,
    pub email: Option<String>,
    /// For example `max` or `pro`.
    pub plan: Option<String>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ClaudeStatus {
    #[serde(default)]
    logged_in: bool,
    email: Option<String>,
    subscription_type: Option<String>,
}

pub fn parse_claude(json: &[u8]) -> Option<SignIn> {
    let status: ClaudeStatus = serde_json::from_slice(json).ok()?;
    Some(SignIn { signed_in: status.logged_in, email: status.email, plan: status.subscription_type })
}

pub fn parse_codex(text: &str) -> SignIn {
    let lower = text.to_ascii_lowercase();
    let signed_in = lower.contains("logged in") && !lower.contains("not logged in");
    let plan = if lower.contains("chatgpt") {
        Some("chatgpt".to_owned())
    } else if lower.contains("api key") {
        Some("api key".to_owned())
    } else {
        None
    };
    SignIn { signed_in, email: None, plan }
}

/// Asks the tool who is signed in. `None` when the tool is missing or fails.
pub async fn status(tool: Tool, home: Option<&Path>) -> Option<SignIn> {
    let cli = cli_path(tool)?;
    let mut command = Command::new(cli);
    match tool {
        Tool::Claude => {
            command.args(["auth", "status", "--json"]);
            if let Some(home) = home {
                command.env("CLAUDE_CONFIG_DIR", home);
            }
        }
        Tool::Codex => {
            command.args(["login", "status"]);
            if let Some(home) = home {
                command.env("CODEX_HOME", home);
            }
        }
    }
    let output = command.kill_on_drop(true).output().await.ok()?;
    match tool {
        Tool::Claude => parse_claude(&output.stdout),
        Tool::Codex => {
            let mut text = String::from_utf8_lossy(&output.stdout).into_owned();
            text.push_str(&String::from_utf8_lossy(&output.stderr));
            Some(parse_codex(&text))
        }
    }
}

/// The installed version, such as `2.1.352`.
pub async fn version(tool: Tool) -> Option<String> {
    let output = Command::new(cli_path(tool)?).arg("--version").kill_on_drop(true).output().await.ok()?;
    let text = String::from_utf8_lossy(&output.stdout);
    text.split_whitespace().find(|w| w.chars().next().is_some_and(|c| c.is_ascii_digit())).map(str::to_owned)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_claude_status() {
        let json = br#"{"loggedIn":true,"email":"a@contoso.com","subscriptionType":"max","orgId":"x"}"#;
        assert_eq!(
            parse_claude(json),
            Some(SignIn { signed_in: true, email: Some("a@contoso.com".into()), plan: Some("max".into()) })
        );
        assert!(!parse_claude(br#"{"loggedIn":false}"#).unwrap().signed_in);
    }

    #[test]
    fn reads_codex_status() {
        assert!(parse_codex("Logged in using ChatGPT").signed_in);
        assert!(!parse_codex("Not logged in").signed_in);
    }
}
