// The first-run window, centered like a launcher, as on the canvas: welcome,
// AI tools (install, sign in), safety, then approve a website or finish.
import {
  invoke, listen, onSnapshot, current, refresh, esc, icon, toolName, codeDigits, pairTitle, pairLead,
  pairControls, wirePairControls, approve, armed, computerWord,
} from './common.js'

const root = document.getElementById('app')
let step = Number(new URLSearchParams(location.search).get('step')) || 1
let sub = null // on step 2: { kind: 'install' | 'signin', tool, phase, waiting }
let errors = {}
let error = ''
let connected = null // the website approved here, for the last step

const word = computerWord
const trayWord = word === 'Mac' ? 'menu bar' : 'system tray'
const ready = (s) => s.accounts.some((a) => a.signedIn)
const vendor = (tool) => (tool === 'codex' ? 'OpenAI' : 'Anthropic')
const site = (tool) => (tool === 'codex' ? 'chatgpt.com' : 'claude.ai')

listen('install-progress', ({ tool }) => {
  if (sub?.kind === 'install' && sub.tool === tool && sub.phase < 1) { sub.phase = 1; render() }
})

const tick = (c = 'var(--teal-ink)') => `<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="${c}" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="flex:none;margin-top:1px"><path d="M3 8.5l3 3 7-7.5"/></svg>`
const cross = '<svg width="16" height="16" viewBox="0 0 16 16" fill="none" stroke="var(--ink-4)" stroke-width="2" stroke-linecap="round" aria-hidden="true" style="flex:none;margin-top:1px"><path d="M4 4l8 8M12 4l-8 8"/></svg>'
const spinner = '<svg class="spinsvg" width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true" style="flex:none;margin-top:1px"><circle cx="8" cy="8" r="6" stroke="var(--line-2)" stroke-width="2"/><path d="M8 2a6 6 0 016 6" stroke="var(--teal)" stroke-width="2" stroke-linecap="round"/></svg>'
const todo = '<span style="flex:none;width:16px;height:16px;border-radius:8px;border:2px solid var(--line-2);margin-top:1px"></span>'
const lines = (items) => `<div class="obrows">${items.map(([ic, t]) => `<div class="obrow">${ic}<span>${t}</span></div>`).join('')}</div>`

// ----- left side ---------------------------------------------------------------

function art(s) {
  if (step === 1) {
    const mark = icon.mark(100, 'var(--teal)').replace(/<\/?svg[^>]*>/g, '')
    return `<svg width="232" height="120" viewBox="0 0 232 120" role="img" aria-label="Your ${word}, linked to several websites" style="color:var(--ink)">
      <rect x="8" y="34" width="70" height="46" rx="5" fill="var(--bg)" stroke="currentColor" stroke-width="3.5"/><path d="M0 88h86" stroke="currentColor" stroke-width="5" stroke-linecap="round"/>
      <g transform="translate(28 43) scale(.3)">${mark}</g>
      <path class="flow" d="M94 57 C120 57 124 20 150 20" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="3 6" stroke-linecap="round"/>
      <path class="flow" d="M94 57h56" stroke="currentColor" stroke-width="1.5" stroke-dasharray="3 6" stroke-linecap="round"/>
      <path class="flow" d="M94 57 C120 57 124 96 150 96" fill="none" stroke="currentColor" stroke-width="1.5" stroke-dasharray="3 6" stroke-linecap="round"/>
      ${[4, 41, 78].map((y, i) => `<rect x="156" y="${y}" width="72" height="32" rx="6" fill="currentColor"/><rect x="163" y="${y + 7}" width="40" height="5" rx="2" fill="var(--bg)"/><rect ${i === 1 ? 'class="grow"' : ''} x="163" y="${y + 16}" width="58" height="9" rx="2" fill="${i === 1 ? 'var(--teal)' : 'var(--bg)'}" ${i === 1 ? '' : 'opacity=".5"'}/>`).join('')}
    </svg><span class="small center">One ${word}, every website you approve</span>`
  }
  if (step === 2 && sub?.kind === 'install') {
    const pct = [0.25, 0.62, 0.9][sub.phase] ?? 1
    return `<span style="position:relative;width:112px;height:112px;display:flex;align-items:center;justify-content:center">
      <svg width="112" height="112" viewBox="0 0 112 112" style="position:absolute;inset:0" aria-hidden="true"><circle cx="56" cy="56" r="50" fill="none" stroke="var(--line-2)" stroke-width="4"/><circle cx="56" cy="56" r="50" fill="none" stroke="var(--teal)" stroke-width="4" stroke-linecap="round" stroke-dasharray="${Math.round(314 * pct)} 315" transform="rotate(-90 56 56)" style="transition:stroke-dasharray .5s"/></svg>
      <span class="tile">${sub.tool === 'codex' ? icon.codex(30) : icon.claude(34)}</span></span>
      <span class="small center">${['Downloading', 'Installing', 'Checking'][sub.phase] ?? 'Done'}</span>`
  }
  if (step === 2 && sub?.kind === 'signin') {
    return `<div style="width:210px;border-radius:12px;background:var(--card);border:1px solid var(--line-2);box-shadow:0 10px 24px rgba(24,32,44,.12);overflow:hidden">
      <div style="height:26px;display:flex;align-items:center;gap:5px;padding:0 10px;background:var(--panel);border-bottom:1px solid var(--line)"><span class="dot" style="background:var(--line-2)"></span><span class="dot" style="background:var(--line-2)"></span><span style="flex:1;margin-left:8px;height:14px;border-radius:7px;background:var(--card);font-size:9px;color:var(--ink-2);display:flex;align-items:center;justify-content:center">${site(sub.tool)}</span></div>
      <div style="padding:20px 18px;display:flex;flex-direction:column;align-items:center;gap:10px">${sub.tool === 'codex' ? icon.codex(28) : icon.claude(28)}<span style="width:120px;height:8px;border-radius:4px;background:var(--line-2)"></span><span style="width:150px;height:24px;border-radius:6px;border:1px solid var(--line-2)"></span><span style="width:150px;height:24px;border-radius:6px;background:var(--btn)"></span></div></div>
      <span class="small center">Opens in your browser</span>`
  }
  if (step === 2) {
    const count = ['claude', 'codex'].filter((t) => s.accounts.some((a) => a.tool === t && a.signedIn)).length
    const on = (t) => s.accounts.some((a) => a.tool === t && a.signedIn)
    const none = !s.tools.claude?.installed && !s.tools.codex?.installed
    if (none) {
      return `<span style="display:flex;gap:12px"><span class="tile" style="opacity:.55;box-shadow:none">${icon.claude(34)}</span><span class="tile" style="opacity:.55;box-shadow:none">${icon.codex(30)}</span></span><span class="small center">No AI tools found on this ${word}</span>`
    }
    return `<span style="display:flex;align-items:center"><span class="tile" style="position:relative;z-index:1;opacity:${on('claude') ? 1 : .55}">${icon.claude(34)}</span><span class="tile" style="margin-left:-14px;transform:rotate(6deg);opacity:${on('codex') ? 1 : .55}">${icon.codex(30)}</span></span>
      <span class="small center">${count} of 2 tools ready</span>`
  }
  if (step === 3) {
    return `<svg width="200" height="150" viewBox="0 0 200 150" role="img" aria-label="The AI can change only the part of a page a website allows">
      <rect x="10" y="6" width="180" height="138" rx="10" fill="var(--card)" stroke="var(--ink)" stroke-width="2"/><rect x="24" y="20" width="152" height="10" rx="3" fill="var(--line-2)"/>
      <rect x="24" y="40" width="152" height="54" rx="6" fill="var(--teal)" opacity=".14"/><rect x="24" y="40" width="152" height="54" rx="6" fill="none" stroke="var(--teal)" stroke-width="2" stroke-dasharray="5 4"/>
      <rect class="grow" x="36" y="52" width="40" height="30" rx="3" fill="var(--teal)"/><rect x="82" y="52" width="40" height="30" rx="3" fill="var(--card)"/><rect x="128" y="52" width="36" height="30" rx="3" fill="var(--card)"/>
      <rect x="24" y="104" width="72" height="28" rx="4" fill="var(--line-2)"/><rect x="104" y="104" width="72" height="28" rx="4" fill="var(--line-2)"/></svg>
      <span class="small center">Only what each website asks for</span>`
  }
  if (step === 'pair') {
    const pair = s.pairs[0]
    return `<span style="width:72px;height:72px;border-radius:36px;background:var(--btn);color:var(--btn-ink);display:flex;align-items:center;justify-content:center">${icon.link()}</span>
      <span style="background:var(--card);border:1px solid var(--line);border-radius:6px;padding:3px 9px;font-size:12px;font-weight:600">${esc(pair.display)}</span>`
  }
  return `<span class="halo"><span><svg width="34" height="34" viewBox="0 0 24 24" fill="none" stroke="#fff" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path class="draw" d="M5 12.5l4.5 4.5L19 7"/></svg></span></span>
    <span class="small center">${connected ? 'Connected' : 'Ready'}</span>`
}

// ----- right side ---------------------------------------------------------------

const title = (h, p) => `<div style="display:flex;flex-direction:column;gap:8px"><h1 class="h1">${h}</h1>${p ? `<p class="p" style="font-size:14px;line-height:1.5">${p}</p>` : ''}</div>`

function toolCard(tool, s) {
  const status = s.tools[tool]
  const signedIn = s.accounts.filter((a) => a.tool === tool && a.signedIn)
  let detail
  let action
  if (!status?.installed) {
    detail = `<div class="small">Free to install · needs a ${tool === 'codex' ? 'ChatGPT' : 'Claude'} plan</div>`
    action = `<button class="btn sm" data-act="install" data-tool="${tool}">Install</button>`
  } else if (!signedIn.length) {
    detail = `<div class="small">${esc(status.version ?? '')} · not signed in</div>`
    action = `<button class="btn sm" data-act="signin-open" data-tool="${tool}">Sign in</button>`
  } else {
    const a = signedIn[0]
    const models = a.models.filter((m) => m.id !== 'default').map((m) => m.label || m.id).slice(0, 3).join(', ')
    detail = `<div class="small ellipsis">${esc([status.version, a.email, a.plan].filter(Boolean).join(' · '))}</div>${models ? `<div class="small ellipsis">${esc(models)}</div>` : ''}`
    action = '<span class="badge ok">Ready</span>'
  }
  return `<div class="tool"><span class="tool-ic" style="background:var(--card);border:1px solid var(--line)">${tool === 'codex' ? icon.codex(20) : icon.claude(20)}</span><div class="grow"><div style="font-weight:600">${toolName(tool)}</div>${detail}${errors[tool] ? `<div class="error">${esc(errors[tool])}</div>` : ''}</div>${action}</div>`
}

function main(s) {
  if (step === 1) {
    return `${title('Use your own AI on any website', `Websites that work with Pontra can use the Claude Code or Codex already on this ${word}.`)}
      ${lines(['No AI credits to buy on each website', `Your AI login stays on this ${word}`, 'You choose what each website can do', 'Nothing goes through a Pontra server'].map((t) => [tick(), t]))}
      <span class="small" style="margin-top:auto">One app for every website. Each one asks you first.</span>`
  }
  if (step === 2 && sub?.kind === 'install') {
    const pct = [25, 62, 90][sub.phase] ?? 100
    const state = (i) => (sub.phase > i ? tick('var(--ok)') : sub.phase === i ? spinner : todo)
    return `${title(`Installing ${toolName(sub.tool)}`, `Using the official installer from ${vendor(sub.tool)}.`)}
      <div class="bar6"><div style="width:${pct}%"></div></div>
      ${lines([[state(0), 'Download the official installer'], [state(1), `Install ${toolName(sub.tool)}`], [state(2), sub.phase >= 2 ? 'Check that it runs' : '<span style="color:var(--ink-3)">Check that it runs</span>']])}
      ${errors[sub.tool] ? `<div class="error">${esc(errors[sub.tool])}</div>` : ''}`
  }
  if (step === 2 && sub?.kind === 'signin') {
    const name = sub.tool === 'codex' ? 'ChatGPT' : 'Claude'
    return `${title(`Sign in to ${name}`, `Your browser opens ${site(sub.tool)}. Your login stays in ${toolName(sub.tool)}. Websites never see it.`)}
      <ol class="num teal"><li><i>1</i><span>Sign in on ${site(sub.tool)} with email, Google or your company’s SSO</span></li><li><i>2</i><span>Come back here. Pontra sees it on its own.</span></li></ol>
      ${sub.waiting ? `<span class="small" style="display:flex;align-items:center;gap:8px">${spinner}Waiting for you to finish in your browser…</span>` : ''}
      ${errors[sub.tool] ? `<div class="error">${esc(errors[sub.tool])}</div>` : ''}`
  }
  if (step === 2) {
    const none = !s.tools.claude?.installed && !s.tools.codex?.installed
    if (none) {
      return `${title('Install an AI tool', 'Pontra needs Claude Code or Codex. We can install the official app for you.')}
        <div style="display:grid;gap:8px">${toolCard('claude', s)}${toolCard('codex', s)}</div>
        <span class="small">Downloads come straight from Anthropic and OpenAI. Nothing else on your ${word} changes.</span>`
    }
    return `${title(`AI tools on this ${word}`, 'Pontra makes every tool it finds available to the websites you approve.')}
      <div style="display:grid;gap:8px">${toolCard('claude', s)}${toolCard('codex', s)}</div>
      ${!ready(s) ? `<span class="small" style="margin-top:auto">Sign in to at least one to continue.</span>` : ''}`
  }
  if (step === 3) {
    return `${title('You stay in control', 'Each website asks for what it needs. You approve it, and the AI does nothing more.')}
      <div class="cols">
        <div style="display:flex;flex-direction:column;gap:8px"><span class="label" style="margin:0">It can</span>${lines(['Only what you approved for each website', 'Show you every change as it works'].map((t) => [tick(), t]))}</div>
        <div style="display:flex;flex-direction:column;gap:8px"><span class="label" style="margin:0">It can’t</span>${lines(['Open your files or run commands', 'Browse the web or use your other tools', 'Read your CLAUDE.md, AGENTS.md or settings'].map((t) => [cross, t]))}</div>
      </div>
      <span class="small">Websites reach Pontra at 127.0.0.1, on this ${word} only. If your browser asks to let a website do that, allow it for websites you use with Pontra.</span>
      <label class="fgroup frow" style="margin-top:auto;cursor:pointer;border-radius:10px"><span>Open Pontra when I log in</span><input class="toggle" type="checkbox" data-act="login" ${s.settings.openAtLogin ? 'checked' : ''}></label>`
  }
  if (step === 'pair') {
    const pair = s.pairs[0]
    return `${title(esc(pairTitle(pair)), esc(pairLead(pair)))}
      ${pair.code ? `<div style="display:flex">${codeDigits(pair.code)}</div>` : ''}
      <div style="display:grid;gap:10px" data-pair-id="${esc(pair.id)}">${pairControls(pair, s, 'onboarding')}</div>
      <span class="small">It can’t open files or run commands on this ${word}. You can change this any time.</span>`
  }
  const lead = connected
    ? `${esc(connected)} is connected. Use AI on the website and watch it work here.`
    : 'Open a website that works with Pontra and click its Connect button. Pontra asks you here first.'
  return `${title('You’re set', lead)}
    <div class="tool" style="gap:12px"><span style="flex:none;display:flex;align-items:center;gap:10px;height:28px;padding:0 10px;border-radius:8px;background:var(--panel);font-size:12px"><span style="display:flex;align-items:center;height:20px;padding:0 7px;border-radius:10px;background:var(--line-2)">${icon.mark(15, 'currentColor')}</span>${new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' })}</span>
      <span class="p" style="font-size:13px">Pontra lives in the ${trayWord}. Click it any time to see what is running.</span></div>`
}

// ----- footer ---------------------------------------------------------------

const kc = (k) => `<span class="kc">${k}</span>`
function footer(s) {
  const brand = `<span class="brand" style="font-size:14px"><span class="logo">${icon.mark(15)}</span>pontra</span><span class="sep"></span>`
  if (step === 4) {
    return `<div class="ob-foot" data-tauri-drag-region>${brand}<span class="small" style="color:var(--ok);font-weight:600">Setup complete</span>
      <span class="grow" data-tauri-drag-region></span><button class="obtn" data-act="next">Done${kc('↵')}</button></div>`
  }
  const n = step === 'pair' ? 4 : step
  const dots = [1, 2, 3, 4].map((i) => `<i class="${i === n ? 'on' : i < n ? 'done' : ''}"></i>`).join('')
  let back = ''
  let primary
  if (step === 'pair') {
    back = `<button class="obgh" data-act="reject">Reject${kc('esc')}</button>`
    primary = `<button class="obtn" data-act="approve" ${armed(s.pairs[0].id, render) ? '' : 'disabled'}>Approve${kc('↵')}</button>`
  } else if (step === 2 && sub?.kind === 'install') {
    primary = `<button class="obtn" disabled>Installing…${kc('↵')}</button>`
  } else if (step === 2 && sub?.kind === 'signin') {
    back = `<button class="obgh" data-act="back">Back${kc('esc')}</button>`
    primary = `<button class="obtn" data-act="signin" ${sub.waiting ? 'disabled' : ''}>Sign in${kc('↵')}</button>`
  } else {
    if (step > 1) back = `<button class="obgh" data-act="back">Back${kc('esc')}</button>`
    const none = step === 2 && !s.tools.claude?.installed && !s.tools.codex?.installed
    const label = { 1: 'Get started', 2: none ? 'Check again' : 'Continue', 3: 'Continue' }[step]
    const disabled = step === 2 && !none && !ready(s)
    primary = `<button class="obtn" data-act="${none ? 'recheck' : 'next'}" ${disabled ? 'disabled' : ''}>${label}${kc('↵')}</button>`
  }
  return `<div class="ob-foot" data-tauri-drag-region>${brand}
    <span class="ob-dots">${dots}</span><span class="small">Step ${n} of 4</span>
    <span class="grow" data-tauri-drag-region></span>${error ? `<span class="error ellipsis" style="max-width:220px">${esc(error)}</span>` : ''}${back}${primary}</div>`
}

function render() {
  const s = current()
  if (!s) return
  // A website asking to connect takes over after the AI tools step.
  if (s.pairs.length && (step === 3 || step === 4)) step = 'pair'
  if (step === 'pair' && !s.pairs.length) step = 4
  if (step === 'pair' && !s.pairs[0].viewing) invoke('view_pair', { id: s.pairs[0].id })
  root.innerHTML = `<div class="ob"><div class="ob-art" data-tauri-drag-region>${art(s)}</div><div class="ob-main st ${step === 'pair' ? 'tight' : ''}">${main(s)}</div>${footer(s)}</div>`
}

async function act(name, el) {
  const s = current()
  error = ''
  try {
    if (name === 'next') {
      if (step === 4) return finish()
      step += 1
    } else if (name === 'back') {
      if (sub) sub = null
      else step = Math.max(1, step - 1)
    } else if (name === 'recheck') {
      await invoke('refresh_tools')
    } else if (name === 'install') {
      const tool = el.dataset.tool
      sub = { kind: 'install', tool, phase: 0 }
      errors[tool] = ''
      render()
      try {
        await invoke('install_tool', { tool })
        sub.phase = 2
        render()
        await invoke('refresh_tools')
        await refresh()
        const after = current()
        // Installed: sign in next, unless an existing login came with it.
        sub = after.tools[tool]?.installed && !after.accounts.some((a) => a.tool === tool && a.signedIn) ? { kind: 'signin', tool } : null
      } catch (e) {
        errors[tool] = String(e)
        sub = null
      }
    } else if (name === 'signin-open') {
      sub = { kind: 'signin', tool: el.dataset.tool }
      errors[sub.tool] = ''
    } else if (name === 'signin') {
      const tool = sub.tool
      sub.waiting = true
      render()
      const existing = s.accounts.find((a) => a.tool === tool)
      try {
        if (existing) await invoke('sign_in', { accountId: existing.id })
        else await invoke('add_account', { tool, label: tool === 'codex' ? 'Codex' : 'Claude' })
        sub = null
      } catch (e) {
        errors[tool] = String(e)
        if (sub) sub.waiting = false
      }
    } else if (name === 'login') {
      await invoke('update_settings', { patch: { openAtLogin: el.checked } })
    } else if (name === 'approve') {
      const pair = s.pairs[0]
      await approve(pair)
      connected = pair.display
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
  if (e.key === 'Enter') root.querySelector('.obtn:not([disabled])')?.click()
  if (e.key === 'Escape') root.querySelector('[data-act="back"], [data-act="reject"]')?.click()
})
onSnapshot(render)
refresh()
// Tools may get installed or signed in outside Pontra while this is open.
setInterval(() => { if (step === 2 && !sub) invoke('refresh_tools').then(refresh) }, 8000)
