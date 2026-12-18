//! Small helpers: time, ids, domains, emails, the sender's address.

use std::collections::HashMap;
use std::net::{IpAddr, SocketAddr};
use std::sync::Mutex;
use std::time::Instant;

use axum::extract::{ConnectInfo, FromRequestParts};
use axum::http::request::Parts;
use rand::RngCore;
use sha2::{Digest, Sha256};

pub fn now_ms() -> i64 {
    std::time::SystemTime::now().duration_since(std::time::UNIX_EPOCH).map(|d| d.as_millis() as i64).unwrap_or(0)
}

/// A random id or secret, as lower-case hex.
pub fn random_hex(bytes: usize) -> String {
    let mut buf = vec![0u8; bytes];
    rand::thread_rng().fill_bytes(&mut buf);
    buf.iter().map(|b| format!("{b:02x}")).collect()
}

pub fn sha256_hex(text: &str) -> String {
    Sha256::digest(text.as_bytes()).iter().map(|b| format!("{b:02x}")).collect()
}

/// Compares two secrets without leaking how much of them matched.
pub fn same_secret(a: &str, b: &str) -> bool {
    let (a, b) = (sha256_hex(a), sha256_hex(b));
    a.bytes().zip(b.bytes()).fold(0u8, |acc, (x, y)| acc | (x ^ y)) == 0
}

/// "https://App.Example.com:443/page" → "app.example.com". Only real, public
/// looking domains pass: letters, digits, dashes and dots, with at least one dot.
pub fn normalize_domain(input: &str) -> Option<String> {
    let mut s = input.trim().to_ascii_lowercase();
    if let Some((_, rest)) = s.split_once("://") {
        s = rest.to_string();
    }
    let s = s.split(['/', '?', '#']).next().unwrap_or("");
    let s = s.rsplit_once('@').map_or(s, |(_, host)| host);
    let s = s.split(':').next().unwrap_or("").trim_end_matches('.');
    let s = s.strip_prefix("www.").unwrap_or(s);
    let valid = !s.is_empty()
        && s.len() <= 253
        && s.contains('.')
        && s.split('.').all(|label| !label.is_empty() && label.len() <= 63 && !label.starts_with('-') && !label.ends_with('-'))
        && s.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-' || b == b'.')
        && !s.split('.').next_back().is_some_and(|tld| tld.bytes().all(|b| b.is_ascii_digit()));
    valid.then(|| s.to_string())
}

pub fn valid_email(email: &str) -> bool {
    let email = email.trim();
    email.len() <= 254 && email.split_once('@').is_some_and(|(user, host)| !user.is_empty() && host.contains('.') && !email.contains(char::is_whitespace))
}

pub const REASONS: [&str; 4] = ["impersonation", "misuse", "overreach", "other"];

pub fn reason_label(reason: &str) -> &'static str {
    match reason {
        "impersonation" => "Pretending to be someone else",
        "misuse" => "Misusing people's AI",
        "overreach" => "Asking for more than it needs",
        _ => "Breaking the rules another way",
    }
}

/// The sender's address: the connection, or the first X-Forwarded-For entry
/// when the server runs behind a proxy it trusts (`PONTRA_TRUST_PROXY=1`).
pub struct ClientIp(pub IpAddr);

impl<S: Send + Sync> FromRequestParts<S> for ClientIp {
    type Rejection = std::convert::Infallible;

    async fn from_request_parts(parts: &mut Parts, _: &S) -> Result<Self, Self::Rejection> {
        if std::env::var("PONTRA_TRUST_PROXY").is_ok_and(|v| v == "1")
            && let Some(ip) = parts
                .headers
                .get("x-forwarded-for")
                .and_then(|v| v.to_str().ok())
                .and_then(|v| v.split(',').next())
                .and_then(|v| v.trim().parse().ok())
        {
            return Ok(ClientIp(ip));
        }
        let ip = parts.extensions.get::<ConnectInfo<SocketAddr>>().map(|c| c.0.ip()).unwrap_or(IpAddr::from([127, 0, 0, 1]));
        Ok(ClientIp(ip))
    }
}

/// At most `max` requests per hour from one address, per kind of request.
/// (kind, address) → (window start, requests in it)
type Windows = HashMap<(&'static str, IpAddr), (Instant, u32)>;

#[derive(Default)]
pub struct Limits(Mutex<Windows>);

impl Limits {
    pub fn allow(&self, kind: &'static str, ip: IpAddr, max: u32) -> bool {
        let mut map = self.0.lock().unwrap_or_else(|p| p.into_inner());
        let now = Instant::now();
        if map.len() > 50_000 {
            map.retain(|_, (start, _)| now.duration_since(*start).as_secs() < 3600);
        }
        let entry = map.entry((kind, ip)).or_insert((now, 0));
        if now.duration_since(entry.0).as_secs() >= 3600 {
            *entry = (now, 0);
        }
        entry.1 += 1;
        entry.1 <= max
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn domains() {
        assert_eq!(normalize_domain("https://App.Example.com:443/x?y").as_deref(), Some("app.example.com"));
        assert_eq!(normalize_domain("www.example.com").as_deref(), Some("example.com"));
        assert_eq!(normalize_domain("example.com.").as_deref(), Some("example.com"));
        assert_eq!(normalize_domain("localhost"), None);
        assert_eq!(normalize_domain("10.0.0.1"), None);
        assert_eq!(normalize_domain("exa mple.com"), None);
        assert_eq!(normalize_domain("-bad.com"), None);
        assert_eq!(normalize_domain("user@evil.com/x").as_deref(), Some("evil.com"));
    }

    #[test]
    fn emails() {
        assert!(valid_email("a@b.co"));
        assert!(!valid_email("nope"));
        assert!(!valid_email("a b@c.com"));
    }
}
