//! A website talking to Pontra over the real local server.

use futures_util::{SinkExt, StreamExt};
use pontra_core::store::Store;
use pontra_core::{ApproveChoice, Pontra, SettingsPatch, Tool, Trust};
use serde_json::{Value, json};
use tokio_tungstenite::tungstenite::Message;
use tokio_tungstenite::tungstenite::client::IntoClientRequest;

type Socket = tokio_tungstenite::WebSocketStream<tokio_tungstenite::MaybeTlsStream<tokio::net::TcpStream>>;

async fn start() -> (Pontra, u16) {
    let dir = tempfile::tempdir().unwrap().keep();
    let pontra = Pontra::with_store(Store::memory(), dir, "0.1.0").await.unwrap();
    let listener = tokio::net::TcpListener::bind("127.0.0.1:0").await.unwrap();
    let port = listener.local_addr().unwrap().port();
    let router = pontra_core::server::router(pontra.clone());
    tokio::spawn(async move { axum::serve(listener, router).await.unwrap() });
    (pontra, port)
}

async fn open(port: u16, origin: &str) -> Socket {
    let mut request = format!("ws://127.0.0.1:{port}/v1/ws").into_client_request().unwrap();
    request.headers_mut().insert("Origin", origin.parse().unwrap());
    tokio_tungstenite::connect_async(request).await.unwrap().0
}

async fn send(ws: &mut Socket, value: Value) {
    ws.send(Message::Text(value.to_string().into())).await.unwrap();
}

/// The next message of type `t`, skipping others.
async fn next(ws: &mut Socket, t: &str) -> Value {
    loop {
        let message = tokio::time::timeout(std::time::Duration::from_secs(5), ws.next()).await.expect("timed out").unwrap().unwrap();
        if let Message::Text(text) = message {
            let value: Value = serde_json::from_str(&text).unwrap();
            if value["t"] == t {
                return value;
            }
        }
    }
}

fn hello(token: Option<&str>) -> Value {
    json!({
        "t": "hello", "protocol": 1, "package": "test", "token": token,
        "app": { "name": "Fabrikam Desk" },
        "abilities": [
            { "id": "read_ticket", "label": "Read the ticket you have open" },
            { "id": "send_reply", "label": "Send replies on its own", "optional": true },
        ],
    })
}

#[tokio::test]
async fn pairs_with_a_code_and_reconnects_with_the_token() {
    let (pontra, port) = start().await;
    pontra.add_account(Tool::Claude, "Work", true);
    let mut ws = open(port, "https://fabrikam.com").await;

    send(&mut ws, hello(None)).await;
    assert_eq!(next(&mut ws, "welcome").await["state"], "not-connected");

    send(&mut ws, json!({ "t": "pair", "id": 1 })).await;
    assert_eq!(next(&mut ws, "state").await["state"], "pairing");
    let reply = next(&mut ws, "reply").await;
    let code = reply["result"]["code"].as_str().unwrap().to_owned();
    assert_eq!(code.len(), 6);

    let request = pontra.pair_requests().pop().unwrap();
    assert_eq!(request.code.as_deref(), Some(code.as_str()));
    assert_eq!(request.display, "fabrikam.com");
    pontra.view_pair(&request.id);
    assert_eq!(next(&mut ws, "state").await["state"], "awaiting-approval");

    pontra
        .approve_pair(
            &request.id,
            ApproveChoice { account_id: None, model: Some("sonnet".into()), trust: Trust::Always, auto: false, budget_per_hour: None, allowed: None },
        )
        .unwrap();
    let paired = next(&mut ws, "paired").await;
    let token = paired["token"].as_str().unwrap().to_owned();
    // Optional abilities start off.
    assert_eq!(paired["allowed"], json!(["read_ticket"]));
    assert_eq!(next(&mut ws, "state").await["state"], "connected");

    send(&mut ws, json!({ "t": "models", "id": 2 })).await;
    let models = next(&mut ws, "reply").await;
    let list = models["result"].as_array().unwrap();
    assert!(list.iter().any(|m| m["model"] == "sonnet" && m["selected"] == true && m["account"] == "Work"));
    // Labels only: never an email.
    assert!(!models.to_string().contains('@'));

    // A new tab with the token is connected at once.
    let mut tab = open(port, "https://fabrikam.com").await;
    send(&mut tab, hello(Some(&token))).await;
    assert_eq!(next(&mut tab, "welcome").await["state"], "connected");

    // The same token from another website is worthless.
    let mut other = open(port, "https://contoso.com").await;
    send(&mut other, hello(Some(&token))).await;
    assert_eq!(next(&mut other, "welcome").await["state"], "not-connected");

    // Disconnecting in Pontra revokes both tabs.
    pontra.disconnect_site("https://fabrikam.com");
    let state = next(&mut tab, "state").await;
    assert_eq!((state["state"].as_str(), state["reason"].as_str()), (Some("revoked"), Some("disconnected")));
}

#[tokio::test]
async fn rejecting_tells_the_website() {
    let (pontra, port) = start().await;
    let mut ws = open(port, "https://contoso.com").await;
    send(&mut ws, hello(None)).await;
    next(&mut ws, "welcome").await;
    send(&mut ws, json!({ "t": "pair", "id": 1 })).await;
    next(&mut ws, "reply").await;
    let request = pontra.pair_requests().pop().unwrap();
    pontra.reject_pair(&request.id);
    assert_eq!(next(&mut ws, "pair.failed").await["code"], "pairing_rejected");
}

#[tokio::test]
async fn only_a_few_connection_requests_are_open_at_once() {
    let (pontra, port) = start().await;
    let mut sockets = vec![];
    for n in 0..4 {
        let mut ws = open(port, &format!("https://s{n}.contoso.com")).await;
        send(&mut ws, hello(None)).await;
        next(&mut ws, "welcome").await;
        send(&mut ws, json!({ "t": "pair", "id": 1 })).await;
        let reply = next(&mut ws, "reply").await;
        assert_eq!(reply["error"]["code"].as_str(), if n < 3 { None } else { Some("busy") }, "request {n}");
        sockets.push(ws);
    }
    assert_eq!(pontra.pair_requests().len(), 3);

    // Asking again from the same website replaces its request, so it still works.
    send(&mut sockets[0], json!({ "t": "pair", "id": 2 })).await;
    assert!(next(&mut sockets[0], "reply").await["error"].is_null());

    // Once the person turns one down, there's room again.
    let first = pontra.pair_requests().into_iter().find(|p| p.origin == "https://s1.contoso.com").unwrap();
    pontra.reject_pair(&first.id);
    send(&mut sockets[3], json!({ "t": "pair", "id": 2 })).await;
    assert!(next(&mut sockets[3], "reply").await["error"].is_null());
    assert_eq!(pontra.pair_requests().len(), 3);
}

#[tokio::test]
async fn local_websites_need_developer_mode() {
    let (pontra, port) = start().await;
    let mut ws = open(port, "http://localhost:3000").await;
    assert_eq!(next(&mut ws, "error").await["code"], "insecure_origin");

    pontra.update_settings(SettingsPatch { dev_mode: Some(true), ..Default::default() });
    let mut ws = open(port, "http://localhost:3000").await;
    send(&mut ws, hello(None)).await;
    let welcome = next(&mut ws, "welcome").await;
    assert_eq!((welcome["state"].as_str(), welcome["local"].as_bool()), (Some("not-connected"), Some(true)));

    // Turning it off closes local connections.
    pontra.update_settings(SettingsPatch { dev_mode: Some(false), ..Default::default() });
    assert_eq!(next(&mut ws, "error").await["code"], "insecure_origin");

    let mut plain = open(port, "http://fabrikam.com").await;
    assert_eq!(next(&mut plain, "error").await["code"], "insecure_origin");
}

#[tokio::test]
async fn tasks_need_a_connection_and_respect_limits() {
    let (pontra, port) = start().await;
    pontra.add_account(Tool::Claude, "Work", true);
    let mut ws = open(port, "https://fabrikam.com").await;
    send(&mut ws, hello(None)).await;
    next(&mut ws, "welcome").await;
    send(&mut ws, json!({ "t": "run", "id": 1, "task": "a", "prompt": "hi", "startedBy": "person" })).await;
    assert_eq!(next(&mut ws, "reply").await["error"]["code"], "not_connected");

    send(&mut ws, json!({ "t": "pair", "id": 2 })).await;
    next(&mut ws, "reply").await;
    let request = pontra.pair_requests().pop().unwrap();
    pontra
        .approve_pair(&request.id, ApproveChoice { account_id: None, model: None, trust: Trust::Today, auto: false, budget_per_hour: None, allowed: None })
        .unwrap();
    next(&mut ws, "paired").await;

    // A website-started task needs "Run tasks on its own".
    send(&mut ws, json!({ "t": "run", "id": 3, "task": "b", "prompt": "hi", "startedBy": "site" })).await;
    assert_eq!(next(&mut ws, "reply").await["error"]["code"], "not_allowed");

    let big = "x".repeat(300 * 1024);
    send(&mut ws, json!({ "t": "run", "id": 4, "task": "c", "prompt": "hi", "context": { "big": big }, "startedBy": "person" })).await;
    assert_eq!(next(&mut ws, "reply").await["error"]["code"], "invalid");

    pontra.update_settings(SettingsPatch { paused: Some(true), ..Default::default() });
    let state = next(&mut ws, "state").await;
    assert_eq!((state["state"].as_str(), state["reason"].as_str()), (Some("offline"), Some("paused")));

    // While paused the website can't read the person's accounts and models, or change them.
    send(&mut ws, json!({ "t": "models", "id": 5 })).await;
    assert_eq!(next(&mut ws, "reply").await["error"]["code"], "offline");
    send(&mut ws, json!({ "t": "select", "id": 6, "account": "Work", "model": "default" })).await;
    assert_eq!(next(&mut ws, "reply").await["error"]["code"], "offline");

    pontra.update_settings(SettingsPatch { paused: Some(false), ..Default::default() });
    next(&mut ws, "state").await;
    send(&mut ws, json!({ "t": "models", "id": 7 })).await;
    assert!(next(&mut ws, "reply").await["result"].is_array());
}

#[tokio::test]
async fn hello_answers_any_page_with_cors() {
    let (_pontra, port) = start().await;
    let response = reqwest::Client::new().get(format!("http://127.0.0.1:{port}/v1/hello")).header("Origin", "http://fabrikam.com").send().await.unwrap();
    assert_eq!(response.headers()["access-control-allow-origin"], "http://fabrikam.com");
    let body: Value = response.json().await.unwrap();
    assert_eq!((body["app"].as_str(), body["refused"].as_str()), (Some("pontra"), Some("insecure_origin")));
}

/// A website without "Run tasks on its own" can say the person started a
/// task, but the page sets that itself: the person confirms in Pontra.
#[tokio::test]
async fn a_task_the_website_says_the_person_started_waits_for_them() {
    let (pontra, port) = start().await;
    pontra.add_account(Tool::Claude, "Work", true);
    let mut ws = open(port, "https://fabrikam.com").await;
    send(&mut ws, hello(None)).await;
    next(&mut ws, "welcome").await;
    send(&mut ws, json!({ "t": "pair", "id": 1 })).await;
    next(&mut ws, "reply").await;
    let request = pontra.pair_requests().pop().unwrap();
    pontra
        .approve_pair(&request.id, ApproveChoice { account_id: None, model: None, trust: Trust::Today, auto: false, budget_per_hour: None, allowed: None })
        .unwrap();
    next(&mut ws, "paired").await;

    send(&mut ws, json!({ "t": "run", "id": 2, "task": "a", "prompt": "Summarize the ticket", "startedBy": "person" })).await;
    assert_eq!(next(&mut ws, "reply").await["result"]["task"], "a");
    let approval = loop {
        if let Some(a) = pontra.snapshot().approvals.pop() {
            break a;
        }
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    };
    assert_eq!((approval.task.as_str(), approval.tool.as_str()), ("a", "start_a_task"));
    assert_eq!(approval.input["prompt"], "Summarize the ticket");

    pontra.answer_step(&approval.id, false);
    let end = next(&mut ws, "task.end").await;
    assert_eq!((end["ok"].as_bool(), end["error"]["code"].as_str()), (Some(false), Some("not_allowed")));
    assert!(pontra.snapshot().approvals.is_empty());

    // Stopping while it waits clears the prompt too.
    send(&mut ws, json!({ "t": "run", "id": 3, "task": "b", "prompt": "hi", "startedBy": "person" })).await;
    next(&mut ws, "reply").await;
    while pontra.snapshot().approvals.is_empty() {
        tokio::time::sleep(std::time::Duration::from_millis(10)).await;
    }
    pontra.stop_task("https://fabrikam.com");
    assert_eq!(next(&mut ws, "task.end").await["error"]["code"], "stopped");
    assert!(pontra.snapshot().approvals.is_empty());
}
