//! The reviewers' side. Every call needs `Authorization: Bearer <PONTRA_ADMIN_TOKEN>`.
//! `/admin` itself is a small page that asks for that token and calls these.

use axum::Json;
use axum::Router;
use axum::extract::{FromRequestParts, Path, Query, State as St};
use axum::http::request::Parts;
use axum::http::{StatusCode, header};
use axum::response::{Html, IntoResponse};
use axum::routing::{get, post};
use rusqlite::{Connection, OptionalExtension, params};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::util::{REASONS, normalize_domain, now_ms, reason_label, same_secret};
use crate::{ApiError, ApiResult, State};

pub fn routes() -> Router<State> {
    Router::new()
        .route("/admin", get(page))
        .route("/admin/api/reports", get(reports))
        .route("/admin/api/reports/{id}", post(set_report))
        .route("/admin/api/blocks", get(blocks).post(block))
        .route("/admin/api/blocks/{domain}/unblock", post(unblock))
        .route("/admin/api/appeals", get(appeals))
        .route("/admin/api/appeals/{id}/decide", post(decide))
}

/// Proof the caller is a reviewer.
struct Reviewer;

impl FromRequestParts<State> for Reviewer {
    type Rejection = ApiError;

    async fn from_request_parts(parts: &mut Parts, state: &State) -> Result<Self, Self::Rejection> {
        let Some(token) = state.admin_token.as_deref() else {
            return Err(ApiError(StatusCode::NOT_FOUND, "Not found".into()));
        };
        let given = parts.headers.get(header::AUTHORIZATION).and_then(|v| v.to_str().ok()).and_then(|v| v.strip_prefix("Bearer ")).unwrap_or("");
        if !given.is_empty() && same_secret(given, token) {
            Ok(Reviewer)
        } else {
            Err(ApiError(StatusCode::UNAUTHORIZED, "Wrong admin token.".into()))
        }
    }
}

async fn page(St(state): St<State>) -> impl IntoResponse {
    if state.admin_token.is_none() {
        return (StatusCode::NOT_FOUND, Html(String::from("Not found"))).into_response();
    }
    (
        [(header::CONTENT_SECURITY_POLICY, "default-src 'none'; script-src 'unsafe-inline'; style-src 'unsafe-inline'; connect-src 'self'; frame-ancestors 'none'"), (header::CACHE_CONTROL, "no-store")],
        Html(include_str!("admin.html")),
    )
        .into_response()
}

// ----- reports ---------------------------------------------------------------------------

#[derive(Deserialize)]
struct StatusQuery {
    status: Option<String>,
}

/// Open reports, grouped by website, busiest first.
async fn reports(_: Reviewer, St(state): St<State>, Query(q): Query<StatusQuery>) -> ApiResult<Json<Value>> {
    let status = q.status.unwrap_or_else(|| "open".into());
    let conn = state.db.conn();
    let mut stmt = conn.prepare(
        "SELECT r.id, r.domain, r.reason, r.note, r.last_task, r.email, r.source, r.pontra_version, r.sender, r.created_at,
                (SELECT status FROM blocks b WHERE b.domain = r.domain)
         FROM reports r WHERE r.status = ?1 ORDER BY r.created_at DESC LIMIT 1000",
    )?;
    let rows: Vec<Value> = stmt
        .query_map(params![status], |r| {
            let last_task: Option<String> = r.get(4)?;
            Ok(json!({
                "id": r.get::<_, String>(0)?,
                "domain": r.get::<_, String>(1)?,
                "reason": r.get::<_, String>(2)?,
                "note": r.get::<_, String>(3)?,
                "lastTask": last_task.and_then(|t| serde_json::from_str::<Value>(&t).ok()),
                "email": r.get::<_, Option<String>>(5)?,
                "source": r.get::<_, String>(6)?,
                "pontraVersion": r.get::<_, Option<String>>(7)?,
                "sender": r.get::<_, String>(8)?,
                "createdAt": r.get::<_, i64>(9)?,
                "blockStatus": r.get::<_, Option<String>>(10)?,
            }))
        })?
        .collect::<Result<_, _>>()?;
    let mut groups: Vec<(String, Vec<Value>)> = vec![];
    for row in rows {
        let domain = row["domain"].as_str().unwrap_or_default().to_string();
        match groups.iter_mut().find(|(d, _)| *d == domain) {
            Some((_, items)) => items.push(row),
            None => groups.push((domain, vec![row])),
        }
    }
    let mut groups: Vec<Value> = groups
        .into_iter()
        .map(|(domain, items)| {
            let mut senders: Vec<&str> = items.iter().filter_map(|i| i["sender"].as_str()).collect();
            senders.sort();
            senders.dedup();
            json!({ "domain": domain, "count": items.len(), "people": senders.len(), "blockStatus": items[0]["blockStatus"], "reports": items })
        })
        .collect();
    groups.sort_by_key(|g| std::cmp::Reverse((g["people"].as_u64().unwrap_or(0), g["count"].as_u64().unwrap_or(0))));
    Ok(Json(json!({ "groups": groups })))
}

#[derive(Deserialize)]
struct SetReport {
    status: String,
}

async fn set_report(_: Reviewer, St(state): St<State>, Path(id): Path<String>, Json(input): Json<SetReport>) -> ApiResult<Json<Value>> {
    if !["open", "dismissed", "actioned"].contains(&input.status.as_str()) {
        return Err(ApiError::bad("Unknown status"));
    }
    let changed = state.db.conn().execute("UPDATE reports SET status = ?1 WHERE id = ?2", params![input.status, id])?;
    if changed == 0 {
        return Err(ApiError::not_found("No such report"));
    }
    Ok(Json(json!({ "ok": true })))
}

// ----- blocks ----------------------------------------------------------------------------

async fn blocks(_: Reviewer, St(state): St<State>) -> ApiResult<Json<Value>> {
    let conn = state.db.conn();
    let mut stmt = conn.prepare("SELECT domain, reason, summary, status, since, unblocked_at, unblock_note FROM blocks ORDER BY COALESCE(unblocked_at, since) DESC")?;
    let items: Vec<Value> = stmt
        .query_map([], |r| {
            Ok(json!({
                "domain": r.get::<_, String>(0)?, "reason": r.get::<_, String>(1)?, "summary": r.get::<_, String>(2)?,
                "status": r.get::<_, String>(3)?, "since": r.get::<_, i64>(4)?, "unblockedAt": r.get::<_, Option<i64>>(5)?, "unblockNote": r.get::<_, Option<String>>(6)?,
            }))
        })?
        .collect::<Result<_, _>>()?;
    let version = crate::list::current(&conn).and_then(|b| serde_json::from_str::<Value>(&b).ok()).map(|v| v["version"].clone());
    Ok(Json(json!({ "items": items, "listVersion": version })))
}

#[derive(Deserialize)]
struct BlockIn {
    domain: String,
    reason: String,
    summary: String,
}

/// Blocks a website and signs a new list. Its open reports become "actioned".
async fn block(_: Reviewer, St(state): St<State>, Json(input): Json<BlockIn>) -> ApiResult<Json<Value>> {
    let domain = normalize_domain(&input.domain).ok_or_else(|| ApiError::bad("That doesn't look like a website address."))?;
    if !REASONS.contains(&input.reason.as_str()) {
        return Err(ApiError::bad("Pick a reason."));
    }
    let summary = input.summary.trim();
    if summary.is_empty() || summary.chars().count() > 200 {
        return Err(ApiError::bad("Write one public sentence (up to 200 characters) saying why."));
    }
    let now = now_ms();
    let conn = state.db.conn();
    let already: Option<String> = conn.query_row("SELECT status FROM blocks WHERE domain = ?1", params![domain], |r| r.get(0)).optional()?;
    if already.as_deref() == Some("blocked") {
        return Err(ApiError(StatusCode::CONFLICT, format!("{domain} is already blocked.")));
    }
    conn.execute(
        "INSERT INTO blocks (domain, reason, summary, status, since) VALUES (?1, ?2, ?3, 'blocked', ?4)
         ON CONFLICT(domain) DO UPDATE SET reason = ?2, summary = ?3, status = 'blocked', since = ?4, unblocked_at = NULL, unblock_note = NULL",
        params![domain, input.reason, summary, now],
    )?;
    conn.execute("UPDATE reports SET status = 'actioned' WHERE domain = ?1 AND status = 'open'", params![domain])?;
    change(&conn, &domain, "blocked", &format!("{}: {summary}", reason_label(&input.reason)), now)?;
    let list = crate::list::publish(&conn, &state.key, now)?;
    tracing::info!("blocked {domain}");
    Ok(Json(json!({ "domain": domain, "listVersion": list.version })))
}

#[derive(Deserialize)]
struct UnblockIn {
    note: String,
}

async fn unblock(_: Reviewer, St(state): St<State>, Path(domain): Path<String>, Json(input): Json<UnblockIn>) -> ApiResult<Json<Value>> {
    let note = input.note.trim();
    if note.is_empty() {
        return Err(ApiError::bad("Say publicly why it's unblocked."));
    }
    let now = now_ms();
    let conn = state.db.conn();
    let version = lift(&conn, &state, &domain, note, now)?;
    Ok(Json(json!({ "domain": domain, "listVersion": version })))
}

fn lift(conn: &Connection, state: &State, domain: &str, note: &str, now: i64) -> ApiResult<u64> {
    let changed = conn.execute(
        "UPDATE blocks SET status = 'unblocked', unblocked_at = ?1, unblock_note = ?2 WHERE domain = ?3 AND status = 'blocked'",
        params![now, note, domain],
    )?;
    if changed == 0 {
        return Err(ApiError::not_found(format!("{domain} isn't blocked.")));
    }
    change(conn, domain, "unblocked", note, now)?;
    let list = crate::list::publish(conn, &state.key, now)?;
    tracing::info!("unblocked {domain}");
    Ok(list.version)
}

fn change(conn: &Connection, domain: &str, kind: &str, detail: &str, at: i64) -> rusqlite::Result<()> {
    conn.execute("INSERT INTO changes (domain, kind, detail, at) VALUES (?1, ?2, ?3, ?4)", params![domain, kind, detail, at])?;
    Ok(())
}

// ----- appeals ---------------------------------------------------------------------------

async fn appeals(_: Reviewer, St(state): St<State>, Query(q): Query<StatusQuery>) -> ApiResult<Json<Value>> {
    let status = q.status.unwrap_or_else(|| "review".into());
    let conn = state.db.conn();
    let mut stmt = conn.prepare(
        "SELECT a.id, a.domain, a.message, a.email, a.verify_method, a.verified_at, a.submitted_at, a.status, a.decision, a.decided_at, b.reason, b.summary, b.since,
                (SELECT COUNT(*) FROM reports r WHERE r.domain = a.domain)
         FROM appeals a LEFT JOIN blocks b ON b.domain = a.domain
         WHERE a.status = ?1 ORDER BY a.submitted_at ASC LIMIT 500",
    )?;
    let items: Vec<Value> = stmt
        .query_map(params![status], |r| {
            Ok(json!({
                "id": r.get::<_, String>(0)?, "domain": r.get::<_, String>(1)?, "message": r.get::<_, Option<String>>(2)?, "email": r.get::<_, Option<String>>(3)?,
                "verifyMethod": r.get::<_, Option<String>>(4)?, "verifiedAt": r.get::<_, Option<i64>>(5)?, "submittedAt": r.get::<_, Option<i64>>(6)?,
                "status": r.get::<_, String>(7)?, "decision": r.get::<_, Option<String>>(8)?, "decidedAt": r.get::<_, Option<i64>>(9)?,
                "block": { "reason": r.get::<_, Option<String>>(10)?, "summary": r.get::<_, Option<String>>(11)?, "since": r.get::<_, Option<i64>>(12)? },
                "reports": r.get::<_, i64>(13)?,
            }))
        })?
        .collect::<Result<_, _>>()?;
    Ok(Json(json!({ "items": items })))
}

#[derive(Deserialize)]
struct DecideIn {
    lift: bool,
    /// Sent to the owner; when lifted, also shown on the public list.
    reason: String,
}

async fn decide(_: Reviewer, St(state): St<State>, Path(id): Path<String>, Json(input): Json<DecideIn>) -> ApiResult<Json<Value>> {
    let reason = input.reason.trim();
    if reason.is_empty() {
        return Err(ApiError::bad("Write the reason we give the owner."));
    }
    let now = now_ms();
    let (domain, email) = {
        let conn = state.db.conn();
        let row: Option<(String, Option<String>, String)> =
            conn.query_row("SELECT domain, email, status FROM appeals WHERE id = ?1", params![id], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?))).optional()?;
        let Some((domain, email, status)) = row else { return Err(ApiError::not_found("No such appeal")) };
        if status != "review" {
            return Err(ApiError(StatusCode::CONFLICT, "This appeal was already decided.".into()));
        }
        if input.lift {
            lift(&conn, &state, &domain, reason, now)?;
        }
        let (status, kind) = if input.lift { ("lifted", "appeal_lifted") } else { ("kept", "appeal_kept") };
        conn.execute("UPDATE appeals SET status = ?1, decision = ?2, decided_at = ?3 WHERE id = ?4", params![status, reason, now, id])?;
        change(&conn, &domain, kind, if input.lift { reason } else { "" }, now)?;
        (domain, email)
    };
    if let Some(email) = email {
        let text = if input.lift {
            format!("Good news: we've unblocked {domain}.\n\n{reason}\n\nPontra apps pick this up within a few hours. Nothing else to do on your side; you can remove the verification record now.")
        } else {
            format!("We reviewed your appeal for {domain} and it stays blocked for now.\n\n{reason}\n\nOnce you've changed this, you can appeal again at {}/appeal.", state.site_url)
        };
        state.mail.send(&email, &format!("Your appeal for {domain}"), text);
    }
    Ok(Json(json!({ "ok": true })))
}
