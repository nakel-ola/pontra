// Settings: Websites, AI tools, General.
import {
  invoke, listen, onSnapshot, current, refresh, esc, tokens, ago, day, clock, icon, toolIcon, toolName, siteAvatar, accountAvatar, accountLogo,
  accountName, TRUST, BUDGETS, platform, computerWord, watchUpdates, updateInfo, updateAction,
} from './common.js'

const root = document.getElementById('app')
const params = new URLSearchParams(location.search)
let section = 'websites'
let selected = null // website origin
let modal = null // { kind: 'report' | 'add' | 'rename' | 'diagnostics', ... }
let menuFor = null // account id with its "…" menu open
let busy = {}
let error = ''
let installLog = {}

// Targets: "websites", "websites:<origin>", "websites:<origin>:report",
// "tools", "general", "general:diagnostics".
function go(target) {
  if (!target) return
  const at = target.indexOf(':')
  const name = at < 0 ? target : target.slice(0, at)
  let rest = at < 0 ? '' : target.slice(at + 1)
  section = name === 'tools' ? 'tools' : name === 'general' ? 'general' : 'websites'
  if (section === 'general' && rest === 'diagnostics') return void openDiagnostics()
  const report = rest.endsWith(':report')
  if (report) rest = rest.slice(0, -':report'.length)
  if (rest) selected = rest
  if (report) modal = { kind: 'report', origin: rest, reason: 'misuse', note: '', includeLast: false }
}
go(params.get('section'))
listen('section', (target) => { go(target); render() })
watchUpdates(() => render())
listen('install-progress', ({ tool, line }) => {
  installLog[tool] = line
  const el = root.querySelector(`[data-log="${tool}"]`)
  if (el) el.textContent = line
})

// ----- sections ---------------------------------------------------------------

function websites(s) {
  if (!s.sites.length) {
    return `<h1 class="h1">Websites</h1><p class="p">Each website asks for what it needs. Turn any of it off here.</p>
      <div class="group empty">No websites yet.<br>Open a website that works with Pontra and click its Connect button.<div style="margin-top:12px"><button class="btn" data-act="connect-help">Connect a website</button></div></div>`
  }
  const site = s.sites.find((x) => x.origin === selected) ?? s.sites[0]
  selected = site.origin
  const list = s.sites
    .map((x) => {
      const sub = x.blocked ? '<span class="bad">Blocked by Pontra</span>' : x.expiredNow ? 'Trust ended' : x.trustUntil ? `${esc(x.appName)} · until ${day(x.trustUntil)}` : `${esc(x.appName)} · ${x.lastUsed ? ago(x.lastUsed) : 'not used yet'}`
      return `<button class="sitecard ${x.origin === site.origin ? 'on' : ''}" data-act="select" data-origin="${esc(x.origin)}">${siteAvatar(x)}<span class="grow"><div style="font-weight:600" class="ellipsis">${esc(x.display)}${x.local ? ' <span class="tag">dev</span>' : ''}</div><div class="small ellipsis">${sub}</div></span></button>`
    })
    .join('')
  return `<h1 class="h1">Websites</h1><p class="p">Each website asks for what it needs. Turn any of it off here.</p>
    <div class="split"><div style="display:grid;gap:8px">${list}<button class="btn" data-act="connect-help" style="height:36px;width:100%">Connect a website</button></div><div>${siteDetail(site, s)}</div></div>`
}

function siteDetail(x, s) {
  const account = s.accounts.find((a) => a.id === x.accountId)
  const abilities = x.abilities
    .map((a) => {
      const on = x.allowed.includes(a.id)
      const note = !x.reviewed.includes(a.id) ? 'New · not reviewed yet' : a.optional && !on ? 'Asked for · not allowed yet' : ''
      return `<div class="row"><div class="t"><div>${esc(a.label)}</div>${note ? `<div class="small">${note}</div>` : ''}</div><input class="toggle" type="checkbox" data-site="ability" data-id="${esc(a.id)}" ${on ? 'checked' : ''} ${x.blocked ? 'disabled' : ''} aria-label="${esc(a.label)}"></div>`
    })
    .join('')
  const accounts = s.accounts.filter((a) => a.signedIn || a.id === x.accountId)
  const models = account?.models ?? []
  const trustLabel = x.trust === 'always' ? 'Always' : x.trustUntil ? `Until ${day(x.trustUntil)}, ${clock(x.trustUntil)}` : ''
  if (x.blocked) {
    return `<div class="dhead"><div class="grow"><div style="font-size:16px;font-weight:700">${esc(x.display)}</div><div class="small">${esc(x.appName)} · connected ${day(x.connectedAt)}</div></div></div>
      <div class="blockbox"><span style="flex:none;width:28px;height:28px;border-radius:14px;background:var(--bad);color:#fff;display:flex;align-items:center;justify-content:center">${icon.ban(16)}</span>
        <div style="display:grid;gap:4px"><b>Pontra blocked ${esc(x.display)}</b><span style="font-size:13px;line-height:1.5">People reported it for using their AI for things they didn’t ask for. It can’t run tasks or connect again, and its connection here is paused.</span><span class="small" style="color:inherit;opacity:.85">Nothing more was sent from your ${computerWord}.</span></div></div>
      <div style="display:flex;gap:8px;margin-top:12px"><button class="btn sm danger" data-act="disconnect">Remove ${esc(x.display)}</button><button class="btn sm" data-act="url" data-url="https://pontra.dev/blocked">Why websites get blocked</button></div>
      <div class="label">What it was allowed to do</div>
      <div class="group" style="opacity:.55">${abilities || '<div class="row small">Nothing.</div>'}${x.wantsAuto ? '<div class="row"><div class="t"><div>Run tasks on its own</div><div class="small">Paused while blocked</div></div><input class="toggle" type="checkbox" disabled></div>' : ''}</div>`
  }
  return `<div class="dhead"><div class="grow"><div style="font-size:16px;font-weight:700">${esc(x.display)}</div><div class="small">${esc(x.appName)} · ${tokens(x.tokensWeek)} this week${x.local ? ' · on this computer' : ''}</div></div>
      ${x.local ? '' : '<button class="btn sm" data-act="report-open">Report</button>'}<button class="btn sm danger" data-act="disconnect">Disconnect</button></div>
    <div class="label">${esc(x.display)} asks to</div>
    <div class="group">${abilities || '<div class="row small">Nothing yet.</div>'}</div>
    <div class="label">How it runs</div>
    <div class="group">
      <div class="row"><div class="t">AI</div>
        <select class="select" data-site="account" aria-label="Account">${accounts.map((a) => `<option value="${esc(a.id)}" data-icon="${esc(accountLogo(a))}" ${a.id === x.accountId ? 'selected' : ''}>${esc(accountName(a))}</option>`).join('')}</select>
        <select class="select" data-site="model" aria-label="Model">${models.map((m) => `<option value="${esc(m.id)}" ${m.id === x.model ? 'selected' : ''}>${esc(m.label || m.id)}</option>`).join('')}${models.some((m) => m.id === x.model) ? '' : `<option selected>${esc(x.model)}</option>`}</select></div>
      <div class="row"><div class="t"><div>Trust it</div>${trustLabel ? `<div class="small">${esc(trustLabel)}</div>` : ''}</div>
        <select class="select" data-site="trust" aria-label="Trust">${TRUST.map(([v, l]) => `<option value="${v}" ${v === x.trust ? 'selected' : ''}>${l === 'Today' ? 'Until tonight' : l}</option>`).join('')}</select></div>
      ${x.wantsAuto ? `<div class="row"><div class="t"><div>Run tasks on its own</div><div class="small">Starts tasks without a click from you</div></div><input class="toggle" type="checkbox" data-site="auto" ${x.auto ? 'checked' : ''}></div>
      <div class="row"><div class="t">Hourly limit</div><span class="small">${tokens(x.usedThisHour)} counted this hour</span>
        <select class="select" data-site="budget" ${x.auto ? '' : 'disabled'}>${BUDGETS.map((b) => `<option value="${b}" ${b === x.budgetPerHour ? 'selected' : ''}>${tokens(b)} tokens</option>`).join('')}</select></div>` : ''}
      <div class="row"><div class="t"><div>Ask me before it does anything</div><div class="small">Shows each step and waits for your OK. Reading is never asked.</div></div><input class="toggle" type="checkbox" data-site="ask" ${x.askBefore ? 'checked' : ''}></div>
    </div>`
}

function aiTools(s) {
  const card = (tool) => {
    const status = s.tools[tool] ?? {}
    const accounts = s.accounts.filter((a) => a.tool === tool)
    const head = `<div class="row" style="background:var(--panel)"><span>${toolIcon(tool, 18)}</span><div class="t"><b>${toolName(tool)}</b> <span class="small">${status.installed ? esc(status.version ?? '') : `Not on this ${computerWord}`}</span>
        ${busy[`install-${tool}`] ? `<div class="log" data-log="${tool}">${esc(installLog[tool] ?? 'Installing…')}</div>` : ''}</div>
      ${status.installed ? `<button class="btn sm" data-act="add-open" data-tool="${tool}">Add account</button>` : busy[`install-${tool}`] ? '<span class="spin"></span>' : `<button class="btn sm" data-act="install" data-tool="${tool}">Install</button>`}</div>`
    const rows = accounts
      .map((a) => `<div class="row" style="position:relative">${accountAvatar(a)}<div class="t"><div>${esc(a.label)} ${a.isDefault ? '<span class="tag">default</span>' : ''} ${a.limited ? '<span class="badge warn">at its limit</span>' : ''}</div>
          <div class="small ellipsis">${a.signedIn ? esc([a.email ?? 'Signed in', a.plan && `${a.plan} plan`].filter(Boolean).join(' · ')) : '<span class="bad">Signed out</span>'}</div></div>
        ${busy[`signin-${a.id}`] ? '<span class="small">Finish in your browser…</span><span class="spin"></span>' : a.signedIn ? `<span class="small">${tokens(a.tokensWeek)} this week</span>` : `<button class="btn sm" data-act="signin" data-id="${esc(a.id)}">Sign in</button>`}
        <button class="btn sm" data-act="acct-menu" data-id="${esc(a.id)}" aria-label="More for ${esc(a.label)}">${icon.dots()}</button>
        ${menuFor === a.id ? `<div class="menu acct-menu" style="min-width:180px">
            ${a.isDefault ? '' : `<button data-act="make-default" data-id="${esc(a.id)}">Use for new websites</button>`}
            <button data-act="rename-open" data-id="${esc(a.id)}">Rename</button>
            <button data-act="signin" data-id="${esc(a.id)}">Sign in again</button><hr>
            <button data-act="remove" data-id="${esc(a.id)}" style="color:var(--bad)" ${a.home ? '' : 'title="Removes it from Pontra; your own login stays"'}>Remove</button></div>` : ''}</div>`)
      .join('')
    return `<div class="group" style="margin-bottom:12px">${head}${rows}</div>`
  }
  const signedIn = s.accounts.filter((a) => a.signedIn)
  const def = s.accounts.find((a) => a.isDefault)
  const defaults = signedIn
    .flatMap((a) => a.models.map((m) => `<option value="${esc(a.id)}|${esc(m.id)}" ${a.isDefault && (m.id === s.settings.defaultModel || m.id.includes(s.settings.defaultModel)) ? 'selected' : ''}>${esc(a.label)} · ${esc(m.label || m.id)}</option>`))
    .join('')
  const week = s.sites.filter((x) => x.tokensWeek > 0).sort((a, b) => b.tokensWeek - a.tokensWeek)
  const total = week.reduce((n, x) => n + x.tokensWeek, 0)
  const shade = (i) => ['var(--teal)', '#5eb5ab', '#a7d5cf', 'var(--ink-4)', 'var(--line-2)'][Math.min(i, 4)]
  const usage = total
    ? `<div class="group" style="padding:14px"><div style="display:flex;justify-content:space-between;font-weight:600;margin-bottom:10px"><span>This week</span><span>${tokens(total)} tokens</span></div>
        <div class="usage">${week.map((x, i) => `<span style="width:${(x.tokensWeek / total) * 100}%;background:${shade(i)}"></span>`).join('')}</div>
        <div class="legend">${week.map((x, i) => `<span><i style="background:${shade(i)}"></i>${esc(x.display)} <b>${tokens(x.tokensWeek)}</b></span>`).join('')}</div></div>`
    : ''
  return `<h1 class="h1">AI tools</h1><p class="p">Add as many accounts as you like. Each website uses the one you pick; websites only ever see its name.</p>
    ${card('claude')}${card('codex')}
    <div class="label">Defaults</div>
    <div class="group" style="margin-bottom:12px">
      <div class="row"><div class="t">For new websites</div><select class="select" data-set="default">${defaults || `<option>${esc(def ? accountName(def) : 'No account yet')}</option>`}</select></div>
      <div class="row"><div class="t"><div>If an account hits its limit, use my other account</div><div class="small">Only between accounts of the same tool</div></div><input class="toggle" type="checkbox" data-set="useOtherAccount" ${s.settings.useOtherAccount ? 'checked' : ''}></div>
      <div class="row"><div class="t"><div>When I hit my limit, let websites offer their own AI</div><div class="small">The website then pays for the AI, and sees your task like any of its own</div></div><input class="toggle" type="checkbox" data-set="ownAiOnLimit" ${s.settings.ownAiOnLimit ? 'checked' : ''}></div>
    </div>${usage}`
}

function general(s) {
  const theme = s.settings.theme
  const seg = [['system', 'System', icon.monitor()], ['light', 'Light', icon.sun()], ['dark', 'Dark', icon.moon()]]
    .map(([v, l, i]) => `<button type="button" data-act="theme" data-value="${v}" class="${v === theme ? 'on' : ''}" role="radio" aria-checked="${v === theme}">${i}${l}</button>`)
    .join('')
  const devUntil = s.settings.devModeUntil
  return `<h1 class="h1">General</h1><p class="p">How Pontra starts and stays out of your way.</p>
    <div class="group">
      <div class="row"><div class="t">Appearance</div><div class="seg" role="radiogroup">${seg}</div></div>
      <div class="row"><div class="t">Open Pontra when I log in</div><input class="toggle" type="checkbox" data-set="openAtLogin" ${s.settings.openAtLogin ? 'checked' : ''}></div>
      <div class="row"><div class="t"><div>Pause all websites</div><div class="small">Websites see “Pontra is paused” until you turn this off</div></div><input class="toggle" type="checkbox" data-set="paused" ${s.settings.paused ? 'checked' : ''}></div>
      <div class="row"><div class="t">Notify me when a task finishes</div><input class="toggle" type="checkbox" data-set="notifyDone" ${s.settings.notifyDone ? 'checked' : ''}></div>
    </div>
    <div class="label">Updates</div>
    <div class="group">
      ${(() => { const u = updateInfo(); return `<div class="row"><div class="t"><div>Pontra ${esc(s.version)}</div><div class="small">${esc(u.text)}</div></div>${u.button ? `<button class="btn sm ${u.button[1] === 'restart-app' || u.button[1] === 'install-update' ? 'primary' : ''}" data-act="${u.button[1]}">${u.button[0]}</button>` : ''}</div>` })()}
      <div class="row"><div class="t">Install updates automatically</div><input class="toggle" type="checkbox" data-set="autoUpdate" ${s.settings.autoUpdate ? 'checked' : ''}></div>
    </div>
    <div class="label">Privacy</div>
    <div class="group">
      <div class="row"><div class="t"><div>Keep task history</div><div class="small">The words of each task; token counts stay 7 days for limits</div></div>
        <select class="select" data-set="historyDays">${[[1, '1 day'], [7, '7 days'], [30, '30 days']].map(([v, l]) => `<option value="${v}" ${v === s.settings.historyDays ? 'selected' : ''}>${l}</option>`).join('')}</select></div>
      <div class="row"><div class="t"><div>Diagnostics report</div><div class="small">Versions and recent log lines, without your prompts or email</div></div><button class="btn sm" data-act="diagnostics">Open</button></div>
    </div>
    <div class="label">Developers</div>
    <div class="group">
      <div class="row"><div class="t"><div>Developer mode</div><div class="small">Lets websites on localhost connect, for testing a site you’re building</div></div><input class="toggle" type="checkbox" data-set="devMode" ${s.devMode ? 'checked' : ''}></div>
      ${s.devMode ? s.sites.filter((x) => x.local).map((x) => { const a = s.accounts.find((y) => y.id === x.accountId); return `<div class="row"><div class="t"><div>${esc(x.display)}</div><div class="small">Connected ${ago(x.connectedAt)}${a ? ` · ${esc(accountName(a))}` : ''}</div></div><button class="btn sm" data-act="disconnect-local" data-origin="${esc(x.origin)}">Disconnect</button></div>` }).join('') : ''}
      ${s.devMode ? `<div class="amber">Websites on localhost aren’t checked or blocked by Pontra, and each one still needs your approval. Turns itself off${devUntil ? ` on ${day(devUntil)}` : ' after 7 days'}.</div>` : ''}
    </div>`
}

// ----- dialogs ---------------------------------------------------------------

function dialog(s) {
  if (!modal) return ''
  let body = ''
  if (modal.kind === 'report') {
    const site = s.sites.find((x) => x.origin === modal.origin)
    const reasons = [['impersonation', 'It pretends to be another website'], ['misuse', 'It used my AI for things I didn’t ask for'], ['overreach', 'It asks for more than it needs'], ['other', 'Something else']]
    body = `<div style="font-size:17px;font-weight:700">Report ${esc(site?.display ?? modal.origin)}</div>
      <p class="p">Pontra reviews reports and blocks websites that misuse people’s AI. Your name and email are not sent.</p>
      <div style="font-weight:600;font-size:13px">What happened?</div>
      <div style="display:grid;gap:2px">${reasons.map(([v, l]) => `<label class="radio-row ${modal.reason === v ? 'on' : ''}"><input type="radio" name="reason" value="${v}" ${modal.reason === v ? 'checked' : ''} data-m="reason"><span>${l}</span></label>`).join('')}</div>
      <div style="font-weight:600;font-size:13px">Details (optional)</div>
      <textarea class="input" data-m="note">${esc(modal.note)}</textarea>
      <label style="display:flex;gap:8px;align-items:flex-start;cursor:pointer"><input type="checkbox" data-m="includeLast" ${modal.includeLast ? 'checked' : ''} style="margin-top:3px;accent-color:var(--teal)"><span><div style="font-size:13px">Include the last task</div><div class="small">The prompt and what the AI did. Off by default.</div></span></label>
      ${modal.error ? `<div class="error">${esc(modal.error)}</div>` : ''}${modal.sent ? '<div class="small" style="color:var(--ok)">Thanks. Your report was sent.</div>' : ''}
      <div style="display:flex;gap:8px;justify-content:flex-end"><button class="btn" data-act="modal-close">${modal.sent ? 'Close' : 'Cancel'}</button>${modal.sent ? '' : `<button class="btn primary" data-act="report-send" ${modal.busy ? 'disabled' : ''}>Send report</button>`}</div>`
  } else if (modal.kind === 'add' || modal.kind === 'rename') {
    const adding = modal.kind === 'add'
    const codex = modal.tool === 'codex'
    body = adding
      ? `<div style="display:flex;align-items:center;gap:10px;font-size:17px;font-weight:700">${toolIcon(modal.tool, 22)}Add a ${codex ? 'Codex' : 'Claude'} account</div>
        <p class="p">Your browser opens ${codex ? 'chatgpt.com' : 'claude.ai'}. Sign in with the account you want to add. Its login stays on this ${computerWord}, separate from your other accounts.</p>
        <label style="display:grid;gap:6px"><span style="font-weight:600;font-size:13px">Name</span><input class="input" data-m="label" value="${esc(modal.label)}" maxlength="24" placeholder="Personal"></label>
        <span class="small" style="margin-top:-6px">Websites see only this name, never your email.</span>`
      : `<div style="font-size:17px;font-weight:700">Rename account</div>
        <label style="display:grid;gap:6px"><span style="font-weight:600;font-size:13px">Name</span><input class="input" data-m="label" value="${esc(modal.label)}" maxlength="24"></label>
        <span class="small" style="margin-top:-6px">Websites see only this name, never your email.</span>`
    body += `${modal.error ? `<div class="error">${esc(modal.error)}</div>` : ''}
      <div style="display:flex;gap:8px;justify-content:flex-end;align-items:center">${modal.busy ? '<span class="small">Finish signing in in your browser…</span><span class="spin"></span>' : ''}
        <button class="btn" data-act="modal-close">Cancel</button><button class="btn primary" data-act="${adding ? 'add' : 'rename'}" ${modal.busy ? 'disabled' : ''}>${adding ? `Sign in with ${codex ? 'ChatGPT' : 'Claude'}` : 'Save'}</button></div>`
  } else if (modal.kind === 'remove') {
    body = `<div style="font-size:16px;font-weight:700">Remove ${esc(modal.label)}?</div>
      <p class="p small">${modal.using ? `${modal.using} website${modal.using === 1 ? '' : 's'} will switch to your default account. ` : ''}Pontra forgets this account. Your ${computerWord}’s own login for the tool isn’t signed out.</p>
      <div style="display:flex;gap:8px;justify-content:flex-end"><button class="btn" data-act="modal-close">Cancel</button><button class="btn primary" data-act="remove-yes">Remove</button></div>`
  } else if (modal.kind === 'diagnostics') {
    body = `<div style="font-size:16px;font-weight:700">Diagnostics report</div>
      <pre class="box" style="max-height:340px">${esc(modal.text ?? 'Loading…')}</pre>
      <div style="display:flex;gap:8px;justify-content:flex-end"><button class="btn" data-act="copy">${modal.copied ? 'Copied' : 'Copy'}</button><button class="btn primary" data-act="modal-close">Close</button></div>`
  }
  return `<div class="modal-back" data-act="modal-back"><div class="modal" role="dialog" aria-modal="true">${body}</div></div>`
}

async function openDiagnostics() {
  modal = { kind: 'diagnostics' }
  modal.text = await invoke('diagnostics')
  render()
}

// ----- render ------------------------------------------------------------------

function render() {
  const s = current()
  if (!s) return
  const nav = [['websites', 'Websites', icon.globe(), s.sites.length], ['tools', 'AI tools', icon.spark(), ''], ['general', 'General', icon.sliders(), '']]
    .map(([id, label, i, n]) => `<button class="nav ${section === id ? 'on' : ''}" data-act="nav" data-id="${id}">${i}${label}${n ? `<span class="n">${n}</span>` : ''}</button>`)
    .join('')
  const page = section === 'tools' ? aiTools(s) : section === 'general' ? general(s) : websites(s)
  const focused = document.activeElement?.dataset?.m
  root.innerHTML = `${platform === 'macos' ? '<div class="titlebar" data-tauri-drag-region>Pontra Settings</div>' : ''}
    <div class="set ${platform === 'macos' ? 'with-title' : ''}"><nav class="side">${nav}<div class="side-foot"><span class="logo">${icon.mark(15)}</span><span><div style="font-weight:700">pontra</div><div class="tiny">${esc(s.version)}</div></span></div></nav>
    <main class="content">${error ? `<div class="notice bad" style="margin-bottom:12px">${esc(error)}</div>` : ''}${page}</main></div>${dialog(s)}`
  placeAccountMenu()
  if (focused) {
    const el = root.querySelector(`[data-m="${focused}"]`)
    if (el) { el.focus(); if (el.setSelectionRange && el.value !== undefined) el.setSelectionRange(el.value.length, el.value.length) }
  }
}

// The "…" menu sits in a box that clips its edges, so it's placed against the
// window instead: under the button, or above it when there's no room below.
function placeAccountMenu() {
  const menu = root.querySelector('.acct-menu')
  if (!menu) return
  const button = root.querySelector(`[data-act="acct-menu"][data-id="${CSS.escape(menuFor)}"]`)
  if (!button) return
  const b = button.getBoundingClientRect()
  const m = menu.getBoundingClientRect()
  const below = b.bottom + 6 + m.height <= window.innerHeight - 8
  Object.assign(menu.style, {
    position: 'fixed',
    top: `${below ? b.bottom + 6 : Math.max(8, b.top - 6 - m.height)}px`,
    left: `${Math.max(8, b.right - m.width)}px`,
    transformOrigin: below ? 'top right' : 'bottom right',
  })
  root.querySelector('.content')?.addEventListener('scroll', () => { if (menuFor) { menuFor = null; render() } }, { once: true })
}

async function siteChange(el) {
  const s = current()
  const x = s.sites.find((y) => y.origin === selected)
  if (!x) return
  const what = el.dataset.site
  let patch = {}
  if (what === 'ability') patch.allowed = el.checked ? [...new Set([...x.allowed, el.dataset.id])] : x.allowed.filter((id) => id !== el.dataset.id)
  if (what === 'account') {
    const a = s.accounts.find((y) => y.id === el.value)
    const same = s.accounts.find((y) => y.id === x.accountId)?.tool === a.tool
    patch = { accountId: a.id, model: same ? x.model : a.models[0]?.id }
  }
  if (what === 'model') patch.model = el.value
  if (what === 'trust') patch.trust = el.value
  if (what === 'auto') patch.auto = el.checked
  if (what === 'budget') patch.budgetPerHour = Number(el.value)
  if (what === 'ask') patch.askBefore = el.checked
  await invoke('update_site', { origin: x.origin, patch })
}

async function settingChange(el) {
  const key = el.dataset.set
  if (key === 'default') {
    const [accountId, model] = el.value.split('|')
    return invoke('update_settings', { patch: { defaultAccount: accountId, defaultModel: model } })
  }
  const value = el.type === 'checkbox' ? el.checked : key === 'historyDays' ? Number(el.value) : el.value
  return invoke('update_settings', { patch: { [key]: value } })
}

async function act(name, el) {
  if (updateAction(name)) return
  const s = current()
  error = ''
  try {
    switch (name) {
      case 'nav': section = el.dataset.id; menuFor = null; break
      case 'select': selected = el.dataset.origin; break
      case 'disconnect': await invoke('disconnect_site', { origin: selected }); selected = null; break
      case 'disconnect-local': await invoke('disconnect_site', { origin: el.dataset.origin }); break
      case 'connect-help': await invoke('open_window', { name: 'popover', section: 'help' }); break
      case 'report-open': modal = { kind: 'report', origin: selected, reason: 'misuse', note: '', includeLast: false }; break
      case 'report-send':
        modal.busy = true; modal.error = ''; render()
        try {
          await invoke('report_site', { origin: modal.origin, reason: modal.reason, note: modal.note, includeLastTask: modal.includeLast })
          modal.sent = true
        } catch (e) { modal.error = `Couldn’t send the report: ${e}` }
        modal.busy = false
        break
      case 'add-open': modal = { kind: 'add', tool: el.dataset.tool, label: '' }; break
      case 'add': {
        if (!modal.label.trim()) { modal.error = 'Give it a name, like Work or Personal.'; break }
        modal.busy = true; modal.error = ''; render()
        try { await invoke('add_account', { tool: modal.tool, label: modal.label.trim() }); modal = null } catch (e) { modal.error = String(e); modal.busy = false }
        break
      }
      case 'rename-open': { const a = s.accounts.find((x) => x.id === el.dataset.id); modal = { kind: 'rename', id: a.id, label: a.label }; menuFor = null; break }
      case 'rename': if (modal.label.trim()) { await invoke('rename_account', { id: modal.id, label: modal.label.trim() }); modal = null } break
      case 'acct-menu': menuFor = menuFor === el.dataset.id ? null : el.dataset.id; break
      case 'make-default': {
        menuFor = null
        const a = s.accounts.find((x) => x.id === el.dataset.id)
        await invoke('update_settings', { patch: { defaultAccount: a.id, defaultModel: a.models.find((m) => m.id.includes('sonnet'))?.id ?? a.models[0]?.id } })
        break
      }
      case 'signin': {
        menuFor = null
        const id = el.dataset.id
        busy[`signin-${id}`] = true; render()
        try { await invoke('sign_in', { accountId: id }) } catch (e) { error = String(e) }
        delete busy[`signin-${id}`]
        break
      }
      case 'remove': {
        menuFor = null
        const a = s.accounts.find((x) => x.id === el.dataset.id)
        const using = s.sites.filter((x) => x.accountId === a.id).length
        modal = { kind: 'remove', id: a.id, label: a.label, using }
        break
      }
      case 'remove-yes': {
        await invoke('remove_account', { id: modal.id })
        modal = null
        break
      }
      case 'install': {
        const tool = el.dataset.tool
        busy[`install-${tool}`] = true; render()
        try { await invoke('install_tool', { tool }) } catch (e) { error = String(e) }
        delete busy[`install-${tool}`]
        break
      }
      case 'theme': await invoke('update_settings', { patch: { theme: el.dataset.value } }); break
      case 'diagnostics': await openDiagnostics(); return
      case 'copy': await navigator.clipboard.writeText(modal.text ?? ''); modal.copied = true; break
      case 'url': await invoke('open_url', { url: el.dataset.url }); break
      case 'modal-close': modal = null; break
      case 'modal-back': if (!modal?.busy) modal = null; break
    }
  } catch (e) {
    error = String(e)
  }
  await refresh()
  render()
}

root.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]')
  if (!el || el.disabled) {
    if (menuFor && !e.target.closest('.menu')) { menuFor = null; render() }
    return
  }
  if (el.dataset.act === 'modal-back' && e.target !== el) return
  act(el.dataset.act, el)
})
root.addEventListener('change', async (e) => {
  const el = e.target
  try {
    if (el.dataset.site) await siteChange(el)
    else if (el.dataset.set) await settingChange(el)
    else if (el.dataset.m === 'reason') modal.reason = el.value
    else if (el.dataset.m === 'includeLast') modal.includeLast = el.checked
    else return
  } catch (err) { error = String(err) }
  await refresh()
})
root.addEventListener('input', (e) => {
  const m = e.target.dataset.m
  if (m === 'note' || m === 'label') modal[m] = e.target.value
})
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (modal && !modal.busy) { modal = null; render() } else if (menuFor) { menuFor = null; render() }
  }
  if (e.key === 'Enter' && modal && (modal.kind === 'add' || modal.kind === 'rename') && e.target.dataset.m === 'label') act(modal.kind, e.target)
})
onSnapshot(() => {
  // Don't redraw under the person's typing.
  if (document.activeElement?.matches?.('textarea, input.input')) return
  render()
})
refresh()
