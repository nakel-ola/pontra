//! A small JSON-RPC 2.0 connection over a child process's stdio, as the Agent
//! Client Protocol (ACP) uses it: one JSON message per line.
//!
//! The helper is the ACP *client*. It sends requests (`initialize`,
//! `session/new`, `session/prompt`), and it answers the requests the agent
//! sends back (`session/request_permission`).

use std::collections::HashMap;
use std::sync::Arc;
use std::sync::atomic::{AtomicU64, Ordering};

use serde_json::{Value, json};
use tokio::io::{AsyncBufReadExt, AsyncRead, AsyncWrite, AsyncWriteExt, BufReader};
use tokio::sync::{Mutex, mpsc, oneshot};

/// A JSON-RPC error object.
#[derive(Debug, Clone, thiserror::Error)]
#[error("JSON-RPC error {code}: {message}")]
pub struct RpcError {
    pub code: i64,
    pub message: String,
    pub data: Option<Value>,
}

impl RpcError {
    pub const METHOD_NOT_FOUND: i64 = -32601;

    pub fn method_not_found(method: &str) -> Self {
        Self {
            code: Self::METHOD_NOT_FOUND,
            message: format!("method not supported by Pontra: {method}"),
            data: None,
        }
    }

    fn connection_closed() -> Self {
        Self {
            code: -32000,
            message: "agent connection closed".into(),
            data: None,
        }
    }
}

/// A message the agent sent that is not a response to one of ours.
#[derive(Debug, Clone)]
pub enum Incoming {
    Notification {
        method: String,
        params: Value,
    },
    Request {
        id: Value,
        method: String,
        params: Value,
    },
}

type Pending = Arc<Mutex<HashMap<u64, oneshot::Sender<Result<Value, RpcError>>>>>;

pub struct Connection {
    writer: Mutex<Box<dyn AsyncWrite + Send + Unpin>>,
    pending: Pending,
    next_id: AtomicU64,
}

impl Connection {
    /// Starts reading `reader` in the background. Messages that are not
    /// responses arrive on the returned channel.
    pub fn start(
        reader: impl AsyncRead + Send + Unpin + 'static,
        writer: impl AsyncWrite + Send + Unpin + 'static,
    ) -> (Arc<Self>, mpsc::UnboundedReceiver<Incoming>) {
        let pending: Pending = Arc::default();
        let (tx, rx) = mpsc::unbounded_channel();
        let conn = Arc::new(Self {
            writer: Mutex::new(Box::new(writer)),
            pending: pending.clone(),
            next_id: AtomicU64::new(1),
        });
        tokio::spawn(read_loop(reader, pending, tx));
        (conn, rx)
    }

    pub async fn request(&self, method: &str, params: Value) -> Result<Value, RpcError> {
        let id = self.next_id.fetch_add(1, Ordering::Relaxed);
        let (tx, rx) = oneshot::channel();
        self.pending.lock().await.insert(id, tx);
        let message = json!({ "jsonrpc": "2.0", "id": id, "method": method, "params": params });
        if self.send(&message).await.is_err() {
            self.pending.lock().await.remove(&id);
            return Err(RpcError::connection_closed());
        }
        rx.await
            .unwrap_or_else(|_| Err(RpcError::connection_closed()))
    }

    pub async fn notify(&self, method: &str, params: Value) -> std::io::Result<()> {
        self.send(&json!({ "jsonrpc": "2.0", "method": method, "params": params }))
            .await
    }

    pub async fn respond(&self, id: Value, result: Result<Value, RpcError>) -> std::io::Result<()> {
        let message = match result {
            Ok(result) => json!({ "jsonrpc": "2.0", "id": id, "result": result }),
            Err(error) => json!({
                "jsonrpc": "2.0",
                "id": id,
                "error": { "code": error.code, "message": error.message, "data": error.data },
            }),
        };
        self.send(&message).await
    }

    async fn send(&self, message: &Value) -> std::io::Result<()> {
        let mut line = serde_json::to_vec(message)?;
        line.push(b'\n');
        let mut writer = self.writer.lock().await;
        writer.write_all(&line).await?;
        writer.flush().await
    }
}

async fn read_loop(
    reader: impl AsyncRead + Unpin,
    pending: Pending,
    tx: mpsc::UnboundedSender<Incoming>,
) {
    let mut lines = BufReader::new(reader).lines();
    while let Ok(Some(line)) = lines.next_line().await {
        let line = line.trim();
        if line.is_empty() {
            continue;
        }
        let Ok(message) = serde_json::from_str::<Value>(line) else {
            tracing::debug!(target: "acp", "ignored a line that is not JSON: {line}");
            continue;
        };
        match classify(message) {
            Classified::Response { id, result } => {
                if let Some(waiter) = pending.lock().await.remove(&id) {
                    let _ = waiter.send(result);
                }
            }
            Classified::Incoming(incoming) => {
                let _ = tx.send(incoming);
            }
            Classified::Invalid(message) => {
                tracing::debug!(target: "acp", "ignored an invalid message: {message}");
            }
        }
    }
    // The agent closed its stdout: nobody will answer the open requests.
    for (_, waiter) in pending.lock().await.drain() {
        let _ = waiter.send(Err(RpcError::connection_closed()));
    }
}

enum Classified {
    Response {
        id: u64,
        result: Result<Value, RpcError>,
    },
    Incoming(Incoming),
    Invalid(Value),
}

fn classify(mut message: Value) -> Classified {
    let method = message
        .get("method")
        .and_then(Value::as_str)
        .map(str::to_owned);
    let id = message.get_mut("id").map(Value::take);
    let params = message
        .get_mut("params")
        .map(Value::take)
        .unwrap_or(Value::Null);
    match (method, id) {
        (Some(method), Some(id)) if !id.is_null() => {
            Classified::Incoming(Incoming::Request { id, method, params })
        }
        (Some(method), _) => Classified::Incoming(Incoming::Notification { method, params }),
        (None, Some(Value::Number(n))) if n.as_u64().is_some() => {
            let id = n.as_u64().unwrap_or_default();
            let result = match message.get_mut("error").map(Value::take) {
                Some(error) => Err(RpcError {
                    code: error.get("code").and_then(Value::as_i64).unwrap_or(-32603),
                    message: error
                        .get("message")
                        .and_then(Value::as_str)
                        .unwrap_or("unknown error")
                        .to_owned(),
                    data: error.get("data").cloned(),
                }),
                None => Ok(message
                    .get_mut("result")
                    .map(Value::take)
                    .unwrap_or(Value::Null)),
            };
            Classified::Response { id, result }
        }
        _ => Classified::Invalid(message),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[tokio::test]
    async fn matches_responses_and_forwards_agent_messages() {
        let (client_side, agent_side) = tokio::io::duplex(4096);
        let (client_read, client_write) = tokio::io::split(client_side);
        let (agent_read, mut agent_write) = tokio::io::split(agent_side);
        let (conn, mut incoming) = Connection::start(client_read, client_write);

        let agent = tokio::spawn(async move {
            let mut lines = BufReader::new(agent_read).lines();
            let request: Value =
                serde_json::from_str(&lines.next_line().await.unwrap().unwrap()).unwrap();
            assert_eq!(request["method"], "initialize");
            let id = request["id"].clone();
            let out = format!(
                "{}\n{}\n{}\n",
                json!({"jsonrpc":"2.0","method":"session/update","params":{"x":1}}),
                json!({"jsonrpc":"2.0","id":"p1","method":"session/request_permission","params":{}}),
                json!({"jsonrpc":"2.0","id":id,"result":{"protocolVersion":1}}),
            );
            agent_write.write_all(out.as_bytes()).await.unwrap();
        });

        let result = conn.request("initialize", json!({})).await.unwrap();
        assert_eq!(result["protocolVersion"], 1);
        agent.await.unwrap();

        match incoming.recv().await.unwrap() {
            Incoming::Notification { method, .. } => assert_eq!(method, "session/update"),
            other => panic!("expected a notification, got {other:?}"),
        }
        match incoming.recv().await.unwrap() {
            Incoming::Request { id, method, .. } => {
                assert_eq!(id, json!("p1"));
                assert_eq!(method, "session/request_permission");
            }
            other => panic!("expected a request, got {other:?}"),
        }
    }

    #[tokio::test]
    async fn fails_open_requests_when_the_agent_exits() {
        let (client_side, agent_side) = tokio::io::duplex(1024);
        let (client_read, client_write) = tokio::io::split(client_side);
        let (conn, _incoming) = Connection::start(client_read, client_write);
        let request = tokio::spawn(async move { conn.request("initialize", json!({})).await });
        drop(agent_side);
        let error = request.await.unwrap().unwrap_err();
        assert_eq!(error.code, -32000);
    }
}
