//! The shared blocklist and reports: the only part of Pontra that talks to a
//! Pontra server.
//!
//! Once a day Pontra downloads a signed list of blocked domains. It sends
//! nothing about the person to fetch it. A domain on the list cannot pair, and
//! existing pairings pause. Reports go out only when the person sends one.

use base64::Engine;
use base64::engine::general_purpose::STANDARD;
use ed25519_dalek::{Signature, Verifier, VerifyingKey};
use serde::{Deserialize, Serialize};
use serde_json::json;

use crate::engine::Pontra;
use crate::store::{DAY_MS, Data};
use crate::util::now_ms;

/// The key the blocklist is signed with. The private half is kept outside the repo.
pub const PUBLIC_KEY: [u8; 32] = [
    0x8f, 0x9c, 0x85, 0xc2, 0xd4, 0x3c, 0x79, 0x0a, 0x9e, 0x30, 0x60, 0x31, 0x68, 0xf7, 0x92, 0xdc, 0x66, 0xe5, 0xb5, 0xaa, 0x6d, 0x3b, 0x27,
    0xba, 0xea, 0xd2, 0x90, 0xfb, 0x84, 0xb6, 0x3d, 0x4c,
];

pub fn blocklist_url() -> String {
    std::env::var("PONTRA_BLOCKLIST_URL").unwrap_or_else(|_| "https://pontra.dev/v1/blocklist".into())
}

pub fn reports_url() -> String {
    std::env::var("PONTRA_REPORTS_URL").unwrap_or_else(|_| "https://pontra.dev/v1/reports".into())
}

#[derive(Debug, Clone, Serialize, Deserialize)]
pub struct SignedList {
    pub version: u64,
    pub domains: Vec<String>,
    /// Ed25519 over [`signed_bytes`], base64.
    pub signature: String,
}

/// What the signature covers.
pub fn signed_bytes(version: u64, domains: &[String]) -> Vec<u8> {
    let mut text = format!("pontra-blocklist\n{version}\n");
    for domain in domains {
        text.push_str(domain);
        text.push('\n');
    }
    text.into_bytes()
}

pub fn verify(list: &SignedList, key: &[u8; 32]) -> bool {
    let Ok(key) = VerifyingKey::from_bytes(key) else { return false };
    let Ok(bytes) = STANDARD.decode(&list.signature) else { return false };
    let Ok(signature) = Signature::from_slice(&bytes) else { return false };
    key.verify(&signed_bytes(list.version, &list.domains), &signature).is_ok()
}

/// A website is blocked when its host is a listed domain or under one.
/// Local websites never are. Trailing dots are ignored on both sides:
/// `adatum.com.` is the same host as `adatum.com`.
pub fn is_blocked(data: &Data, origin: &str) -> bool {
    let Some((scheme, rest)) = origin.split_once("://") else { return false };
    if scheme != "https" {
        return false;
    }
    let host = rest.rsplit_once(':').map_or(rest, |(h, _)| h).trim_end_matches('.');
    data.blocklist.iter().map(|domain| domain.trim_end_matches('.')).filter(|domain| !domain.is_empty()).any(|domain| host == domain || host.ends_with(&format!(".{domain}")))
}

impl Pontra {
    /// Downloads the list if a day has passed. Errors are logged, not shown.
    pub async fn refresh_blocklist(&self, force: bool) {
        let checked = self.store().data.blocklist_checked;
        if !force && now_ms().saturating_sub(checked) < DAY_MS {
            return;
        }
        match fetch_list().await {
            Ok(list) => {
                self.apply_blocklist(list, &PUBLIC_KEY);
            }
            Err(error) => tracing::info!("blocklist not updated: {error:#}"),
        }
        let mut store = self.store();
        store.data.blocklist_checked = now_ms();
        self.save(&store);
    }

    /// Applies a list if its signature checks out and it is newer.
    pub fn apply_blocklist(&self, list: SignedList, key: &[u8; 32]) -> bool {
        if !verify(&list, key) {
            tracing::warn!("ignored a blocklist with a bad signature");
            return false;
        }
        let newly: Vec<(String, String)> = {
            let mut store = self.store();
            if list.version <= store.data.blocklist_version {
                return false;
            }
            store.data.blocklist = list.domains.iter().map(|d| d.trim().to_ascii_lowercase()).filter(|d| !d.is_empty()).collect();
            store.data.blocklist_version = list.version;
            let data = store.data.clone();
            let mut newly = vec![];
            for site in store.data.sites.values_mut() {
                let blocked = is_blocked(&data, &site.origin);
                if blocked && !site.blocked {
                    newly.push((site.origin.clone(), site.display.clone()));
                }
                site.blocked = blocked;
            }
            self.save(&store);
            newly
        };
        for (origin, display) in &newly {
            self.stop_task(origin);
            self.notice("blocked", origin, display, json!({}));
        }
        self.push_states(None);
        self.changed();
        true
    }

    /// Sends a report. Task content goes only when `include_last_task` is set.
    pub async fn report(&self, origin: &str, reason: &str, note: &str, include_last_task: bool) -> anyhow::Result<()> {
        let (display, task) = {
            let store = self.store();
            let site = store.data.sites.get(origin).ok_or_else(|| anyhow::anyhow!("Unknown website"))?;
            if site.local {
                anyhow::bail!("Local websites can't be reported");
            }
            let task = include_last_task
                .then(|| store.data.tasks.iter().rev().find(|t| t.origin == origin).map(|t| json!({ "prompt": t.prompt, "text": t.text })))
                .flatten();
            (site.display.clone(), task)
        };
        let body = json!({
            "domain": display,
            "reason": reason,
            "note": note.chars().take(2000).collect::<String>(),
            "lastTask": task,
            "pontraVersion": self.version(),
        });
        let response = reqwest::Client::new()
            .post(reports_url())
            .timeout(std::time::Duration::from_secs(15))
            .json(&body)
            .send()
            .await?;
        if !response.status().is_success() {
            anyhow::bail!("the report server answered {}", response.status());
        }
        Ok(())
    }
}

async fn fetch_list() -> anyhow::Result<SignedList> {
    let response = reqwest::Client::new()
        .get(blocklist_url())
        .timeout(std::time::Duration::from_secs(20))
        .send()
        .await?
        .error_for_status()?;
    Ok(response.json().await?)
}

#[cfg(test)]
mod tests {
    use super::*;
    use ed25519_dalek::{Signer, SigningKey};

    fn signed(key: &SigningKey, version: u64, domains: &[&str]) -> SignedList {
        let domains: Vec<String> = domains.iter().map(|d| d.to_string()).collect();
        let signature = STANDARD.encode(key.sign(&signed_bytes(version, &domains)).to_bytes());
        SignedList { version, domains, signature }
    }

    #[test]
    fn verifies_signatures() {
        let key = SigningKey::from_bytes(&[7u8; 32]);
        let public = key.verifying_key().to_bytes();
        let mut list = signed(&key, 3, &["adatum.com"]);
        assert!(verify(&list, &public));
        list.domains.push("contoso.com".into());
        assert!(!verify(&list, &public));
    }

    /// The website's server (site/lib/server/list.ts) must produce exactly this.
    #[test]
    fn shared_signature_vector() {
        let key = SigningKey::from_bytes(&[9u8; 32]);
        let list = signed(&key, 5, &["a.example", "b.example"]);
        assert_eq!(list.signature, SHARED_SIGNATURE);
    }

    const SHARED_SIGNATURE: &str = "qpXZpfTSLD7NyXzLDWJmk8T6uX1agM6aRgm8bGIjb/KTNEoIFjj9YuvF8sXx+kcsnI2QFPgG7u/847zhFBUqCg==";

    #[test]
    fn matches_domains_and_subdomains_only() {
        let mut data = Data::default();
        data.blocklist = vec!["adatum.com".into()];
        assert!(is_blocked(&data, "https://adatum.com"));
        assert!(is_blocked(&data, "https://app.adatum.com"));
        assert!(!is_blocked(&data, "https://notadatum.com"));
        assert!(!is_blocked(&data, "http://localhost:3000"));
    }

    #[test]
    fn trailing_dots_do_not_escape_the_list() {
        let mut data = Data::default();
        data.blocklist = vec!["adatum.com".into()];
        let origin = crate::origin::check("https://adatum.com.", false).unwrap().value;
        assert!(is_blocked(&data, &origin));
        assert!(is_blocked(&data, "https://app.adatum.com.:8443"));
        assert!(!is_blocked(&data, "https://notadatum.com."));

        data.blocklist = vec!["contoso.com.".into()];
        assert!(is_blocked(&data, "https://contoso.com"));
        data.blocklist = vec![".".into()];
        assert!(!is_blocked(&data, "https://contoso.com"));
    }
}
