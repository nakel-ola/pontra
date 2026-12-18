//! Runs api.pontra.dev.
//!
//! Settings come from the environment:
//!   PONTRA_SIGNING_KEY    path to the Ed25519 block list key (PKCS#8 PEM). Required.
//!   PONTRA_DB             SQLite file (default: pontra-server.db)
//!   PONTRA_ADDR           where to listen (default: 127.0.0.1:8787)
//!   PONTRA_ADMIN_TOKEN    turns on /admin; at least 24 characters
//!   PONTRA_SALT           mixed into hashed sender addresses (default: random per start)
//!   PONTRA_SITE_URL       used in emails (default: https://pontra.dev)
//!   PONTRA_ALLOWED_ORIGINS comma-separated sites allowed to call from a browser (default: https://pontra.dev)
//!   PONTRA_TRUST_PROXY=1  read the sender address from X-Forwarded-For
//!   RESEND_API_KEY, PONTRA_MAIL_FROM, PONTRA_REVIEWERS_EMAIL  for emails
//!
//! `pontra-server public-key` prints the key the app must carry.

use std::net::SocketAddr;
use std::sync::Arc;

use anyhow::Context;
use ed25519_dalek::SigningKey;
use ed25519_dalek::pkcs8::DecodePrivateKey;
use pontra_server::{State, db::Db, mail::Mailer, ownership, router, util};

#[tokio::main]
async fn main() -> anyhow::Result<()> {
    tracing_subscriber::fmt().with_env_filter(tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "info".into())).init();

    let key_path = std::env::var("PONTRA_SIGNING_KEY").context("set PONTRA_SIGNING_KEY to the block list key file")?;
    let pem = std::fs::read_to_string(&key_path).with_context(|| format!("couldn't read {key_path}"))?;
    let key = SigningKey::from_pkcs8_pem(&pem).context("the signing key isn't an Ed25519 PKCS#8 PEM file")?;
    let public = key.verifying_key().to_bytes();

    if std::env::args().nth(1).as_deref() == Some("public-key") {
        println!("{}", public.iter().map(|b| format!("0x{b:02x}")).collect::<Vec<_>>().join(", "));
        return Ok(());
    }

    let admin_token = std::env::var("PONTRA_ADMIN_TOKEN").ok().filter(|t| !t.is_empty());
    if admin_token.as_ref().is_some_and(|t| t.len() < 24) {
        anyhow::bail!("PONTRA_ADMIN_TOKEN must be at least 24 characters");
    }
    let db_path = std::env::var("PONTRA_DB").unwrap_or_else(|_| "pontra-server.db".into());
    let state = State {
        db: Arc::new(Db::open(db_path.as_ref())?),
        key: Arc::new(key),
        admin_token,
        limits: Default::default(),
        mail: Mailer::from_env(),
        checker: ownership::real_checker()?,
        salt: std::env::var("PONTRA_SALT").unwrap_or_else(|_| util::random_hex(16)),
        site_url: std::env::var("PONTRA_SITE_URL").unwrap_or_else(|_| "https://pontra.dev".into()).trim_end_matches('/').to_string(),
        allowed_origins: std::env::var("PONTRA_ALLOWED_ORIGINS")
            .unwrap_or_else(|_| "https://pontra.dev".into())
            .split(',')
            .map(|s| s.trim().to_string())
            .filter(|s| !s.is_empty())
            .collect(),
    };
    state.ensure_list()?;
    if public != pontra_core_public_key() {
        tracing::warn!("this signing key doesn't match the key built into the app; apps will ignore this list");
    }

    let addr: SocketAddr = std::env::var("PONTRA_ADDR").unwrap_or_else(|_| "127.0.0.1:8787".into()).parse().context("PONTRA_ADDR")?;
    let admin = if state.admin_token.is_some() { "on" } else { "off (set PONTRA_ADMIN_TOKEN)" };
    tracing::info!("listening on http://{addr} · admin {admin} · db {db_path}");
    let listener = tokio::net::TcpListener::bind(addr).await?;
    axum::serve(listener, router(state).into_make_service_with_connect_info::<SocketAddr>()).with_graceful_shutdown(shutdown()).await?;
    Ok(())
}

/// The key `pontra-core` checks lists with (copied, so the server doesn't
/// pull in the whole engine).
fn pontra_core_public_key() -> [u8; 32] {
    [
        0x8f, 0x9c, 0x85, 0xc2, 0xd4, 0x3c, 0x79, 0x0a, 0x9e, 0x30, 0x60, 0x31, 0x68, 0xf7, 0x92, 0xdc, 0x66, 0xe5, 0xb5, 0xaa, 0x6d, 0x3b, 0x27,
        0xba, 0xea, 0xd2, 0x90, 0xfb, 0x84, 0xb6, 0x3d, 0x4c,
    ]
}

async fn shutdown() {
    let _ = tokio::signal::ctrl_c().await;
}
