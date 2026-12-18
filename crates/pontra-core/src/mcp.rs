//! The website's tools, served to the agent over MCP (Streamable HTTP, JSON
//! responses only) on 127.0.0.1.
//!
//! One server serves every running task. Each task gets its own random bearer
//! token, and the token decides which tools exist: a tool whose ability is off
//! is never listed and cannot be called. Requests must also name a loopback
//! `Host`, which blocks DNS-rebinding attempts from web pages.

use std::collections::HashMap;
use std::sync::{Arc, Mutex};

use axum::Router;
use axum::body::Bytes;
use axum::extract::State;
use axum::http::{HeaderMap, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::post;
use futures_util::future::BoxFuture;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};

use crate::util::{eq_ct, random_token};

/// A tool as the website declared it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SiteTool {
    pub name: String,
    #[serde(default)]
    pub description: String,
    #[serde(default = "empty_schema")]
    pub input_schema: Value,
    pub ability: String,
    #[serde(default)]
    pub read_only: bool,
}

fn empty_schema() -> Value {
    json!({ "type": "object", "properties": {} })
}

/// The answer to one tool call, as the AI sees it.
pub struct ToolReply {
    pub text: String,
    pub is_error: bool,
}

/// Runs a tool for one task (forwards it to the page).
pub trait ToolRunner: Send + Sync + 'static {
    fn call(&self, tool: SiteTool, input: Value) -> BoxFuture<'static, ToolReply>;
}

struct Entry {
    tools: Vec<SiteTool>,
    runner: Arc<dyn ToolRunner>,
}

#[derive(Clone, Default)]
pub struct McpServer {
    tasks: Arc<Mutex<HashMap<String, Arc<Entry>>>>,
    port: Arc<Mutex<u16>>,
}

/// A task's access to the server. Dropping it removes the task's tools.
pub struct Registration {
    server: McpServer,
    pub token: String,
    pub url: String,
}

impl Drop for Registration {
    fn drop(&mut self) {
        self.server.tasks.lock().expect("lock").remove(&self.token);
    }
}

impl McpServer {
    pub async fn start() -> anyhow::Result<Self> {
        let server = McpServer::default();
        let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await?;
        *server.port.lock().expect("lock") = listener.local_addr()?.port();
        let router = Router::new().route("/mcp", post(handle).get(no_stream).delete(end_session)).with_state(server.clone());
        tokio::spawn(async move {
            if let Err(error) = axum::serve(listener, router).await {
                tracing::error!("the tool server stopped: {error}");
            }
        });
        Ok(server)
    }

    pub fn register(&self, tools: Vec<SiteTool>, runner: Arc<dyn ToolRunner>) -> Registration {
        let token = random_token();
        self.tasks.lock().expect("lock").insert(token.clone(), Arc::new(Entry { tools, runner }));
        let port = *self.port.lock().expect("lock");
        Registration { server: self.clone(), token, url: format!("http://127.0.0.1:{port}/mcp") }
    }

    fn entry(&self, headers: &HeaderMap) -> Option<Arc<Entry>> {
        let given = headers.get(header::AUTHORIZATION)?.to_str().ok()?.strip_prefix("Bearer ")?;
        let tasks = self.tasks.lock().expect("lock");
        tasks.iter().find(|(token, _)| eq_ct(token.as_bytes(), given.as_bytes())).map(|(_, entry)| entry.clone())
    }
}

fn loopback_host(headers: &HeaderMap) -> bool {
    let host = headers.get(header::HOST).and_then(|h| h.to_str().ok()).unwrap_or_default();
    let name = host.rsplit_once(':').map_or(host, |(name, _)| name);
    matches!(name, "127.0.0.1" | "localhost" | "[::1]")
}

async fn no_stream() -> StatusCode {
    StatusCode::METHOD_NOT_ALLOWED
}

async fn end_session() -> StatusCode {
    StatusCode::OK
}

async fn handle(State(server): State<McpServer>, headers: HeaderMap, body: Bytes) -> Response {
    if !loopback_host(&headers) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let Some(entry) = server.entry(&headers) else {
        return StatusCode::UNAUTHORIZED.into_response();
    };
    let Ok(message) = serde_json::from_slice::<Value>(&body) else {
        return rpc_error(Value::Null, -32700, "parse error").into_response();
    };
    let replies = match message {
        Value::Array(batch) => {
            let mut out = Vec::new();
            for item in batch {
                if let Some(reply) = answer(&entry, item).await {
                    out.push(reply);
                }
            }
            if out.is_empty() { None } else { Some(Value::Array(out)) }
        }
        single => answer(&entry, single).await,
    };
    match replies {
        Some(reply) => ([(header::CONTENT_TYPE, "application/json")], reply.to_string()).into_response(),
        None => StatusCode::ACCEPTED.into_response(),
    }
}

fn rpc_error(id: Value, code: i64, message: &str) -> (StatusCode, [(header::HeaderName, &'static str); 1], String) {
    let body = json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } });
    (StatusCode::OK, [(header::CONTENT_TYPE, "application/json")], body.to_string())
}

async fn answer(entry: &Entry, message: Value) -> Option<Value> {
    let method = message.get("method").and_then(Value::as_str)?.to_owned();
    let id = message.get("id").cloned();
    let id = id.filter(|id| !id.is_null())?; // notifications get no answer
    let params = message.get("params").cloned().unwrap_or(Value::Null);
    let result = match method.as_str() {
        "initialize" => Ok(json!({
            "protocolVersion": params.get("protocolVersion").and_then(Value::as_str).unwrap_or("2025-06-18"),
            "capabilities": { "tools": { "listChanged": false } },
            "serverInfo": { "name": "pontra", "version": env!("CARGO_PKG_VERSION") },
            "instructions": "These are the website's own tools. They are the only way to read or change anything on the website.",
        })),
        "ping" => Ok(json!({})),
        "tools/list" => Ok(json!({
            "tools": entry.tools.iter().map(|t| {
                let mut tool = json!({ "name": t.name, "description": t.description, "inputSchema": t.input_schema });
                if t.read_only {
                    tool["annotations"] = json!({ "readOnlyHint": true });
                }
                tool
            }).collect::<Vec<_>>(),
        })),
        "tools/call" => {
            let name = params.get("name").and_then(Value::as_str).unwrap_or_default();
            let input = params.get("arguments").cloned().unwrap_or_else(|| json!({}));
            match entry.tools.iter().find(|t| t.name == name) {
                // A tool whose ability is off does not exist, as far as the AI knows.
                None => Err((-32602, format!("Unknown tool: {name}"))),
                Some(tool) => {
                    let reply = entry.runner.call(tool.clone(), input).await;
                    Ok(json!({ "content": [{ "type": "text", "text": reply.text }], "isError": reply.is_error }))
                }
            }
        }
        _ => Err((-32601, format!("Method not found: {method}"))),
    };
    Some(match result {
        Ok(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }),
        Err((code, message)) => json!({ "jsonrpc": "2.0", "id": id, "error": { "code": code, "message": message } }),
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    struct Echo;
    impl ToolRunner for Echo {
        fn call(&self, tool: SiteTool, input: Value) -> BoxFuture<'static, ToolReply> {
            Box::pin(async move { ToolReply { text: format!("{}:{input}", tool.name), is_error: false } })
        }
    }

    fn tool(name: &str) -> SiteTool {
        SiteTool { name: name.into(), description: "d".into(), input_schema: empty_schema(), ability: "a".into(), read_only: true }
    }

    async fn post(url: &str, token: &str, body: Value) -> (u16, Value) {
        let response = reqwest::Client::new()
            .post(url)
            .bearer_auth(token)
            .header("Accept", "application/json, text/event-stream")
            .json(&body)
            .send()
            .await
            .unwrap();
        let status = response.status().as_u16();
        (status, response.json().await.unwrap_or(Value::Null))
    }

    #[tokio::test]
    async fn lists_and_calls_only_the_tasks_tools() {
        let server = McpServer::start().await.unwrap();
        let a = server.register(vec![tool("get_ticket")], Arc::new(Echo));
        let b = server.register(vec![tool("read_sheet")], Arc::new(Echo));

        let (_, list) = post(&a.url, &a.token, json!({"jsonrpc":"2.0","id":1,"method":"tools/list"})).await;
        assert_eq!(list.pointer("/result/tools/0/name"), Some(&json!("get_ticket")));
        assert_eq!(list.pointer("/result/tools/1"), None);

        let (_, call) = post(&a.url, &a.token, json!({"jsonrpc":"2.0","id":2,"method":"tools/call","params":{"name":"get_ticket","arguments":{"x":1}}})).await;
        assert_eq!(call.pointer("/result/content/0/text"), Some(&json!("get_ticket:{\"x\":1}")));

        let (_, other) = post(&a.url, &a.token, json!({"jsonrpc":"2.0","id":3,"method":"tools/call","params":{"name":"read_sheet"}})).await;
        assert!(other.get("error").is_some());

        let (status, _) = post(&a.url, "wrong", json!({"jsonrpc":"2.0","id":1,"method":"tools/list"})).await;
        assert_eq!(status, 401);

        let url = a.url.clone();
        let token = a.token.clone();
        drop(a);
        let (status, _) = post(&url, &token, json!({"jsonrpc":"2.0","id":1,"method":"tools/list"})).await;
        assert_eq!(status, 401);
        drop(b);
    }

    #[tokio::test]
    async fn notifications_get_202() {
        let server = McpServer::start().await.unwrap();
        let a = server.register(vec![], Arc::new(Echo));
        let (status, _) = post(&a.url, &a.token, json!({"jsonrpc":"2.0","method":"notifications/initialized"})).await;
        assert_eq!(status, 202);
    }
}
