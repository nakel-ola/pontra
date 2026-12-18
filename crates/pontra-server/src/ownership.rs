//! Proving a website is yours: a DNS TXT record on the domain, or a file at
//! https://<domain>/.well-known/pontra-verify.txt, holding the appeal's value.

use std::net::{IpAddr, SocketAddr};
use std::sync::Arc;
use std::time::Duration;

use futures_util::future::BoxFuture;
use hickory_resolver::TokioResolver;
use hickory_resolver::proto::rr::RData;

/// Looks for `value` on `domain`. Answers how it was found: "dns" or "file".
pub type Checker = Arc<dyn Fn(String, String) -> BoxFuture<'static, Option<&'static str>> + Send + Sync>;

pub fn real_checker() -> anyhow::Result<Checker> {
    let resolver = Arc::new(TokioResolver::builder_tokio()?.build()?);
    Ok(Arc::new(move |domain: String, value: String| {
        let resolver = resolver.clone();
        Box::pin(async move {
            if dns_has(&resolver, &domain, &value).await {
                return Some("dns");
            }
            if file_has(&resolver, &domain, &value).await {
                return Some("file");
            }
            None
        })
    }))
}

async fn dns_has(resolver: &TokioResolver, domain: &str, value: &str) -> bool {
    let Ok(lookup) = resolver.txt_lookup(format!("{domain}.")).await else { return false };
    lookup.answers().iter().any(|record| match &record.data {
        RData::TXT(txt) => txt.to_string().trim().trim_matches('"') == value,
        _ => false,
    })
}

/// Fetches the file over https, only from a public address, without following
/// redirects and reading at most 4 KB.
async fn file_has(resolver: &TokioResolver, domain: &str, value: &str) -> bool {
    let Ok(ips) = resolver.lookup_ip(format!("{domain}.")).await else { return false };
    let Some(ip) = ips.iter().find(|ip| is_public(*ip)) else { return false };
    if ips.iter().any(|ip| !is_public(ip)) {
        return false;
    }
    let Ok(client) = reqwest::Client::builder()
        .redirect(reqwest::redirect::Policy::none())
        .timeout(Duration::from_secs(10))
        .resolve(domain, SocketAddr::new(ip, 443))
        .user_agent("pontra-verify/1")
        .build()
    else {
        return false;
    };
    let Ok(mut response) = client.get(format!("https://{domain}/.well-known/pontra-verify.txt")).send().await else { return false };
    if !response.status().is_success() {
        return false;
    }
    let mut body = Vec::new();
    while let Ok(Some(chunk)) = response.chunk().await {
        body.extend_from_slice(&chunk);
        if body.len() > 4096 {
            return false;
        }
    }
    String::from_utf8_lossy(&body).lines().any(|line| line.trim() == value)
}

fn is_public(ip: IpAddr) -> bool {
    match ip {
        IpAddr::V4(v4) => {
            let [a, b, ..] = v4.octets();
            !(v4.is_private() || v4.is_loopback() || v4.is_link_local() || v4.is_unspecified() || v4.is_broadcast() || v4.is_documentation()
                || a == 0 || (a == 100 && (64..128).contains(&b)) || a >= 224)
        }
        IpAddr::V6(v6) => {
            let first = v6.segments()[0];
            !(v6.is_loopback() || v6.is_unspecified() || (first & 0xfe00) == 0xfc00 || (first & 0xffc0) == 0xfe80 || v6.is_multicast()
                || v6.to_ipv4_mapped().is_some_and(|v4| !is_public(IpAddr::V4(v4))))
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn private_addresses_are_refused() {
        for ip in ["10.0.0.1", "127.0.0.1", "192.168.1.1", "169.254.169.254", "100.64.0.1", "::1", "fd00::1", "::ffff:127.0.0.1"] {
            assert!(!is_public(ip.parse().unwrap()), "{ip}");
        }
        assert!(is_public("1.1.1.1".parse().unwrap()));
    }
}
