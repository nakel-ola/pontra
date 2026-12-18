// Shared by every Pontra window: the app bridge, theme, formatting, icons,
// and the approve form (popover and onboarding both show it).

const tauri = window.__TAURI__
export const invoke = (cmd, args) => tauri.core.invoke(cmd, args)
export const listen = (event, fn) => tauri.event.listen(event, (e) => fn(e.payload))

export const platform = /Mac/.test(navigator.platform) ? 'macos' : /Win/.test(navigator.platform) ? 'windows' : 'linux'
document.documentElement.dataset.platform = platform
export const computerWord = platform === 'macos' ? 'Mac' : 'computer'

// ----- snapshot ---------------------------------------------------------------

let snap = null
const subscribers = new Set()
export function onSnapshot(fn) {
  subscribers.add(fn)
  if (snap) fn(snap)
}
function publish(next) {
  snap = next
  applyTheme(next.settings.theme)
  for (const fn of subscribers) fn(next)
}
export const current = () => snap
export async function refresh() {
  publish(await invoke('snapshot'))
}
listen('snapshot', publish)

// ----- theme ------------------------------------------------------------------

const dark = matchMedia('(prefers-color-scheme: dark)')
let themeSetting = 'system'
function applyTheme(setting) {
  themeSetting = setting ?? themeSetting
  const isDark = themeSetting === 'dark' || (themeSetting === 'system' && dark.matches)
  document.documentElement.dataset.theme = isDark ? 'dark' : 'light'
}
dark.addEventListener('change', () => applyTheme())
applyTheme()

// ----- formatting ---------------------------------------------------------------

export const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])
export function tokens(n) {
  if (!n) return '0'
  if (n < 1000) return String(n)
  if (n < 1e6) return `${n < 10000 ? (n / 1000).toFixed(1).replace(/\.0$/, '') : Math.round(n / 1000)}K`
  return `${(n / 1e6).toFixed(1).replace(/\.0$/, '')}M`
}
export function ago(ms) {
  if (!ms) return 'never'
  const s = Math.max(0, (Date.now() - ms) / 1000)
  if (s < 60) return 'just now'
  if (s < 3600) return `${Math.floor(s / 60)} min ago`
  if (s < 86400) return `${Math.floor(s / 3600)} h ago`
  return `${Math.floor(s / 86400)} d ago`
}
export const clock = (ms) => new Date(ms).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })
export const day = (ms) => new Date(ms).toLocaleDateString([], { month: 'short', day: 'numeric' })
export function mmss(ms) {
  const s = Math.max(0, Math.floor(ms / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}
export const toolName = (tool) => (tool === 'codex' ? 'Codex' : 'Claude Code')
export const toolShort = (tool) => (tool === 'codex' ? 'Codex' : 'Claude')

const COLORS = ['#0f766e', '#7c2d12', '#1e3a8a', '#3f6212', '#18181b', '#9a3412', '#155e75']
export function colorFor(text) {
  let h = 0
  for (const c of String(text)) h = (h * 31 + c.charCodeAt(0)) >>> 0
  return COLORS[h % COLORS.length]
}
export const avatar = (text, cls = '') => `<span class="av ${cls}" style="background:${colorFor(text)}">${esc(String(text).trim()[0]?.toUpperCase() ?? '?')}</span>`

/** The account a site (or anything with accountId) uses, with a readable name. */
export const accountName = (a) => (a ? `${toolShort(a.tool)} · ${a.label}` : 'No account')

// ----- icons ------------------------------------------------------------------

const s = (body, size = 16, extra = '') => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" ${extra}>${body}</svg>`
export const icon = {
  mark: (size = 16, fill = '#fff') => `<svg width="${size}" height="${size}" viewBox="0 0 100 100" aria-hidden="true"><g fill="${fill}"><circle cx="24" cy="64" r="13"/><circle cx="50" cy="42" r="15"/><circle cx="76" cy="64" r="13"/><path d="M36.51 67.54 C38.73 59.68 41.17 57.35 50.58 56.99 L35.31 38.95 C33.40 48.17 30.70 50.19 22.58 51.08 Z"/><path d="M49.42 56.99 C58.83 57.35 61.27 59.68 63.49 67.54 L77.42 51.08 C69.30 50.19 66.60 48.17 64.69 38.95 Z"/></g></svg>`,
  sliders: () => s('<path d="M4 7h10M18 7h2M4 17h4M12 17h8"/><circle cx="16" cy="7" r="2"/><circle cx="10" cy="17" r="2"/>', 17),
  pause: () => s('<path d="M9 6v12M15 6v12"/>', 17),
  play: () => s('<path d="M8 5l11 7-11 7z"/>', 17),
  power: () => s('<path d="M12 3v8"/><path d="M6.4 7.4a8 8 0 1 0 11.2 0"/>', 17),
  doc: () => s('<path d="M7 3h7l4 4v14H7z"/><path d="M14 3v4h4M10 12h5M10 16h5"/>', 17),
  arrow: () => s('<path d="M5 12h14M13 6l6 6-6 6"/>', 16),
  check: (size = 14) => s('<path d="M5 12.5l4.5 4.5L19 7.5"/>', size),
  x: (size = 14) => s('<path d="M6 6l12 12M18 6L6 18"/>', size),
  link: () => s('<path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1"/><path d="M14 10a4 4 0 0 0-5.7 0l-3 3a4 4 0 0 0 5.7 5.7l1-1"/>', 22),
  chevron: () => s('<path d="M7 10l5 5 5-5"/>', 12),
  globe: () => s('<circle cx="12" cy="12" r="9"/><path d="M3 12h18M12 3a14 14 0 0 1 0 18M12 3a14 14 0 0 0 0 18"/>', 16),
  spark: () => s('<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/>', 16),
  flag: () => s('<path d="M5 21V4h11l-2 4 2 4H5"/>', 15),
  plus: () => s('<path d="M12 5v14M5 12h14"/>', 14),
  dots: () => s('<circle cx="6" cy="12" r="1"/><circle cx="12" cy="12" r="1"/><circle cx="18" cy="12" r="1"/>', 16),
  monitor: () => s('<rect x="3" y="4" width="18" height="12" rx="2"/><path d="M8 20h8"/>', 13),
  sun: () => s('<circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/>', 13),
  moon: () => s('<path d="M20 14.5A8 8 0 0 1 9.5 4 8 8 0 1 0 20 14.5z"/>', 13),
  claude: (size = 20) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><g stroke="#d97757" stroke-width="2.2" stroke-linecap="round">${[0, 22.5, 45, 67.5, 90, 112.5, 135, 157.5].map((a, i) => `<line x1="12" y1="${i % 2 ? 4.5 : 2.5}" x2="12" y2="${i % 2 ? 19.5 : 21.5}" transform="rotate(${a} 12 12)"/>`).join('')}</g></svg>`,
  codex: (size = 20) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" stroke-linejoin="round" aria-hidden="true"><path d="M12 2.8l7.8 4.5v9.4L12 21.2l-7.8-4.5V7.3z"/><path d="M8.5 10l2.5 2-2.5 2M13 14.5h3"/></svg>`,
}
export const toolIcon = (tool, size) => (tool === 'codex' ? icon.codex(size) : icon.claude(size))

// ----- illustrations ---------------------------------------------------------------

export const art = {
  ready: () => `<svg width="236" height="64" viewBox="0 0 236 64" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><rect x="12" y="4" width="74" height="48" rx="5"/><path d="M2 60h96"/><path d="M104 30h34" stroke-dasharray="5 5"/><rect x="158" y="2" width="76" height="56" rx="7"/><path d="M168 12l8-8M178 12l8-8M188 12l8-8M198 12l8-8M208 12l8-8M218 12l8-8M168 22h56M168 32h56M168 42h56" stroke-width="1.2" opacity=".45"/></svg>`,
  working: () => `<svg width="236" height="64" viewBox="0 0 236 64" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><rect x="12" y="4" width="74" height="48" rx="5"/><path d="M2 60h96M26 18l8 7-8 7M40 34h12"/><path class="flow" d="M104 30h34" stroke-dasharray="5 4"/><rect x="158" y="2" width="76" height="56" rx="7"/><path d="M166 12h60" /><rect x="166" y="20" width="12" height="30" fill="currentColor" stroke="none"/><rect x="188" y="20" width="16" height="30" fill="currentColor" stroke="none" class="pulse"/><rect x="214" y="20" width="12" height="30" fill="currentColor" stroke="none"/></svg>`,
  paused: () => `<svg width="236" height="64" viewBox="0 0 236 64" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><rect x="12" y="4" width="74" height="48" rx="5"/><path d="M2 60h96M42 20v16M56 20v16"/><path d="M104 30h34" stroke-dasharray="5 5" opacity=".35"/><rect x="158" y="2" width="76" height="56" rx="7" opacity=".35"/></svg>`,
  setup: () => `<svg width="236" height="64" viewBox="0 0 236 64" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"><rect x="80" y="4" width="74" height="48" rx="5"/><path d="M70 60h96"/><path d="M110 28l6 6 12-12" /></svg>`,
}

// ----- the approve form ---------------------------------------------------------------

export const TRUST = [
  ['always', 'Always'],
  ['days30', '30 days'],
  ['today', 'Today'],
]
export const BUDGETS = [10000, 25000, 50000, 100000, 250000]

/** Choices on an approve screen, kept between renders. */
export const pairState = new Map()
export function choiceFor(pair, s) {
  let c = pairState.get(pair.id)
  if (!c) {
    const signedIn = s.accounts.filter((a) => a.signedIn)
    const def = signedIn.find((a) => a.isDefault) ?? signedIn[0] ?? s.accounts[0]
    const site = s.sites.find((x) => x.origin === pair.origin)
    c = {
      accountId: site?.accountId ?? def?.id ?? null,
      trust: site?.trust ?? 'always',
      auto: site?.auto ?? false,
      budgetPerHour: site?.budgetPerHour ?? 50000,
      allowed: site ? [...new Set([...site.allowed, ...pair.abilities.filter((a) => !a.optional && pair.newAbilities.includes(a.id)).map((a) => a.id)])] : pair.abilities.filter((a) => !a.optional).map((a) => a.id),
    }
    pairState.set(pair.id, c)
  }
  return c
}

export function codeDigits(code) {
  const d = String(code ?? '').split('')
  return `<div class="digits" aria-label="Code ${esc(code)}">${d.slice(0, 3).map((x) => `<span class="dg">${esc(x)}</span>`).join('')}<span class="gap"></span>${d.slice(3).map((x) => `<span class="dg">${esc(x)}</span>`).join('')}</div>`
}

export function pairTitle(pair) {
  if (pair.kind === 'reconnect') return `${pair.display} wants to reconnect`
  if (pair.kind === 'update') return `${pair.display} asks for more`
  return `${pair.display} wants to connect`
}

export function pairLead(pair) {
  if (pair.kind === 'reconnect') return 'The time you trusted it for ran out. Approve to keep using it, with the same settings.'
  if (pair.kind === 'update') return 'It now asks for things you haven’t approved yet. Nothing new is on until you say so.'
  return pair.local ? 'A website on this computer (Developer mode). Approve only if it shows the same code.' : 'Approve only if the website shows the same code.'
}

/** The controls: abilities, account, trust, running on its own. */
export function pairControls(pair, s) {
  const c = choiceFor(pair, s)
  const signedIn = s.accounts.filter((a) => a.signedIn)
  const accounts = signedIn.length ? signedIn : s.accounts
  const abilities = pair.abilities
    .map((a) => {
      const isNew = pair.kind === 'update' && pair.newAbilities.includes(a.id)
      return `<label><span>${esc(a.label)}${a.optional ? ' <span class="tiny">· optional</span>' : ''}${isNew ? ' <span class="tag">new</span>' : ''}</span><input class="toggle" type="checkbox" data-pair-ability="${esc(a.id)}" ${c.allowed.includes(a.id) ? 'checked' : ''}></label>`
    })
    .join('')
  const auto = pair.wantsAuto
    ? `<div class="field"><span class="grow"><div style="font-weight:500">Run tasks on its own</div><div class="tiny">Without a click, up to a budget each hour</div></span>
        <select class="select" data-pair="budget" ${c.auto ? '' : 'disabled'} aria-label="Hourly budget">${BUDGETS.map((b) => `<option value="${b}" ${b === c.budgetPerHour ? 'selected' : ''}>${tokens(b)}/h</option>`).join('')}</select>
        <input class="toggle" type="checkbox" data-pair="auto" ${c.auto ? 'checked' : ''} aria-label="Run tasks on its own"></div>`
    : ''
  return `
    ${pair.abilities.length ? `<div class="label" style="margin-top:2px">It’s asking to</div><div class="abilities">${abilities}</div>` : ''}
    <div class="field"><span>Account</span>
      <select class="select" data-pair="account" aria-label="Account">${accounts.map((a) => `<option value="${esc(a.id)}" ${a.id === c.accountId ? 'selected' : ''}>${esc(accountName(a))}</option>`).join('')}${accounts.length ? '' : '<option>No account yet</option>'}</select></div>
    ${pair.kind === 'update' ? '' : `<div class="field"><span>Trust it</span><div class="seg" role="radiogroup">${TRUST.map(([v, l]) => `<button type="button" data-pair-trust="${v}" class="${v === c.trust ? 'on' : ''}" role="radio" aria-checked="${v === c.trust}">${l}</button>`).join('')}</div></div>`}
    ${auto}`
}

/** Wires the controls inside `root` (event delegation; call once per root). */
export function wirePairControls(root, rerender) {
  root.addEventListener('change', (e) => {
    const el = e.target
    const pair = current()?.pairs.find((p) => p.id === el.closest('[data-pair-id]')?.dataset.pairId)
    if (!pair) return
    const c = choiceFor(pair, current())
    if (el.dataset.pairAbility) {
      c.allowed = el.checked ? [...new Set([...c.allowed, el.dataset.pairAbility])] : c.allowed.filter((x) => x !== el.dataset.pairAbility)
    } else if (el.dataset.pair === 'account') c.accountId = el.value
    else if (el.dataset.pair === 'auto') c.auto = el.checked
    else if (el.dataset.pair === 'budget') c.budgetPerHour = Number(el.value)
    rerender()
  })
  root.addEventListener('click', (e) => {
    const b = e.target.closest('[data-pair-trust]')
    if (!b) return
    const pair = current()?.pairs.find((p) => p.id === b.closest('[data-pair-id]')?.dataset.pairId)
    if (!pair) return
    choiceFor(pair, current()).trust = b.dataset.pairTrust
    rerender()
  })
}

export async function approve(pair) {
  const s = current()
  const c = choiceFor(pair, s)
  const account = s.accounts.find((a) => a.id === c.accountId)
  const site = s.sites.find((x) => x.origin === pair.origin)
  const model = site?.accountId === c.accountId ? site.model : account?.isDefault ? s.settings.defaultModel : undefined
  await invoke('approve_pair', {
    id: pair.id,
    choice: { accountId: c.accountId, model, trust: c.trust, auto: c.auto, budgetPerHour: c.budgetPerHour, allowed: c.allowed },
  })
  pairState.delete(pair.id)
}
