// The tray popover, screen by screen as on the canvas: what is happening now,
// and the websites you use.
import {
  invoke, listen, onSnapshot, current, refresh, esc, tokens, mmss, clock, icon, art, accountLogo, accountName,
  codeDigits, pairTitle, pairLead, pairControls, pairSentence, wirePairControls, approve, armed, computerWord, toolName,
  pri, ghost, update, watchUpdates, updateInfo, updateAction,
} from './common.js'

const root = document.getElementById('app')
let menu = null // { origin } while a website's account menu is open
let help = false // "Connect a website"
let confirm = null // { origin } asking "Disconnect …?"
let diag = null // { port } showing diagnostics
let details = false // the websites box when it is folded
let copied = false
let busy = false
let error = ''
let ticker = null
const doneShownAt = new Map() // notice id → when its screen first showed

const word = computerWord
const trayWord = word === 'Mac' ? 'menu bar' : 'system tray'

// ----- pieces -----------------------------------------------------------------

function header(right = '') {
  return `<div class="pop-head"><span class="brand"><span class="logo">${icon.mark(16)}</span>pontra</span>${right}</div>`
}
const sub = (text) => `<span class="small">${text}</span>`
const connected = '<span class="small" style="display:flex;align-items:center;gap:6px;color:var(--ok);font-weight:600"><span class="dot on"></span>Connected</span>'

function siteRows(s) {
  return s.sites
    .slice(0, 6)
    .map((x) => {
      const acc = s.accounts.find((a) => a.id === x.accountId)
      const status = x.blocked ? 'bad' : x.expiredNow ? 'warn' : x.online ? 'on' : ''
      const open = menu?.origin === x.origin
      return `<div class="site">
        <span class="dot ${status}" title="${x.online ? 'Open in your browser' : 'Not open right now'}"></span>
        <span class="grow ellipsis" style="font-size:13px">${esc(x.display)}${x.blocked ? ' <span class="tiny bad">blocked</span>' : x.expiredNow ? ' <span class="tiny">trust ended</span>' : ''}</span>
        <button class="chip" data-act="menu" data-origin="${esc(x.origin)}" aria-haspopup="menu" aria-expanded="${open}" aria-label="Account: ${esc(acc?.label ?? 'none')}">${acc ? accountLogo(acc) : ''}${esc(acc?.label ?? 'Pick')}${icon.chevron()}</button>
        <button class="link" data-act="ask-disconnect" data-origin="${esc(x.origin)}">Disconnect</button>
        ${open ? accountMenu(x, s) : ''}
      </div>`
    })
    .join('')
}

/** The dashed box of websites. Folded (with Details) while working or paused. */
function sitesBox(s, folded) {
  if (!s.sites.length) return ''
  const head = `<div class="sitesbox-head"><b>${s.sites.length} website${s.sites.length === 1 ? '' : 's'}</b><span class="small">· ${tokens(s.tokensToday)} tokens today</span>
    ${folded ? `<button class="details" data-act="details" aria-expanded="${details}">Details <span style="display:inline-flex;transform:rotate(${details ? 180 : 0}deg)">${icon.chevron()}</span></button>` : ''}</div>`
  const open = !folded || details
  const more = open && s.sites.length > 6 ? `<button class="link plain" data-act="settings" data-section="websites" style="padding:6px 0">All ${s.sites.length} websites</button>` : ''
  return `<div class="sites dash" style="padding:${open ? '10px 12px 6px' : '12px'}">${head}${open ? `<div style="padding-top:6px">${siteRows(s)}</div>` : ''}${more}</div>`
}

function accountMenu(site, s) {
  const items = s.accounts
    .map((a) => `<button role="menuitemradio" aria-checked="${a.id === site.accountId}" class="${a.id === site.accountId ? 'on' : ''}" data-act="pick-account" data-origin="${esc(site.origin)}" data-id="${esc(a.id)}" ${a.signedIn ? '' : 'disabled'}>
        ${accountLogo(a, 28)}<span class="grow"><div style="font-weight:600">${esc(accountName(a))}</div><div class="tiny">${a.signedIn ? `${esc(a.email ? `${a.email} · ` : '')}${tokens(a.tokensWeek)} this week${a.limited ? ' · at its limit' : ''}` : 'Signed out'}</div></span>${a.id === site.accountId ? `<span style="color:var(--teal-ink)">${icon.check()}</span>` : ''}</button>`)
    .join('')
  return `<div class="menu" role="menu" style="top:34px;right:0">
    <div class="mh">${esc(site.display)} uses</div>${items}<hr>
    <button data-act="settings" data-section="tools"><span class="av" style="background:none;border:1.5px dashed var(--line-2);color:var(--ink-2)">${icon.plus()}</span>Add an account</button>
    <button data-act="settings" data-section="websites:${esc(site.origin)}">${icon.sliders()} <span>Website settings</span></button>
    <hr><button data-act="report" data-origin="${esc(site.origin)}" style="color:var(--bad)">${icon.flag()} <span>Report ${esc(site.display)}</span></button></div>`
}

function bar(s) {
  return `<div class="bar">
    ${pri('Connect a website', icon.arrow(), 'data-act="help"')}
    <button class="ib" data-act="settings" title="Settings" aria-label="Settings">${icon.sliders()}</button>
    <button class="ib" data-act="diag" title="Diagnostics" aria-label="Diagnostics">${icon.doc()}</button>
    <button class="ib" data-act="${s.settings.paused ? 'resume' : 'pause'}" title="${s.settings.paused ? 'Resume' : 'Pause all websites'}" aria-label="${s.settings.paused ? 'Resume' : 'Pause'}">${s.settings.paused ? icon.play() : icon.pause()}</button>
    <button class="ib" data-act="quit" title="Quit Pontra" aria-label="Quit Pontra">${icon.power()}</button>
  </div>`
}

// ----- screens -----------------------------------------------------------------

function pairScreen(pair, s) {
  const sentence = pairSentence(pair)
  return header(sub(`expires in <span data-countdown="${pair.expiresAt}">${mmss(pair.expiresAt - Date.now())}</span>`)) +
    `<div class="hero dash st" data-pair-id="${esc(pair.id)}" style="padding:20px 14px 22px;gap:12px">
      <span class="badge-ic ink">${icon.link()}</span>
      <div class="h2">${esc(pairTitle(pair)).replace(' wants', '<br>wants').replace(' asks', '<br>asks')}</div>
      <p class="p">${esc(pairLead(pair))}</p>
      ${pair.code ? codeDigits(pair.code) : ''}
    </div>
    <div style="display:grid;gap:8px" data-pair-id="${esc(pair.id)}">${pairControls(pair, s, 'popover')}</div>
    <div class="pair2">${ghost('Reject', `data-act="reject" data-id="${esc(pair.id)}"`)}${pri('Approve', icon.check(), `data-act="approve" data-id="${esc(pair.id)}" ${busy || !armed(pair.id, render) ? 'disabled' : ''}`)}</div>
    <p class="small center" style="margin:0;padding:0 8px;line-height:1.5">${esc(sentence)}${sentence ? ' ' : ''}It can’t open files or run commands on this ${word}.</p>`
}

function stepScreen(a) {
  let input = ''
  try { input = JSON.stringify(a.input, null, 2) } catch { input = String(a.input) }
  return header(sub('Waiting for you')) +
    `<div class="hero dash st">
      <span class="badge-ic ink">${icon.sliders()}</span>
      <div class="h2">${esc(a.display)} wants to ${esc(a.tool.replaceAll('_', ' '))}</div>
      <p class="p">${esc(a.description || 'You asked to check each step before it happens.')}</p>
    </div>
    ${input && input !== '{}' ? `<pre class="box">${esc(input.slice(0, 2000))}</pre>` : ''}
    <div class="pair2">${ghost('Don’t allow', `data-act="deny-step" data-id="${esc(a.id)}"`)}${pri('Allow', icon.check(), `data-act="allow-step" data-id="${esc(a.id)}" ${armed(a.id, render) ? '' : 'disabled'}`)}</div>`
}

function runningScreen(run, s) {
  const step = [...run.steps].reverse().find((x) => x.status === 'running' || x.status === 'waiting')
  const account = s.accounts.find((a) => a.label === run.accountLabel)
  const tool = toolName(account?.tool)
  const doing = step ? `${tool} is using ${step.tool.replaceAll('_', ' ')}` : `${tool} is working`
  const steps = run.steps
    .slice(-5)
    .map((x) => `<li><span class="dot ${x.status === 'done' ? 'on' : x.status === 'failed' ? 'bad' : ''} ${x.status === 'running' ? 'pulse' : ''}" style="${x.status === 'running' || x.status === 'waiting' ? 'background:var(--teal);opacity:.5' : ''}"></span><span>${esc(x.tool)}</span><span class="s">${x.status === 'waiting' ? 'waiting for you' : x.status === 'running' ? 'running' : esc(x.status)}</span></li>`)
    .join('')
  return header(sub(`${run.tokens.toLocaleString()} tokens`)) +
    `<div class="hero dash st">
      ${art.working()}
      <div class="h2">${run.startedBy === 'site' ? 'Working on its own' : 'Working'}</div>
      <p class="p">${esc(doing)}<br>${esc(run.display)} · <span data-elapsed="${run.startedAt}">${mmss(Date.now() - run.startedAt)}</span></p>
      ${pri('Stop', icon.stop(), `data-act="stop" data-origin="${esc(run.origin)}" style="margin-top:4px"`, 'fit light')}
    </div>
    ${steps ? `<ul class="steps">${steps}</ul>` : ''}
    ${sitesBox(s, true)}`
}

function doneScreen(n) {
  const d = n.detail ?? {}
  if (!doneShownAt.has(n.id)) doneShownAt.set(n.id, Date.now())
  const until = doneShownAt.get(n.id) + 5000
  const text = (d.text ?? '').trim().replace(/\s+/g, ' ')
  return header(`<button class="link plain small" data-act="dismiss" data-id="${esc(n.id)}">Back to ready in <span data-secs="${until}">${Math.max(0, Math.ceil((until - Date.now()) / 1000))}</span> s</button>`) +
    `<div class="hero dash st">${art.done()}
      <div class="h2">${d.startedBy === 'site' ? `${esc(n.display)} finished a task` : 'Task done'}</div>
      ${text ? `<p class="p" style="display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden">“${esc(text.slice(0, 220))}”</p>` : ''}
    </div>
    <div class="stats"><div><b>${tokens(d.tokens)}</b><span class="small">tokens</span></div><div><b>${mmss(d.durationMs ?? 0)}</b><span class="small">time</span></div><div><b>0</b><span class="small">credits</span></div></div>
    <span class="small center">Check the result on ${esc(n.display)}.</span>
    ${pri('Back to ready', icon.arrow(), `data-act="dismiss" data-id="${esc(n.id)}"`)}`
}

function failedScreen(n) {
  const d = n.detail ?? {}
  return header(sub(esc(n.display))) +
    `<div class="hero dash st">
      <span class="badge-ic bad" style="width:48px;height:48px;border-radius:14px">${icon.warn(22)}</span>
      <div class="h2">The task didn’t finish</div>
      <p class="p">${esc(d.message || 'Something went wrong while the AI was working.')} Nothing more was sent.</p>
    </div>
    <div class="fgroup">
      <div class="kv"><span>Reason</span><span class="ellipsis" style="max-width:220px">${esc(d.code ?? 'failed')}</span></div>
      <div class="kv"><span>Tokens used</span><span>${(d.tokens ?? 0).toLocaleString()}</span></div>
      <div class="kv"><span>Credits</span><span>0</span></div>
    </div>
    <div class="pair2">${ghost('Dismiss', `data-act="dismiss" data-id="${esc(n.id)}"`)}${pri(copied ? 'Copied' : 'Copy details', icon.copy(), `data-act="copy-failed" data-id="${esc(n.id)}"`)}</div>`
}

function limitScreen(n, s) {
  const d = n.detail ?? {}
  const account = s.accounts.find((a) => a.id === d.accountId)
  const other = account && s.accounts.find((a) => a.tool === account.tool && a.id !== account.id && a.signedIn && !a.limited)
  const resets = d.resetsAt ? clock(d.resetsAt) : null
  const name = account ? accountName(account) : d.account ?? 'Your account'
  return header(resets ? sub(`resets ${resets}`) : '') +
    `<div class="hero dash st">
      <div class="ring100"><span>100%</span></div>
      <div class="h2">${esc(account?.label ?? d.account ?? 'Your')} account limit reached</div>
      <p class="p">${esc(name)} ${resets ? `resets at ${esc(resets)}` : 'is at its plan limit'}. ${esc(n.display)}’s tasks wait until then.</p>
    </div>
    ${other ? `<div class="callout"><b>Switch to ${esc(accountName(other))}?</b><span class="small" style="line-height:1.45">${esc(n.display)} uses it from now on. You can switch back from the website’s account menu.</span></div>
      <div class="pair2 auto">${ghost('Wait', `data-act="dismiss" data-id="${esc(n.id)}"`)}${pri(`Use ${esc(other.label)}`, icon.arrow(), `data-act="use-other" data-id="${esc(n.id)}" data-account="${esc(other.id)}" data-origin="${esc(n.origin)}"`)}</div>`
      : `<div class="fgroup"><div class="kv"><span>Resets</span><span>${esc(resets ?? 'when your plan says')}</span></div><div class="kv"><span>Website’s own AI</span><span>${s.settings.ownAiOnLimit ? 'Allowed' : 'Not offered'}</span></div></div>
      ${pri('OK', icon.check(), `data-act="dismiss" data-id="${esc(n.id)}"`)}`}`
}

function blockedScreen(n, s) {
  const site = s.sites.find((x) => x.origin === n.origin)
  return header(sub(new Date(n.at).toLocaleDateString([], { month: 'short', day: 'numeric' }))) +
    `<div class="hero dash st">
      <span class="badge-ic bad" style="width:64px;height:64px;border-radius:32px">${icon.ban(28)}</span>
      <div class="h2">${esc(n.display)} was blocked</div>
      <p class="p">People reported it for using their AI for things they didn’t ask for. Its connection is paused.</p>
    </div>
    <div class="callout"><b>Nothing more was sent</b><span class="small" style="line-height:1.45">Pontra stopped every task from ${esc(n.display)} when the block arrived.${site ? ' You can remove it from your websites.' : ''}</span></div>
    <div class="pair2 auto">${ghost('OK', `data-act="dismiss" data-id="${esc(n.id)}"`)}${site ? pri(`Remove ${esc(n.display)}`, icon.arrow(), `data-act="remove-blocked" data-id="${esc(n.id)}" data-origin="${esc(n.origin)}"`) : ''}</div>`
}

function confirmScreen(site) {
  return header() +
    `<div class="hero dash st">${art.disconnect()}
      <div class="h2">Disconnect ${esc(site.display)}?</div>
      <p class="p">${esc(site.display)} can’t use this ${word} until you connect it again. Its key is deleted from this ${word}.</p>
    </div>
    <div class="pair2" style="grid-template-columns:1fr 1.4fr">${ghost('Cancel', 'data-act="cancel"')}<button class="btn pri danger" data-act="disconnect" data-origin="${esc(site.origin)}">Disconnect</button></div>`
}

function diagScreen(s) {
  const failed = [...s.notices].reverse().find((n) => n.kind === 'failed')
  const tool = (t) => (s.tools[t]?.installed ? esc(s.tools[t].version ?? 'installed') : `<span class="small">Not on this ${word}</span>`)
  return header(`<button class="link" style="color:var(--teal-ink);font-weight:600" data-act="cancel">Close</button>`) +
    `<div class="st" style="display:grid;gap:2px;padding:0 2px"><div class="h1" style="font-size:19px">Diagnostics</div><span class="small">Share this report with Pontra support. It has no prompts or email.</span></div>
    <div class="fgroup dash" style="background:none">
      <div class="kv"><span>Pontra</span><span>${esc(s.version)}</span></div>
      <div class="kv"><span>Claude Code</span><span>${tool('claude')}</span></div>
      <div class="kv"><span>Codex</span><span>${tool('codex')}</span></div>
      <div class="kv"><span>Local server</span><span>${diag?.port ? `<span class="dot on"></span> 127.0.0.1:${diag.port}` : '<span class="dot bad"></span> Not running'}</span></div>
      <div class="kv"><span>Websites</span><span>${s.sites.length} connected</span></div>
      <div class="kv"><span>Last error</span><span class="ellipsis" style="max-width:200px">${failed ? esc(failed.detail?.message ?? failed.detail?.code ?? 'failed') : 'None'}</span></div>
    </div>
    <div class="pair2">${ghost('Open logs', 'data-act="logs"')}${pri(copied ? 'Copied' : 'Copy report', icon.copy(), 'data-act="copy-report"')}</div>
    ${(() => { const u = updateInfo(); return `<div style="display:flex;align-items:center;gap:8px;padding:0 4px"><span class="small grow">${esc(u.text)}</span>${u.button ? `<button class="link plain" style="font-weight:600;font-size:13px;color:var(--ink)" data-act="${u.button[1]}">${u.button[0] === 'Check now' ? 'Check for updates' : u.button[0]}</button>` : ''}</div>` })()}`
}

function helpScreen() {
  return header(sub('<span style="display:flex;align-items:center;gap:6px"><span class="dot warn pulse"></span>Waiting</span>')) +
    `<div class="hero dash st">
      <div class="h2">Connect a website</div>
      <p class="p">Websites ask Pontra to connect. When one does, its code shows here.</p>
      <span class="small" style="display:flex;align-items:center;gap:6px"><span class="dot warn pulse"></span>Waiting for a website</span>
    </div>
    <ol class="num" style="padding:0 4px">
      <li><i>1</i><span>Open a website that works with Pontra</span></li>
      <li><i>2</i><span>Click its Connect or Use my own AI button. If your browser asks, choose Allow</span></li>
      <li><i>3</i><span>Approve here if the 6-digit code matches the website’s</span></li>
    </ol>
    ${ghost('Back', 'data-act="help" style="width:100%"')}`
}

function setupScreen(s) {
  const signedOut = s.accounts.find((a) => !a.signedIn)
  if (s.settings.onboarded && signedOut && s.tools[signedOut.tool]?.installed) {
    const t = signedOut.tool === 'codex' ? 'ChatGPT' : 'Claude'
    return header(sub(toolName(signedOut.tool))) +
      `<div class="hero dash st">
        <span class="badge-ic white">${signedOut.tool === 'codex' ? icon.codex(26) : icon.claude(26)}</span>
        <div class="h2">Sign in to ${t}</div>
        <p class="p">Your browser opens ${signedOut.tool === 'codex' ? 'chatgpt.com' : 'claude.ai'}. Your login stays in ${toolName(signedOut.tool)}. Websites never see it.</p>
      </div>
      <div class="dash" style="padding:12px"><ol class="num"><li><i>1</i><span>Sign in with email, Google or your company’s SSO</span></li><li><i>2</i><span>Come back here. Pontra sees it on its own.</span></li></ol></div>
      <div class="pair2">${ghost('Later', 'data-act="close"')}${pri(busy ? 'Waiting…' : 'Sign in', icon.arrow(), `data-act="signin" data-id="${esc(signedOut.id)}" ${busy ? 'disabled' : ''}`)}</div>`
  }
  return header() +
    `<div class="hero dash st">${art.setup()}<div class="h2">Finish setting up</div><p class="p">Pick the AI on this ${word} that websites can use.</p>
      ${pri('Set up Pontra', icon.arrow(), 'data-act="onboarding" style="margin-top:4px"', 'fit')}</div>`
}

function pausedScreen(s) {
  const tool = s.tools.claude?.installed ? `Claude Code ${s.tools.claude.version ?? ''}` : s.tools.codex?.installed ? `Codex ${s.tools.codex.version ?? ''}` : ''
  return header('<span class="small" style="display:flex;align-items:center;gap:6px"><span class="dot"></span>Paused</span>') +
    `<div class="hero dash st">${art.paused()}<div class="h2">Paused</div><p class="p">Connected websites see “Pontra is paused”<br>until you resume.</p>
      ${pri('Resume', icon.play(), 'data-act="resume" style="margin-top:4px"', 'fit')}</div>
    ${sitesBox(s, true)}
    <div style="display:flex;align-items:center;padding:0 2px 0 4px"><span class="small grow">${esc(tool)}</span>
      <button class="ib" data-act="diag" title="Diagnostics" aria-label="Diagnostics">${icon.doc()}</button><button class="ib" data-act="quit" title="Quit Pontra" aria-label="Quit Pontra">${icon.power()}</button></div>`
}

function readyScreen(s) {
  return header(s.sites.length ? connected : '') +
    `<div class="hero dash st">${art.ready()}<div class="h2">Ready</div>
      <p class="p">${s.sites.length ? 'Use AI on a connected website.<br>Each one uses the account you pick.' : `Open a website that works with Pontra<br>and click its Connect button.`}</p></div>
    ${sitesBox(s, false)}${updateStrip()}${bar(s)}`
}

/** "Pontra 0.2.0 is ready · Restart", once an update is installed. */
function updateStrip() {
  if (update.state !== 'ready') return ''
  return `<div class="upd"><span class="dot on"></span><span class="grow">Pontra ${esc(update.version)} is ready</span><button class="link plain" data-act="restart-app">Restart</button></div>`
}

// ----- render ------------------------------------------------------------------

function render() {
  const s = current()
  if (!s) return
  const pair = s.pairs[0]
  const notice = s.notices.at(-1)
  const confirmSite = confirm && s.sites.find((x) => x.origin === confirm.origin)
  let body
  if (pair) {
    if (!pair.viewing) invoke('view_pair', { id: pair.id })
    body = pairScreen(pair, s)
  } else if (s.approvals[0]) body = stepScreen(s.approvals[0])
  else if (confirmSite) body = confirmScreen(confirmSite)
  else if (diag) body = diagScreen(s)
  else if (s.running[0]) body = runningScreen(s.running[0], s)
  else if (notice?.kind === 'limit') body = limitScreen(notice, s)
  else if (notice?.kind === 'blocked') body = blockedScreen(notice, s)
  else if (notice?.kind === 'failed') body = failedScreen(notice)
  else if (notice?.kind === 'done') body = doneScreen(notice)
  else if (!s.settings.onboarded || !s.accounts.some((a) => a.signedIn)) body = setupScreen(s)
  else if (s.settings.paused) body = pausedScreen(s)
  else if (help) body = helpScreen()
  else body = readyScreen(s)
  root.innerHTML = `<div class="pop">${body}${error ? `<div class="error center">${esc(error)}</div>` : ''}</div>`
  fit()
  const live = s.pairs.length || s.running.length || notice?.kind === 'done'
  if (live && !ticker) ticker = setInterval(tick, 1000)
  if (!live && ticker) { clearInterval(ticker); ticker = null }
}

function tick() {
  for (const el of root.querySelectorAll('[data-elapsed]')) el.textContent = mmss(Date.now() - Number(el.dataset.elapsed))
  for (const el of root.querySelectorAll('[data-countdown]')) el.textContent = mmss(Number(el.dataset.countdown) - Date.now())
  for (const el of root.querySelectorAll('[data-secs]')) {
    const left = Math.ceil((Number(el.dataset.secs) - Date.now()) / 1000)
    el.textContent = Math.max(0, left)
    // Done screens go back to ready on their own, as long as someone saw them.
    if (left <= 0) {
      const id = el.closest('[data-id]')?.dataset.id
      if (id) invoke('dismiss_notice', { id }).then(refresh)
    }
  }
}

function fit() {
  requestAnimationFrame(() => {
    const pop = root.querySelector('.pop')
    if (!pop) return
    const menuEl = root.querySelector('.menu')
    let h = pop.getBoundingClientRect().height + 40
    // Full size, ignoring the opening animation's scale.
    const bottom = (el) => { let y = el.offsetHeight; for (let n = el; n; n = n.offsetParent) y += n.offsetTop; return y }
    if (menuEl) h = Math.max(h, bottom(menuEl) + 16)
    const dd = document.querySelector('.dd:not(.out)')
    if (dd) h = Math.max(h, dd.getBoundingClientRect().top + dd.offsetHeight + 16)
    invoke('resize_popover', { height: Math.ceil(h) })
  })
}

async function act(name, el) {
  error = ''
  if (updateAction(name)) return
  const s = current()
  try {
    switch (name) {
      case 'approve': {
        const pair = s.pairs.find((p) => p.id === el.dataset.id)
        if (!pair) return
        busy = true
        render()
        await approve(pair)
        break
      }
      case 'reject': await invoke('reject_pair', { id: el.dataset.id }); break
      case 'allow-step': await invoke('answer_step', { id: el.dataset.id, allow: true }); break
      case 'deny-step': await invoke('answer_step', { id: el.dataset.id, allow: false }); break
      case 'stop': await invoke('stop_task', { origin: el.dataset.origin }); break
      case 'dismiss': copied = false; await invoke('dismiss_notice', { id: el.dataset.id }); break
      case 'menu': menu = menu?.origin === el.dataset.origin ? null : { origin: el.dataset.origin }; render(); return
      case 'details': details = !details; render(); return
      case 'pick-account': {
        menu = null
        const site = s.sites.find((x) => x.origin === el.dataset.origin)
        const account = s.accounts.find((a) => a.id === el.dataset.id)
        // Keep the model when the tool stays the same; otherwise the account's first.
        const same = s.accounts.find((a) => a.id === site.accountId)?.tool === account.tool
        await invoke('update_site', { origin: site.origin, patch: { accountId: account.id, model: same ? site.model : account.models[0]?.id } })
        break
      }
      case 'use-other': {
        const site = s.sites.find((x) => x.origin === el.dataset.origin)
        if (site) await invoke('update_site', { origin: site.origin, patch: { accountId: el.dataset.account } })
        await invoke('dismiss_notice', { id: el.dataset.id })
        break
      }
      case 'remove-blocked':
        await invoke('disconnect_site', { origin: el.dataset.origin })
        await invoke('dismiss_notice', { id: el.dataset.id })
        break
      case 'ask-disconnect': menu = null; confirm = { origin: el.dataset.origin }; break
      case 'disconnect': await invoke('disconnect_site', { origin: el.dataset.origin }); confirm = null; break
      case 'cancel': confirm = null; diag = null; copied = false; break
      case 'diag': diag = { port: await invoke('server_port') }; copied = false; break
      case 'logs': await invoke('open_logs'); break
      case 'copy-report': await navigator.clipboard.writeText(await invoke('diagnostics')); copied = true; break
      case 'copy-failed': {
        const n = s.notices.find((x) => x.id === el.dataset.id)
        await navigator.clipboard.writeText(`${n.display}: ${n.detail?.code ?? 'failed'}\n${n.detail?.message ?? ''}\nTokens: ${n.detail?.tokens ?? 0}`)
        copied = true
        break
      }
      case 'signin': busy = true; render(); await invoke('sign_in', { accountId: el.dataset.id }); break
      case 'report': menu = null; await invoke('open_window', { name: 'settings', section: `websites:${el.dataset.origin}:report` }); break
      case 'settings': menu = null; await invoke('open_window', { name: 'settings', section: el.dataset.section ?? null }); break
      case 'onboarding': await invoke('open_window', { name: 'onboarding' }); break
      case 'help': help = !help; render(); return
      case 'close': await invoke('close_window'); return
      case 'url': await invoke('open_url', { url: el.dataset.url }); break
      case 'pause': await invoke('update_settings', { patch: { paused: true } }); break
      case 'resume': await invoke('update_settings', { patch: { paused: false } }); break
      case 'quit': await invoke('quit'); break
    }
  } catch (e) {
    error = String(e)
  } finally {
    busy = false
  }
  await refresh()
}

root.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]')
  if (el && !el.disabled) act(el.dataset.act, el)
  else if (menu && !e.target.closest('.menu')) { menu = null; render() }
})
wirePairControls(root, render)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (menu) { menu = null; render() } else if (confirm || diag || help) { confirm = null; diag = null; help = false; render() } else invoke('close_window')
  }
})
document.addEventListener('dropdown', () => fit())
document.addEventListener('animationend', (e) => { if (e.target.closest?.('.menu, .dd')) fit() })
listen('shown', () => { menu = null; help = false; confirm = null; diag = null; copied = false; refresh() })
listen('section', (target) => { if (target === 'help') { help = true; render() } })
watchUpdates(() => render())
onSnapshot(render)
refresh()
