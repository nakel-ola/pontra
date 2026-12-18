// A fake app bridge with sample data, for looking at every screen in a
// browser: /preview/index.html?view=popover&state=ready&theme=dark
const q = new URLSearchParams(location.search)
const state = q.get('state') ?? 'ready'
const now = Date.now()
const H = 3600e3

const claudeModels = [{ id: 'opus', label: 'Opus', note: 'Most capable' }, { id: 'sonnet', label: 'Sonnet', note: 'Balanced' }, { id: 'haiku', label: 'Haiku', note: 'Fastest' }]
const accounts = [
  { id: 'a1', label: 'Work', tool: 'claude', email: 'a.lee@contoso.com', plan: 'Max', signedIn: true, models: claudeModels, isDefault: true, tokensWeek: 152000, limited: state === 'limit' },
  { id: 'a2', label: 'Personal', tool: 'claude', email: 'alex@example.com', plan: 'Pro', signedIn: true, models: claudeModels, isDefault: false, tokensWeek: 32000, limited: false },
  { id: 'a3', label: 'Codex', tool: 'codex', signedIn: q.get('codex') !== 'out', email: null, plan: null, models: [{ id: 'gpt-6-luna', label: 'GPT-6-Luna' }, { id: 'gpt-5.6-luna', label: 'GPT-5.6-Luna' }], isDefault: false, tokensWeek: 0, limited: false },
]
const abilities = [
  { id: 'read_ticket', label: 'Read the ticket you have open' },
  { id: 'orders', label: 'Look up the customer’s past orders' },
  { id: 'draft_reply', label: 'Draft replies for you to check' },
  { id: 'send_reply', label: 'Send replies on its own', optional: true },
]
const site = (o) => ({ local: false, appName: 'Support desk', abilities, reviewed: abilities.map((a) => a.id), allowed: ['read_ticket', 'orders', 'draft_reply'], accountId: 'a1', model: 'sonnet', trust: 'always', trustUntil: null, expired: false, wantsAuto: true, auto: false, budgetPerHour: 50000, askBefore: false, blocked: false, connectedAt: now - 30 * 864e5, lastUsed: now - 120e3, accountLabel: 'Work', online: true, running: false, expiredNow: false, usedThisHour: 12000, tokensToday: 140000, tokensWeek: 96000, ...o })
const sites = state === 'empty' ? [] : [
  site({ origin: 'https://fabrikam.com', display: 'fabrikam.com' }),
  site({ origin: 'https://contoso.com', display: 'contoso.com', appName: 'Page builder', accountId: 'a2', accountLabel: 'Personal', trust: 'days30', trustUntil: now + 20 * 864e5, online: false, wantsAuto: false, tokensWeek: 70000, tokensToday: 44000, lastUsed: now - 5 * H }),
  ...(q.get('dev') ? [site({ origin: 'http://localhost:3000', display: 'localhost:3000', local: true, appName: 'My app', connectedAt: now - 4 * 60e3 })] : []),
  site({ origin: 'https://adatum.com', display: 'adatum.com', appName: 'CRM', blocked: true, online: false, tokensWeek: 18000, tokensToday: 0 }),
]
const pair = { id: 'p1', kind: q.get('kind') ?? 'new', origin: 'https://northwind.com', display: 'northwind.com', local: false, app: { name: 'Northwind Desk' }, abilities, newAbilities: ['send_reply'], wantsAuto: true, code: (q.get('kind') ?? 'new') === 'new' ? '195633' : null, expiresAt: now + 261e3, viewing: true }
const snapshot = {
  version: '0.1.0',
  settings: { onboarded: state !== 'setup', theme: q.get('theme') ?? 'light', openAtLogin: true, paused: state === 'paused', notifyDone: true, autoUpdate: true, historyDays: 7, devModeUntil: now + 6 * 864e5, useOtherAccount: true, ownAiOnLimit: false, defaultAccount: 'a1', defaultModel: 'sonnet' },
  devMode: q.get('dev') === '1',
  tools: { claude: { installed: true, version: '2.1.352' }, codex: { installed: q.get('codex') !== 'none', version: '0.162.1' } },
  accounts: state === 'setup' ? [] : accounts,
  sites,
  pairs: state === 'pair' ? [pair] : [],
  approvals: state === 'step' ? [{ id: 's1', origin: 'https://fabrikam.com', display: 'fabrikam.com', task: 't', tool: 'draft_reply', description: 'Put a reply draft in the editor.', input: { body: 'Hi Dana, I’m so sorry your order arrived a week late…' } }] : [],
  running: state === 'running' ? [{ task: 't', origin: 'https://fabrikam.com', display: 'fabrikam.com', prompt: 'Read the open ticket and draft a short apology', startedAt: now - 18e3, startedBy: 'person', accountLabel: 'Work', model: 'sonnet', steps: [{ tool: 'get_ticket', status: 'done' }, { tool: 'draft_reply', status: 'running' }], tokens: 18402 }] : [],
  notices: {
    done: [{ id: 'n1', kind: 'done', origin: 'https://fabrikam.com', display: 'fabrikam.com', at: now, detail: { tokens: 21900, durationMs: 34000, text: 'Apologized for the late delivery and offered free shipping on the next order.' } }],
    failed: [{ id: 'n3', kind: 'failed', origin: 'https://fabrikam.com', display: 'fabrikam.com', at: now, detail: { code: 'not_allowed', message: 'The AI tried to use something this website isn’t allowed to.', tokens: 9120 } }],
    limit: [{ id: 'n2', kind: 'limit', origin: 'https://contoso.com', display: 'contoso.com', at: now, detail: { account: 'Work', accountId: 'a1', resetsAt: now + 2 * H } }],
    blocked: [{ id: 'n4', kind: 'blocked', origin: 'https://adatum.com', display: 'adatum.com', at: now, detail: {} }],
  }[state] ?? [],
  tokensToday: 184000,
  tokensWeek: 184000,
}
window.__TAURI__ = {
  core: {
    invoke: async (cmd, args) => {
      if (cmd === 'snapshot') return snapshot
      if (cmd === 'server_port') return 47213
      if (cmd === 'update_status') return ({ ready: { state: 'ready', version: '0.2.0' }, available: { state: 'available', version: '0.2.0' }, downloading: { state: 'downloading', version: '0.2.0', percent: 40 }, current: { state: 'current', checkedAt: Date.now() } })[q.get('update')] ?? { state: 'idle' }
      if (cmd === 'diagnostics') return 'Pontra 0.1.0\nSystem: macos aarch64\nLocal server: 127.0.0.1:47213'
      console.log('[preview] invoke', cmd, JSON.stringify(args ?? {}))
      return null
    },
  },
  event: { listen: async () => () => {} },
}
