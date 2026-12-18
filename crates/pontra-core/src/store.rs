//! Everything Pontra remembers, in one JSON file in the app's data folder.
//!
//! Websites are keyed by origin. Pairing tokens are stored only as SHA-256
//! hashes, so the file alone cannot be used to act as a website.

use std::collections::BTreeMap;
use std::path::{Path, PathBuf};

use anyhow::Context;
use serde::{Deserialize, Serialize};

use crate::util::now_ms;

pub const HOUR_MS: u64 = 60 * 60 * 1000;
pub const DAY_MS: u64 = 24 * HOUR_MS;
/// Developer mode turns itself off after this long.
pub const DEV_MODE_MS: u64 = 7 * DAY_MS;
pub const DEFAULT_BUDGET: u64 = 50_000;

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum Tool {
    Claude,
    Codex,
}

impl Tool {
    pub fn name(self) -> &'static str {
        match self {
            Tool::Claude => "Claude Code",
            Tool::Codex => "Codex",
        }
    }
}

/// One signed-in Claude Code or Codex account. The person names it.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Account {
    pub id: String,
    /// What websites see, such as "Work".
    pub label: String,
    pub tool: Tool,
    /// The tool's own config folder (`CLAUDE_CONFIG_DIR` / `CODEX_HOME`).
    /// `None` uses the tool's default folder, the login the person already had.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub home: Option<PathBuf>,
    /// Whether the tool says this account is signed in (Codex reports no email).
    #[serde(default)]
    pub signed_in: bool,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub email: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub plan: Option<String>,
    /// Models the tool reported, newest first, minus [`Self::unavailable_models`].
    #[serde(default)]
    pub models: Vec<ModelInfo>,
    /// Models the tool lists but this account's plan refused.
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub unavailable_models: Vec<String>,
    /// When the account last hit its plan limit, and when that resets.
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub limited_until: Option<u64>,
}

#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ModelInfo {
    pub id: String,
    pub label: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub note: Option<String>,
}

/// An ability a website declares, such as "Read the ticket you have open".
#[derive(Debug, Clone, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Ability {
    pub id: String,
    pub label: String,
    #[serde(default)]
    pub optional: bool,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub enum Trust {
    Always,
    Days30,
    Today,
}

impl Trust {
    /// When trust given now ends. `Today` ends at the next local midnight.
    pub fn until(self, now: u64) -> Option<u64> {
        match self {
            Trust::Always => None,
            Trust::Days30 => Some(now + 30 * DAY_MS),
            Trust::Today => Some(crate::util::next_local_midnight_ms(now)),
        }
    }
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct Site {
    pub origin: String,
    pub display: String,
    pub local: bool,
    pub app_name: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub app_icon: Option<String>,
    /// Everything the website declared, last time it said hello.
    pub abilities: Vec<Ability>,
    /// Abilities the person has seen on an approve screen.
    pub reviewed: Vec<String>,
    /// Abilities that are on.
    pub allowed: Vec<String>,
    pub account_id: String,
    pub model: String,
    pub token_hash: String,
    pub trust: Trust,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub trust_until: Option<u64>,
    /// Set when trust ran out: the website can reconnect without a new code.
    #[serde(default)]
    pub expired: bool,
    /// The website asked to start tasks on its own.
    #[serde(default)]
    pub wants_auto: bool,
    /// The person allowed it.
    #[serde(default)]
    pub auto: bool,
    #[serde(default = "default_budget")]
    pub budget_per_hour: u64,
    /// "Ask me before it does anything".
    #[serde(default)]
    pub ask_before: bool,
    #[serde(default)]
    pub blocked: bool,
    pub connected_at: u64,
    #[serde(default)]
    pub last_used: u64,
}

fn default_budget() -> u64 {
    DEFAULT_BUDGET
}

impl Site {
    pub fn trust_ended(&self, now: u64) -> bool {
        self.expired || self.trust_until.is_some_and(|until| now >= until)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize, Default)]
#[serde(rename_all = "lowercase")]
pub enum Theme {
    #[default]
    System,
    Light,
    Dark,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Settings {
    pub onboarded: bool,
    pub theme: Theme,
    pub open_at_login: bool,
    pub paused: bool,
    pub notify_done: bool,
    pub auto_update: bool,
    pub history_days: u32,
    /// Developer mode is on until this time.
    pub dev_mode_until: Option<u64>,
    /// "If an account hits its limit, use my other account".
    pub use_other_account: bool,
    /// "If my limit is reached, let websites offer their own AI".
    pub own_ai_on_limit: bool,
    pub default_account: Option<String>,
    pub default_model: String,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            onboarded: false,
            theme: Theme::System,
            open_at_login: true,
            paused: false,
            notify_done: true,
            auto_update: true,
            history_days: 7,
            dev_mode_until: None,
            use_other_account: true,
            own_ai_on_limit: false,
            default_account: None,
            default_model: "sonnet".into(),
        }
    }
}

impl Settings {
    pub fn dev_mode(&self, now: u64) -> bool {
        self.dev_mode_until.is_some_and(|until| now < until)
    }
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize, Deserialize)]
#[serde(rename_all = "lowercase")]
pub enum StartedBy {
    Person,
    Site,
}

/// One finished task, kept for the history period.
#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct TaskRecord {
    pub id: String,
    pub origin: String,
    pub account_id: String,
    pub model: String,
    pub started_by: StartedBy,
    pub started_at: u64,
    pub duration_ms: u64,
    pub tokens: u64,
    /// `done`, `failed`, `stopped`, `limit`.
    pub outcome: String,
    pub prompt: String,
    pub text: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    pub error: Option<String>,
}

#[derive(Debug, Clone, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", default)]
pub struct Data {
    pub settings: Settings,
    pub accounts: Vec<Account>,
    pub sites: BTreeMap<String, Site>,
    pub tasks: Vec<TaskRecord>,
    /// Blocked domains from the last verified blocklist.
    pub blocklist: Vec<String>,
    pub blocklist_version: u64,
    pub blocklist_checked: u64,
    /// Tokens of websites the person disconnected, so their tabs hear
    /// "disconnected" rather than "never connected". Kept 30 days.
    pub revoked: Vec<RevokedToken>,
}

#[derive(Debug, Clone, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct RevokedToken {
    pub origin: String,
    pub token_hash: String,
    pub at: u64,
}

impl Data {
    pub fn account(&self, id: &str) -> Option<&Account> {
        self.accounts.iter().find(|a| a.id == id)
    }

    pub fn default_account(&self) -> Option<&Account> {
        self.settings
            .default_account
            .as_deref()
            .and_then(|id| self.account(id))
            .or_else(|| self.accounts.first())
    }

    pub fn site_by_token(&self, token_hash: &str) -> Option<&Site> {
        self.sites.values().find(|s| crate::util::eq_ct(s.token_hash.as_bytes(), token_hash.as_bytes()))
    }

    /// Tokens a website used on tasks it started itself, this clock hour.
    pub fn auto_tokens_this_hour(&self, origin: &str, now: u64) -> u64 {
        let hour_start = now - now % HOUR_MS;
        self.auto_tokens_between(origin, hour_start, u64::MAX)
    }

    /// Website-started tokens counted against this hour's budget: this hour's,
    /// plus what earlier hours (up to a day back) spent over their budget.
    /// A running task isn't stopped when it crosses the budget, so what it
    /// spends past it is paid back from the hours after.
    pub fn auto_tokens_owed(&self, origin: &str, budget: u64, now: u64) -> u64 {
        let hour_start = now - now % HOUR_MS;
        let mut carried = 0u64;
        for hours_back in (1..=24u64).rev() {
            let Some(start) = hour_start.checked_sub(hours_back * HOUR_MS) else { continue };
            let used = self.auto_tokens_between(origin, start, start + HOUR_MS);
            carried = carried.saturating_add(used).saturating_sub(budget);
        }
        carried.saturating_add(self.auto_tokens_this_hour(origin, now))
    }

    fn auto_tokens_between(&self, origin: &str, from: u64, to: u64) -> u64 {
        self.tasks
            .iter()
            .filter(|t| t.origin == origin && t.started_by == StartedBy::Site && t.started_at >= from && t.started_at < to)
            .map(|t| t.tokens)
            .sum()
    }

    /// Tokens per website since `since`.
    pub fn tokens_by_site(&self, since: u64) -> BTreeMap<String, u64> {
        let mut out = BTreeMap::new();
        for t in self.tasks.iter().filter(|t| t.started_at >= since) {
            *out.entry(t.origin.clone()).or_default() += t.tokens;
        }
        out
    }

    pub fn tokens_by_account(&self, since: u64) -> BTreeMap<String, u64> {
        let mut out = BTreeMap::new();
        for t in self.tasks.iter().filter(|t| t.started_at >= since) {
            *out.entry(t.account_id.clone()).or_default() += t.tokens;
        }
        out
    }

    /// Drops history older than the period the person chose.
    pub fn prune(&mut self, now: u64) {
        let keep = u64::from(self.settings.history_days.max(1)) * DAY_MS;
        // Usage numbers need a week even when history is shorter, so keep the
        // record but drop its words.
        let words_cutoff = now.saturating_sub(keep);
        let cutoff = now.saturating_sub(keep.max(7 * DAY_MS));
        self.tasks.retain(|t| t.started_at >= cutoff);
        self.revoked.retain(|r| now.saturating_sub(r.at) < 30 * DAY_MS);
        for t in self.tasks.iter_mut().filter(|t| t.started_at < words_cutoff) {
            t.prompt.clear();
            t.text.clear();
        }
    }
}

pub struct Store {
    path: PathBuf,
    pub data: Data,
}

impl Store {
    pub fn open(dir: &Path) -> anyhow::Result<Self> {
        std::fs::create_dir_all(dir).with_context(|| format!("cannot create {}", dir.display()))?;
        let path = dir.join("pontra.json");
        let data = match std::fs::read(&path) {
            Ok(bytes) => serde_json::from_slice(&bytes).with_context(|| format!("{} is damaged", path.display()))?,
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => Data::default(),
            Err(error) => return Err(error).context("cannot read Pontra's settings"),
        };
        let mut store = Self { path, data };
        store.data.prune(now_ms());
        Ok(store)
    }

    /// An in-memory store for tests.
    pub fn memory() -> Self {
        Self { path: PathBuf::new(), data: Data::default() }
    }

    pub fn save(&self) -> anyhow::Result<()> {
        if self.path.as_os_str().is_empty() {
            return Ok(());
        }
        let tmp = self.path.with_extension("json.tmp");
        let bytes = serde_json::to_vec_pretty(&self.data)?;
        write_private(&tmp, &bytes)?;
        std::fs::rename(&tmp, &self.path)?;
        Ok(())
    }

    pub fn dir(&self) -> Option<&Path> {
        self.path.parent()
    }
}

#[cfg(unix)]
fn write_private(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    use std::io::Write;
    use std::os::unix::fs::OpenOptionsExt;
    let mut file = std::fs::OpenOptions::new().write(true).create(true).truncate(true).mode(0o600).open(path)?;
    file.write_all(bytes)?;
    file.sync_all()
}

#[cfg(not(unix))]
fn write_private(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    std::fs::write(path, bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    fn record(origin: &str, by: StartedBy, at: u64, tokens: u64) -> TaskRecord {
        TaskRecord {
            id: "t".into(),
            origin: origin.into(),
            account_id: "a".into(),
            model: "sonnet".into(),
            started_by: by,
            started_at: at,
            duration_ms: 1,
            tokens,
            outcome: "done".into(),
            prompt: "p".into(),
            text: "x".into(),
            error: None,
        }
    }

    #[test]
    fn counts_only_website_started_tokens_this_hour() {
        let now = 10 * HOUR_MS + 1000;
        let mut data = Data::default();
        data.tasks.push(record("https://a.com", StartedBy::Site, now - 500, 100));
        data.tasks.push(record("https://a.com", StartedBy::Person, now - 500, 999));
        data.tasks.push(record("https://a.com", StartedBy::Site, now - 2000, 50)); // last hour
        data.tasks.push(record("https://b.com", StartedBy::Site, now - 500, 7));
        assert_eq!(data.auto_tokens_this_hour("https://a.com", now), 100);
    }

    #[test]
    fn tokens_over_the_budget_count_against_the_next_hours() {
        let now = 10 * HOUR_MS + 1000;
        let mut data = Data::default();
        // Two hours ago one task went 2,500 over a 1,000 budget.
        data.tasks.push(record("https://a.com", StartedBy::Site, now - 2 * HOUR_MS, 3_500));
        data.tasks.push(record("https://a.com", StartedBy::Site, now - 500, 100));
        data.tasks.push(record("https://a.com", StartedBy::Person, now - 500, 9_999));
        // 2,500 over, less last hour's 1,000, plus 100 this hour.
        assert_eq!(data.auto_tokens_owed("https://a.com", 1_000, now), 1_600);
        assert_eq!(data.auto_tokens_owed("https://a.com", 1_000, now + HOUR_MS), 600);
        // Within budget nothing carries over.
        assert_eq!(data.auto_tokens_owed("https://a.com", 5_000, now), 100);
        // Debt older than a day is forgiven.
        assert_eq!(data.auto_tokens_owed("https://a.com", 1, now + 30 * HOUR_MS), 0);
    }

    #[test]
    fn prunes_words_after_the_history_period() {
        let now = 30 * DAY_MS;
        let mut data = Data::default();
        data.settings.history_days = 1;
        data.tasks.push(record("o", StartedBy::Person, now - 2 * DAY_MS, 5));
        data.tasks.push(record("o", StartedBy::Person, now - 9 * DAY_MS, 5));
        data.prune(now);
        assert_eq!(data.tasks.len(), 1);
        assert!(data.tasks[0].prompt.is_empty());
    }

    #[test]
    fn saves_and_reopens() {
        let dir = tempfile::tempdir().unwrap();
        let mut store = Store::open(dir.path()).unwrap();
        store.data.settings.onboarded = true;
        store.save().unwrap();
        assert!(Store::open(dir.path()).unwrap().data.settings.onboarded);
    }
}
