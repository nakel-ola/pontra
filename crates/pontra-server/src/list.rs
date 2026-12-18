//! The signed block list, in exactly the shape the app checks
//! (see `pontra_core::blocklist`).

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use ed25519_dalek::{Signer, SigningKey};
use rusqlite::{Connection, params};
use serde::Serialize;

#[derive(Debug, Clone, Serialize)]
pub struct SignedList {
    pub version: u64,
    pub domains: Vec<String>,
    pub signature: String,
}

/// What the signature covers. Must match `pontra_core::blocklist::signed_bytes`.
pub fn signed_bytes(version: u64, domains: &[String]) -> Vec<u8> {
    let mut text = format!("pontra-blocklist\n{version}\n");
    for domain in domains {
        text.push_str(domain);
        text.push('\n');
    }
    text.into_bytes()
}

pub fn sign(key: &SigningKey, version: u64, domains: Vec<String>) -> SignedList {
    let signature = STANDARD.encode(key.sign(&signed_bytes(version, &domains)).to_bytes());
    SignedList { version, domains, signature }
}

/// Signs the current blocks as a new version and stores it. The version is
/// the time in seconds, and always above the last one, so apps never skip it.
pub fn publish(conn: &Connection, key: &SigningKey, now_ms: i64) -> anyhow::Result<SignedList> {
    let mut stmt = conn.prepare("SELECT domain FROM blocks WHERE status = 'blocked' ORDER BY domain")?;
    let domains = stmt.query_map([], |row| row.get::<_, String>(0))?.collect::<Result<Vec<_>, _>>()?;
    let last: u64 = conn.query_row("SELECT version FROM list WHERE id = 1", [], |row| row.get::<_, i64>(0)).map(|v| v as u64).unwrap_or(0);
    let version = ((now_ms / 1000) as u64).max(last + 1);
    let list = sign(key, version, domains);
    conn.execute(
        "INSERT INTO list (id, version, body) VALUES (1, ?1, ?2) ON CONFLICT(id) DO UPDATE SET version = ?1, body = ?2",
        params![version as i64, serde_json::to_string(&list)?],
    )?;
    tracing::info!("published block list version {version} ({} domains)", list.domains.len());
    Ok(list)
}

/// The stored list, as the app downloads it.
pub fn current(conn: &Connection) -> Option<String> {
    conn.query_row("SELECT body FROM list WHERE id = 1", [], |row| row.get(0)).ok()
}
