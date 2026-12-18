//! What anyone can call: the list, reports, the public record, appeals.

use axum::Json;
use axum::Router;
use axum::extract::{Path, Query, State as St};
use axum::http::{StatusCode, header};
use axum::response::IntoResponse;
use axum::routing::{get, post};
use rusqlite::{OptionalExtension, params};
use serde::Deserialize;
use serde_json::{Value, json};

use crate::util::{ClientIp, REASONS, normalize_domain, now_ms, random_hex, reason_label, sha256_hex, same_secret, valid_email};
use crate::{ApiError, ApiResult, State};

/// Unblocked websites stay on the public list this long.
const SHOW_UNBLOCKED_MS: i64 = 90 * 24 * 60 * 60 * 1000;

pub fn routes() -> Router<State> {
    Router::new()
        .route("/v1/blocklist", get(blocklist))
        .route("/v1/reports", post(report))
        .route("/v1/blocked", get(blocked))
        .route("/v1/changes", get(changes))
        .route("/v1/appeals", post(start_appeal))
        .route("/v1/appeals/{id}", get(appeal_status))
        .route("/v1/appeals/{id}/verify", post(verify_appeal))
        .route("/v1/appeals/{id}/submit", post(submit_appeal))
}

// ----- the list the apps download ------------------------------------------------

async fn blocklist(St(state): St<State>) -> ApiResult<impl IntoResponse> {
    let body = crate::list::current(&state.db.conn()).ok_or_else(|| ApiError::not_found("No list yet"))?;
    Ok(([(header::CONTENT_TYPE, "application/json"), (header::CACHE_CONTROL, "public, max-age=300")], body))
}

// ----- reports -----------------------------------------------------------------------

#[derive(Deserialize)]
#[serde(rename_all = "camelCase")]
struct ReportIn {
    domain: String,
    reason: String,
    #[serde(default)]
    note: String,
    #[serde(default)]
    last_task: Option<Value>,
    #[serde(default)]
    email: Option<String>,
    #[serde(default)]
    pontra_version: Option<String>,
}

async fn report(St(state): St<State>, ClientIp(ip): ClientIp, Json(input): Json<ReportIn>) -> ApiResult<impl IntoResponse> {
    if !state.limits.allow("report", ip, 10) {
        return Err(ApiError(StatusCode::TOO_MANY_REQUESTS, "Too many reports from here. Try again in an hour.".into()));
    }
    let domain = normalize_domain(&input.domain).ok_or_else(|| ApiError::bad("That doesn't look like a website address."))?;
    if !REASONS.contains(&input.reason.as_str()) {
        return Err(ApiError::bad("Pick what happened."));
    }
    let email = input.email.map(|e| e.trim().to_string()).filter(|e| !e.is_empty());
    if email.as_deref().is_some_and(|e| !valid_email(e)) {
        return Err(ApiError::bad("That email doesn't look right."));
    }
    let note: String = input.note.trim().chars().take(2000).collect();
    let last_task = input.last_task.filter(|t| !t.is_null()).map(|t| t.to_string()).filter(|t| t.len() <= 32_000);
    let source = if input.pontra_version.is_some() { "app" } else { "web" };
    let id = random_hex(8);
    state.db.conn().execute(
        "INSERT INTO reports (id, domain, reason, note, last_task, email, source, pontra_version, sender, created_at) VALUES (?1, ?2, ?3, ?4, ?5, ?6, ?7, ?8, ?9, ?10)",
        params![id, domain, input.reason, note, last_task, email, source, input.pontra_version, sha256_hex(&format!("{}{ip}", state.salt)), now_ms()],
    )?;
    tracing::info!("report {id} about {domain} ({})", input.reason);
    state.mail.to_reviewers(&format!("New report: {domain}"), format!("{}\n\n{note}\n\nReview it at {}/admin", reason_label(&input.reason), state.site_url));
    Ok((StatusCode::ACCEPTED, Json(json!({ "id": id }))))
}

// ----- the public record --------------------------------------------------------------

#[derive(Deserialize)]
struct BlockedQuery {
    q: Option<String>,
    status: Option<String>,
}

async fn blocked(St(state): St<State>, Query(query): Query<BlockedQuery>) -> ApiResult<Json<Value>> {
    let conn = state.db.conn();
    let since_cutoff = now_ms() - SHOW_UNBLOCKED_MS;
    let mut stmt = conn.prepare(
        "SELECT b.domain, b.reason, b.summary, b.status, b.since, b.unblocked_at,
                EXISTS(SELECT 1 FROM appeals a WHERE a.domain = b.domain AND a.status = 'review')
         FROM blocks b
         WHERE b.status = 'blocked' OR b.unblocked_at >= ?1
         ORDER BY COALESCE(b.unblocked_at, b.since) DESC",
    )?;
    let rows = stmt.query_map(params![since_cutoff], |row| {
        let status: String = row.get(3)?;
        let appeal: bool = row.get(6)?;
        let reason: String = row.get(1)?;
        Ok(json!({
            "domain": row.get::<_, String>(0)?,
            "reason": reason,
            "reasonLabel": reason_label(&reason),
            "summary": row.get::<_, String>(2)?,
            "status": if status == "unblocked" { "unblocked" } else if appeal { "appeal" } else { "blocked" },
            "since": row.get::<_, i64>(4)?,
            "unblockedAt": row.get::<_, Option<i64>>(5)?,
        }))
    })?;
    let all: Vec<Value> = rows.collect::<Result<_, _>>()?;
    let count = |s: &str| all.iter().filter(|i| i["status"] == s).count();
    let counts = json!({ "all": all.len(), "blocked": count("blocked"), "appeal": count("appeal"), "unblocked": count("unblocked") });
    let q = query.q.unwrap_or_default().trim().to_ascii_lowercase();
    let items: Vec<&Value> = all
        .iter()
        .filter(|i| query.status.as_deref().is_none_or(|s| s == "all" || i["status"] == s))
        .filter(|i| q.is_empty() || i["domain"].as_str().is_some_and(|d| d.contains(&q)))
        .collect();
    Ok(Json(json!({ "items": items, "counts": counts })))
}

async fn changes(St(state): St<State>) -> ApiResult<Json<Value>> {
    let conn = state.db.conn();
    let mut stmt = conn.prepare("SELECT domain, kind, detail, at FROM changes ORDER BY id DESC LIMIT 200")?;
    let items: Vec<Value> = stmt
        .query_map([], |row| Ok(json!({ "domain": row.get::<_, String>(0)?, "kind": row.get::<_, String>(1)?, "detail": row.get::<_, String>(2)?, "at": row.get::<_, i64>(3)? })))?
        .collect::<Result<_, _>>()?;
    Ok(Json(json!({ "items": items })))
}

// ----- appeals ---------------------------------------------------------------------------

#[derive(Deserialize)]
struct StartIn {
    domain: String,
}

/// Step 1: the website, which must be blocked now. Returns the secret that
/// unlocks this appeal and the value to put in DNS or the file.
async fn start_appeal(St(state): St<State>, ClientIp(ip): ClientIp, Json(input): Json<StartIn>) -> ApiResult<impl IntoResponse> {
    if !state.limits.allow("appeal", ip, 10) {
        return Err(ApiError(StatusCode::TOO_MANY_REQUESTS, "Too many appeals from here. Try again in an hour.".into()));
    }
    let domain = normalize_domain(&input.domain).ok_or_else(|| ApiError::bad("That doesn't look like a website address."))?;
    let conn = state.db.conn();
    let block: Option<(String, String, i64)> = conn
        .query_row("SELECT reason, summary, since FROM blocks WHERE domain = ?1 AND status = 'blocked'", params![domain], |r| Ok((r.get(0)?, r.get(1)?, r.get(2)?)))
        .optional()?;
    let Some((reason, summary, since)) = block else {
        return Err(ApiError::not_found(format!("{domain} isn't blocked, so there's nothing to appeal.")));
    };
    let reviewing: bool = conn.query_row("SELECT EXISTS(SELECT 1 FROM appeals WHERE domain = ?1 AND status = 'review')", params![domain], |r| r.get(0))?;
    if reviewing {
        return Err(ApiError(StatusCode::CONFLICT, format!("An appeal for {domain} is already being reviewed. We'll email the person who sent it.")));
    }
    let id = random_hex(6);
    let token = random_hex(16);
    let value = format!("pontra-verify={}", random_hex(8));
    conn.execute(
        "INSERT INTO appeals (id, token_hash, domain, verify_value, status, created_at) VALUES (?1, ?2, ?3, ?4, 'draft', ?5)",
        params![id, sha256_hex(&token), domain, value, now_ms()],
    )?;
    Ok((
        StatusCode::CREATED,
        Json(json!({
            "id": id,
            "token": token,
            "domain": domain,
            "block": { "reason": reason, "reasonLabel": reason_label(&reason), "summary": summary, "since": since },
            "verify": {
                "value": value,
                "dns": { "type": "TXT", "name": domain, "value": value },
                "file": { "url": format!("https://{domain}/.well-known/pontra-verify.txt"), "value": value },
            },
        })),
    ))
}

struct Appeal {
    domain: String,
    token_hash: String,
    verify_value: String,
    verified_at: Option<i64>,
    verify_method: Option<String>,
    message: Option<String>,
    status: String,
    decision: Option<String>,
    created_at: i64,
    submitted_at: Option<i64>,
    decided_at: Option<i64>,
    email: Option<String>,
}

fn load(state: &State, id: &str, token: &str) -> ApiResult<Appeal> {
    let appeal = state
        .db
        .conn()
        .query_row(
            "SELECT domain, token_hash, verify_value, verified_at, verify_method, message, status, decision, created_at, submitted_at, decided_at, email FROM appeals WHERE id = ?1",
            params![id],
            |r| {
                Ok(Appeal {
                    domain: r.get(0)?,
                    token_hash: r.get(1)?,
                    verify_value: r.get(2)?,
                    verified_at: r.get(3)?,
                    verify_method: r.get(4)?,
                    message: r.get(5)?,
                    status: r.get(6)?,
                    decision: r.get(7)?,
                    created_at: r.get(8)?,
                    submitted_at: r.get(9)?,
                    decided_at: r.get(10)?,
                    email: r.get(11)?,
                })
            },
        )
        .optional()?;
    // The same answer for a wrong id and a wrong secret.
    match appeal {
        Some(a) if same_secret(&sha256_hex(token), &a.token_hash) => Ok(a),
        _ => Err(ApiError::not_found("We couldn't find that appeal. Check the link we sent you.")),
    }
}

fn status_json(id: &str, a: &Appeal) -> Value {
    json!({
        "id": id,
        "domain": a.domain,
        "status": a.status,
        "verify": { "value": a.verify_value, "verifiedAt": a.verified_at, "method": a.verify_method },
        "message": a.message,
        "email": a.email,
        "decision": a.decision,
        "createdAt": a.created_at,
        "submittedAt": a.submitted_at,
        "decidedAt": a.decided_at,
    })
}

#[derive(Deserialize)]
struct TokenQuery {
    token: String,
}

async fn appeal_status(St(state): St<State>, Path(id): Path<String>, Query(q): Query<TokenQuery>) -> ApiResult<Json<Value>> {
    let a = load(&state, &id, &q.token)?;
    Ok(Json(status_json(&id, &a)))
}

#[derive(Deserialize)]
struct TokenBody {
    token: String,
}

/// Step 2: look for the value in DNS or the file.
async fn verify_appeal(St(state): St<State>, ClientIp(ip): ClientIp, Path(id): Path<String>, Json(body): Json<TokenBody>) -> ApiResult<Json<Value>> {
    let a = load(&state, &id, &body.token)?;
    if a.verified_at.is_some() {
        return Ok(Json(status_json(&id, &a)));
    }
    if !state.limits.allow("verify", ip, 30) {
        return Err(ApiError(StatusCode::TOO_MANY_REQUESTS, "Too many checks. Try again in a few minutes.".into()));
    }
    let Some(method) = (state.checker)(a.domain.clone(), a.verify_value.clone()).await else {
        return Err(ApiError(
            StatusCode::UNPROCESSABLE_ENTITY,
            format!("We couldn't find {} on {} yet. DNS changes can take a few minutes.", a.verify_value, a.domain),
        ));
    };
    state.db.conn().execute("UPDATE appeals SET verified_at = ?1, verify_method = ?2 WHERE id = ?3", params![now_ms(), method, id])?;
    let a = load(&state, &id, &body.token)?;
    Ok(Json(status_json(&id, &a)))
}

#[derive(Deserialize)]
struct SubmitIn {
    token: String,
    message: String,
    email: String,
}

/// Step 3: what changed, and where to reply. The public list shows
/// "Appeal under review" from now on.
async fn submit_appeal(St(state): St<State>, Path(id): Path<String>, Json(input): Json<SubmitIn>) -> ApiResult<Json<Value>> {
    let a = load(&state, &id, &input.token)?;
    if a.status != "draft" {
        return Ok(Json(status_json(&id, &a)));
    }
    if a.verified_at.is_none() {
        return Err(ApiError(StatusCode::FORBIDDEN, "Prove the website is yours first.".into()));
    }
    let message = input.message.trim();
    if message.chars().count() < 10 {
        return Err(ApiError::bad("Tell us a little more about what changed."));
    }
    let email = input.email.trim();
    if !valid_email(email) {
        return Err(ApiError::bad("That email doesn't look right."));
    }
    let message: String = message.chars().take(4000).collect();
    let now = now_ms();
    {
        let conn = state.db.conn();
        let reviewing: bool = conn.query_row("SELECT EXISTS(SELECT 1 FROM appeals WHERE domain = ?1 AND status = 'review')", params![a.domain], |r| r.get(0))?;
        if reviewing {
            return Err(ApiError(StatusCode::CONFLICT, format!("An appeal for {} is already being reviewed.", a.domain)));
        }
        conn.execute("UPDATE appeals SET message = ?1, email = ?2, status = 'review', submitted_at = ?3 WHERE id = ?4", params![message, email, now, id])?;
        conn.execute("INSERT INTO changes (domain, kind, detail, at) VALUES (?1, 'appeal_opened', '', ?2)", params![a.domain, now])?;
    }
    let link = format!("{}/appeals/{id}?token={}", state.site_url, input.token);
    state.mail.send(
        email,
        &format!("We got your appeal for {}", a.domain),
        format!("Thanks. A person will review your appeal for {} and email you the decision.\n\nYou can follow it here:\n{link}\n\nThe website stays blocked until then.", a.domain),
    );
    state.mail.to_reviewers(&format!("New appeal: {}", a.domain), format!("{message}\n\nReview it at {}/admin", state.site_url));
    let a = load(&state, &id, &input.token)?;
    Ok(Json(status_json(&id, &a)))
}
