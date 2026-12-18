//! The local server websites reach: `http://127.0.0.1:47213`.
//!
//! - `GET /v1/hello` says Pontra is here and which protocol it speaks. Any
//!   page may ask (that is how a website knows Pontra is installed).
//! - `GET /v1/ws` is the WebSocket every other message goes over. Pontra
//!   reads the website from the `Origin` header and refuses plain `http`
//!   websites, IP addresses, and local websites while Developer mode is off.
//!
//! The server binds to 127.0.0.1 only: nothing on the network can reach it.

use std::net::SocketAddr;

use axum::Router;
use axum::extract::ws::{Message, WebSocket, WebSocketUpgrade};
use axum::extract::State;
use axum::http::{HeaderMap, HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use axum::routing::get;
use futures_util::{SinkExt, StreamExt};
use serde_json::{Value, json};
use tokio::sync::mpsc;

use crate::engine::Pontra;
use crate::origin::{self, OriginError};
use crate::protocol::{ClientMessage, MAX_MESSAGE_BYTES, OLDEST_PROTOCOL, PROTOCOL};
use crate::tasks::RunRequest;

/// The ports Pontra tries, in order. The package tries the same list.
pub const PORTS: [u16; 3] = [47213, 47214, 47215];
/// Sent on a connection's channel to close it.
pub(crate) const CLOSE: &str = "\u{0}close";
pub const UPDATE_URL: &str = "https://pontra.dev/download";

/// Starts the server on the first free port and returns it.
pub async fn serve(pontra: Pontra) -> anyhow::Result<u16> {
    let ports: Vec<u16> = match std::env::var("PONTRA_PORT").ok().and_then(|p| p.parse().ok()) {
        Some(port) => vec![port],
        None => PORTS.to_vec(),
    };
    let mut last = None;
    for port in ports {
        match tokio::net::TcpListener::bind(SocketAddr::from(([127, 0, 0, 1], port))).await {
            Ok(listener) => {
                let router = router(pontra.clone());
                tokio::spawn(async move {
                    if let Err(error) = axum::serve(listener, router).await {
                        tracing::error!("the local server stopped: {error}");
                    }
                });
                tracing::info!("listening on 127.0.0.1:{port}");
                return Ok(port);
            }
            Err(error) => last = Some(error),
        }
    }
    Err(anyhow::anyhow!("no free port for Pontra: {last:?}"))
}

pub fn router(pontra: Pontra) -> Router {
    Router::new().route("/v1/hello", get(hello).options(preflight)).route("/v1/ws", get(ws)).with_state(pontra)
}

fn loopback_host(headers: &HeaderMap) -> bool {
    let host = headers.get(header::HOST).and_then(|h| h.to_str().ok()).unwrap_or_default();
    let name = host.rsplit_once(':').map_or(host, |(name, _)| name);
    matches!(name, "127.0.0.1" | "localhost" | "[::1]")
}

fn cors(headers: &HeaderMap, response: &mut Response) {
    let h = response.headers_mut();
    if let Some(origin) = headers.get(header::ORIGIN) {
        h.insert(header::ACCESS_CONTROL_ALLOW_ORIGIN, origin.clone());
    }
    h.insert(header::VARY, HeaderValue::from_static("Origin"));
    h.insert(header::ACCESS_CONTROL_ALLOW_METHODS, HeaderValue::from_static("GET"));
    h.insert(header::ACCESS_CONTROL_ALLOW_HEADERS, HeaderValue::from_static("content-type"));
    h.insert(header::ACCESS_CONTROL_MAX_AGE, HeaderValue::from_static("600"));
    // Chrome's local network access checks.
    h.insert("access-control-allow-private-network", HeaderValue::from_static("true"));
    h.insert("access-control-allow-local-network", HeaderValue::from_static("true"));
    h.insert(header::CACHE_CONTROL, HeaderValue::from_static("no-store"));
}

async fn preflight(headers: HeaderMap) -> Response {
    let mut response = StatusCode::NO_CONTENT.into_response();
    cors(&headers, &mut response);
    response
}

async fn hello(State(pontra): State<Pontra>, headers: HeaderMap, method: Method) -> Response {
    if !loopback_host(&headers) || method != Method::GET {
        return StatusCode::FORBIDDEN.into_response();
    }
    let origin_header = headers.get(header::ORIGIN).and_then(|o| o.to_str().ok()).unwrap_or_default();
    let refused = match origin::check(origin_header, pontra.dev_mode()) {
        Ok(origin) if crate::blocklist::is_blocked(&pontra.store().data, &origin.value) => Some("blocked"),
        Ok(_) => None,
        Err(OriginError::Insecure(_)) => Some("insecure_origin"),
        Err(OriginError::Invalid(_)) => Some("invalid_origin"),
    };
    let body = json!({
        "app": "pontra",
        "pontraVersion": pontra.version(),
        "protocol": PROTOCOL,
        "oldestProtocol": OLDEST_PROTOCOL,
        "refused": refused,
        "updateUrl": UPDATE_URL,
    });
    let mut response = ([(header::CONTENT_TYPE, "application/json")], body.to_string()).into_response();
    cors(&headers, &mut response);
    response
}

async fn ws(State(pontra): State<Pontra>, headers: HeaderMap, upgrade: WebSocketUpgrade) -> Response {
    if !loopback_host(&headers) {
        return StatusCode::FORBIDDEN.into_response();
    }
    let origin_header = headers.get(header::ORIGIN).and_then(|o| o.to_str().ok()).unwrap_or_default().to_owned();
    let checked = origin::check(&origin_header, pontra.dev_mode());
    upgrade.max_message_size(MAX_MESSAGE_BYTES).max_frame_size(MAX_MESSAGE_BYTES).on_upgrade(move |socket| async move {
        match checked {
            Ok(origin) => connection(pontra, origin, socket).await,
            Err(error) => {
                let code = match error {
                    OriginError::Insecure(_) => "insecure_origin",
                    OriginError::Invalid(_) => "invalid_origin",
                };
                refuse(socket, code, &error.to_string()).await;
            }
        }
    })
}

async fn refuse(mut socket: WebSocket, code: &str, message: &str) {
    let text = json!({ "t": "error", "code": code, "message": message }).to_string();
    let _ = socket.send(Message::Text(text.into())).await;
    let _ = socket.close().await;
}

async fn connection(pontra: Pontra, origin: origin::Origin, socket: WebSocket) {
    let (mut sink, mut stream) = socket.split();
    let (tx, mut rx) = mpsc::unbounded_channel::<String>();
    let conn = pontra.add_conn(origin, tx);
    let writer = tokio::spawn(async move {
        while let Some(text) = rx.recv().await {
            if text == CLOSE {
                let _ = sink.close().await;
                break;
            }
            if sink.send(Message::Text(text.into())).await.is_err() {
                break;
            }
        }
    });
    let mut said_hello = false;
    while let Some(Ok(message)) = stream.next().await {
        let text = match message {
            Message::Text(text) => text.to_string(),
            Message::Close(_) => break,
            _ => continue,
        };
        let parsed: Result<ClientMessage, _> = serde_json::from_str(&text);
        let message = match parsed {
            Ok(message) => message,
            Err(error) => {
                let id = serde_json::from_str::<Value>(&text).ok().and_then(|v| v.get("id").and_then(Value::as_u64));
                match id {
                    Some(id) => pontra.reply(conn, id, Err(crate::protocol::WireError::new("invalid", error.to_string()))),
                    None => pontra.send(conn, json!({ "t": "error", "code": "invalid", "message": error.to_string() })),
                }
                continue;
            }
        };
        if !said_hello && !matches!(message, ClientMessage::Hello { .. } | ClientMessage::Ping) {
            pontra.send(conn, json!({ "t": "error", "code": "invalid", "message": "say hello first" }));
            continue;
        }
        match message {
            ClientMessage::Hello { protocol, package, token, app, abilities, run_on_its_own } => {
                if protocol > PROTOCOL {
                    pontra.send(conn, json!({
                        "t": "error", "code": "incompatible",
                        "message": format!("This website needs Pontra protocol {protocol}; this Pontra speaks {PROTOCOL}"),
                        "updateUrl": UPDATE_URL,
                    }));
                    continue;
                }
                tracing::debug!("hello from package {package}");
                said_hello = true;
                let welcome = pontra.hello(conn, token, app, abilities, run_on_its_own);
                pontra.send(conn, welcome);
            }
            ClientMessage::Pair { id } => {
                let result = pontra.start_pair(conn);
                pontra.reply(conn, id, result);
            }
            ClientMessage::PairCancel => pontra.cancel_pair(conn),
            ClientMessage::Reconnect { id } => {
                let result = pontra.reconnect(conn);
                pontra.reply(conn, id, result);
            }
            ClientMessage::Models { id } => {
                let result = match pontra.conn_site(conn) {
                    Some(origin) => Ok(json!(pontra.models_for(&origin))),
                    None => Err(crate::protocol::WireError::new("not_connected", "This website is not connected")),
                };
                pontra.reply(conn, id, result);
            }
            ClientMessage::Select { id, account, model } => {
                let result = pontra.select_model(conn, &account, &model);
                pontra.reply(conn, id, result);
            }
            ClientMessage::Disconnect { id } => {
                let result = pontra.disconnect_from_site(conn);
                pontra.reply(conn, id, result);
            }
            ClientMessage::Run { id, task, prompt, context, tools, started_by } => {
                let result = pontra.run_task(conn, RunRequest { task, prompt, context, tools, started_by });
                pontra.reply(conn, id, result);
            }
            ClientMessage::Stop { task } => pontra.stop_task_from_site(conn, &task),
            ClientMessage::ToolResult { task, call, ok, output, error } => pontra.tool_result(conn, &task, &call, ok, output, error),
            ClientMessage::Ping => pontra.send(conn, json!({ "t": "pong" })),
        }
    }
    pontra.remove_conn(conn);
    writer.abort();
}
