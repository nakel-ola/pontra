// The tray popover: what is happening now, and the websites you use.
import {
  invoke, listen, onSnapshot, current, refresh, esc, tokens, mmss, icon, art, avatar, accountName,
  codeDigits, pairTitle, pairLead, pairControls, wirePairControls, approve, computerWord,
} from './common.js'

const root = document.getElementById('app')
let menu = null // { origin } while a website's account menu is open
let help = false // "Connect a website" explainer
let busy = false
let error = ''
let ticker = null

function header(s) {
  let right = ''
  const pair = s.pairs[0]
  const run = s.running[0]
  if (pair) right = `<span class="small">expires in <span data-countdown="${pair.expiresAt}">${mmss(pair.expiresAt - Date.now())}</span></span>`
  else if (run) right = `<span class="small">${tokens(run.tokens)} tokens</span>`
  else if (s.settings.paused) right = '<span class="small" style="display:flex;align-items:center;gap:6px"><span class="dot warn"></span>Paused</span>'
  else if (s.sites.some((x) => x.online)) right = '<span class="small" style="display:flex;align-items:center;gap:6px;color:var(--ok);font-weight:600"><span class="dot on"></span>Connected</span>'
  return `<div class="pop-head"><span class="brand"><span class="logo">${icon.mark(16)}</span>pontra</span>${right}</div>`
}

function heroPair(pair, s) {
  return `<div class="hero st" data-pair-id="${esc(pair.id)}">
      <span class="logo" style="width:44px;height:44px;border-radius:12px;background:var(--btn);color:var(--btn-ink)">${icon.link()}</span>
      <div class="h2">${esc(pairTitle(pair))}</div>
      <p class="p">${esc(pairLead(pair))}</p>
      ${pair.code ? codeDigits(pair.code) : ''}
      ${pair.app?.name && pair.app.name !== pair.display ? `<div class="tiny">${esc(pair.app.name)}</div>` : ''}
    </div>
    <div style="display:grid;gap:8px" data-pair-id="${esc(pair.id)}">${pairControls(pair, s)}</div>
    <div style="display:grid;grid-template-columns:1fr 1.4fr;gap:8px">
      <button class="btn pill" data-act="reject" data-id="${esc(pair.id)}">Reject</button>
      <button class="btn pill primary" data-act="approve" data-id="${esc(pair.id)}" ${busy ? 'disabled' : ''}>${icon.check()} Approve</button>
    </div>
    <p class="tiny center" style="margin:0">It can only use what you turn on here. It can’t open files or run commands on this ${computerWord}.</p>`
}

function heroStep(a) {
  let input = ''
  try { input = JSON.stringify(a.input, null, 2) } catch { input = String(a.input) }
  return `<div class="hero st">
      <div class="h2">${esc(a.display)} wants to ${esc(a.tool.replaceAll('_', ' '))}</div>
      <p class="p">${esc(a.description || 'You asked to check each step before it happens.')}</p>
    </div>
    ${input && input !== '{}' ? `<pre class="box">${esc(input.slice(0, 2000))}</pre>` : ''}
    <div style="display:grid;grid-template-columns:1fr 1.4fr;gap:8px">
      <button class="btn pill" data-act="deny-step" data-id="${esc(a.id)}">Don’t allow</button>
      <button class="btn pill primary" data-act="allow-step" data-id="${esc(a.id)}">${icon.check()} Allow</button>
    </div>`
}

function heroRunning(run) {
  const verb = run.startedBy === 'site' ? 'Working on its own' : 'Working'
  const steps = run.steps
    .slice(-5)
    .map((x) => `<li><span class="dot ${x.status === 'done' ? 'on' : x.status === 'failed' ? 'bad' : 'warn'} ${x.status === 'running' ? 'pulse' : ''}"></span><span class="mono">${esc(x.tool)}</span><span class="s">${x.status === 'waiting' ? 'waiting for you' : esc(x.status)}</span></li>`)
    .join('')
  return `<div class="hero st">
      ${art.working()}
      <div class="h2">${verb}</div>
      <p class="p">${esc(run.display)} · ${esc(run.accountLabel)} · ${esc(run.model)} · <span data-elapsed="${run.startedAt}">${mmss(Date.now() - run.startedAt)}</span></p>
      ${run.prompt ? `<p class="small ellipsis" style="max-width:300px" title="${esc(run.prompt)}">“${esc(run.prompt)}”</p>` : ''}
      <button class="btn pill primary" data-act="stop" data-origin="${esc(run.origin)}" style="margin-top:4px">■ Stop</button>
    </div>
    ${steps ? `<ul class="steps">${steps}</ul>` : ''}`
}

function heroIdle(s) {
  if (!s.settings.onboarded || !s.accounts.some((a) => a.signedIn)) {
    return `<div class="hero st">${art.setup()}<div class="h2">Finish setting up</div><p class="p">Pick the AI on this ${computerWord} that websites can use.</p>
      <button class="btn pill primary" data-act="onboarding" style="margin-top:4px">Set up Pontra</button></div>`
  }
  if (s.settings.paused) {
    return `<div class="hero st">${art.paused()}<div class="h2">Paused</div><p class="p">Websites see “Pontra is paused” and can’t start tasks.</p>
      <button class="btn pill primary" data-act="resume" style="margin-top:4px">${icon.play()} Resume</button></div>`
  }
  if (help) {
    return `<div class="hero st" style="align-items:stretch;text-align:left">
      <div class="h2">Connect a website</div>
      <ol class="p" style="margin:4px 0 0;padding-left:18px;display:grid;gap:6px;text-align:left">
        <li>Open a website that works with Pontra.</li>
        <li>Click its <b>Connect</b> or <b>Use my AI</b> button. Your browser may ask to let it reach apps on this ${computerWord}: allow it.</li>
        <li>A code shows here and on the website. Approve if they match.</li>
      </ol>
      <button class="btn" data-act="help" style="margin-top:8px;align-self:center">Got it</button></div>`
  }
  return `<div class="hero st">${art.ready()}<div class="h2">Ready</div>
    <p class="p">${s.sites.length ? 'Use AI on a connected website.<br>Each one uses the account you pick.' : 'Open a website that works with Pontra<br>and click its Connect button.'}</p></div>`
}

function notices(s) {
  return s.notices
    .slice(-2)
    .map((n) => {
      const d = n.detail ?? {}
      const text = {
        done: `${n.display}: task done · ${tokens(d.tokens)} tokens`,
        failed: `${n.display}: task failed${d.message ? ` · ${d.message}` : ''}`,
        limit: `${d.account ?? 'Your account'} hit its plan limit${d.resetsAt ? ` · resets ${new Date(d.resetsAt).toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}` : ''}`,
        blocked: `${n.display} was blocked by Pontra and disconnected`,
      }[n.kind] ?? n.display
      const cls = n.kind === 'done' ? '' : n.kind === 'limit' ? 'warn' : 'bad'
      return `<div class="notice ${cls}"><span class="dot ${n.kind === 'done' ? 'on' : n.kind === 'limit' ? 'warn' : 'bad'}"></span><span class="grow ellipsis" title="${esc(text)}">${esc(text)}</span><button class="ib" style="width:22px;height:22px" data-act="dismiss" data-id="${esc(n.id)}" aria-label="Dismiss">${icon.x(12)}</button></div>`
    })
    .join('')
}

function siteList(s) {
  if (!s.sites.length) return ''
  const rows = s.sites
    .slice(0, 6)
    .map((x) => {
      const acc = s.accounts.find((a) => a.id === x.accountId)
      const status = x.blocked ? 'bad' : x.expiredNow ? 'warn' : x.online ? 'on' : ''
      const open = menu?.origin === x.origin
      return `<div class="site">
        <span class="dot ${status}" title="${x.online ? 'Open in your browser' : 'Not open right now'}"></span>
        <span class="grow ellipsis" style="font-size:13px">${esc(x.display)}${x.blocked ? ' <span class="tiny bad">blocked</span>' : x.expiredNow ? ' <span class="tiny">trust ended</span>' : ''}</span>
        <button class="chip" data-act="menu" data-origin="${esc(x.origin)}" aria-haspopup="menu" aria-expanded="${open}">${acc ? avatar(acc.label, 'sm') : ''}${esc(acc?.label ?? 'Pick')}${icon.chevron()}</button>
        <button class="link" data-act="disconnect" data-origin="${esc(x.origin)}">Disconnect</button>
        ${open ? accountMenu(x, s) : ''}
      </div>`
    })
    .join('')
  const more = s.sites.length > 6 ? `<button class="link plain" data-act="settings" data-section="websites" style="padding:6px 0">All ${s.sites.length} websites</button>` : ''
  return `<div class="sites"><div style="display:flex;align-items:baseline;gap:6px;padding-bottom:6px;font-size:13px"><b>${s.sites.length} website${s.sites.length === 1 ? '' : 's'}</b><span class="small">· ${tokens(s.tokensToday)} tokens today</span></div>${rows}${more}</div>`
}

function accountMenu(site, s) {
  const items = s.accounts
    .map((a) => `<button role="menuitemradio" aria-checked="${a.id === site.accountId}" class="${a.id === site.accountId ? 'on' : ''}" data-act="pick-account" data-origin="${esc(site.origin)}" data-id="${esc(a.id)}" ${a.signedIn ? '' : 'disabled'}>
        ${avatar(a.label)}<span class="grow"><div style="font-weight:600">${esc(accountName(a))}</div><div class="tiny">${a.signedIn ? `${tokens(a.tokensWeek)} tokens this week${a.limited ? ' · at its limit' : ''}` : 'Signed out'}</div></span>${a.id === site.accountId ? icon.check() : ''}</button>`)
    .join('')
  return `<div class="menu" role="menu" style="top:34px;right:0">
    <div class="mh">${esc(site.display)} uses</div>${items}<hr>
    <button data-act="settings" data-section="tools"><span class="av" style="background:none;border:1.5px dashed var(--line-2);color:var(--ink-2)">${icon.plus()}</span>Add an account</button>
    <button data-act="settings" data-section="websites:${esc(site.origin)}">${icon.sliders()} <span>Website settings</span></button>
    <button data-act="report" data-origin="${esc(site.origin)}" style="color:var(--bad)">${icon.flag()} <span>Report ${esc(site.display)}</span></button></div>`
}

function bar(s) {
  return `<div class="bar">
    <button class="btn pill primary" data-act="help">${icon.arrow()} Connect a website</button>
    <button class="ib" data-act="settings" title="Settings" aria-label="Settings">${icon.sliders()}</button>
    <button class="ib" data-act="settings" data-section="general:diagnostics" title="Diagnostics" aria-label="Diagnostics">${icon.doc()}</button>
    <button class="ib" data-act="${s.settings.paused ? 'resume' : 'pause'}" title="${s.settings.paused ? 'Resume' : 'Pause all websites'}" aria-label="${s.settings.paused ? 'Resume' : 'Pause'}">${s.settings.paused ? icon.play() : icon.pause()}</button>
    <button class="ib" data-act="quit" title="Quit Pontra" aria-label="Quit Pontra">${icon.power()}</button>
  </div>`
}

function render() {
  const s = current()
  if (!s) return
  const pair = s.pairs[0]
  let body
  if (pair) {
    if (!pair.viewing) invoke('view_pair', { id: pair.id })
    body = heroPair(pair, s)
  } else if (s.approvals[0]) body = heroStep(s.approvals[0])
  else if (s.running[0]) body = heroRunning(s.running[0]) + siteList(s)
  else body = notices(s) + heroIdle(s) + siteList(s) + bar(s)
  root.innerHTML = `<div class="pop">${header(s)}${body}${error ? `<div class="error center">${esc(error)}</div>` : ''}</div>`
  fit()
  const live = s.pairs.length || s.running.length
  if (live && !ticker) ticker = setInterval(tick, 1000)
  if (!live && ticker) { clearInterval(ticker); ticker = null }
}

function tick() {
  for (const el of root.querySelectorAll('[data-elapsed]')) el.textContent = mmss(Date.now() - Number(el.dataset.elapsed))
  for (const el of root.querySelectorAll('[data-countdown]')) el.textContent = mmss(Number(el.dataset.countdown) - Date.now())
}

function fit() {
  requestAnimationFrame(() => {
    const pop = root.querySelector('.pop')
    if (!pop) return
    const menuEl = root.querySelector('.menu')
    let h = pop.getBoundingClientRect().height + 16
    if (menuEl) h = Math.max(h, menuEl.getBoundingClientRect().bottom + 12)
    invoke('resize_popover', { height: Math.ceil(h) })
  })
}

async function act(name, el) {
  error = ''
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
      case 'dismiss': await invoke('dismiss_notice', { id: el.dataset.id }); break
      case 'menu': menu = menu?.origin === el.dataset.origin ? null : { origin: el.dataset.origin }; render(); return
      case 'pick-account': {
        menu = null
        const site = s.sites.find((x) => x.origin === el.dataset.origin)
        const account = s.accounts.find((a) => a.id === el.dataset.id)
        // Keep the model when the tool stays the same; otherwise the account's first.
        const same = s.accounts.find((a) => a.id === site.accountId)?.tool === account.tool
        await invoke('update_site', { origin: site.origin, patch: { accountId: account.id, model: same ? site.model : account.models[0]?.id } })
        break
      }
      case 'disconnect': await invoke('disconnect_site', { origin: el.dataset.origin }); break
      case 'report': menu = null; await invoke('open_window', { name: 'settings', section: `websites:${el.dataset.origin}:report` }); break
      case 'settings': menu = null; await invoke('open_window', { name: 'settings', section: el.dataset.section ?? null }); break
      case 'onboarding': await invoke('open_window', { name: 'onboarding' }); await invoke('close_window'); break
      case 'help': help = !help; render(); return
      case 'pause': await invoke('update_settings', { patch: { paused: true } }); break
      case 'resume': await invoke('update_settings', { patch: { paused: false } }); break
      case 'quit': await invoke('quit'); break
    }
  } catch (e) {
    error = String(e)
  } finally {
    busy = false
  }
  render()
}

root.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]')
  if (el && !el.disabled) act(el.dataset.act, el)
  else if (menu && !e.target.closest('.menu')) { menu = null; render() }
})
wirePairControls(root, render)
document.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') {
    if (menu) { menu = null; render() } else invoke('close_window')
  }
})
listen('shown', () => { menu = null; help = false; refresh() })
onSnapshot(render)
refresh()
