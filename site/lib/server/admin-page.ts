/** The reviewers' page. It asks for the admin token and calls /admin/api. */
export const ADMIN_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<meta name="robots" content="noindex">
<title>Pontra · Review</title>
<style>
:root{--bg:#0e1110;--bg2:#151a19;--card:#1a201f;--deep:#0a0d0c;--ink:#f2f4f3;--ink2:#c9cfcd;--muted:#9aa4a1;--faint:#7f8a87;--a:#2fb3a6;--a2:#5fd0c4;--line:rgba(255,255,255,.08);--line2:rgba(255,255,255,.14);--red:#f87171;--amber:#fbbf24}
*{box-sizing:border-box}
body{margin:0;background:var(--bg) radial-gradient(900px 520px at 80% -10%,rgba(47,179,166,.12),transparent 70%) no-repeat;color:var(--ink);font:15px/1.5 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",sans-serif;min-height:100vh}
button,input,select,textarea{font:inherit;color:inherit}
.wrap{max-width:1100px;margin:0 auto;padding:28px 32px 80px}
header{display:flex;align-items:center;gap:14px;margin-bottom:28px}
header b{font-size:18px;letter-spacing:-.01em}
header .sub{color:var(--faint);font-size:14px}
nav{display:flex;gap:6px;margin-left:auto}
nav button{background:none;border:1px solid var(--line2);border-radius:17px;height:34px;padding:0 14px;font-size:13.5px;font-weight:600;color:var(--ink2);cursor:pointer}
nav button.on{background:var(--ink);color:#111;border-color:var(--ink)}
nav .n{opacity:.6;margin-left:4px}
.card{background:var(--card);border:1px solid var(--line);border-radius:16px;padding:20px 22px;margin-bottom:14px}
.row{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
.dom{font:600 15px/1.3 "JetBrains Mono",ui-monospace,monospace}
.muted{color:var(--muted)}.faint{color:var(--faint);font-size:13px}
.pill{display:inline-flex;align-items:center;height:22px;padding:0 9px;border-radius:11px;font-size:12px;font-weight:600}
.p-red{background:rgba(220,38,38,.14);color:var(--red)}.p-amber{background:rgba(245,158,11,.14);color:var(--amber)}.p-teal{background:rgba(47,179,166,.14);color:var(--a2)}.p-grey{background:rgba(255,255,255,.06);color:var(--ink2)}
.btn{height:36px;padding:0 16px;border-radius:18px;border:1px solid var(--line2);background:none;font-size:13.5px;font-weight:600;cursor:pointer;color:var(--ink2)}
.btn.pri{background:var(--ink);color:#111;border-color:var(--ink)}
.btn.danger{border-color:rgba(248,113,113,.4);color:var(--red)}
.btn:disabled{opacity:.5;cursor:default}
.report{border-top:1px solid var(--line);padding:12px 0 2px;margin-top:12px}
.note{white-space:pre-wrap;color:var(--ink2);margin:4px 0}
details summary{cursor:pointer;color:var(--a2);font-size:13px;font-weight:600}
pre{background:var(--deep);border:1px solid var(--line);border-radius:10px;padding:10px 12px;white-space:pre-wrap;font:12.5px/1.5 "JetBrains Mono",ui-monospace,monospace;color:var(--ink2);max-height:280px;overflow:auto}
.form{display:grid;gap:10px;margin-top:14px;padding-top:14px;border-top:1px dashed var(--line2)}
input,select,textarea{background:var(--deep);border:1px solid var(--line2);border-radius:10px;padding:9px 12px;width:100%}
textarea{min-height:70px;resize:vertical}
label{font-size:13px;font-weight:600;color:var(--muted);display:grid;gap:5px}
.empty{text-align:center;color:var(--faint);padding:60px 0;border:1px dashed var(--line2);border-radius:16px}
.err{color:var(--red);font-size:13.5px}
.login{max-width:380px;margin:18vh auto 0;display:grid;gap:12px}
.toolbar{display:flex;gap:10px;margin-bottom:16px;align-items:center}
.toolbar input{max-width:300px}
</style>
</head>
<body>
<div class="wrap" id="app"></div>
<script>
const app = document.getElementById('app')
const REASONS = { impersonation: 'Pretending to be someone else', misuse: "Misusing people's AI", overreach: 'Asking for more than it needs', other: 'Breaking the rules another way' }
let token = sessionStorage.getItem('pontra-admin') || ''
let tab = location.hash.slice(1) || 'reports', data = {}, counts = {}, error = '', blockForm = null

const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]))
const when = ms => ms ? new Date(ms).toLocaleString(undefined, { dateStyle: 'medium', timeStyle: 'short' }) : ''

async function api(path, body) {
  const r = await fetch('/admin/api/' + path, {
    method: body ? 'POST' : 'GET',
    headers: { Authorization: 'Bearer ' + token, ...(body ? { 'Content-Type': 'application/json' } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  })
  const json = await r.json().catch(() => ({}))
  if (r.status === 401) { token = ''; sessionStorage.removeItem('pontra-admin'); render(); throw new Error(json.error) }
  if (!r.ok) throw new Error(json.error || 'Request failed (' + r.status + ')')
  return json
}

async function load() {
  error = ''
  try {
    const [reports, appeals, blocks] = await Promise.all([api('reports'), api('appeals'), api('blocks')])
    data = { reports: reports.groups, appeals: appeals.items, blocks: blocks.items, listVersion: blocks.listVersion }
    counts = { reports: reports.groups.length, appeals: appeals.items.length, blocks: blocks.items.filter(b => b.status === 'blocked').length }
  } catch (e) { error = e.message }
  render()
}

function render() {
  if (!token) {
    app.innerHTML = \`<form class="login" data-form="login"><b style="font-size:20px">Pontra review</b><span class="muted">Paste the admin token.</span>
      <input type="password" name="token" autocomplete="current-password" autofocus><button class="btn pri">Sign in</button></form>\`
    return
  }
  const tabs = [['reports', 'Reports'], ['appeals', 'Appeals'], ['blocks', 'Blocked']]
  app.innerHTML = \`<header><b>Pontra review</b><span class="sub">List version \${esc(data.listVersion ?? '…')}</span>
    <nav>\${tabs.map(([k, l]) => \`<button data-tab="\${k}" class="\${tab === k ? 'on' : ''}">\${l}<span class="n">\${counts[k] ?? ''}</span></button>\`).join('')}
    <button data-act="logout">Sign out</button></nav></header>
    \${error ? \`<p class="err">\${esc(error)}</p>\` : ''}
    \${tab === 'reports' ? reportsView() : tab === 'appeals' ? appealsView() : blocksView()}\`
}

function blockFormView(domain, reason) {
  return \`<form class="form" data-form="block" data-domain="\${esc(domain)}">
    <label>Reason<select name="reason">\${Object.entries(REASONS).map(([k, l]) => \`<option value="\${k}" \${k === reason ? 'selected' : ''}>\${l}</option>\`).join('')}</select></label>
    <label>Public sentence (shown on the list)<input name="summary" maxlength="200" required placeholder="What it did, in plain words."></label>
    <div class="row"><button class="btn danger">Block \${esc(domain)}</button><button type="button" class="btn" data-act="cancel-block">Cancel</button></div></form>\`
}

function reportsView() {
  const groups = data.reports || []
  if (!groups.length) return '<div class="empty">No open reports.</div>'
  return groups.map(g => {
    const top = Object.entries(g.reports.reduce((m, r) => (m[r.reason] = (m[r.reason] || 0) + 1, m), {})).sort((a, b) => b[1] - a[1])[0][0]
    return \`<div class="card"><div class="row"><span class="dom">\${esc(g.domain)}</span>
      <span class="pill p-grey">\${g.count} report\${g.count > 1 ? 's' : ''} · \${g.people} \${g.people > 1 ? 'people' : 'person'}</span>
      \${g.blockStatus === 'blocked' ? '<span class="pill p-red">Blocked</span>' : ''}
      <span style="margin-left:auto" class="row">\${g.blockStatus === 'blocked' ? '' : \`<button class="btn danger" data-act="open-block" data-domain="\${esc(g.domain)}" data-reason="\${top}">Block…</button>\`}
      <button class="btn" data-act="dismiss-all" data-domain="\${esc(g.domain)}">Dismiss all</button></span></div>
      \${blockForm === g.domain ? blockFormView(g.domain, top) : ''}
      \${g.reports.map(r => \`<div class="report"><div class="row"><b style="font-size:14px">\${esc(REASONS[r.reason] || r.reason)}</b>
        <span class="faint">\${when(r.createdAt)} · from \${r.source === 'app' ? 'the app' + (r.pontraVersion ? ' ' + esc(r.pontraVersion) : '') : 'the website'}\${r.email ? ' · ' + esc(r.email) : ''}</span>
        <button class="btn" style="margin-left:auto;height:28px" data-act="dismiss" data-id="\${esc(r.id)}">Dismiss</button></div>
        \${r.note ? \`<p class="note">\${esc(r.note)}</p>\` : '<p class="faint">No note.</p>'}
        \${r.lastTask ? \`<details><summary>Their last task on this website</summary><pre>\${esc(JSON.stringify(r.lastTask, null, 2))}</pre></details>\` : ''}</div>\`).join('')}</div>\`
  }).join('')
}

function appealsView() {
  const items = data.appeals || []
  if (!items.length) return '<div class="empty">No appeals waiting.</div>'
  return items.map(a => \`<div class="card"><div class="row"><span class="dom">\${esc(a.domain)}</span><span class="pill p-amber">Under review</span>
      <span class="faint">sent \${when(a.submittedAt)} · ownership via \${esc(a.verifyMethod)} · \${a.reports} report\${a.reports === 1 ? '' : 's'} total</span></div>
    <p class="faint" style="margin:10px 0 0">Blocked \${when(a.block.since)} · \${esc(REASONS[a.block.reason] || a.block.reason)}: \${esc(a.block.summary)}</p>
    <p class="note" style="margin-top:12px">\${esc(a.message)}</p><p class="faint">Reply goes to \${esc(a.email)}</p>
    <form class="form" data-form="decide" data-id="\${esc(a.id)}">
      <label>Reason we give them (if lifted, also shown publicly)<textarea name="reason" required></textarea></label>
      <div class="row"><button class="btn pri" name="lift" value="1">Lift the block</button><button class="btn" name="lift" value="0">Keep it blocked</button></div></form></div>\`).join('')
}

function blocksView() {
  const items = data.blocks || []
  return \`<div class="toolbar"><input placeholder="Block a website, e.g. example.com" data-new-domain><button class="btn danger" data-act="open-block-new">Block…</button></div>
    \${blockForm && !items.some(b => b.domain === blockForm) && !(data.reports || []).some(g => g.domain === blockForm) ? \`<div class="card">\${blockFormView(blockForm, 'misuse')}</div>\` : ''}
    \${items.length ? items.map(b => \`<div class="card"><div class="row"><span class="dom">\${esc(b.domain)}</span>
      \${b.status === 'blocked' ? '<span class="pill p-red">Blocked</span>' : '<span class="pill p-teal">Unblocked</span>'}
      <span class="faint">\${esc(REASONS[b.reason] || b.reason)} · since \${when(b.since)}\${b.unblockedAt ? ' · unblocked ' + when(b.unblockedAt) : ''}</span>
      \${b.status === 'blocked' ? \`<button class="btn" style="margin-left:auto" data-act="unblock" data-domain="\${esc(b.domain)}">Unblock…</button>\` : ''}</div>
      <p class="note">\${esc(b.summary)}</p>\${b.unblockNote ? \`<p class="faint">Unblocked: \${esc(b.unblockNote)}</p>\` : ''}</div>\`).join('') : '<div class="empty">Nothing blocked yet.</div>'}\`
}

document.addEventListener('click', async e => {
  const t = e.target.closest('[data-tab],[data-act]')
  if (!t) return
  if (t.dataset.tab) { tab = t.dataset.tab; blockForm = null; return render() }
  const d = t.dataset
  try {
    switch (d.act) {
      case 'logout': token = ''; sessionStorage.removeItem('pontra-admin'); return render()
      case 'open-block': blockForm = d.domain; return render()
      case 'open-block-new': { const v = document.querySelector('[data-new-domain]').value.trim(); if (v) { blockForm = v; render() } return }
      case 'cancel-block': blockForm = null; return render()
      case 'dismiss': t.disabled = true; await api('reports/' + encodeURIComponent(d.id), { status: 'dismissed' }); break
      case 'dismiss-all': {
        if (!confirm('Dismiss every open report about ' + d.domain + '?')) return
        const g = data.reports.find(g => g.domain === d.domain)
        for (const r of g.reports) await api('reports/' + encodeURIComponent(r.id), { status: 'dismissed' })
        break
      }
      case 'unblock': {
        const note = prompt('Why is ' + d.domain + ' unblocked? (shown publicly)')
        if (!note) return
        await api('blocks/' + encodeURIComponent(d.domain) + '/unblock', { note })
        break
      }
      default: return
    }
    await load()
  } catch (err) { error = err.message; render() }
})

document.addEventListener('submit', async e => {
  const f = e.target
  e.preventDefault()
  const v = Object.fromEntries(new FormData(f))
  try {
    if (f.dataset.form === 'login') { token = v.token.trim(); sessionStorage.setItem('pontra-admin', token); return load() }
    if (f.dataset.form === 'block') {
      await api('blocks', { domain: f.dataset.domain, reason: v.reason, summary: v.summary })
      blockForm = null
    }
    if (f.dataset.form === 'decide') {
      const lift = e.submitter?.value === '1'
      if (!confirm(lift ? 'Lift the block on this website?' : 'Keep this website blocked?')) return
      await api('appeals/' + encodeURIComponent(f.dataset.id) + '/decide', { lift, reason: v.reason })
    }
    await load()
  } catch (err) { error = err.message; render() }
})

token ? load() : render()
</script>
</body>
</html>
`
