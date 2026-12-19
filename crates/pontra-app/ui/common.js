// Shared by every Pontra window: the app bridge, theme, formatting, icons,
// and the approve form (popover and onboarding both show it).

import './dropdown.js'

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

// Accounts: teal, brown, navy, ink. Websites: brown, ink, navy, teal. By order, so they stay put.
const ACCOUNT_COLORS = ['#0f766e', '#7c2d12', '#1e3a8a', '#18181b', '#3f6212']
const SITE_COLORS = ['#7c2d12', '#18181b', '#1e3a8a', '#0f766e', '#3f6212']
export function colorFor(text) {
  const s = snap
  const ai = s?.accounts.findIndex((a) => a.id === text || a.label === text) ?? -1
  if (ai >= 0) return ACCOUNT_COLORS[ai % ACCOUNT_COLORS.length]
  const si = s?.sites.findIndex((x) => x.origin === text || x.display === text) ?? -1
  if (si >= 0) return SITE_COLORS[si % SITE_COLORS.length]
  return '#18181b'
}
const initial = (t) => esc(String(t).replace(/^(https?:\/\/)?(www\.)?/, '').trim()[0]?.toUpperCase() ?? '?')
/** An account's round avatar. */
export const accountAvatar = (a, cls = '') => `<span class="av ${cls}" style="background:${colorFor(a.id)}">${initial(a.label)}</span>`
/** A website's square avatar. */
export const siteAvatar = (x, cls = 'sq') => `<span class="av ${cls}" style="background:${colorFor(x.origin)}">${initial(x.display)}</span>`
export const avatar = (text, cls = '') => `<span class="av ${cls}" style="background:${colorFor(text)}">${initial(text)}</span>`

// ----- buttons, as drawn on the canvas ----------------------------------------------------

/** The black pill with a teal circle holding the icon. */
export const pri = (label, ic, attrs = '', cls = '') => `<button class="btn pri ${cls}" ${attrs}><span class="arr">${ic}</span><span class="lbl">${label}</span><span></span></button>`
/** The dashed secondary pill. */
export const ghost = (label, attrs = '') => `<button class="btn gp" ${attrs}>${label}</button>`
/** A pill-shaped picker over a native select. */
export const pick = (inner, select) => `<span class="pick">${inner}${icon.chevron()}${select}</span>`

/** The account a site (or anything with accountId) uses, with a readable name. */
export const accountName = (a) => (!a ? 'No account' : a.label.trim().toLowerCase() === toolShort(a.tool).toLowerCase() ? toolShort(a.tool) : `${toolShort(a.tool)} · ${a.label}`)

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
  claude: (size = 20) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path d="m4.7144 15.9555 4.7174-2.6471.079-.2307-.079-.1275h-.2307l-.7893-.0486-2.6956-.0729-2.3375-.0971-2.2646-.1214-.5707-.1215-.5343-.7042.0546-.3522.4797-.3218.686.0608 1.5179.1032 2.2767.1578 1.6514.0972 2.4468.255h.3886l.0546-.1579-.1336-.0971-.1032-.0972L6.973 9.8356l-2.55-1.6879-1.3356-.9714-.7225-.4918-.3643-.4614-.1578-1.0078.6557-.7225.8803.0607.2246.0607.8925.686 1.9064 1.4754 2.4893 1.8336.3643.3035.1457-.1032.0182-.0728-.164-.2733-1.3539-2.4467-1.445-2.4893-.6435-1.032-.17-.6194c-.0607-.255-.1032-.4674-.1032-.7285L6.287.1335 6.6997 0l.9957.1336.419.3642.6192 1.4147 1.0018 2.2282 1.5543 3.0296.4553.8985.2429.8318.091.255h.1579v-.1457l.1275-1.706.2368-2.0947.2307-2.6957.0789-.7589.3764-.9107.7468-.4918.5828.2793.4797.686-.0668.4433-.2853 1.8517-.5586 2.9021-.3643 1.9429h.2125l.2429-.2429.9835-1.3053 1.6514-2.0643.7286-.8196.85-.9046.5464-.4311h1.0321l.759 1.1293-.34 1.1657-1.0625 1.3478-.8804 1.1414-1.2628 1.7-.7893 1.36.0729.1093.1882-.0183 2.8535-.607 1.5421-.2794 1.8396-.3157.8318.3886.091.3946-.3278.8075-1.967.4857-2.3072.4614-3.4364.8136-.0425.0304.0486.0607 1.5482.1457.6618.0364h1.621l3.0175.2247.7892.522.4736.6376-.079.4857-1.2142.6193-1.6393-.3886-3.825-.9107-1.3113-.3279h-.1822v.1093l1.0929 1.0686 2.0035 1.8092 2.5075 2.3314.1275.5768-.3218.4554-.34-.0486-2.2039-1.6575-.85-.7468-1.9246-1.621h-.1275v.17l.4432.6496 2.3436 3.5214.1214 1.0807-.17.3521-.6071.2125-.6679-.1214-1.3721-1.9246L14.38 17.959l-1.1414-1.9428-.1397.079-.674 7.2552-.3156.3703-.7286.2793-.6071-.4614-.3218-.7468.3218-1.4753.3886-1.9246.3157-1.53.2853-1.9004.17-.6314-.0121-.0425-.1397.0182-1.4328 1.9672-2.1796 2.9446-1.7243 1.8456-.4128.164-.7164-.3704.0667-.6618.4008-.5889 2.386-3.0357 1.4389-1.882.929-1.0868-.0062-.1579h-.0546l-6.3385 4.1164-1.1293.1457-.4857-.4554.0608-.7467.2307-.2429 1.9064-1.3114Z" fill="#D97757"/></svg>`,
  codex: (size = 20) => `<svg width="${size}" height="${size}" viewBox="0 0 24 24" aria-hidden="true"><path d="M22.2819 9.8211a5.9847 5.9847 0 0 0-.5157-4.9108 6.0462 6.0462 0 0 0-6.5098-2.9A6.0651 6.0651 0 0 0 4.9807 4.1818a5.9847 5.9847 0 0 0-3.9977 2.9 6.0462 6.0462 0 0 0 .7427 7.0966 5.98 5.98 0 0 0 .511 4.9107 6.051 6.051 0 0 0 6.5146 2.9001A5.9847 5.9847 0 0 0 13.2599 24a6.0557 6.0557 0 0 0 5.7718-4.2058 5.9894 5.9894 0 0 0 3.9977-2.9001 6.0557 6.0557 0 0 0-.7475-7.0729zm-9.022 12.6081a4.4755 4.4755 0 0 1-2.8764-1.0408l.1419-.0804 4.7783-2.7582a.7948.7948 0 0 0 .3927-.6813v-6.7369l2.02 1.1686a.071.071 0 0 1 .038.052v5.5826a4.504 4.504 0 0 1-4.4945 4.4944zm-9.6607-4.1254a4.4708 4.4708 0 0 1-.5346-3.0137l.142.0852 4.783 2.7582a.7712.7712 0 0 0 .7806 0l5.8428-3.3685v2.3324a.0804.0804 0 0 1-.0332.0615L9.74 19.9502a4.4992 4.4992 0 0 1-6.1408-1.6464zM2.3408 7.8956a4.485 4.485 0 0 1 2.3655-1.9728V11.6a.7664.7664 0 0 0 .3879.6765l5.8144 3.3543-2.0201 1.1685a.0757.0757 0 0 1-.071 0l-4.8303-2.7865A4.504 4.504 0 0 1 2.3408 7.872zm16.5963 3.8558L13.1038 8.364 15.1192 7.2a.0757.0757 0 0 1 .071 0l4.8303 2.7913a4.4944 4.4944 0 0 1-.6765 8.1042v-5.6772a.79.79 0 0 0-.407-.667zm2.0107-3.0231l-.142-.0852-4.7735-2.7818a.7759.7759 0 0 0-.7854 0L9.409 9.2297V6.8974a.0662.0662 0 0 1 .0284-.0615l4.8303-2.7866a4.4992 4.4992 0 0 1 6.6802 4.66zM8.3065 12.863l-2.02-1.1638a.0804.0804 0 0 1-.038-.0567V6.0742a4.4992 4.4992 0 0 1 7.3757-3.4537l-.142.0805L8.704 5.459a.7948.7948 0 0 0-.3927.6813zm1.0976-2.3654l2.602-1.4998 2.6069 1.4998v2.9994l-2.5974 1.4997-2.6067-1.4997Z" fill="currentColor"/></svg>`,
  stop: () => '<svg width="12" height="12" viewBox="0 0 12 12" aria-hidden="true"><rect x="2" y="2" width="8" height="8" rx="1.5" fill="currentColor"/></svg>',
  copy: () => s('<rect x="8" y="8" width="12" height="12" rx="2"/><path d="M16 8V5a1 1 0 0 0-1-1H5a1 1 0 0 0-1 1v10a1 1 0 0 0 1 1h3"/>', 13),
  retry: () => s('<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/>', 13),
  ban: (size = 22) => s('<circle cx="12" cy="12" r="9"/><path d="M5.6 5.6l12.8 12.8"/>', size),
  warn: (size = 22) => s('<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18h.01"/>', size),
}
export const toolIcon = (tool, size) => (tool === 'codex' ? icon.codex(size) : icon.claude(size))
/** An account shown by its tool's logo, in a small round tile. */
export const accountLogo = (a, size = 18) => `<span class="alogo" style="width:${size}px;height:${size}px">${toolIcon(a.tool, Math.round(size * 0.66))}</span>`

// ----- illustrations ---------------------------------------------------------------

const HATCH = '<defs><pattern id="hp" width="5" height="5" patternUnits="userSpaceOnUse" patternTransform="rotate(45)"><line x1="0" y1="0" x2="0" y2="5" stroke="currentColor" stroke-width="1.1"/></pattern></defs>'
const LAPTOP = '<rect x="14" y="14" width="72" height="48" rx="5" fill="var(--bg)" stroke="currentColor" stroke-width="3.5"/><path d="M4 70h92" stroke="currentColor" stroke-width="5" stroke-linecap="round"/>'
const PAGE = '<rect x="160" y="10" width="78" height="60" rx="7" fill="none" stroke="currentColor" stroke-width="2"/><rect x="169" y="19" width="60" height="7" rx="2" fill="url(#hp)"/><rect x="169" y="31" width="60" height="30" rx="2" fill="url(#hp)" opacity=".45"/>'
const svg = (body, label) => `<svg width="250" height="80" viewBox="0 0 250 80" role="img" aria-label="${label}">${HATCH}${body}</svg>`
export const art = {
  ready: () => svg(`${LAPTOP}<path class="draw" d="M30 38l6 6 12-12" fill="none" stroke="var(--teal)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path class="flow" d="M100 38h50" stroke="currentColor" stroke-width="1.5" stroke-dasharray="3 6" stroke-linecap="round"/>${PAGE}`, 'Ready for your websites'),
  working: () => svg(`${LAPTOP}<path d="M26 28l8 6-8 6M38 42h12" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"/><path class="flow" d="M94 34 C120 4 150 4 160 22" fill="none" stroke="var(--teal)" stroke-width="2" stroke-dasharray="3 6" stroke-linecap="round"/><rect x="160" y="10" width="78" height="60" rx="7" fill="currentColor"/><rect x="169" y="19" width="60" height="7" rx="2" fill="var(--bg)"/><rect x="169" y="31" width="18" height="30" rx="2" fill="var(--bg)"/><rect class="grow" x="190" y="31" width="18" height="30" rx="2" fill="var(--teal)"/><rect x="211" y="31" width="18" height="30" rx="2" fill="var(--bg)"/>`, 'Working on a website'),
  done: () => svg(`${LAPTOP}<path class="draw" d="M30 38l6 6 12-12" fill="none" stroke="var(--teal)" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"/><path d="M100 38h50" stroke="currentColor" stroke-width="1.5" stroke-linecap="round"/><rect x="160" y="10" width="78" height="60" rx="7" fill="currentColor"/><rect x="169" y="19" width="60" height="7" rx="2" fill="var(--bg)"/><rect x="169" y="31" width="18" height="30" rx="2" fill="var(--bg)"/><rect x="190" y="31" width="18" height="30" rx="2" fill="var(--teal)"/><rect x="211" y="31" width="18" height="30" rx="2" fill="var(--bg)"/>`, 'Task done'),
  paused: () => svg(`${LAPTOP}<path d="M100 38h16M134 38h16" stroke="currentColor" stroke-width="1.5" stroke-dasharray="3 6" stroke-linecap="round"/><rect x="119" y="29" width="4" height="18" rx="1.5" fill="currentColor"/><rect x="127" y="29" width="4" height="18" rx="1.5" fill="currentColor"/>${PAGE}`, 'Paused'),
  disconnect: () => svg(`${LAPTOP}<path d="M100 38h14M136 38h14" stroke="currentColor" stroke-width="1.5" stroke-dasharray="3 6" stroke-linecap="round"/><path d="M120 31l10 14M130 31l-10 14" stroke="var(--bad)" stroke-width="2.4" stroke-linecap="round"/>${PAGE}`, 'Disconnect'),
  setup: () => svg(`${LAPTOP}<path d="M100 38h50" stroke="currentColor" stroke-width="1.5" stroke-dasharray="3 6" stroke-linecap="round" opacity=".35"/>${PAGE}`, 'Not set up yet'),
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

const lower = (t) => t.charAt(0).toLowerCase() + t.slice(1)
function list(items) {
  if (items.length <= 1) return items.join('')
  return `${items.slice(0, -1).join(', ')} and ${items[items.length - 1]}`
}
/** "It's asking to read the ticket you have open and draft replies for you to check." */
export function pairSentence(pair) {
  const asked = pair.abilities.filter((a) => !a.optional && (pair.kind !== 'update' || pair.newAbilities.includes(a.id)))
  const optional = pair.abilities.filter((a) => a.optional)
  let out = asked.length ? `It${pair.kind === 'update' ? ' now also' : '’s'} asking to ${list(asked.map((a) => lower(a.label)))}.` : ''
  if (optional.length) out += ` ${list(optional.map((a) => `“${lower(a.label)}”`))} stays off until you turn it on in Settings.`
  return out.trim()
}

function accountPick(c, accounts) {
  const a = accounts.find((x) => x.id === c.accountId)
  const select = `<select data-pair="account" aria-label="Account for this website">${accounts.map((x) => `<option value="${esc(x.id)}" data-icon="${esc(accountLogo(x))}" data-note="${esc(x.email ?? '')}" ${x.id === c.accountId ? 'selected' : ''}>${esc(accountName(x))}</option>`).join('')}</select>`
  return pick(`${a ? accountLogo(a) : ''}<span>${esc(a ? accountName(a) : 'No account yet')}</span>`, select)
}
function budgetPick(c) {
  return pick(`<span>${tokens(c.budgetPerHour)} tokens an hour</span>`, `<select data-pair="budget" aria-label="Hourly token limit">${BUDGETS.map((b) => `<option value="${b}" ${b === c.budgetPerHour ? 'selected' : ''}>${tokens(b)} tokens an hour</option>`).join('')}</select>`)
}

/** The controls. `where` is "popover" (pills) or "onboarding" (checklist and segmented trust). */
export function pairControls(pair, s, where = 'popover') {
  const c = choiceFor(pair, s)
  const signedIn = s.accounts.filter((a) => a.signedIn)
  const accounts = signedIn.length ? signedIn : s.accounts
  const auto = pair.wantsAuto
    ? `<div class="fgroup"><label class="frow"><span class="grow"><div style="font-weight:600">Run tasks on its own</div><div class="tiny">${esc(pair.autoReason || 'Starts tasks without a click from you')}</div></span><input class="toggle" type="checkbox" data-pair="auto" ${c.auto ? 'checked' : ''} aria-label="Run tasks on its own"></label>
        ${c.auto ? `<label class="frow"><span>Up to</span>${budgetPick(c)}</label>` : ''}</div>`
    : ''
  const trustPopover = pick(`<span>${TRUST.find(([v]) => v === c.trust)[1]}</span>`, `<select data-pair="trust" aria-label="Trust this website">${TRUST.map(([v, l]) => `<option value="${v}" ${v === c.trust ? 'selected' : ''}>${l === '30 days' ? 'For 30 days' : l === 'Today' ? 'Today only' : l}</option>`).join('')}</select>`)
  const trustSeg = `<div class="seg" role="radiogroup">${TRUST.map(([v, l]) => `<button type="button" data-pair-trust="${v}" class="${v === c.trust ? 'on' : ''}" role="radio" aria-checked="${v === c.trust}">${l}</button>`).join('')}</div>`
  if (where === 'onboarding') {
    const asked = pair.abilities.filter((a) => !a.optional)
    const optional = pair.abilities.filter((a) => a.optional)
    return `${pair.abilities.length ? `<div class="label" style="margin:2px 0 0">It’s asking to</div><ul class="check">${asked.map((a) => `<li><span style="color:var(--teal-ink)">${icon.check()}</span>${esc(a.label)}</li>`).join('')}${optional.map((a) => `<li style="color:var(--ink-3)"><span>${icon.x()}</span>${esc(a.label)} · off for now</li>`).join('')}</ul>` : ''}
      ${auto}
      <div class="fgroup"><label class="frow"><span>Use account</span>${accountPick(c, accounts)}</label>${pair.kind === 'update' ? '' : `<div class="frow"><span>Trust it</span>${trustSeg}</div>`}</div>`
  }
  return `${auto}
    <div class="fgroup"><label class="frow"><span>Account</span>${accountPick(c, accounts)}</label></div>
    ${pair.kind === 'update' ? '' : `<div class="fgroup"><label class="frow"><span>Trust it</span>${trustPopover}</label></div>`}`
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
    else if (el.dataset.pair === 'trust') c.trust = el.value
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

// A button that says yes to something that just appeared (a website asking to
// connect, a step waiting for an OK) stays off for a moment. A click or Enter
// meant for the screen before it then can't press it. The wait starts again
// each time the window comes to the front.
export const ARM_MS = 800
const shownAt = new Map()
let rearm = null
export function armed(id, rerender) {
  const now = Date.now()
  rearm = rerender
  if (!shownAt.has(id)) {
    for (const [k, at] of shownAt) if (now - at > 3600e3) shownAt.delete(k)
    shownAt.set(id, now)
    setTimeout(rerender, ARM_MS + 20)
  }
  return now - shownAt.get(id) >= ARM_MS
}
window.addEventListener('focus', () => {
  if (!shownAt.size) return
  shownAt.clear()
  rearm?.()
})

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

// ----- updates -----------------------------------------------------------------

/** The newest update status, kept fresh by `watchUpdates`. */
export let update = { state: 'idle' }

export function watchUpdates(onChange) {
  invoke('update_status').then((u) => { update = u; onChange() }).catch(() => {})
  listen('update', (u) => { update = u; onChange() })
}

/** One line about updates, and the button that goes with it. */
export function updateInfo(u = update) {
  switch (u.state) {
    case 'checking': return { text: 'Checking for updates…', button: null }
    case 'current': return { text: `Up to date · checked ${new Date(u.checkedAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}`, button: ['Check now', 'check-update'] }
    case 'available': return { text: `Pontra ${u.version} is available${u.asksPassword ? '. Installing asks for your password.' : ''}`, button: ['Install', 'install-update'] }
    case 'downloading': return { text: `Downloading Pontra ${u.version}${u.percent != null ? ` · ${u.percent}%` : '…'}`, button: null }
    case 'ready': return { text: `Pontra ${u.version} is installed. Restart to start using it.`, button: ['Restart', 'restart-app'] }
    case 'failed': return { text: u.error, button: ['Try again', 'check-update'] }
    default: return { text: 'Pontra checks for updates every 6 hours', button: ['Check now', 'check-update'] }
  }
}

/** Runs an update button's action. */
export function updateAction(name) {
  if (name === 'check-update') return invoke('check_update'), true
  if (name === 'install-update') return invoke('install_update'), true
  if (name === 'restart-app') return invoke('restart_app'), true
  return false
}
