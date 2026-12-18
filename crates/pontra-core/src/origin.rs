//! Which website is talking to Pontra, from the browser's `Origin` header.
//!
//! Pontra trusts only this: never the name a website gives itself. Public
//! websites must be `https`. Local ones (`localhost`, `127.0.0.1`) are allowed
//! only while Developer mode is on, and each port is its own website.

use std::fmt;

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum OriginKind {
    /// An `https` website on a domain name.
    Public,
    /// `localhost` or `127.0.0.1`, on any port and scheme.
    Local,
}

#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Origin {
    /// The normalized origin, such as `https://fabrikam.com` or `http://localhost:3000`.
    pub value: String,
    /// What people see: `fabrikam.com` or `localhost:3000`.
    pub display: String,
    pub kind: OriginKind,
}

#[derive(Debug, Clone, PartialEq, Eq, thiserror::Error)]
pub enum OriginError {
    /// Plain `http`, an IP address, or a local origin while Developer mode is off.
    #[error("insecure origin: {0}")]
    Insecure(String),
    #[error("not a website origin: {0}")]
    Invalid(String),
}

impl fmt::Display for Origin {
    fn fmt(&self, f: &mut fmt::Formatter<'_>) -> fmt::Result {
        f.write_str(&self.value)
    }
}

/// Checks the `Origin` header of a request.
pub fn check(header: &str, dev_mode: bool) -> Result<Origin, OriginError> {
    let header = header.trim();
    let invalid = || OriginError::Invalid(header.to_owned());
    let (scheme, rest) = header.split_once("://").ok_or_else(invalid)?;
    let scheme = scheme.to_ascii_lowercase();
    if rest.is_empty() || rest.contains(['/', '?', '#', '@', ' ']) {
        return Err(invalid());
    }
    let (host, port) = split_port(rest).ok_or_else(invalid)?;
    let host = host.to_ascii_lowercase();
    if host.is_empty() {
        return Err(invalid());
    }
    let default_port = match scheme.as_str() {
        "https" => 443,
        "http" => 80,
        _ => return Err(invalid()),
    };
    let port = port.filter(|p| *p != default_port);
    let host_port = match port {
        Some(port) => format!("{host}:{port}"),
        None => host.clone(),
    };
    let value = format!("{scheme}://{host_port}");

    if host == "localhost" || host == "127.0.0.1" || host == "[::1]" {
        return if dev_mode {
            Ok(Origin { value, display: host_port, kind: OriginKind::Local })
        } else {
            Err(OriginError::Insecure(value))
        };
    }
    if scheme != "https" || is_ip_literal(&host) || !host.contains('.') {
        return Err(OriginError::Insecure(value));
    }
    if !host.chars().all(|c| c.is_ascii_alphanumeric() || c == '-' || c == '.') {
        return Err(invalid());
    }
    Ok(Origin { value, display: host_port, kind: OriginKind::Public })
}

fn split_port(rest: &str) -> Option<(&str, Option<u16>)> {
    if rest.starts_with('[') {
        let end = rest.find(']')?;
        let (host, after) = rest.split_at(end + 1);
        return match after.strip_prefix(':') {
            Some(port) => Some((host, Some(port.parse().ok()?))),
            None if after.is_empty() => Some((host, None)),
            None => None,
        };
    }
    match rest.rsplit_once(':') {
        Some((host, port)) => Some((host, Some(port.parse().ok()?))),
        None => Some((rest, None)),
    }
}

fn is_ip_literal(host: &str) -> bool {
    host.starts_with('[') || host.split('.').all(|part| part.parse::<u8>().is_ok())
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn accepts_https_domains() {
        let origin = check("https://Fabrikam.com", false).unwrap();
        assert_eq!(origin.value, "https://fabrikam.com");
        assert_eq!(origin.display, "fabrikam.com");
        assert_eq!(origin.kind, OriginKind::Public);
        assert_eq!(check("https://app.contoso.com:443", false).unwrap().value, "https://app.contoso.com");
        assert_eq!(check("https://app.contoso.com:8443", false).unwrap().display, "app.contoso.com:8443");
    }

    #[test]
    fn refuses_plain_http_and_addresses() {
        for origin in ["http://fabrikam.com", "https://192.168.1.4", "http://192.168.1.4:3000", "https://intranet", "https://10.0.0.1"] {
            assert!(matches!(check(origin, true), Err(OriginError::Insecure(_))), "{origin}");
        }
    }

    #[test]
    fn local_origins_need_developer_mode() {
        assert!(matches!(check("http://localhost:3000", false), Err(OriginError::Insecure(_))));
        let local = check("http://localhost:3000", true).unwrap();
        assert_eq!((local.kind, local.display.as_str()), (OriginKind::Local, "localhost:3000"));
        assert_ne!(local.value, check("http://localhost:5173", true).unwrap().value);
        assert_eq!(check("http://127.0.0.1:8080", true).unwrap().kind, OriginKind::Local);
    }

    #[test]
    fn refuses_junk() {
        for origin in ["null", "", "file://", "chrome-extension://abc", "https://a.com/path", "https://user@a.com", "https://a.com:99999"] {
            assert!(matches!(check(origin, true), Err(OriginError::Invalid(_))), "{origin}");
        }
    }
}
