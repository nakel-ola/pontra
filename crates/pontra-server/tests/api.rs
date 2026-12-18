use std::sync::Arc;

use axum::body::Body;
use axum::http::{Request, StatusCode, header};
use ed25519_dalek::SigningKey;
use http_body_util::BodyExt;
use pontra_server::{State, db::Db, mail::Mailer, ownership::Checker, router};
use serde_json::{Value, json};
use tower::ServiceExt;

const TOKEN: &str = "test-admin-token-0123456789abcdef";

fn state(proven: bool) -> State {
    let checker: Checker = Arc::new(move |_domain, _value| Box::pin(async move { proven.then_some("dns") }));
    let state = State {
        db: Arc::new(Db::memory().unwrap()),
        key: Arc::new(SigningKey::from_bytes(&[9u8; 32])),
        admin_token: Some(TOKEN.into()),
        limits: Default::default(),
        mail: Mailer::default(),
        checker,
        salt: "salt".into(),
        site_url: "https://pontra.dev".into(),
        allowed_origins: vec!["https://pontra.dev".into()],
    };
    state.ensure_list().unwrap();
    state
}

async fn call(state: &State, method: &str, path: &str, body: Option<Value>, admin: bool) -> (StatusCode, Value) {
    let mut req = Request::builder().method(method).uri(path);
    if admin {
        req = req.header(header::AUTHORIZATION, format!("Bearer {TOKEN}"));
    }
    let req = match body {
        Some(b) => req.header(header::CONTENT_TYPE, "application/json").body(Body::from(b.to_string())).unwrap(),
        None => req.body(Body::empty()).unwrap(),
    };
    let res = router(state.clone()).oneshot(req).await.unwrap();
    let status = res.status();
    let bytes = res.into_body().collect().await.unwrap().to_bytes();
    (status, serde_json::from_slice(&bytes).unwrap_or(Value::Null))
}

/// The list as the app sees it: it must verify with the app's own code.
async fn app_list(state: &State) -> pontra_core::blocklist::SignedList {
    let (status, body) = call(state, "GET", "/v1/blocklist", None, false).await;
    assert_eq!(status, StatusCode::OK);
    let list: pontra_core::blocklist::SignedList = serde_json::from_value(body).unwrap();
    assert!(pontra_core::blocklist::verify(&list, &state.key.verifying_key().to_bytes()), "the app would refuse this list");
    list
}

#[tokio::test]
async fn report_block_appeal_lift() {
    let s = state(true);
    let empty = app_list(&s).await;
    assert!(empty.domains.is_empty());

    // Two people report the same website, once from the app.
    let (st, _) = call(&s, "POST", "/v1/reports", Some(json!({ "domain": "https://notes-sync.example.com/app", "reason": "overreach", "note": "Wants to send email", "lastTask": { "prompt": "hi" }, "pontraVersion": "0.1.0" })), false).await;
    assert_eq!(st, StatusCode::ACCEPTED);
    let (st, _) = call(&s, "POST", "/v1/reports", Some(json!({ "domain": "notes-sync.example.com", "reason": "overreach" })), false).await;
    assert_eq!(st, StatusCode::ACCEPTED);

    let (_, reports) = call(&s, "GET", "/admin/api/reports", None, true).await;
    assert_eq!(reports["groups"][0]["domain"], "notes-sync.example.com");
    assert_eq!(reports["groups"][0]["count"], 2);
    assert_eq!(reports["groups"][0]["reports"][1]["lastTask"]["prompt"], "hi");

    // A reviewer blocks it: the signed list changes and the app accepts it.
    let (st, _) = call(&s, "POST", "/admin/api/blocks", Some(json!({ "domain": "notes-sync.example.com", "reason": "overreach", "summary": "A notes app asking to send email on its own." })), true).await;
    assert_eq!(st, StatusCode::OK);
    let list = app_list(&s).await;
    assert_eq!(list.domains, vec!["notes-sync.example.com"]);
    assert!(list.version > empty.version);
    let (_, reports) = call(&s, "GET", "/admin/api/reports", None, true).await;
    assert_eq!(reports["groups"].as_array().unwrap().len(), 0, "reports become actioned");

    // Anyone can see it, with the reason.
    let (_, public) = call(&s, "GET", "/v1/blocked", None, false).await;
    assert_eq!(public["items"][0]["status"], "blocked");
    assert_eq!(public["items"][0]["reasonLabel"], "Asking for more than it needs");
    assert!(public["items"][0].get("note").is_none(), "reporters' notes stay private");

    // The owner appeals: start, prove ownership, say what changed.
    let (st, started) = call(&s, "POST", "/v1/appeals", Some(json!({ "domain": "https://www.notes-sync.example.com" })), false).await;
    assert_eq!(st, StatusCode::CREATED);
    let id = started["id"].as_str().unwrap().to_string();
    let token = started["token"].as_str().unwrap().to_string();
    assert!(started["verify"]["value"].as_str().unwrap().starts_with("pontra-verify="));

    let submit = json!({ "token": token, "message": "We removed the send-email ability.", "email": "owner@notes-sync.example.com" });
    let (st, _) = call(&s, "POST", &format!("/v1/appeals/{id}/submit"), Some(submit.clone()), false).await;
    assert_eq!(st, StatusCode::FORBIDDEN, "must prove ownership first");

    let (st, verified) = call(&s, "POST", &format!("/v1/appeals/{id}/verify"), Some(json!({ "token": token })), false).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(verified["verify"]["method"], "dns");

    let (st, submitted) = call(&s, "POST", &format!("/v1/appeals/{id}/submit"), Some(submit), false).await;
    assert_eq!(st, StatusCode::OK);
    assert_eq!(submitted["status"], "review");

    let (_, public) = call(&s, "GET", "/v1/blocked?status=appeal", None, false).await;
    assert_eq!(public["items"][0]["domain"], "notes-sync.example.com");
    assert_eq!(public["counts"]["appeal"], 1);

    // A second appeal for the same site waits for the first.
    let (st, _) = call(&s, "POST", "/v1/appeals", Some(json!({ "domain": "notes-sync.example.com" })), false).await;
    assert_eq!(st, StatusCode::CONFLICT);

    // The reviewer lifts it.
    let (_, appeals) = call(&s, "GET", "/admin/api/appeals", None, true).await;
    assert_eq!(appeals["items"][0]["reports"], 2);
    let (st, _) = call(&s, "POST", &format!("/admin/api/appeals/{id}/decide"), Some(json!({ "lift": true, "reason": "The extra ability is gone." })), true).await;
    assert_eq!(st, StatusCode::OK);

    assert!(app_list(&s).await.domains.is_empty());
    let (_, status) = call(&s, "GET", &format!("/v1/appeals/{id}?token={token}"), None, false).await;
    assert_eq!(status["status"], "lifted");
    assert_eq!(status["decision"], "The extra ability is gone.");
    let (_, public) = call(&s, "GET", "/v1/blocked", None, false).await;
    assert_eq!(public["items"][0]["status"], "unblocked");

    let (_, changes) = call(&s, "GET", "/v1/changes", None, false).await;
    let kinds: Vec<&str> = changes["items"].as_array().unwrap().iter().map(|c| c["kind"].as_str().unwrap()).collect();
    assert_eq!(kinds, vec!["appeal_lifted", "unblocked", "appeal_opened", "blocked"]);
}

#[tokio::test]
async fn appeals_are_guarded() {
    let s = state(false);
    // Only blocked websites can be appealed.
    let (st, _) = call(&s, "POST", "/v1/appeals", Some(json!({ "domain": "fine.example.com" })), false).await;
    assert_eq!(st, StatusCode::NOT_FOUND);

    call(&s, "POST", "/admin/api/blocks", Some(json!({ "domain": "bad.example.com", "reason": "misuse", "summary": "Ran tasks nobody asked for." })), true).await;
    let (_, started) = call(&s, "POST", "/v1/appeals", Some(json!({ "domain": "bad.example.com" })), false).await;
    let id = started["id"].as_str().unwrap();

    // Ownership not found.
    let (st, err) = call(&s, "POST", &format!("/v1/appeals/{id}/verify"), Some(json!({ "token": started["token"] })), false).await;
    assert_eq!(st, StatusCode::UNPROCESSABLE_ENTITY);
    assert!(err["error"].as_str().unwrap().contains("couldn't find"));

    // A wrong secret looks the same as a wrong id.
    let (st, _) = call(&s, "GET", &format!("/v1/appeals/{id}?token=nope"), None, false).await;
    assert_eq!(st, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn admin_needs_the_token() {
    let s = state(true);
    let (st, _) = call(&s, "GET", "/admin/api/reports", None, false).await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);
    let (st, _) = call(&s, "POST", "/admin/api/blocks", Some(json!({ "domain": "x.example.com", "reason": "misuse", "summary": "x" })), false).await;
    assert_eq!(st, StatusCode::UNAUTHORIZED);
    assert!(app_list(&s).await.domains.is_empty());

    let mut off = s.clone();
    off.admin_token = None;
    let (st, _) = call(&off, "GET", "/admin/api/reports", None, true).await;
    assert_eq!(st, StatusCode::NOT_FOUND);
}

#[tokio::test]
async fn reports_are_checked_and_limited() {
    let s = state(true);
    for (body, why) in [
        (json!({ "domain": "localhost", "reason": "misuse" }), "local address"),
        (json!({ "domain": "ok.example.com", "reason": "dunno" }), "unknown reason"),
        (json!({ "domain": "ok.example.com", "reason": "misuse", "email": "nope" }), "bad email"),
    ] {
        let (st, _) = call(&s, "POST", "/v1/reports", Some(body), false).await;
        assert_eq!(st, StatusCode::BAD_REQUEST, "{why}");
    }
    let mut last = StatusCode::OK;
    for _ in 0..11 {
        (last, _) = call(&s, "POST", "/v1/reports", Some(json!({ "domain": "ok.example.com", "reason": "misuse" })), false).await;
    }
    assert_eq!(last, StatusCode::TOO_MANY_REQUESTS);
}
