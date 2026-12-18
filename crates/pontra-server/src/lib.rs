//! The Pontra report, block list and appeal server (api.pontra.dev).
//!
//! - Apps download the signed block list from `GET /v1/blocklist`.
//! - People report websites from the app or pontra.dev: `POST /v1/reports`.
//! - Anyone can see what's blocked and why: `GET /v1/blocked`, `GET /v1/changes`.
//! - Website owners appeal after proving the site is theirs: `/v1/appeals`.
//! - A person reviews reports and appeals at `/admin`. Nothing is blocked
//!   automatically.

pub mod db;
pub mod list;
pub mod mail;
pub mod ownership;
pub mod util;

mod admin;
mod public;

use std::sync::Arc;

use axum::Router;
use axum::http::{HeaderValue, Method, StatusCode, header};
use axum::response::{IntoResponse, Response};
use ed25519_dalek::SigningKey;
use serde_json::json;
use tower_http::cors::CorsLayer;
use tower_http::limit::RequestBodyLimitLayer;

use crate::db::Db;
use crate::mail::Mailer;
use crate::ownership::Checker;
use crate::util::Limits;

#[derive(Clone)]
pub struct State {
    pub db: Arc<Db>,
    pub key: Arc<SigningKey>,
    /// The bearer token for /admin. Without one, /admin is off.
    pub admin_token: Option<String>,
    pub limits: Arc<Limits>,
    pub mail: Mailer,
    pub checker: Checker,
    /// Mixed into the senders' hashed addresses.
    pub salt: String,
    /// Where appeal links in emails point.
    pub site_url: String,
    /// Websites allowed to call the API from a browser.
    pub allowed_origins: Vec<String>,
}

impl State {
    /// Makes sure a list exists, so apps always get one.
    pub fn ensure_list(&self) -> anyhow::Result<()> {
        let conn = self.db.conn();
        if list::current(&conn).is_none() {
            list::publish(&conn, &self.key, util::now_ms())?;
        }
        Ok(())
    }
}

pub fn router(state: State) -> Router {
    let origins: Vec<HeaderValue> = state.allowed_origins.iter().filter_map(|o| o.parse().ok()).collect();
    let cors = CorsLayer::new()
        .allow_origin(origins)
        .allow_methods([Method::GET, Method::POST])
        .allow_headers([header::CONTENT_TYPE]);
    Router::new()
        .merge(public::routes().layer(cors))
        .merge(admin::routes())
        .route("/health", axum::routing::get(|| async { "ok" }))
        .layer(RequestBodyLimitLayer::new(64 * 1024))
        .with_state(state)
}

/// An error the caller sees: a status and one plain sentence.
#[derive(Debug)]
pub struct ApiError(pub StatusCode, pub String);

impl ApiError {
    pub fn bad(msg: impl Into<String>) -> Self {
        Self(StatusCode::BAD_REQUEST, msg.into())
    }
    pub fn not_found(msg: impl Into<String>) -> Self {
        Self(StatusCode::NOT_FOUND, msg.into())
    }
}

impl IntoResponse for ApiError {
    fn into_response(self) -> Response {
        (self.0, axum::Json(json!({ "error": self.1 }))).into_response()
    }
}

impl From<rusqlite::Error> for ApiError {
    fn from(error: rusqlite::Error) -> Self {
        tracing::error!("database: {error}");
        Self(StatusCode::INTERNAL_SERVER_ERROR, "Something went wrong on our side. Please try again.".into())
    }
}

impl From<anyhow::Error> for ApiError {
    fn from(error: anyhow::Error) -> Self {
        tracing::error!("{error:#}");
        Self(StatusCode::INTERNAL_SERVER_ERROR, "Something went wrong on our side. Please try again.".into())
    }
}

pub type ApiResult<T> = Result<T, ApiError>;
