//! Emails: appeal receipts and decisions to website owners, and a heads-up to
//! the reviewers. Sent through Resend when `RESEND_API_KEY` is set; otherwise
//! only logged, so the server works without an email account.

use serde_json::json;

#[derive(Clone, Default)]
pub struct Mailer {
    api_key: Option<String>,
    from: String,
    /// Where new reports and appeals are announced.
    pub reviewers: Option<String>,
}

impl Mailer {
    pub fn from_env() -> Self {
        Self {
            api_key: std::env::var("RESEND_API_KEY").ok().filter(|k| !k.is_empty()),
            from: std::env::var("PONTRA_MAIL_FROM").unwrap_or_else(|_| "Pontra <safety@pontra.dev>".into()),
            reviewers: std::env::var("PONTRA_REVIEWERS_EMAIL").ok().filter(|k| !k.is_empty()),
        }
    }

    /// Sends in the background; a failure is logged, never shown to the sender.
    pub fn send(&self, to: &str, subject: &str, text: String) {
        let Some(key) = self.api_key.clone() else {
            tracing::info!("email not sent (no RESEND_API_KEY): {subject}");
            return;
        };
        let body = json!({ "from": self.from, "to": [to], "subject": subject, "text": text });
        tokio::spawn(async move {
            let result = reqwest::Client::new().post("https://api.resend.com/emails").bearer_auth(key).json(&body).send().await;
            match result {
                Ok(r) if r.status().is_success() => {}
                Ok(r) => tracing::warn!("email failed: {}", r.status()),
                Err(e) => tracing::warn!("email failed: {e}"),
            }
        });
    }

    pub fn to_reviewers(&self, subject: &str, text: String) {
        if let Some(to) = self.reviewers.clone() {
            self.send(&to, subject, text);
        }
    }
}
