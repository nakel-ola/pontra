// Our own dropdown menu (shadcn-style) in place of the system one, for every
// <select> in every window. The <select> stays the source of truth: picking
// an option sets its value and fires a normal `change` event, so the views
// keep listening for `change` as before.

let open = null // { select, key, menu, items, index }

const check = '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12.5l4.5 4.5L19 7.5"/></svg>'
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c])

/** How to find "the same" select again after the view redraws. */
function keyOf(select) {
  const d = select.dataset
  for (const k of ['pair', 'site', 'set', 'm']) if (d[k]) return `[data-${k}="${d[k]}"]`
  return select.getAttribute('aria-label') ? `select[aria-label="${select.getAttribute('aria-label')}"]` : null
}

function close() {
  if (!open) return
  const { menu, select } = open
  open = null
  menu.classList.add('out')
  setTimeout(() => menu.remove(), 120)
  select.isConnected && select.closest('.pick, select')?.focus?.()
  document.dispatchEvent(new CustomEvent('dropdown', { detail: { open: false } }))
}

function choose(i) {
  if (!open) return
  let { select, key } = open
  if (!select.isConnected && key) select = document.querySelector(key) ?? select
  const option = select.options[i]
  close()
  if (!option || option.disabled || select.value === option.value) return
  select.value = option.value
  select.dispatchEvent(new Event('change', { bubbles: true }))
}

function highlight(i) {
  if (!open) return
  const items = open.items
  if (!items.length) return
  i = (i + items.length) % items.length
  let guard = 0
  while (items[i].classList.contains('off') && guard++ < items.length) i = (i + 1) % items.length
  open.index = i
  items.forEach((el, n) => el.classList.toggle('hl', n === i))
  items[i].scrollIntoView({ block: 'nearest' })
}

function show(select) {
  if (select.disabled) return
  close()
  const anchor = select.closest('.pick') ?? select
  const r = anchor.getBoundingClientRect()
  const menu = document.createElement('div')
  menu.className = 'dd'
  menu.setAttribute('role', 'listbox')
  menu.innerHTML = [...select.options]
    .map((o, i) => {
      const icon = o.dataset.icon ? `<span class="dd-ic">${o.dataset.icon}</span>` : ''
      return `<div class="dd-item ${o.disabled ? 'off' : ''} ${o.selected ? 'on' : ''}" role="option" aria-selected="${o.selected}" data-i="${i}">${icon}<span class="dd-t">${esc(o.textContent)}</span>${o.dataset.note ? `<span class="dd-n">${esc(o.dataset.note)}</span>` : ''}<span class="dd-c">${o.selected ? check : ''}</span></div>`
    })
    .join('')
  document.body.appendChild(menu)
  // Below the control when it fits, above otherwise; never off the window.
  const w = Math.max(r.width, menu.offsetWidth, 160)
  const h = menu.offsetHeight
  const below = innerHeight - r.bottom - 8
  const top = below >= h || r.top < h ? r.bottom + 4 : r.top - h - 4
  menu.style.minWidth = `${w}px`
  menu.style.top = `${Math.max(4, top)}px`
  menu.style.left = `${Math.max(4, Math.min(r.right - menu.offsetWidth, innerWidth - menu.offsetWidth - 4))}px`
  menu.dataset.side = top > r.top ? 'bottom' : 'top'
  const items = [...menu.querySelectorAll('.dd-item')]
  open = { select, key: keyOf(select), menu, items, index: select.selectedIndex }
  highlight(Math.max(0, select.selectedIndex))
  menu.addEventListener('mousemove', (e) => {
    const el = e.target.closest('.dd-item')
    if (el && !el.classList.contains('off')) highlight(Number(el.dataset.i))
  })
  menu.addEventListener('mousedown', (e) => e.preventDefault())
  menu.addEventListener('click', (e) => {
    const el = e.target.closest('.dd-item')
    if (el && !el.classList.contains('off')) choose(Number(el.dataset.i))
  })
  document.dispatchEvent(new CustomEvent('dropdown', { detail: { open: true, menu } }))
}

// Open ours instead of the system menu.
document.addEventListener('mousedown', (e) => {
  if (open && !e.target.closest('.dd')) {
    const same = e.target.closest('select') === open.select || e.target.closest('.pick')?.querySelector('select') === open.select
    close()
    if (same) return void e.preventDefault()
  }
  const select = e.target.closest('select') ?? e.target.closest('.pick')?.querySelector('select')
  if (!select) return
  e.preventDefault()
  select.focus()
  show(select)
}, true)

document.addEventListener('keydown', (e) => {
  if (open) {
    if (e.key === 'ArrowDown') highlight(open.index + 1)
    else if (e.key === 'ArrowUp') highlight(open.index - 1)
    else if (e.key === 'Home') highlight(0)
    else if (e.key === 'End') highlight(open.items.length - 1)
    else if (e.key === 'Enter' || e.key === ' ') choose(open.index)
    else if (e.key === 'Escape' || e.key === 'Tab') close()
    else return
    e.preventDefault()
    e.stopImmediatePropagation()
    return
  }
  const select = e.target.closest?.('select')
  if (select && ['Enter', ' ', 'ArrowDown', 'ArrowUp'].includes(e.key)) {
    e.preventDefault()
    show(select)
  }
}, true)

addEventListener('blur', close)
// No close on resize: the popover window grows to fit an open menu.
document.addEventListener('scroll', (e) => { if (open && !e.target.closest?.('.dd')) close() }, true)
