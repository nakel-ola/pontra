// The first-run window, centered like a launcher: welcome, AI tools, safety,
// then connect (or approve, if a website is already asking).
import {
  invoke, listen, onSnapshot, current, refresh, esc, icon, toolIcon, toolName, codeDigits, pairTitle, pairLead,
  pairControls, wirePairControls, approve, computerWord,
} from './common.js'

const root = document.getElementById('app')
let step = Number(new URLSearchParams(location.search).get('step')) || 1
let busy = {} // tool → 'install' | 'signin'
let logs = {} // tool → last installer lines
let errors = {}
let error = ''

listen('install-progress', ({ tool, line }) => {
  logs[tool] = [...(logs[tool] ?? []), line].slice(-3)
  const el = root.querySelector(`[data-log="${tool}"]`)
  if (el) el.textContent = logs[tool].join('\n')
})

const ready = (s) => s.accounts.some((a) => a.signedIn)

function art(n, s) {
  if (n === 1) {
    return `<svg width="230" height="110" viewBox="0 0 230 110" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" aria-hidden="true">
      <rect x="10" y="32" width="70" height="46" rx="4"/><path d="M2 86h86"/><g transform="translate(33 42) scale(.26)" fill="currentColor" stroke="none">${icon.mark(100, 'currentColor').replace(/<\/?svg[^>]*>/g, '')}</g>
      <path class="flow" d="M96 55c20 0 20-34 50-34M96 55h50M96 55c20 0 20 34 50 34" stroke-dasharray="4 4" stroke-width="1.6"/>
      ${[10, 44, 78].map((y) => `<rect x="152" y="${y}" width="72" height="26" rx="5" fill="currentColor" stroke="none"/><path d="M160 ${y + 9}h34" stroke="var(--bg)" stroke-width="3"/><path d="M160 ${y + 17}h56" stroke="var(--bg)" stroke-width="3" opacity=".5"/>`).join('')}
    </svg><div class="small">One ${computerWord}, every website you approve</div>`
  }
  if (n === 2) {
    const count = ['claude', 'codex'].filter((t) => s.accounts.some((a) => a.tool === t && a.signedIn)).length
    return `<div style="display:flex;align-items:center"><span class="tool-ic" style="width:72px;height:72px;border-radius:18px;background:var(--card);box-shadow:0 8px 24px rgba(0,0,0,.12);z-index:1">${icon.claude(36)}</span>
      <span class="tool-ic" style="width:62px;height:62px;border-radius:16px;background:var(--card);margin-left:-8px;transform:rotate(8deg);opacity:${s.tools.codex?.installed ? 1 : .55}">${icon.codex(30)}</span></div>
      <div class="small">${count} of 2 tools ready</div>`
  }
  if (n === 3) {
    return `<svg width="180" height="140" viewBox="0 0 180 140" fill="none" stroke="currentColor" stroke-width="2.4" aria-hidden="true"><rect x="2" y="2" width="176" height="136" rx="10"/>
      <rect x="14" y="14" width="152" height="8" rx="2" fill="currentColor" opacity=".15" stroke="none"/><rect x="14" y="34" width="152" height="52" rx="4" fill="currentColor" opacity=".15" stroke="none"/>
      <rect x="24" y="44" width="40" height="32" rx="2" fill="currentColor" stroke="none"/><rect x="70" y="44" width="36" height="32" rx="2" fill="var(--bg)" stroke="none"/><rect x="112" y="44" width="36" height="32" rx="2" fill="var(--bg)" stroke="none"/>
      <rect x="14" y="98" width="72" height="26" rx="3" fill="currentColor" opacity=".15" stroke="none"/><rect x="94" y="98" width="72" height="26" rx="3" fill="currentColor" opacity=".15" stroke="none"/></svg>
      <div class="small">Only what each website asks for</div>`
  }
  if (n === 'pair') {
    const pair = s.pairs[0]
    return `<span class="logo" style="width:72px;height:72px;border-radius:50%;background:var(--btn);color:var(--btn-ink)">${icon.link()}</span>
      <span class="badge" style="background:var(--card);border:1px solid var(--line);color:var(--ink);font-weight:600">${esc(pair.display)}</span>`
  }
  return `<span class="logo" style="width:72px;height:72px;border-radius:20px">${icon.mark(44)}</span><div class="small">Pontra lives in your ${computerWord === 'Mac' ? 'menu bar' : 'system tray'}</div>`
}

function toolRow(tool, s) {
  const status = s.tools[tool]
  const accounts = s.accounts.filter((a) => a.tool === tool)
  const signedIn = accounts.filter((a) => a.signedIn)
  let detail
  let action
  if (busy[tool] === 'install') {
    detail = `<div class="log" data-log="${tool}">${esc((logs[tool] ?? ['Downloading…']).join('\n'))}</div>`
    action = '<span class="spin"></span>'
  } else if (busy[tool] === 'signin') {
    detail = '<div class="small">Finish signing in in your browser…</div>'
    action = '<span class="spin"></span>'
  } else if (!status?.installed) {
    detail = `<div class="small">${tool === 'codex' ? 'Install it to use GPT models too' : 'Install it to use Claude models'}</div>`
    action = `<button class="btn" data-act="install" data-tool="${tool}">Install</button>`
  } else if (!signedIn.length) {
    detail = `<div class="small">${esc(status.version ?? '')} · not signed in</div>`
    action = `<button class="btn" data-act="signin" data-tool="${tool}">Sign in</button>`
  } else {
    const a = signedIn[0]
    const models = a.models.map((m) => m.label).slice(0, 3).join(', ')
    detail = `<div class="small ellipsis">${esc([status.version, a.email, a.plan].filter(Boolean).join(' · '))}</div>${models ? `<div class="small ellipsis">${esc(models)}</div>` : ''}`
    action = '<span class="badge ok">Ready</span>'
  }
  return `<div class="tool"><span class="tool-ic">${toolIcon(tool, 20)}</span><div class="grow"><div style="font-weight:600">${toolName(tool)}</div>${detail}${errors[tool] ? `<div class="error">${esc(errors[tool])}</div>` : ''}</div>${action}</div>`
}

function main(s) {
  if (step === 1) {
    return `<h1 class="h1">Use your own AI on any website</h1>
      <p class="p">Websites that work with Pontra can use the Claude Code or Codex already on this ${computerWord}.</p>
      <ul class="check" style="margin-top:6px">
        ${['No AI credits to buy on each website', `Your AI login stays on this ${computerWord}`, 'You choose what each website can do', 'Nothing goes through a Pontra server'].map((t) => `<li><span style="color:var(--teal-ink)">${icon.check()}</span>${t}</li>`).join('')}
      </ul>
      <p class="small" style="margin-top:auto">One app for every website. Each one asks you first.</p>`
  }
  if (step === 2) {
    return `<h1 class="h1">AI tools on this ${computerWord}</h1>
      <p class="p">Pontra makes the tools it finds available to the websites you approve. You can add more accounts later.</p>
      <div style="display:grid;gap:8px;margin-top:4px">${toolRow('claude', s)}${toolRow('codex', s)}</div>
      ${!ready(s) ? `<p class="small" style="margin-top:auto">Install or sign in to at least one to continue.</p>` : ''}`
  }
  if (step === 3) {
    return `<h1 class="h1">You stay in control</h1>
      <p class="p">Each website asks for what it needs. You approve it, and the AI does nothing more.</p>
      <div class="cols" style="margin-top:4px">
        <div><div class="label" style="margin-top:0">It can</div><ul class="check">${['Only what you approved for each website', 'Show you every step as it works'].map((t) => `<li><span style="color:var(--teal-ink)">${icon.check()}</span>${t}</li>`).join('')}</ul></div>
        <div><div class="label" style="margin-top:0">It can’t</div><ul class="check">${['Open your files or run commands', 'Browse the web or use your other tools', 'Read your CLAUDE.md, AGENTS.md or settings'].map((t) => `<li><span style="color:var(--ink-3)">${icon.x()}</span>${t}</li>`).join('')}</ul></div>
      </div>
      <p class="small">Websites reach Pontra at 127.0.0.1, on this ${computerWord} only. Your browser may ask to let a website do that: allow it for websites you use with Pontra.</p>
      <label class="field" style="margin-top:auto;cursor:pointer"><span>Open Pontra when I log in</span><input class="toggle" type="checkbox" data-act="login" ${s.settings.openAtLogin ? 'checked' : ''}></label>`
  }
  if (step === 'pair') {
    const pair = s.pairs[0]
    return `<h1 class="h1">${esc(pairTitle(pair))}</h1><p class="p">${esc(pairLead(pair))}</p>
      ${pair.code ? `<div style="display:flex">${codeDigits(pair.code)}</div>` : ''}
      <div style="display:grid;gap:8px" data-pair-id="${esc(pair.id)}">${pairControls(pair, s)}</div>
      <p class="small">It can’t open files or run commands on this ${computerWord}. You can change this any time.</p>`
  }
  return `<h1 class="h1">You’re set</h1>
    <p class="p">Pontra runs in your ${computerWord === 'Mac' ? 'menu bar' : 'system tray'}. To use it:</p>
    <ol class="p" style="padding-left:18px;margin:0;display:grid;gap:6px">
      <li>Open a website that works with Pontra.</li>
      <li>Click its <b>Connect</b> button.</li>
      <li>Pontra shows a code. Approve if it matches the website’s.</li>
    </ol>`
}

function footer(s) {
  const n = step === 'pair' ? 4 : step
  const dots = [1, 2, 3, 4].map((i) => `<i class="${i === n ? 'on' : ''}"></i>`).join('')
  let back = step > 1 && step !== 'pair' ? '<button class="btn ghost" data-act="back">Back<span class="kbd">esc</span></button>' : ''
  let primary
  if (step === 'pair') {
    back = '<button class="btn ghost" data-act="reject">Reject<span class="kbd">esc</span></button>'
    primary = `<button class="btn primary" data-act="approve">Approve<span class="kbd" style="background:none;border-color:rgba(255,255,255,.3);color:inherit">↵</span></button>`
  } else {
    const label = { 1: 'Get started', 2: 'Continue', 3: 'Continue', 4: 'Done' }[step]
    const disabled = step === 2 && !ready(s)
    primary = `<button class="btn primary" data-act="next" ${disabled ? 'disabled' : ''}>${label}<span class="kbd" style="background:none;border-color:rgba(255,255,255,.3);color:inherit">↵</span></button>`
  }
  return `<div class="ob-foot" data-tauri-drag-region>
    <span class="brand" style="font-size:13px"><span class="logo" style="width:20px;height:20px">${icon.mark(14)}</span>pontra</span><span class="sep"></span>
    <span class="ob-dots">${dots}</span><span class="small">Step ${n} of 4</span>
    <span class="grow" data-tauri-drag-region></span>${error ? `<span class="error ellipsis" style="max-width:220px">${esc(error)}</span>` : ''}${back}${primary}</div>`
}

function render() {
  const s = current()
  if (!s) return
  // A website asking to connect takes over the last step.
  if (s.pairs.length && step >= 3) step = 'pair'
  if (step === 'pair' && !s.pairs.length) step = 4
  if (step === 'pair' && !s.pairs[0].viewing) invoke('view_pair', { id: s.pairs[0].id })
  root.innerHTML = `<div class="ob"><div class="ob-art" data-tauri-drag-region style="color:var(--ink)">${art(step, s)}</div><div class="ob-main st">${main(s)}</div>${footer(s)}</div>`
}

async function act(name, el) {
  const s = current()
  error = ''
  try {
    if (name === 'next') {
      if (step === 4) return finish()
      step += 1
    } else if (name === 'back') {
      step = Math.max(1, step - 1)
    } else if (name === 'install') {
      const tool = el.dataset.tool
      busy[tool] = 'install'
      errors[tool] = ''
      render()
      try { await invoke('install_tool', { tool }) } catch (e) { errors[tool] = String(e) }
      delete busy[tool]
    } else if (name === 'signin') {
      const tool = el.dataset.tool
      busy[tool] = 'signin'
      errors[tool] = ''
      render()
      const existing = s.accounts.find((a) => a.tool === tool)
      try {
        if (existing) await invoke('sign_in', { accountId: existing.id })
        else await invoke('add_account', { tool, label: 'Personal' })
      } catch (e) { errors[tool] = String(e) }
      delete busy[tool]
    } else if (name === 'login') {
      await invoke('update_settings', { patch: { openAtLogin: el.checked } })
    } else if (name === 'approve') {
      await approve(s.pairs[0])
      step = 4
    } else if (name === 'reject') {
      await invoke('reject_pair', { id: s.pairs[0].id })
      step = 4
    }
  } catch (e) {
    error = String(e)
  }
  await refresh()
}

async function finish() {
  await invoke('update_settings', { patch: { onboarded: true } })
  await invoke('open_window', { name: 'popover' })
}

root.addEventListener('click', (e) => {
  const el = e.target.closest('[data-act]')
  if (el && !el.disabled && el.type !== 'checkbox') act(el.dataset.act, el)
})
root.addEventListener('change', (e) => {
  if (e.target.dataset.act === 'login') act('login', e.target)
})
wirePairControls(root, render)
document.addEventListener('keydown', (e) => {
  if (e.target.matches('input, select, textarea')) return
  if (e.key === 'Enter') root.querySelector('[data-act="next"]:not([disabled]), [data-act="approve"]')?.click()
  if (e.key === 'Escape') root.querySelector('[data-act="back"], [data-act="reject"]')?.click()
})
onSnapshot(render)
refresh()
// Tools may get installed or signed in outside Pontra while this is open.
setInterval(() => { if (step === 2 && !Object.keys(busy).length) invoke('refresh_tools').then(refresh) }, 8000)
