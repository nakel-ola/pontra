//! Messages between `@pontra/web` and Pontra, over the WebSocket at `/v1/ws`.
//!
//! Every message is a JSON object with a `t` field. Calls carry an `id` and
//! get one `reply`; tasks stream `task` events and end with `task.end`.

use serde::{Deserialize, Serialize};
use serde_json::Value;

use crate::mcp::SiteTool;
use crate::store::{Ability, StartedBy};

/// The protocol this Pontra speaks, and the oldest it still supports.
pub const PROTOCOL: u32 = 1;
pub const OLDEST_PROTOCOL: u32 = 1;
/// The largest `context` a task may carry.
pub const MAX_CONTEXT_BYTES: usize = 256 * 1024;
pub const MAX_PROMPT_CHARS: usize = 100_000;
pub const MAX_TOOLS: usize = 64;
/// The largest message the socket accepts.
pub const MAX_MESSAGE_BYTES: usize = 1024 * 1024;

#[derive(Debug, Clone, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct AppInfo {
    pub name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub icon: Option<String>,
}

#[derive(Debug, Clone, Deserialize)]
#[serde(tag = "t")]
pub enum ClientMessage {
    #[serde(rename = "hello", rename_all = "camelCase")]
    Hello {
        protocol: u32,
        #[serde(default)]
        package: String,
        #[serde(default)]
        token: Option<String>,
        app: AppInfo,
        #[serde(default)]
        abilities: Vec<Ability>,
        #[serde(default)]
        run_on_its_own: bool,
    },
    #[serde(rename = "pair")]
    Pair { id: u64 },
    #[serde(rename = "pair.cancel")]
    PairCancel,
    #[serde(rename = "reconnect")]
    Reconnect { id: u64 },
    #[serde(rename = "models")]
    Models { id: u64 },
    #[serde(rename = "select")]
    Select { id: u64, account: String, model: String },
    #[serde(rename = "disconnect")]
    Disconnect { id: u64 },
    #[serde(rename = "run", rename_all = "camelCase")]
    Run {
        id: u64,
        task: String,
        prompt: String,
        #[serde(default)]
        context: Option<Value>,
        #[serde(default)]
        tools: Vec<SiteTool>,
        started_by: StartedBy,
    },
    #[serde(rename = "stop")]
    Stop { task: String },
    #[serde(rename = "tool.result")]
    ToolResult {
        task: String,
        call: String,
        ok: bool,
        #[serde(default)]
        output: Value,
        #[serde(default)]
        error: Option<String>,
    },
    #[serde(rename = "ping")]
    Ping,
}

/// A stable error code from the spec's Errors table.
#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct WireError {
    pub code: &'static str,
    pub message: String,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<&'static str>,
    #[serde(flatten, skip_serializing_if = "Option::is_none")]
    pub extra: Option<Value>,
}

impl WireError {
    pub fn new(code: &'static str, message: impl Into<String>) -> Self {
        Self { code, message: message.into(), reason: None, extra: None }
    }

    pub fn with_reason(mut self, reason: &'static str) -> Self {
        self.reason = Some(reason);
        self
    }

    pub fn with_extra(mut self, extra: Value) -> Self {
        self.extra = Some(extra);
        self
    }
}

/// The ten connection states the package reports.
#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "kebab-case")]
pub enum ConnState {
    NotConnected,
    Pairing,
    AwaitingApproval,
    Connected,
    Running,
    Offline,
    Limit,
    Revoked,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize)]
pub struct StateInfo {
    pub state: ConnState,
    #[serde(skip_serializing_if = "Option::is_none")]
    pub reason: Option<&'static str>,
}

impl StateInfo {
    pub fn new(state: ConnState) -> Self {
        Self { state, reason: None }
    }

    pub fn because(state: ConnState, reason: &'static str) -> Self {
        Self { state, reason: Some(reason) }
    }
}
