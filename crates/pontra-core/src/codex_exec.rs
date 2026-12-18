//! Codex runs through the person's own `codex` CLI: `codex exec --json`, one
//! process per task.
//!
//! Why not an ACP adapter: the adapters bundle their own copy of Codex, and
//! OpenAI offers a ChatGPT account only the models its client version knows.
//! An adapter behind the installed CLI gets "model not supported". The CLI the
//! person keeps updated always has their models.
//!
//! What Codex may do is set by the home folder Pontra prepares
//! ([`crate::agent_command::codex_run_home`]): no shell, no file edits, no web,
//! no apps, plugins, hooks or skills, and only Pontra's MCP server for this task.

use std::collections::VecDeque;
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::{Arc, Mutex};

use anyhow::Context;
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncWriteExt, BufReader};
use tokio::process::Command;
use tokio::sync::Notify;

use crate::acp::RpcError;
use crate::agent::{AgentEvent, McpAccess};
use crate::agent_command::{cli_path, codex_login_home};
use crate::store::{ModelInfo, Tool};
use crate::turn::{TurnOutcome, Usage};

const STDERR_LINES: usize = 40;
pub const MCP_TOKEN_ENV: &str = "PONTRA_MCP_TOKEN";

/// The models this account may use, from the cache Codex keeps in its login
/// folder (`models_cache.json`, entries marked `list`).
pub fn account_models(home: Option<&Path>) -> Vec<ModelInfo> {
    let Some(path) = codex_login_home(home).map(|h| h.join("models_cache.json")) else { return vec![] };
    let Ok(text) = std::fs::read_to_string(path) else { return vec![] };
    parse_models_cache(&text)
}

fn parse_models_cache(text: &str) -> Vec<ModelInfo> {
    let Ok(value) = serde_json::from_str::<Value>(text) else { return vec![] };
    let mut models: Vec<(i64, ModelInfo)> = value
        .get("models")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter(|m| m.get("visibility").and_then(Value::as_str) == Some("list"))
        .filter_map(|m| {
            let id = m.get("slug")?.as_str()?.to_owned();
            Some((
                m.get("priority").and_then(Value::as_i64).unwrap_or(i64::MAX),
                ModelInfo {
                    label: m.get("display_name").and_then(Value::as_str).unwrap_or(&id).to_owned(),
                    note: m.get("description").and_then(Value::as_str).map(str::to_owned),
                    id,
                },
            ))
        })
        .collect();
    models.sort_by_key(|(priority, _)| *priority);
    models.into_iter().map(|(_, m)| m).collect()
}

/// One Codex task.
pub struct CodexSession {
    run_home: PathBuf,
    system_prompt: String,
    mcp: McpAccess,
    pub models: Vec<ModelInfo>,
    pub current_model: Option<String>,
    stderr: Arc<Mutex<VecDeque<String>>>,
    cancel: Arc<Notify>,
}

impl CodexSession {
    pub fn start(run_home: PathBuf, login_home: Option<&Path>, system_prompt: &str, mcp: &McpAccess, wanted: &str) -> anyhow::Result<Self> {
        cli_path(Tool::Codex).context("Codex is not installed")?;
        let models = account_models(login_home);
        let current_model = pick(&models, wanted);
        Ok(Self {
            run_home,
            system_prompt: system_prompt.to_owned(),
            mcp: mcp.clone(),
            models,
            current_model,
            stderr: Arc::default(),
            cancel: Arc::new(Notify::new()),
        })
    }

    pub fn canceller(&self) -> Arc<Notify> {
        self.cancel.clone()
    }

    pub fn recent_stderr(&self) -> String {
        self.stderr.lock().expect("lock").iter().cloned().collect::<Vec<_>>().join("\n")
    }

    pub async fn prompt(&mut self, text: &str, mut on_event: impl FnMut(AgentEvent)) -> Result<TurnOutcome, RpcError> {
        let fail = |message: String| RpcError { code: -32603, message, data: None };
        let workdir = tempfile::Builder::new().prefix("pontra-task-").tempdir().map_err(|e| fail(e.to_string()))?;
        let mut command = Command::new(cli_path(Tool::Codex).ok_or_else(|| fail("Codex is not installed".into()))?);
        command
            .args(["exec", "--json", "--skip-git-repo-check", "--ephemeral"])
            .args(self.current_model.iter().flat_map(|m| ["-m".to_owned(), m.clone()]))
            .args(["-c", &format!("developer_instructions={}", toml_string(&self.system_prompt))])
            .args(["-c", &format!("mcp_servers.pontra.url={}", toml_string(&self.mcp.url))])
            .args(["-c", &format!("mcp_servers.pontra.bearer_token_env_var={}", toml_string(MCP_TOKEN_ENV))])
            // Pontra asks the person itself ("Ask me before it does anything"),
            // so Codex must not wait for an approval nobody can give.
            .args(["-c", "mcp_servers.pontra.default_tools_approval_mode=\"approve\""])
            .args(["-c", "mcp_servers.pontra.startup_timeout_sec=15"])
            .args(["-c", "mcp_servers.pontra.tool_timeout_sec=300"])
            .arg("-")
            .current_dir(workdir.path())
            .env("CODEX_HOME", &self.run_home)
            .env(MCP_TOKEN_ENV, &self.mcp.token)
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true);
        let mut child = command.spawn().map_err(|e| fail(format!("cannot start Codex: {e}")))?;

        let mut stdin = child.stdin.take().expect("piped");
        let prompt = text.to_owned();
        tokio::spawn(async move {
            let _ = stdin.write_all(prompt.as_bytes()).await;
            let _ = stdin.shutdown().await;
        });
        let stderr_pipe = child.stderr.take().expect("piped");
        let stderr = self.stderr.clone();
        tokio::spawn(async move {
            let mut lines = BufReader::new(stderr_pipe).lines();
            while let Ok(Some(line)) = lines.next_line().await {
                let mut buffer = stderr.lock().expect("lock");
                if buffer.len() == STDERR_LINES {
                    buffer.pop_front();
                }
                buffer.push_back(line);
            }
        });

        let mut lines = BufReader::new(child.stdout.take().expect("piped")).lines();
        let mut usage = None;
        let mut error: Option<String> = None;
        let mut wrote_text = false;
        let mut cancelled = false;
        loop {
            tokio::select! {
                line = lines.next_line() => {
                    let Ok(Some(line)) = line else { break };
                    let Ok(event) = serde_json::from_str::<Value>(&line) else { continue };
                    match read_event(&event) {
                        Event::Text(message) => {
                            let delta = if wrote_text { format!("\n\n{message}") } else { message };
                            wrote_text = true;
                            on_event(AgentEvent::Text(delta));
                        }
                        Event::Done(used) => usage = Some(used),
                        Event::Failed(message) => error = Some(message),
                        Event::Other => {}
                    }
                }
                _ = self.cancel.notified() => {
                    cancelled = true;
                    let _ = child.start_kill();
                    break;
                }
            }
        }
        let _ = child.wait().await;
        if cancelled {
            return Ok(TurnOutcome { stop_reason: "cancelled".into(), usage });
        }
        match (usage, error) {
            (Some(usage), _) => Ok(TurnOutcome { stop_reason: "end_turn".into(), usage: Some(usage) }),
            (None, Some(message)) => Err(RpcError { code: -32603, message, data: None }),
            (None, None) => Err(fail(format!("Codex stopped without an answer. {}", self.recent_stderr().lines().last().unwrap_or_default()))),
        }
    }
}

enum Event {
    Text(String),
    Done(Usage),
    Failed(String),
    Other,
}

fn read_event(event: &Value) -> Event {
    match event.get("type").and_then(Value::as_str) {
        Some("item.completed") => {
            let item = &event["item"];
            match item.get("type").and_then(Value::as_str) {
                Some("agent_message") => item.get("text").and_then(Value::as_str).map_or(Event::Other, |t| Event::Text(t.to_owned())),
                _ => Event::Other,
            }
        }
        Some("turn.completed") => {
            let u = &event["usage"];
            let n = |k: &str| u.get(k).and_then(Value::as_u64).unwrap_or(0);
            let input = n("input_tokens");
            let output = n("output_tokens");
            Event::Done(Usage {
                input_tokens: input,
                output_tokens: output,
                cached_read_tokens: n("cached_input_tokens"),
                cached_write_tokens: n("cache_write_input_tokens"),
                total_tokens: input + output,
            })
        }
        Some("turn.failed") => Event::Failed(error_text(&event["error"])),
        Some("error") => Event::Failed(error_text(event)),
        _ => Event::Other,
    }
}

fn error_text(value: &Value) -> String {
    let message = value.get("message").and_then(Value::as_str).unwrap_or("Codex failed");
    // Codex wraps the API's JSON error in the message; keep the useful part.
    match serde_json::from_str::<Value>(message) {
        Ok(inner) => inner.pointer("/error/message").and_then(Value::as_str).map_or_else(
            || message.to_owned(),
            |m| {
                let code = inner.pointer("/error/code").and_then(Value::as_str).unwrap_or_default();
                format!("{m} ({code})")
            },
        ),
        Err(_) => message.to_owned(),
    }
}

/// The model to pass to `-m`: the one asked for, else the account's first.
fn pick(models: &[ModelInfo], wanted: &str) -> Option<String> {
    let lower = wanted.to_ascii_lowercase();
    if !wanted.is_empty() && wanted != "default" {
        if let Some(m) = models.iter().find(|m| m.id == wanted || m.id.to_ascii_lowercase().contains(&lower)) {
            return Some(m.id.clone());
        }
        if models.is_empty() {
            return Some(wanted.to_owned());
        }
    }
    models.first().map(|m| m.id.clone())
}

/// A TOML basic string. JSON's escapes are valid TOML.
fn toml_string(s: &str) -> String {
    json!(s).to_string()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn reads_the_models_this_account_may_use() {
        let cache = r#"{"models":[
            {"slug":"gpt-reserve","visibility":"hide","priority":1},
            {"slug":"gpt-5.6-luna","display_name":"GPT-5.6-Luna","visibility":"list","priority":4,"description":"Legacy"},
            {"slug":"gpt-6-luna","display_name":"GPT-6-Luna","visibility":"list","priority":2}
        ]}"#;
        let models = parse_models_cache(cache);
        assert_eq!(models.iter().map(|m| m.id.as_str()).collect::<Vec<_>>(), ["gpt-6-luna", "gpt-5.6-luna"]);
        assert_eq!(pick(&models, "default").as_deref(), Some("gpt-6-luna"));
        assert_eq!(pick(&models, "gpt-5.6-luna").as_deref(), Some("gpt-5.6-luna"));
        assert_eq!(pick(&models, "unknown").as_deref(), Some("gpt-6-luna"));
    }

    #[test]
    fn reads_codex_events() {
        let text = read_event(&json!({"type":"item.completed","item":{"type":"agent_message","text":"Hi"}}));
        assert!(matches!(text, Event::Text(t) if t == "Hi"));
        let done = read_event(&json!({"type":"turn.completed","usage":{"input_tokens":10,"output_tokens":5,"cached_input_tokens":4}}));
        assert!(matches!(done, Event::Done(u) if u.total_tokens == 15 && u.cached_read_tokens == 4));
        let failed = read_event(
            &json!({"type":"turn.failed","error":{"message":"{\"error\":{\"message\":\"The 'x' model is not supported\",\"code\":\"model_not_found\"}}"}}),
        );
        assert!(matches!(failed, Event::Failed(m) if m.contains("model_not_found")));
    }

    #[test]
    fn toml_strings_escape_quotes_and_newlines() {
        assert_eq!(toml_string("a \"b\"\nc"), r#""a \"b\"\nc""#);
    }
}
