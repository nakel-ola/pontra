//! One agent session: the person's Claude Code or Codex, started through its
//! ACP adapter, locked down to the website's tools.

use std::process::Stdio;
use std::sync::Arc;

use anyhow::{Context, bail};
use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, BufReader};
use tokio::process::{Child, Command};
use tokio::sync::mpsc;

use crate::acp::{Connection, Incoming, RpcError};
use crate::agent_command::AgentCommand;
use crate::permissions;
use crate::store::{ModelInfo, Tool};
use crate::turn::TurnOutcome;

/// What the agent reports while it works.
#[derive(Debug, Clone, PartialEq)]
pub enum AgentEvent {
    Text(String),
    Thought(String),
    /// Pontra refused a tool the agent asked for (see [`permissions`]).
    ToolRefused { tool: Option<String> },
}

/// Where the website's tools are served for this session.
#[derive(Debug, Clone)]
pub struct McpAccess {
    pub url: String,
    pub token: String,
}

pub struct SessionOptions<'a> {
    pub tool: Tool,
    pub system_prompt: &'a str,
    pub mcp: &'a McpAccess,
    /// Tool names to pre-approve, without the MCP prefix.
    pub tools: &'a [String],
    pub model: &'a str,
}

pub struct AgentSession {
    conn: Arc<Connection>,
    session_id: String,
    events: mpsc::UnboundedReceiver<AgentEvent>,
    stderr: Arc<std::sync::Mutex<Vec<String>>>,
    /// The models the agent offers, when it says.
    pub models: Vec<ModelInfo>,
    pub current_model: Option<String>,
    _child: Child,
    _workdir: tempfile::TempDir,
}

impl AgentSession {
    pub async fn start(command: &AgentCommand, options: SessionOptions<'_>) -> anyhow::Result<Self> {
        // An empty folder: the agent never runs in a home or project folder.
        let workdir = tempfile::Builder::new().prefix("pontra-task-").tempdir()?;
        let mut child = Command::new(&command.program)
            .args(&command.args)
            .envs(command.env.iter().map(|(k, v)| (k, v)))
            .current_dir(workdir.path())
            .stdin(Stdio::piped())
            .stdout(Stdio::piped())
            .stderr(Stdio::piped())
            .kill_on_drop(true)
            .spawn()
            .with_context(|| format!("cannot start the agent: {:?}", command.program))?;

        let stdin = child.stdin.take().context("agent stdin")?;
        let stdout = child.stdout.take().context("agent stdout")?;
        let stderr_lines = Arc::new(std::sync::Mutex::new(Vec::new()));
        if let Some(stderr) = child.stderr.take() {
            let keep = stderr_lines.clone();
            tokio::spawn(async move {
                let mut lines = BufReader::new(stderr).lines();
                while let Ok(Some(line)) = lines.next_line().await {
                    tracing::debug!(target: "agent", "{line}");
                    let mut keep = keep.lock().expect("lock");
                    keep.push(line);
                    let excess = keep.len().saturating_sub(40);
                    keep.drain(..excess);
                }
            });
        }

        let (conn, incoming) = Connection::start(stdout, stdin);
        let init = conn.request("initialize", initialize_params()).await.context("the agent did not start")?;
        let version = init.get("protocolVersion").and_then(Value::as_u64);
        if version != Some(1) {
            bail!("the agent speaks ACP version {version:?}; Pontra needs version 1");
        }

        let cwd = workdir.path().to_str().context("temp folder path is not UTF-8")?;
        let session = conn.request("session/new", session_params(cwd, &options)).await?;
        let session_id = session
            .get("sessionId")
            .and_then(Value::as_str)
            .context("session/new returned no sessionId")?
            .to_owned();
        let models = read_models(&session);
        let model_option = model_config_option(&session);
        let mut current_model = model_option
            .as_ref()
            .and_then(|o| o.get("currentValue"))
            .or_else(|| session.pointer("/models/currentModelId"))
            .and_then(Value::as_str)
            .map(str::to_owned);

        let (events_tx, events) = mpsc::unbounded_channel();
        tokio::spawn(dispatch(conn.clone(), incoming, events_tx));

        if let Some(wanted) = pick_model(&models, options.model)
            && current_model.as_deref() != Some(wanted.as_str())
        {
            // Newer adapters pick the model through a config option; older ones
            // through the unstable `session/set_model`.
            let set = match &model_option {
                Some(option) => {
                    let config_id = option.get("id").and_then(Value::as_str).unwrap_or("model");
                    conn.request("session/set_config_option", json!({ "sessionId": session_id, "configId": config_id, "value": wanted }))
                        .await
                }
                None => conn.request("session/set_model", json!({ "sessionId": session_id, "modelId": wanted })).await,
            };
            match set {
                Ok(_) => current_model = Some(wanted),
                Err(error) => tracing::warn!("cannot pick model {wanted}: {error}"),
            }
        }
        Ok(Self { conn, session_id, events, stderr: stderr_lines, models, current_model, _child: child, _workdir: workdir })
    }

    /// Sends one prompt and reports events until the turn ends.
    pub async fn prompt(&mut self, text: &str, mut on_event: impl FnMut(AgentEvent)) -> Result<TurnOutcome, RpcError> {
        let params = json!({
            "sessionId": self.session_id,
            "prompt": [{ "type": "text", "text": text }],
        });
        let conn = self.conn.clone();
        let turn = conn.request("session/prompt", params);
        tokio::pin!(turn);
        let result = loop {
            tokio::select! {
                result = &mut turn => break result,
                Some(event) = self.events.recv() => on_event(event),
            }
        };
        while let Ok(event) = self.events.try_recv() {
            on_event(event);
        }
        result.map(|r| TurnOutcome::from_response(&r))
    }

    /// The agent's last lines of error output, for diagnosing a failure.
    pub fn recent_stderr(&self) -> String {
        self.stderr.lock().expect("lock").join("\n")
    }

    pub fn canceller(&self) -> Canceller {
        Canceller { conn: self.conn.clone(), session_id: self.session_id.clone() }
    }
}

#[derive(Clone)]
pub struct Canceller {
    conn: Arc<Connection>,
    session_id: String,
}

impl Canceller {
    pub async fn cancel(&self) -> std::io::Result<()> {
        self.conn.notify("session/cancel", json!({ "sessionId": self.session_id })).await
    }
}

/// Matches the website's model choice to what the agent offers: an exact id,
/// or an alias like `opus` contained in the id or name.
fn pick_model(models: &[ModelInfo], wanted: &str) -> Option<String> {
    if wanted.is_empty() || wanted == "default" {
        return None;
    }
    if models.is_empty() {
        return Some(wanted.to_owned());
    }
    let lower = wanted.to_ascii_lowercase();
    models
        .iter()
        .find(|m| m.id == wanted)
        .or_else(|| models.iter().find(|m| m.id.to_ascii_lowercase().contains(&lower) || m.label.to_ascii_lowercase().contains(&lower)))
        .map(|m| m.id.clone())
}

/// The session's model option (`configOptions` entry with category "model").
fn model_config_option(session: &Value) -> Option<Value> {
    session
        .get("configOptions")?
        .as_array()?
        .iter()
        .find(|o| o.get("category").and_then(Value::as_str) == Some("model") || o.get("id").and_then(Value::as_str) == Some("model"))
        .cloned()
}

fn read_models(session: &Value) -> Vec<ModelInfo> {
    if let Some(option) = model_config_option(session) {
        let list: Vec<ModelInfo> = option
            .get("options")
            .and_then(Value::as_array)
            .into_iter()
            .flatten()
            .filter_map(|m| {
                Some(ModelInfo {
                    id: m.get("value")?.as_str()?.to_owned(),
                    label: m.get("name").and_then(Value::as_str).unwrap_or_default().to_owned(),
                    note: m.get("description").and_then(Value::as_str).map(str::to_owned),
                })
            })
            .collect();
        if !list.is_empty() {
            return list;
        }
    }
    session
        .pointer("/models/availableModels")
        .and_then(Value::as_array)
        .into_iter()
        .flatten()
        .filter_map(|m| {
            Some(ModelInfo {
                id: m.get("modelId")?.as_str()?.to_owned(),
                label: m.get("name").and_then(Value::as_str).unwrap_or_default().to_owned(),
                note: m.get("description").and_then(Value::as_str).map(str::to_owned),
            })
        })
        .collect()
}

fn initialize_params() -> Value {
    json!({
        "protocolVersion": 1,
        // No file system and no terminal: the agent gets nothing on the computer.
        "clientCapabilities": {
            "fs": { "readTextFile": false, "writeTextFile": false },
            "terminal": false,
        },
        "clientInfo": { "name": "pontra", "version": env!("CARGO_PKG_VERSION") },
    })
}

fn session_params(cwd: &str, options: &SessionOptions<'_>) -> Value {
    let allowed: Vec<String> = options.tools.iter().map(|tool| format!("{}{tool}", permissions::TOOL_PREFIX)).collect();
    let mut params = json!({
        "cwd": cwd,
        "mcpServers": [{
            "type": "http",
            "name": "pontra",
            "url": options.mcp.url,
            "headers": [{ "name": "Authorization", "value": format!("Bearer {}", options.mcp.token) }],
        }],
    });
    match options.tool {
        Tool::Claude => {
            // Replaces the coding persona with Pontra's prompt.
            params["systemPrompt"] = json!({ "mode": "override", "content": [{ "type": "text", "text": options.system_prompt }] });
            params["_meta"] = json!({
                "systemPrompt": options.system_prompt,
                "claudeCode": {
                    "options": {
                        // No built-in tools: no shell, files, web, or subagents.
                        "tools": [],
                        // Ignore the person's own settings, CLAUDE.md, hooks and MCP servers.
                        "settingSources": [],
                        "strictMcpConfig": true,
                        // No transcript in ~/.claude/projects: task content stays out of it.
                        "persistSession": false,
                        "allowedTools": allowed,
                    },
                },
            });
        }
        Tool::Codex => {
            params["_meta"] = json!({ "systemPrompt": options.system_prompt });
        }
    }
    params
}

async fn dispatch(conn: Arc<Connection>, mut incoming: mpsc::UnboundedReceiver<Incoming>, events: mpsc::UnboundedSender<AgentEvent>) {
    while let Some(message) = incoming.recv().await {
        match message {
            Incoming::Notification { method, params } if method == "session/update" => {
                if let Some(event) = to_event(&params) {
                    let _ = events.send(event);
                }
            }
            Incoming::Notification { method, .. } => {
                tracing::debug!(target: "acp", "ignored notification {method}");
            }
            Incoming::Request { id, method, params } if method == "session/request_permission" => {
                if !permissions::is_allowed(&params) {
                    let tool = permissions::tool_name(&params).map(str::to_owned);
                    tracing::warn!(target: "acp", "refused tool {tool:?}: {params}");
                    let _ = events.send(AgentEvent::ToolRefused { tool });
                }
                let _ = conn.respond(id, Ok(permissions::decide(&params))).await;
            }
            Incoming::Request { id, method, .. } => {
                // fs/*, terminal/* and anything else: Pontra offers none of them.
                tracing::warn!(target: "acp", "refused agent request {method}");
                let _ = conn.respond(id, Err(RpcError::method_not_found(&method))).await;
            }
        }
    }
}

fn to_event(params: &Value) -> Option<AgentEvent> {
    let update = params.get("update")?;
    let text = || update.pointer("/content/text").and_then(Value::as_str).map(str::to_owned);
    match update.get("sessionUpdate")?.as_str()? {
        "agent_message_chunk" => text().map(AgentEvent::Text),
        "agent_thought_chunk" => text().map(AgentEvent::Thought),
        _ => None,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn model(id: &str, label: &str) -> ModelInfo {
        ModelInfo { id: id.into(), label: label.into(), note: None }
    }

    #[test]
    fn maps_message_chunks() {
        let chunk = json!({ "update": { "sessionUpdate": "agent_message_chunk", "content": { "type": "text", "text": "Hi" } } });
        assert_eq!(to_event(&chunk), Some(AgentEvent::Text("Hi".into())));
        let plan = json!({ "update": { "sessionUpdate": "plan", "entries": [] } });
        assert_eq!(to_event(&plan), None);
    }

    #[test]
    fn picks_models_by_alias() {
        let models = [model("default", "Default (recommended)"), model("opus", "Opus"), model("claude-haiku-4-5", "Haiku")];
        assert_eq!(pick_model(&models, "opus").as_deref(), Some("opus"));
        assert_eq!(pick_model(&models, "haiku").as_deref(), Some("claude-haiku-4-5"));
        assert_eq!(pick_model(&models, "gpt"), None);
        assert_eq!(pick_model(&[], "sonnet").as_deref(), Some("sonnet"));
    }

    #[test]
    fn claude_sessions_have_no_built_in_tools() {
        let mcp = McpAccess { url: "http://127.0.0.1:1/mcp".into(), token: "t".into() };
        let tools = vec!["get_ticket".to_owned()];
        let params = session_params("/tmp/x", &SessionOptions { tool: Tool::Claude, system_prompt: "p", mcp: &mcp, tools: &tools, model: "opus" });
        assert_eq!(params.pointer("/_meta/claudeCode/options/tools"), Some(&json!([])));
        assert_eq!(params.pointer("/_meta/claudeCode/options/allowedTools/0"), Some(&json!("mcp__pontra__get_ticket")));
    }
}
