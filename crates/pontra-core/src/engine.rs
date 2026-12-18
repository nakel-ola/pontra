//! The heart of Pontra: connected websites, pairing, and what the app's
//! windows read and change.
//!
//! The local server ([`crate::server`]) feeds website messages in; the app
//! calls the `pub` methods here and listens to [`UiEvent`]s.

use std::collections::{BTreeMap, HashMap};
use std::path::PathBuf;
use std::sync::atomic::{AtomicU64, Ordering};
use std::sync::{Arc, Mutex, MutexGuard};

use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use tokio::sync::{broadcast, mpsc, oneshot};

use crate::mcp::McpServer;
use crate::origin::{Origin, OriginKind};
use crate::protocol::{AppInfo, ConnState, StateInfo, WireError};
use crate::store::{Ability, Account, DAY_MS, DEV_MODE_MS, ModelInfo, Settings, Site, Store, Tool, Trust};
use crate::util::{now_ms, pairing_code, random_id, random_token, sha256_hex};

/// How long a pairing code stays valid.
pub const PAIR_MS: u64 = 5 * 60 * 1000;
/// The most connection requests open at once, from all websites together.
/// Every subdomain is its own website, so the one-per-website rule alone
/// lets a page flood the person with requests.
pub const MAX_OPEN_PAIRS: usize = 3;

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase", tag = "type")]
pub enum UiEvent {
    /// Something changed: read [`Pontra::snapshot`] again.
    Changed,
    /// A website wants to connect (or reconnect, or asks for more).
    PairRequested {
        id: String,
    },
    /// "Ask me before it does anything" is on and a step is waiting.
    ToolApproval {
        id: String,
    },
    Notice(Notice),
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Notice {
    pub id: String,
    /// `done`, `failed`, `blocked`, `limit`.
    pub kind: String,
    pub origin: String,
    pub display: String,
    pub at: u64,
    pub detail: Value,
}

#[derive(Debug, Clone, Copy, PartialEq, Eq, Serialize)]
#[serde(rename_all = "camelCase")]
pub enum PairKind {
    /// A new website, with a code.
    New,
    /// Trust ran out: approve again, no code.
    Reconnect,
    /// A connected website asks for new abilities or to run on its own.
    Update,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct PairRequest {
    pub id: String,
    #[serde(skip)]
    pub conn: u64,
    pub kind: PairKind,
    pub origin: String,
    pub display: String,
    pub local: bool,
    pub app: AppInfo,
    pub abilities: Vec<Ability>,
    /// For updates: the abilities the person has not seen yet.
    pub new_abilities: Vec<String>,
    pub wants_auto: bool,
    pub code: Option<String>,
    pub expires_at: u64,
    /// The approve screen is open.
    pub viewing: bool,
}

/// What the person picked on the approve screen.
#[derive(Debug, Clone, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct ApproveChoice {
    pub account_id: Option<String>,
    pub model: Option<String>,
    pub trust: Trust,
    #[serde(default)]
    pub auto: bool,
    #[serde(default)]
    pub budget_per_hour: Option<u64>,
    /// Abilities to turn on. `None` turns on every ability that is not optional.
    #[serde(default)]
    pub allowed: Option<Vec<String>>,
}

/// A change from Settings › Websites.
#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SitePatch {
    pub allowed: Option<Vec<String>>,
    pub account_id: Option<String>,
    pub model: Option<String>,
    pub trust: Option<Trust>,
    pub auto: Option<bool>,
    pub budget_per_hour: Option<u64>,
    pub ask_before: Option<bool>,
}

#[derive(Debug, Clone, Default, Deserialize)]
#[serde(rename_all = "camelCase")]
pub struct SettingsPatch {
    pub onboarded: Option<bool>,
    pub theme: Option<crate::store::Theme>,
    pub open_at_login: Option<bool>,
    pub paused: Option<bool>,
    pub notify_done: Option<bool>,
    pub auto_update: Option<bool>,
    pub history_days: Option<u32>,
    pub dev_mode: Option<bool>,
    pub use_other_account: Option<bool>,
    pub own_ai_on_limit: Option<bool>,
    pub default_account: Option<String>,
    pub default_model: Option<String>,
}

pub(crate) struct Conn {
    pub origin: Origin,
    pub tx: mpsc::UnboundedSender<String>,
    /// The site's origin key once the token checked out.
    pub site: Option<String>,
    pub app: Option<AppInfo>,
    pub abilities: Vec<Ability>,
    pub wants_auto: bool,
    /// The token's hash, kept to tell "never paired" from "disconnected".
    pub token_hash: Option<String>,
    pub pair: Option<String>,
}

/// A step waiting for the person's OK.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolApproval {
    pub id: String,
    pub origin: String,
    pub display: String,
    pub task: String,
    pub tool: String,
    pub description: String,
    pub input: Value,
}

#[derive(Debug, Clone, Default, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct ToolStatus {
    pub installed: bool,
    pub version: Option<String>,
}

pub(crate) struct Inner {
    pub store: Mutex<Store>,
    pub mcp: McpServer,
    pub conns: Mutex<HashMap<u64, Conn>>,
    next_conn: AtomicU64,
    pub pairs: Mutex<HashMap<String, PairRequest>>,
    pub running: Mutex<HashMap<String, crate::tasks::RunningTask>>,
    pub approvals: Mutex<HashMap<String, (ToolApproval, oneshot::Sender<bool>)>>,
    pub notices: Mutex<Vec<Notice>>,
    pub tools: Mutex<BTreeMap<String, ToolStatus>>,
    ui: broadcast::Sender<UiEvent>,
    pub data_dir: PathBuf,
    pub version: String,
}

#[derive(Clone)]
pub struct Pontra(pub(crate) Arc<Inner>);

fn lock<T>(m: &Mutex<T>) -> MutexGuard<'_, T> {
    m.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

impl Pontra {
    /// Opens the store in `data_dir` and starts the tool server. Call
    /// [`crate::server::serve`] next to accept websites.
    pub async fn open(data_dir: PathBuf, version: &str) -> anyhow::Result<Self> {
        let store = Store::open(&data_dir)?;
        Self::with_store(store, data_dir, version).await
    }

    pub async fn with_store(store: Store, data_dir: PathBuf, version: &str) -> anyhow::Result<Self> {
        let (ui, _) = broadcast::channel(256);
        let inner = Inner {
            store: Mutex::new(store),
            mcp: McpServer::start().await?,
            conns: Mutex::default(),
            next_conn: AtomicU64::new(1),
            pairs: Mutex::default(),
            running: Mutex::default(),
            approvals: Mutex::default(),
            notices: Mutex::default(),
            tools: Mutex::default(),
            ui,
            data_dir,
            version: version.to_owned(),
        };
        let pontra = Pontra(Arc::new(inner));
        pontra.spawn_ticker();
        Ok(pontra)
    }

    pub fn events(&self) -> broadcast::Receiver<UiEvent> {
        self.0.ui.subscribe()
    }

    pub fn version(&self) -> &str {
        &self.0.version
    }

    pub(crate) fn emit(&self, event: UiEvent) {
        let _ = self.0.ui.send(event);
    }

    pub(crate) fn changed(&self) {
        self.emit(UiEvent::Changed);
    }

    pub(crate) fn store(&self) -> MutexGuard<'_, Store> {
        lock(&self.0.store)
    }

    pub(crate) fn save(&self, store: &Store) {
        if let Err(error) = store.save() {
            tracing::error!("cannot save Pontra's data: {error:#}");
        }
    }

    pub fn settings(&self) -> Settings {
        self.store().data.settings.clone()
    }

    pub fn dev_mode(&self) -> bool {
        self.store().data.settings.dev_mode(now_ms())
    }

    // ----- connections -------------------------------------------------

    pub(crate) fn add_conn(&self, origin: Origin, tx: mpsc::UnboundedSender<String>) -> u64 {
        let id = self.0.next_conn.fetch_add(1, Ordering::Relaxed);
        lock(&self.0.conns).insert(id, Conn { origin, tx, site: None, app: None, abilities: vec![], wants_auto: false, token_hash: None, pair: None });
        id
    }

    pub(crate) fn remove_conn(&self, id: u64) {
        let conn = lock(&self.0.conns).remove(&id);
        if let Some(pair) = conn.and_then(|c| c.pair) {
            lock(&self.0.pairs).remove(&pair);
            self.changed();
        }
    }

    pub(crate) fn send(&self, conn: u64, message: Value) {
        if let Some(c) = lock(&self.0.conns).get(&conn) {
            let _ = c.tx.send(message.to_string());
        }
    }

    pub(crate) fn reply(&self, conn: u64, id: u64, result: Result<Value, WireError>) {
        let message = match result {
            Ok(result) => json!({ "t": "reply", "id": id, "ok": true, "result": result }),
            Err(error) => json!({ "t": "reply", "id": id, "ok": false, "error": error }),
        };
        self.send(conn, message);
    }

    /// Sends to every connection of a website.
    pub(crate) fn send_to_origin(&self, origin: &str, message: Value) {
        let text = message.to_string();
        for c in lock(&self.0.conns).values().filter(|c| c.origin.value == origin) {
            let _ = c.tx.send(text.clone());
        }
    }

    pub(crate) fn conn_site(&self, conn: u64) -> Option<String> {
        lock(&self.0.conns).get(&conn).and_then(|c| c.site.clone())
    }

    /// The site of a connection that may still use Pontra: see `usable_site`.
    pub(crate) fn usable_conn_site(&self, conn: u64) -> Result<String, WireError> {
        let origin = self.conn_site(conn).ok_or_else(|| WireError::new("not_connected", "This website is not connected"))?;
        crate::tasks::usable_site(&self.store().data, &origin, now_ms())?;
        Ok(origin)
    }

    pub(crate) fn conn_origin(&self, conn: u64) -> Option<Origin> {
        lock(&self.0.conns).get(&conn).map(|c| c.origin.clone())
    }

    /// The state a website's connection is in right now.
    pub(crate) fn state_of(&self, conn: u64) -> StateInfo {
        let (origin, site, token_hash, pair) = match lock(&self.0.conns).get(&conn) {
            Some(c) => (c.origin.value.clone(), c.site.clone(), c.token_hash.clone(), c.pair.clone()),
            None => return StateInfo::new(ConnState::NotConnected),
        };
        let now = now_ms();
        let store = self.store();
        if store.data.settings.paused {
            return StateInfo::because(ConnState::Offline, "paused");
        }
        if crate::blocklist::is_blocked(&store.data, &origin) {
            return StateInfo::because(ConnState::Revoked, "blocked");
        }
        if let Some(pair) = pair.and_then(|id| lock(&self.0.pairs).get(&id).cloned())
            && (pair.kind == PairKind::New || pair.kind == PairKind::Reconnect)
        {
            return StateInfo::new(if pair.viewing || pair.kind == PairKind::Reconnect { ConnState::AwaitingApproval } else { ConnState::Pairing });
        }
        match site.and_then(|key| store.data.sites.get(&key)) {
            Some(site) if site.trust_ended(now) => StateInfo::because(ConnState::Revoked, "expired"),
            Some(site) => {
                if lock(&self.0.running).contains_key(&site.origin) {
                    return StateInfo::new(ConnState::Running);
                }
                let limited = store.data.account(&site.account_id).is_some_and(|a| a.limited_until.is_some_and(|until| until > now));
                if limited && !crate::tasks::has_fallback(&store.data, &site.account_id, now) {
                    return StateInfo::new(ConnState::Limit);
                }
                StateInfo::new(ConnState::Connected)
            }
            None if token_hash.is_some_and(|hash| store.data.revoked.iter().any(|r| r.origin == origin && r.token_hash == hash)) => {
                StateInfo::because(ConnState::Revoked, "disconnected")
            }
            None => StateInfo::new(ConnState::NotConnected),
        }
    }

    pub(crate) fn push_state(&self, conn: u64) {
        let state = self.state_of(conn);
        self.send(conn, json!({ "t": "state", "state": state.state, "reason": state.reason }));
    }

    /// Re-sends the state to every connection of a website (or all, for `None`).
    pub(crate) fn push_states(&self, origin: Option<&str>) {
        let ids: Vec<u64> = lock(&self.0.conns).iter().filter(|(_, c)| origin.is_none_or(|o| c.origin.value == o)).map(|(id, _)| *id).collect();
        for id in ids {
            self.push_state(id);
        }
    }

    // ----- hello and pairing ----------------------------------------------

    pub(crate) fn hello(&self, conn: u64, token: Option<String>, app: AppInfo, abilities: Vec<Ability>, wants_auto: bool) -> Value {
        let token_hash = token.filter(|t| !t.is_empty()).map(|t| sha256_hex(&t));
        let abilities = clean_abilities(abilities);
        let app = AppInfo { name: app.name.chars().take(60).collect(), icon: app.icon.filter(|i| i.len() < 2048) };
        let origin = match self.conn_origin(conn) {
            Some(origin) => origin,
            None => return json!({}),
        };
        let mut site_key = None;
        let mut update = None;
        'record: {
            let mut store = self.store();
            if let Some(hash) = &token_hash
                && let Some(site) = store.data.site_by_token(hash).filter(|s| s.origin == origin.value).cloned()
            {
                site_key = Some(site.origin.clone());
                // A blocked site still gets told it is blocked, but can't rewrite
                // its stored name, icon or abilities.
                if crate::blocklist::is_blocked(&store.data, &site.origin) {
                    break 'record;
                }
                let site = store.data.sites.get_mut(&site.origin).expect("site exists");
                site.app_name = app.name.clone();
                site.app_icon = app.icon.clone();
                site.abilities = abilities.clone();
                site.wants_auto = wants_auto;
                // Abilities the website dropped are dropped from the allowed list too.
                site.allowed.retain(|id| abilities.iter().any(|a| &a.id == id));
                let unseen: Vec<String> = abilities.iter().filter(|a| !site.reviewed.contains(&a.id)).map(|a| a.id.clone()).collect();
                let auto_unseen = wants_auto && !site.reviewed.iter().any(|r| r == AUTO_REVIEWED);
                if !unseen.is_empty() || auto_unseen {
                    update = Some(unseen);
                }
                self.save(&store);
            }
        }
        {
            let mut conns = lock(&self.0.conns);
            if let Some(c) = conns.get_mut(&conn) {
                c.site = site_key.clone();
                c.app = Some(app.clone());
                c.abilities = abilities.clone();
                c.wants_auto = wants_auto;
                c.token_hash = token_hash;
            }
        }
        if let Some(new_abilities) = update {
            // When too many requests are open, it asks again at its next hello.
            let _ = self.request_pair(conn, PairKind::Update, new_abilities);
        }
        let state = self.state_of(conn);
        let (trust_until, allowed) = self.site_trust_allowed(site_key.as_deref());
        json!({
            "t": "welcome",
            "pontraVersion": self.0.version,
            "protocol": crate::protocol::PROTOCOL,
            "state": state.state,
            "reason": state.reason,
            "trustUntil": trust_until,
            "allowed": allowed,
            "local": origin.kind == OriginKind::Local,
        })
    }

    fn site_trust_allowed(&self, key: Option<&str>) -> (Option<u64>, Vec<String>) {
        let store = self.store();
        match key.and_then(|k| store.data.sites.get(k)) {
            Some(site) => (site.trust_until, site.allowed.clone()),
            None => (None, vec![]),
        }
    }

    /// Starts pairing: a new code for a new website.
    pub(crate) fn start_pair(&self, conn: u64) -> Result<Value, WireError> {
        if self.store().data.settings.paused {
            return Err(WireError::new("offline", "Pontra is paused").with_reason("paused"));
        }
        let origin = self.conn_origin(conn).ok_or_else(|| WireError::new("not_connected", "gone"))?;
        if crate::blocklist::is_blocked(&self.store().data, &origin.value) {
            return Err(WireError::new("blocked", "This website is blocked by Pontra"));
        }
        if self.conn_site(conn).is_some() {
            return Err(WireError::new("already_connected", "This website is already connected"));
        }
        let id = self.request_pair(conn, PairKind::New, vec![])?;
        let pair = lock(&self.0.pairs).get(&id).cloned().expect("just added");
        self.push_state(conn);
        Ok(json!({ "code": pair.code, "expiresAt": pair.expires_at }))
    }

    /// Trust ran out: approve again in Pontra, no code.
    pub(crate) fn reconnect(&self, conn: u64) -> Result<Value, WireError> {
        let hash = lock(&self.0.conns).get(&conn).and_then(|c| c.token_hash.clone());
        let origin = self.conn_origin(conn).ok_or_else(|| WireError::new("not_connected", "gone"))?;
        let expired = {
            let store = self.store();
            hash.and_then(|h| store.data.site_by_token(&h).cloned()).filter(|s| s.origin == origin.value && s.trust_ended(now_ms()))
        };
        let Some(site) = expired else {
            return Err(WireError::new("not_connected", "Nothing to reconnect: connect from the start"));
        };
        if let Some(c) = lock(&self.0.conns).get_mut(&conn) {
            c.site = Some(site.origin.clone());
        }
        self.request_pair(conn, PairKind::Reconnect, vec![])?;
        self.push_state(conn);
        Ok(json!({}))
    }

    fn request_pair(&self, conn: u64, kind: PairKind, new_abilities: Vec<String>) -> Result<String, WireError> {
        let (origin, app, abilities, wants_auto, old_pair) = {
            let conns = lock(&self.0.conns);
            let hello_first = || WireError::new("not_connected", "say hello first");
            let c = conns.get(&conn).ok_or_else(hello_first)?;
            (c.origin.clone(), c.app.clone().ok_or_else(hello_first)?, c.abilities.clone(), c.wants_auto, c.pair.clone())
        };
        let id = random_id();
        let now = now_ms();
        let request = PairRequest {
            id: id.clone(),
            conn,
            kind,
            origin: origin.value.clone(),
            display: origin.display.clone(),
            local: origin.kind == OriginKind::Local,
            app,
            abilities,
            new_abilities,
            wants_auto,
            code: (kind == PairKind::New).then(pairing_code),
            expires_at: now + PAIR_MS,
            viewing: false,
        };
        {
            let mut pairs = lock(&self.0.pairs);
            if let Some(old) = old_pair {
                pairs.remove(&old);
            }
            // One open request per website: a second tab replaces the first.
            pairs.retain(|_, p| p.origin != origin.value || p.kind != kind);
            if pairs.len() >= MAX_OPEN_PAIRS {
                return Err(WireError::new("busy", "Pontra has other connection requests open. Try again in a few minutes."));
            }
            pairs.insert(id.clone(), request);
        }
        if let Some(c) = lock(&self.0.conns).get_mut(&conn) {
            c.pair = Some(id.clone());
        }
        self.emit(UiEvent::PairRequested { id: id.clone() });
        self.changed();
        Ok(id)
    }

    pub(crate) fn cancel_pair(&self, conn: u64) {
        let pair = lock(&self.0.conns).get_mut(&conn).and_then(|c| c.pair.take());
        if let Some(id) = pair {
            lock(&self.0.pairs).remove(&id);
            self.changed();
        }
        self.push_state(conn);
    }

    /// Open requests, oldest first.
    pub fn pair_requests(&self) -> Vec<PairRequest> {
        let mut list: Vec<PairRequest> = lock(&self.0.pairs).values().cloned().collect();
        list.sort_by_key(|p| p.expires_at);
        list
    }

    /// The approve screen is showing this request.
    pub fn view_pair(&self, id: &str) {
        let conn = {
            let mut pairs = lock(&self.0.pairs);
            let Some(pair) = pairs.get_mut(id) else { return };
            pair.viewing = true;
            pair.conn
        };
        self.push_state(conn);
    }

    pub fn reject_pair(&self, id: &str) {
        let Some(pair) = lock(&self.0.pairs).remove(id) else { return };
        if let Some(c) = lock(&self.0.conns).get_mut(&pair.conn) {
            c.pair = None;
        }
        match pair.kind {
            PairKind::Update => {
                // The website stays connected; it just doesn't get the new abilities.
                let mut store = self.store();
                if let Some(site) = store.data.sites.get_mut(&pair.origin) {
                    site.reviewed.extend(pair.new_abilities.iter().cloned());
                    if pair.wants_auto {
                        site.reviewed.push(AUTO_REVIEWED.into());
                    }
                    self.save(&store);
                }
            }
            _ => self.send(pair.conn, json!({ "t": "pair.failed", "code": "pairing_rejected" })),
        }
        self.push_state(pair.conn);
        self.changed();
    }

    pub fn approve_pair(&self, id: &str, choice: ApproveChoice) -> anyhow::Result<()> {
        let pair = lock(&self.0.pairs).remove(id).ok_or_else(|| anyhow::anyhow!("This request has ended"))?;
        if let Some(c) = lock(&self.0.conns).get_mut(&pair.conn) {
            c.pair = None;
        }
        let now = now_ms();
        let mut token = None;
        let (trust_until, allowed) = {
            let mut store = self.store();
            let account_id = choice
                .account_id
                .clone()
                .filter(|a| store.data.account(a).is_some())
                .or_else(|| store.data.default_account().map(|a| a.id.clone()))
                .unwrap_or_default();
            let model = choice.model.clone().unwrap_or_else(|| store.data.settings.default_model.clone());
            let declared: Vec<String> = pair.abilities.iter().map(|a| a.id.clone()).collect();
            let pick = |a: &Ability| match &choice.allowed {
                Some(list) => list.contains(&a.id),
                None => !a.optional,
            };
            match pair.kind {
                PairKind::New => {
                    let fresh = random_token();
                    let site = Site {
                        origin: pair.origin.clone(),
                        display: pair.display.clone(),
                        local: pair.local,
                        app_name: pair.app.name.clone(),
                        app_icon: pair.app.icon.clone(),
                        abilities: pair.abilities.clone(),
                        reviewed: declared.iter().cloned().chain(pair.wants_auto.then(|| AUTO_REVIEWED.to_owned())).collect(),
                        allowed: pair.abilities.iter().filter(|a| pick(a)).map(|a| a.id.clone()).collect(),
                        account_id,
                        model,
                        token_hash: sha256_hex(&fresh),
                        trust: choice.trust,
                        trust_until: choice.trust.until(now),
                        expired: false,
                        wants_auto: pair.wants_auto,
                        auto: pair.wants_auto && choice.auto,
                        budget_per_hour: choice.budget_per_hour.unwrap_or(crate::store::DEFAULT_BUDGET),
                        ask_before: false,
                        blocked: false,
                        connected_at: now,
                        last_used: 0,
                    };
                    store.data.sites.insert(site.origin.clone(), site);
                    token = Some(fresh);
                }
                PairKind::Reconnect => {
                    let site = store.data.sites.get_mut(&pair.origin).ok_or_else(|| anyhow::anyhow!("The website was removed"))?;
                    site.expired = false;
                    site.trust = choice.trust;
                    site.trust_until = choice.trust.until(now);
                    if choice.account_id.is_some() {
                        site.account_id = account_id;
                    }
                    if let Some(model) = &choice.model {
                        site.model = model.clone();
                    }
                }
                PairKind::Update => {
                    let site = store.data.sites.get_mut(&pair.origin).ok_or_else(|| anyhow::anyhow!("The website was removed"))?;
                    for ability in pair.abilities.iter().filter(|a| pair.new_abilities.contains(&a.id)) {
                        site.reviewed.push(ability.id.clone());
                        if pick(ability) && !site.allowed.contains(&ability.id) {
                            site.allowed.push(ability.id.clone());
                        }
                    }
                    if pair.wants_auto && !site.reviewed.iter().any(|r| r == AUTO_REVIEWED) {
                        site.reviewed.push(AUTO_REVIEWED.into());
                        site.auto = choice.auto;
                        if let Some(budget) = choice.budget_per_hour {
                            site.budget_per_hour = budget;
                        }
                    }
                }
            }
            self.save(&store);
            let site = &store.data.sites[&pair.origin];
            (site.trust_until, site.allowed.clone())
        };
        if pair.kind == PairKind::New
            && let Some(c) = lock(&self.0.conns).get_mut(&pair.conn)
        {
            c.site = Some(pair.origin.clone());
            c.token_hash = token.as_deref().map(sha256_hex);
        }
        if pair.kind == PairKind::Update {
            self.send_to_origin(&pair.origin, json!({ "t": "abilities", "allowed": allowed }));
        } else {
            self.send(pair.conn, json!({ "t": "paired", "token": token, "trustUntil": trust_until, "allowed": allowed }));
        }
        self.push_states(Some(&pair.origin));
        self.changed();
        Ok(())
    }

    // ----- websites ---------------------------------------------------------

    /// Forgets a website: its token stops working everywhere.
    pub fn disconnect_site(&self, origin: &str) {
        let removed = {
            let mut store = self.store();
            let removed = store.data.sites.remove(origin);
            if let Some(site) = &removed {
                store.data.revoked.push(crate::store::RevokedToken { origin: site.origin.clone(), token_hash: site.token_hash.clone(), at: now_ms() });
            }
            self.save(&store);
            removed
        };
        if removed.is_none() {
            return;
        }
        if let Some(task) = lock(&self.0.running).get(origin) {
            task.stop();
        }
        for c in lock(&self.0.conns).values_mut().filter(|c| c.origin.value == origin) {
            c.site = None;
        }
        self.push_states(Some(origin));
        self.changed();
    }

    pub(crate) fn disconnect_from_site(&self, conn: u64) -> Result<Value, WireError> {
        let origin = self.conn_site(conn).ok_or_else(|| WireError::new("not_connected", "This website is not connected"))?;
        self.disconnect_site(&origin);
        // The website asked for this itself: it starts over, not "revoked".
        lock(&self.0.conns).values_mut().filter(|c| c.origin.value == origin).for_each(|c| c.token_hash = None);
        self.push_states(Some(&origin));
        Ok(json!({}))
    }

    pub fn update_site(&self, origin: &str, patch: SitePatch) -> anyhow::Result<()> {
        let now = now_ms();
        let (allowed_changed, models_changed, allowed) = {
            let mut store = self.store();
            let accounts: Vec<String> = store.data.accounts.iter().map(|a| a.id.clone()).collect();
            let site = store.data.sites.get_mut(origin).ok_or_else(|| anyhow::anyhow!("Unknown website"))?;
            let mut allowed_changed = false;
            let mut models_changed = false;
            if let Some(allowed) = patch.allowed {
                site.allowed = allowed.into_iter().filter(|id| site.abilities.iter().any(|a| &a.id == id)).collect();
                allowed_changed = true;
            }
            if let Some(account) = patch.account_id.filter(|a| accounts.contains(a)) {
                site.account_id = account;
                models_changed = true;
            }
            if let Some(model) = patch.model {
                site.model = model;
                models_changed = true;
            }
            if let Some(trust) = patch.trust {
                site.trust = trust;
                site.trust_until = trust.until(now);
                site.expired = false;
            }
            if let Some(auto) = patch.auto {
                site.auto = auto && site.wants_auto;
            }
            if let Some(budget) = patch.budget_per_hour {
                site.budget_per_hour = budget.clamp(1_000, 10_000_000);
            }
            if let Some(ask) = patch.ask_before {
                site.ask_before = ask;
            }
            let allowed = site.allowed.clone();
            self.save(&store);
            (allowed_changed, models_changed, allowed)
        };
        if allowed_changed {
            self.send_to_origin(origin, json!({ "t": "abilities", "allowed": allowed }));
        }
        if models_changed {
            let list = self.models_for(origin);
            self.send_to_origin(origin, json!({ "t": "models", "list": list }));
        }
        self.push_states(Some(origin));
        self.changed();
        Ok(())
    }

    /// The model choices a website may show, with its current pick marked.
    pub(crate) fn models_for(&self, origin: &str) -> Vec<Value> {
        let store = self.store();
        let Some(site) = store.data.sites.get(origin) else { return vec![] };
        store
            .data
            .accounts
            .iter()
            .flat_map(|account| {
                models_of(account).into_iter().map(move |m| {
                    let selected = account.id == site.account_id && model_matches(&m.id, &site.model);
                    let mut entry = json!({
                        "account": account.label,
                        "tool": account.tool,
                        "model": m.id,
                        "label": m.label,
                    });
                    if let Some(note) = &m.note {
                        entry["note"] = json!(note);
                    }
                    if selected {
                        entry["selected"] = json!(true);
                    }
                    entry
                })
            })
            .collect()
    }

    pub(crate) fn select_model(&self, conn: u64, account: &str, model: &str) -> Result<Value, WireError> {
        let origin = self.usable_conn_site(conn)?;
        let account_id = {
            let store = self.store();
            let account = store.data.accounts.iter().find(|a| a.label == account).ok_or_else(|| WireError::new("not_found", "No account with that name"))?;
            if !models_of(account).iter().any(|m| model_matches(&m.id, model)) {
                return Err(WireError::new("not_found", "That account has no such model"));
            }
            account.id.clone()
        };
        self.update_site(&origin, SitePatch { account_id: Some(account_id), model: Some(model.to_owned()), ..Default::default() })
            .map_err(|e| WireError::new("not_connected", e.to_string()))?;
        Ok(json!(self.models_for(&origin)))
    }

    // ----- settings -----------------------------------------------------------

    pub fn update_settings(&self, patch: SettingsPatch) {
        let now = now_ms();
        let (dev_turned_off, pause_changed) = {
            let mut store = self.store();
            let s = &mut store.data.settings;
            let was_dev = s.dev_mode(now);
            let was_paused = s.paused;
            if let Some(v) = patch.onboarded {
                s.onboarded = v;
            }
            if let Some(v) = patch.theme {
                s.theme = v;
            }
            if let Some(v) = patch.open_at_login {
                s.open_at_login = v;
            }
            if let Some(v) = patch.paused {
                s.paused = v;
            }
            if let Some(v) = patch.notify_done {
                s.notify_done = v;
            }
            if let Some(v) = patch.auto_update {
                s.auto_update = v;
            }
            if let Some(v) = patch.history_days {
                s.history_days = v.clamp(1, 90);
            }
            if let Some(v) = patch.dev_mode {
                s.dev_mode_until = v.then_some(now + DEV_MODE_MS);
            }
            if let Some(v) = patch.use_other_account {
                s.use_other_account = v;
            }
            if let Some(v) = patch.own_ai_on_limit {
                s.own_ai_on_limit = v;
            }
            if let Some(v) = patch.default_account {
                s.default_account = Some(v);
            }
            if let Some(v) = patch.default_model {
                s.default_model = v;
            }
            let dev_off = was_dev && !s.dev_mode(now);
            let pause_changed = was_paused != s.paused;
            store.data.prune(now);
            self.save(&store);
            (dev_off, pause_changed)
        };
        if dev_turned_off {
            self.drop_local_sites();
        }
        if pause_changed {
            if self.settings().paused {
                for task in lock(&self.0.running).values() {
                    task.stop();
                }
            }
            self.push_states(None);
        }
        self.changed();
    }

    /// Developer mode ended: local websites are disconnected and their sockets closed.
    fn drop_local_sites(&self) {
        let locals: Vec<String> = self.store().data.sites.values().filter(|s| s.local).map(|s| s.origin.clone()).collect();
        for origin in &locals {
            self.disconnect_site(origin);
        }
        let mut conns = lock(&self.0.conns);
        for c in conns.values().filter(|c| c.origin.kind == OriginKind::Local) {
            let _ = c.tx.send(json!({ "t": "error", "code": "insecure_origin", "message": "Developer mode is off" }).to_string());
            let _ = c.tx.send(crate::server::CLOSE.to_owned());
        }
        conns.retain(|_, c| c.origin.kind != OriginKind::Local);
    }

    // ----- accounts -----------------------------------------------------------

    pub fn accounts(&self) -> Vec<Account> {
        self.store().data.accounts.clone()
    }

    /// Where a new account's own config folder lives.
    pub fn account_home(&self, id: &str) -> PathBuf {
        self.0.data_dir.join("accounts").join(id)
    }

    /// Adds an account. `use_existing` uses the login the tool already has
    /// (the tool's default folder); otherwise the account gets its own folder
    /// and must sign in with [`crate::setup::sign_in`].
    pub fn add_account(&self, tool: Tool, label: &str, use_existing: bool) -> Account {
        let id = random_id();
        let home = (!use_existing).then(|| self.account_home(&id));
        if let Some(home) = &home {
            let _ = std::fs::create_dir_all(home);
        }
        let account = Account {
            id: id.clone(),
            label: clean_label(label),
            tool,
            home,
            email: None,
            plan: None,
            signed_in: false,
            models: vec![],
            unavailable_models: vec![],
            limited_until: None,
        };
        {
            let mut store = self.store();
            store.data.accounts.push(account.clone());
            if store.data.settings.default_account.is_none() {
                store.data.settings.default_account = Some(id);
            }
            self.save(&store);
        }
        self.changed();
        account
    }

    pub fn rename_account(&self, id: &str, label: &str) {
        let mut store = self.store();
        if let Some(account) = store.data.accounts.iter_mut().find(|a| a.id == id) {
            account.label = clean_label(label);
        }
        self.save(&store);
        drop(store);
        self.refresh_all_models();
        self.changed();
    }

    /// Removes an account. Websites that used it move to the default account.
    pub fn remove_account(&self, id: &str) {
        let affected: Vec<String> = {
            let mut store = self.store();
            let Some(account) = store.data.accounts.iter().find(|a| a.id == id).cloned() else { return };
            store.data.accounts.retain(|a| a.id != id);
            if store.data.settings.default_account.as_deref() == Some(id) {
                store.data.settings.default_account = store.data.accounts.first().map(|a| a.id.clone());
            }
            let fallback = store.data.default_account().map(|a| a.id.clone()).unwrap_or_default();
            let mut affected = vec![];
            for site in store.data.sites.values_mut().filter(|s| s.account_id == id) {
                site.account_id = fallback.clone();
                affected.push(site.origin.clone());
            }
            self.save(&store);
            if let Some(home) = account.home.filter(|h| h.starts_with(&self.0.data_dir)) {
                let _ = std::fs::remove_dir_all(home);
            }
            let _ = std::fs::remove_dir_all(self.0.data_dir.join("agents").join("codex").join(&account.id));
            affected
        };
        self.refresh_all_models();
        for origin in affected {
            self.push_states(Some(&origin));
        }
        self.changed();
    }

    pub(crate) fn set_account_info(&self, id: &str, signed_in: Option<bool>, email: Option<String>, plan: Option<String>, models: Option<Vec<ModelInfo>>) {
        let mut store = self.store();
        if let Some(account) = store.data.accounts.iter_mut().find(|a| a.id == id) {
            account.email = email;
            account.plan = plan;
            if let Some(signed_in) = signed_in {
                account.signed_in = signed_in;
            }
            if let Some(mut models) = models.filter(|m| !m.is_empty()) {
                models.retain(|m| !account.unavailable_models.contains(&m.id));
                account.models = models;
            }
        }
        self.save(&store);
    }

    pub(crate) fn set_tools(&self, tools: BTreeMap<String, ToolStatus>) {
        *lock(&self.0.tools) = tools;
        self.changed();
    }

    /// Every website's model list, after accounts changed.
    pub(crate) fn refresh_all_models(&self) {
        let origins: Vec<String> = self.store().data.sites.keys().cloned().collect();
        for origin in origins {
            let list = self.models_for(&origin);
            self.send_to_origin(&origin, json!({ "t": "models", "list": list }));
        }
    }

    // ----- notices and step approvals -------------------------------------------

    pub(crate) fn notice(&self, kind: &str, origin: &str, display: &str, detail: Value) {
        let notice = Notice { id: random_id(), kind: kind.into(), origin: origin.into(), display: display.into(), at: now_ms(), detail };
        {
            let mut notices = lock(&self.0.notices);
            notices.retain(|n| !(n.origin == origin && n.kind == notice.kind));
            notices.push(notice.clone());
            let excess = notices.len().saturating_sub(20);
            notices.drain(..excess);
        }
        self.emit(UiEvent::Notice(notice));
        self.changed();
    }

    pub fn dismiss_notice(&self, id: &str) {
        lock(&self.0.notices).retain(|n| n.id != id);
        self.changed();
    }

    pub fn answer_step(&self, id: &str, allow: bool) {
        if let Some((_, tx)) = lock(&self.0.approvals).remove(id) {
            let _ = tx.send(allow);
        }
        self.changed();
    }

    /// Takes away the prompts that match, unanswered: they timed out, or
    /// their task ended. What waits on them reads that as "not allowed".
    pub(crate) fn forget_steps(&self, matches: impl Fn(&ToolApproval) -> bool) {
        let before = {
            let mut approvals = lock(&self.0.approvals);
            let before = approvals.len();
            approvals.retain(|_, (a, _)| !matches(a));
            before != approvals.len()
        };
        if before {
            self.changed();
        }
    }

    pub(crate) fn ask_step(&self, approval: ToolApproval) -> oneshot::Receiver<bool> {
        let (tx, rx) = oneshot::channel();
        let id = approval.id.clone();
        lock(&self.0.approvals).insert(id.clone(), (approval, tx));
        self.emit(UiEvent::ToolApproval { id });
        self.changed();
        rx
    }

    // ----- the clock ----------------------------------------------------------

    fn spawn_ticker(&self) {
        let weak = Arc::downgrade(&self.0);
        tokio::spawn(async move {
            let mut tick = tokio::time::interval(std::time::Duration::from_secs(5));
            loop {
                tick.tick().await;
                let Some(inner) = weak.upgrade() else { break };
                Pontra(inner).tick();
            }
        });
    }

    /// Ends expired codes, trust that ran out, Developer mode, and old limits.
    fn tick(&self) {
        let now = now_ms();
        let expired: Vec<PairRequest> = {
            let mut pairs = lock(&self.0.pairs);
            let gone: Vec<String> = pairs.values().filter(|p| p.expires_at <= now).map(|p| p.id.clone()).collect();
            gone.iter().filter_map(|id| pairs.remove(id)).collect()
        };
        for pair in &expired {
            if let Some(c) = lock(&self.0.conns).get_mut(&pair.conn) {
                c.pair = None;
            }
            if pair.kind != PairKind::Update {
                self.send(pair.conn, json!({ "t": "pair.failed", "code": "pairing_expired" }));
            }
            self.push_state(pair.conn);
        }

        let (newly_expired, dev_ended, limits_over) = {
            let mut store = self.store();
            let mut newly = vec![];
            for site in store.data.sites.values_mut() {
                if !site.expired && site.trust_until.is_some_and(|until| now >= until) {
                    site.expired = true;
                    newly.push(site.origin.clone());
                }
            }
            let dev_ended = store.data.settings.dev_mode_until.is_some_and(|until| now >= until);
            if dev_ended {
                store.data.settings.dev_mode_until = None;
            }
            let mut limits_over = false;
            for account in store.data.accounts.iter_mut() {
                if account.limited_until.is_some_and(|until| now >= until) {
                    account.limited_until = None;
                    limits_over = true;
                }
            }
            if !newly.is_empty() || dev_ended || limits_over {
                self.save(&store);
            }
            (newly, dev_ended, limits_over)
        };
        for origin in &newly_expired {
            self.push_states(Some(origin));
        }
        if dev_ended {
            self.drop_local_sites();
        }
        if limits_over {
            self.push_states(None);
        }
        if !expired.is_empty() || !newly_expired.is_empty() || dev_ended || limits_over {
            self.changed();
        }
    }
}

/// Marks "run on its own" as seen on an approve screen.
pub(crate) const AUTO_REVIEWED: &str = "$runOnItsOwn";

fn clean_abilities(abilities: Vec<Ability>) -> Vec<Ability> {
    let mut out: Vec<Ability> = vec![];
    for a in abilities.into_iter().take(32) {
        let id: String = a.id.chars().filter(|c| c.is_ascii_alphanumeric() || *c == '_' || *c == '-').take(64).collect();
        if id.is_empty() || id.starts_with('$') || out.iter().any(|o| o.id == id) {
            continue;
        }
        out.push(Ability { id, label: a.label.chars().take(120).collect(), optional: a.optional });
    }
    out
}

fn clean_label(label: &str) -> String {
    let label: String = label.trim().chars().take(32).collect();
    if label.is_empty() { "Account".into() } else { label }
}

/// The models an account offers: what the tool reported, or the usual ones.
pub fn models_of(account: &Account) -> Vec<ModelInfo> {
    if !account.models.is_empty() {
        return account.models.clone();
    }
    let m = |id: &str, label: &str, note: &str| ModelInfo { id: id.into(), label: label.into(), note: Some(note.into()) };
    match account.tool {
        Tool::Claude => vec![m("opus", "Opus", "Most capable"), m("sonnet", "Sonnet", "Balanced"), m("haiku", "Haiku", "Fastest")],
        Tool::Codex => vec![m("default", "Default", "Codex's own choice")],
    }
}

pub(crate) fn model_matches(id: &str, wanted: &str) -> bool {
    id == wanted || id.to_ascii_lowercase().contains(&wanted.to_ascii_lowercase())
}

/// Everything the app's windows draw from.
#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct Snapshot {
    pub version: String,
    pub settings: Settings,
    pub dev_mode: bool,
    pub tools: BTreeMap<String, ToolStatus>,
    pub accounts: Vec<AccountView>,
    pub sites: Vec<SiteView>,
    pub pairs: Vec<PairRequest>,
    pub approvals: Vec<ToolApproval>,
    pub running: Vec<crate::tasks::RunningView>,
    pub notices: Vec<Notice>,
    pub tokens_today: u64,
    pub tokens_week: u64,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct AccountView {
    #[serde(flatten)]
    pub account: Account,
    pub is_default: bool,
    pub models: Vec<ModelInfo>,
    pub tokens_week: u64,
    pub limited: bool,
}

#[derive(Debug, Clone, Serialize)]
#[serde(rename_all = "camelCase")]
pub struct SiteView {
    #[serde(flatten)]
    pub site: Site,
    pub account_label: String,
    pub online: bool,
    pub running: bool,
    pub expired_now: bool,
    /// Counted against this hour's budget, overruns from earlier hours included.
    pub used_this_hour: u64,
    pub tokens_today: u64,
    pub tokens_week: u64,
}

impl Pontra {
    pub fn snapshot(&self) -> Snapshot {
        let now = now_ms();
        let day_start = crate::util::next_local_midnight_ms(now).saturating_sub(DAY_MS);
        let week_start = now.saturating_sub(7 * DAY_MS);
        let online: Vec<String> = lock(&self.0.conns).values().filter_map(|c| c.site.clone()).collect();
        let running_origins: Vec<String> = lock(&self.0.running).keys().cloned().collect();
        let running = lock(&self.0.running).values().map(|t| t.view()).collect();
        let approvals = lock(&self.0.approvals).values().map(|(a, _)| a.clone()).collect();
        let notices = lock(&self.0.notices).clone();
        let tools = lock(&self.0.tools).clone();
        let pairs = self.pair_requests();
        let store = self.store();
        let data = &store.data;
        let today = data.tokens_by_site(day_start);
        let week = data.tokens_by_site(week_start);
        let by_account = data.tokens_by_account(week_start);
        let default_id = data.default_account().map(|a| a.id.clone());
        let mut sites: Vec<SiteView> = data
            .sites
            .values()
            .map(|site| SiteView {
                site: site.clone(),
                account_label: data.account(&site.account_id).map(|a| a.label.clone()).unwrap_or_default(),
                online: online.contains(&site.origin),
                running: running_origins.contains(&site.origin),
                expired_now: site.trust_ended(now),
                used_this_hour: data.auto_tokens_owed(&site.origin, site.budget_per_hour, now),
                tokens_today: today.get(&site.origin).copied().unwrap_or_default(),
                tokens_week: week.get(&site.origin).copied().unwrap_or_default(),
            })
            .collect();
        sites.sort_by_key(|x| std::cmp::Reverse(x.site.last_used.max(x.site.connected_at)));
        Snapshot {
            version: self.0.version.clone(),
            settings: data.settings.clone(),
            dev_mode: data.settings.dev_mode(now),
            tools,
            accounts: data
                .accounts
                .iter()
                .map(|a| AccountView {
                    account: a.clone(),
                    is_default: Some(&a.id) == default_id.as_ref(),
                    models: models_of(a),
                    tokens_week: by_account.get(&a.id).copied().unwrap_or_default(),
                    limited: a.limited_until.is_some_and(|until| until > now),
                })
                .collect(),
            sites,
            pairs,
            approvals,
            running,
            notices,
            tokens_today: today.values().sum(),
            tokens_week: week.values().sum(),
        }
    }
}
