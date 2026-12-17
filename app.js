let session = null,
  config = {},
  current = 'home',
  params = {},
  installed,
  update,
  waiting = false,
  online = navigator.onLine
const app = $('#app'),
  modal = $('#modal')
const isAdmin = () => session?.role === 'admin'
const money = (v) => Math.round(Number(v || 0) * 100)
function normalize(s) {
  if (!/^(?:\+63|63|0|\(09\d{2}\)|9)[\d -]+$/.test(s.trim()) || /[- ]{3}|--|-$/.test(s.trim())) return ''
  const a = s.replace(/[ ()-]/g, '').replace(/^(?:\+?63|0)?(9\d{9})$/, '0$1')
  return /^09\d{9}$/.test(a) ? a : ''
}
const label = (s, el) => `<label>${s}${el}</label>`
const field = (title, name, v = '', type = 'text', more = '') =>
  label(title, `<input type="${type}" name="${name}" value="${esc(v)}" ${more}>`)
const select = (title, name, values, v) =>
  label(
    title,
    `<select name="${name}">${values
      .map((x) => {
        const [a, b] = Array.isArray(x) ? x : [x, x]
        return `<option value="${esc(a)}" ${String(a) === String(v) ? 'selected' : ''}>${esc(b)}</option>`
      })
      .join('')}</select>`,
  )
const toggle = (title, name, on = false, type = 'checkbox') =>
  `<label class="switch">${title}<input type="${type}" name="${name}" ${on ? 'checked' : ''}></label>`
const btn = (s, action, icon = '', cl = 'outline') =>
  `<button type="button" aria-label="${esc(
    String(s)
      .replace(/<[^>]*>/g, ' ')
      .trim() || action,
  )}" class="${cl}" data-act="${action}">${icon ? ico(icon) : ''}${s}</button>`
const submit = (s = 'Save changes', icon = 'check') =>
  `<button class="primary" type="submit">${ico(icon)}${s}</button>`
const empty = (s) => `<div class="empty">${s}</div>`
const menu = (s, act, icon, sub = '') =>
  btn(
    `<span>${s}${sub ? '<small>' + sub + '</small>' : ''}</span>${ico('chevron-right', 19)}`,
    act,
    icon,
    'menu',
  )
const panel = (s) => `<article class="panel stack">${s}</article>`
const getData = (form) => Object.fromEntries(new FormData(form))
const iconUnit = { kg: 'washing-machine', load: 'shopping-basket', piece: 'shirt', extra: 'plus' }
const unit = { kg: 'Per Kilo', load: 'Per Load', piece: 'Per Piece', extra: 'Add-on' }
const numProps = 'step="0.01" min="0" inputmode="decimal"'
const pages = {
  home: ['Home', 'house'],
  orders: ['Laundry', 'clipboard-list'],
  operations: ['Queue', 'layers'],
  machines: ['Machines', 'washing-machine'],
  new: ['New Order', 'plus'],
  reports: ['Reports', 'chart-column'],
  more: ['More', 'menu'],
  customers: ['Customers', 'users-round'],
  services: ['Service Rates', 'tags'],
  users: ['User Accounts', 'user-round'],
  shop: ['Shop Information', 'store'],
  sms: ['SMS Notifications', 'messages-square'],
  gateway: ['SMSGate Configuration', 'settings'],
  templates: ['SMS Templates', 'message-square-more'],
  logs: ['SMS Activity Logs', 'history'],
  printer: ['Printer Settings', 'printer'],
  digital: ['Digital Ticket Settings', 'ticket'],
  backups: ['Backup & Maintenance', 'database-backup'],
  audit: ['Audit Trail', 'history'],
  about: ['App Information', 'info'],
  queue: ['Pending Sync', 'cloud-off'],
  logout: ['Logout', 'log-out'],
}
const restricted = [
  'reports',
  'services',
  'users',
  'shop',
  'sms',
  'gateway',
  'templates',
  'logs',
  'digital',
  'backups',
  'audit',
]
function showError(e) {
  const target = modal.open ? $('#modal .error') : $('#error')
  if (target) {
    target.textContent = e.message
    target.scrollIntoView({ block: 'nearest' })
  } else toast(e.message)
}
window.addEventListener('unhandledrejection', (e) => {
  showError(e.reason)
  console.error(e.reason?.message)
})
async function api(path, body, key = crypto.randomUUID()) {
  const headers = { 'Content-Type': 'application/json' }
  if (session) headers.Authorization = 'Bearer ' + session.token
  if (body) headers['Idempotency-Key'] = key
  let r
  try {
    r = await fetch(apiBase + '/api/' + path, {
      method: body ? 'POST' : 'GET',
      headers,
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(16000),
      cache: 'no-store',
    })
  } catch {
    online = false
    connection()
    throw Error('Connection unavailable. Check your network.')
  }
  online = true
  connection()
  const data = await r.json().catch(() => ({ error: 'Unexpected server response' }))
  if (r.status === 401 && session) {
    session = null
    login()
    toast('Session expired. Sign in again.')
  }
  if (!r.ok || data.error) throw Object.assign(Error(data.error || 'Request failed'), { status: r.status })
  return data
}
async function connection() {
  const c = $('#connection')
  if (c) {
    let n = 0
    try {
      n = (await pending()).length
    } catch {}
    c.innerHTML = `<span class="${online ? 'ok' : 'off'}">● ${online ? 'Online' : 'Offline'}</span>${n ? ' · ' + n + ' pending' : ''}`
  }
}
function formHandler(el, fn) {
  el.onsubmit = async (e) => {
    e.preventDefault()
    if (el.dataset.busy) return
    el.dataset.busy = '1'
    const button = $('[type=submit]', el)
    if (button) button.disabled = true
    try {
      await fn(getData(el), el)
    } catch (e) {
      showError(e)
    } finally {
      delete el.dataset.busy
      if (button) button.disabled = false
    }
  }
}
function pop(title, html, fn, ok = 'Save') {
  modal.className = ''
  modal.innerHTML = `<div class="section"><h2 id="dialogHeading">${title}</h2>${btn('', 'close', 'x', 'round')}</div><form class="stack">${html}<div class="error" role="alert"></div>${fn ? submit(ok) : ''}</form>`
  modal.scrollTop = 0
  if (!modal.open) modal.showModal()
  if (fn) formHandler($('form', modal), fn)
}
const navItems = () => ['home', 'operations', 'new', 'machines', 'more']
function frame(title, html, back = '') {
  const nav = (n) =>
    btn(
      `<span>${pages[n][0]}</span>${n === 'operations' ? '<b class="qCount" hidden></b>' : ''}`,
      n,
      pages[n][1],
      (current === n ? 'selected ' : '') + (n === 'new' ? 'navPlus' : ''),
    )
  const a = current === 'home'
  app.innerHTML = `<aside>${btn(img + brand, 'home', '', 'sidebrand')}${[
    'home',
    'new',
    'orders',
    'operations',
    'machines',
    'customers',
    'reports',
    'sms',
    'printer',
    'more',
  ]
    .filter((n) => isAdmin() || !restricted.includes(n))
    .map(nav)
    .join('')}<div class="spacer"></div>${nav('logout')}</aside>
 <div class="workspace"><header class="head ${a ? 'welcome' : ''}"><div class="bar">${btn('', back || 'sidebar', back ? 'chevron-left' : 'menu', 'round')}<h1>${a ? brand : esc(title)}</h1><button id="connection" data-act="queue" type="button"></button>${a ? btn('', 'more', 'user-round', 'avatar') : ''}</div>
 ${a ? `<div class="greeting"><div><h2>Good Day! 👋</h2>${esc(config.shop.branch)}</div>${img}</div>` : ''}
 <div class="wideTitle"><h1>${a ? 'Dashboard' : esc(title)}</h1><small>${dt(Date.now())} · ${esc(session.username)}</small></div></header>
 <section class="content"><div id="error" class="error" role="alert"></div>${html}</section></div><nav>${navItems().map(nav).join('')}</nav>`
  connection()
  floorUI.frameReady()
  window.scrollTo(0, 0)
}
function login() {
  floorUI.clear()
  if (location.pathname === '/' && /^#[a-z0-9]{12}$/i.test(location.hash)) {
    location.replace(apiBase + '/track' + location.hash)
    return
  }
  modal.close()
  modal.replaceChildren()
  activeOrder = null
  bridgeToken = ''
  config = {}
  document.body.className = ''
  app.innerHTML = `<section class="login"><div class="scene"><span></span><span></span><span></span><div class="plant"></div><div class="plant right"></div>${img}<div class="towels"><i></i><i></i><i></i></div></div>
 <div class="identity">${brand}<h3>Laundry Shop POS & Monitoring</h3></div>
 <form class="stack"><label class="inputIcon">${ico('user-round')}<input name="username" placeholder="Username" autocomplete="username" required maxlength="48"></label>
 <label class="inputIcon">${ico('lock-keyhole')}<input name="password" placeholder="Password" type="password" autocomplete="current-password" required>${btn('', 'eye', 'eye', 'round')}</label><div id="error" role="alert" class="error"></div>${submit('Login', 'arrow-right')}${btn('Install App (PWA)', 'install', 'download', 'plain')}</form></section>`
  formHandler($('form'), async (data) => {
    session = await api('login', data)
    config = await api('config')
    await sync()
    await go('home')
  })
}
function orderRows(rows) {
  return (
    rows
      .map((o) =>
        btn(
          `<span class="shirt">${ico('shirt', 26)}</span><div><b>${o.ticket}</b><strong>${esc(o.name)}</strong><small>${o.qty / 1000} ${esc(o.unit)} · ${php(o.total)}</small></div><div class="wideCell">${esc(o.service)}<small>${payState(o)}</small></div><div>${badge(o.status)}<small>${stamp(o.created)}</small></div>${ico('chevron-right', 17)}`,
          'order:' + o.id,
          '',
          'orderRow',
        ),
      )
      .join('') || empty('No laundry orders here yet.')
  )
}
async function home() {
  const d = await api('home'),
    c = d.counts
  const metric = (n, s, action, i, cl) =>
    btn(`<span class="bubble">${ico(i, 27)}</span><div><b>${n}</b>${s}</div>`, action, '', 'metric ' + cl)
  frame(
    'Dashboard',
    `<div class="dashboard"><section>
 <div class="metrics">${isAdmin() ? metric(php(d.sales), 'Collected Today', 'reports', 'philippine-peso', 'mint') : metric(c[0], 'Received', 'orders:0', 'package', 'mint')}${metric(d.today, 'Orders Today', 'orders:today', 'shirt', 'sky')}${metric(c[1] + c[2] + c[3], 'In Progress', 'orders:progress', 'clock', 'lavender')}${metric(c[4], 'Ready for Pickup', 'orders:4', 'check', 'aqua')}</div>
 <div class="quick">${['new', 'orders', 'customers', isAdmin() ? 'reports' : 'queue'].map((n) => btn(n === 'orders' ? 'Laundry List' : pages[n][0], n, pages[n][1], 'quickAct')).join('')}</div>
 <article class="panel"><h2>Active Laundry</h2><div class="quick">${c
   .slice(0, 4)
   .map((v, i) => btn(`<b>${v}</b>${names[i]}`, 'orders:' + i, symbols[i], 'quickAct s' + i))
   .join(
     '',
   )}</div>${menu('Unclaimed · ' + d.late, 'orders:late', 'clock', 'Ready beyond reminder interval')}</article>
 </section><section class="stack"><article class="panel"><div class="section"><h2>Laundry Orders</h2>${btn('View All', 'orders', 'arrow-right', 'plain')}</div>${orderRows(d.recent)}</article>
 <div id="homeMachines"></div>${d.timers.length ? panel('<h2>Check legacy timers</h2>' + d.timers.map((t) => menu(t.ticket, 'operations:' + t.oid, symbols[t.stage], timerText(t))).join('')) : ''}</section></div>`,
  )
  $('.dashboard > section').insertAdjacentHTML('beforeend', '<div id="homeQueues"></div>')
  floorUI.home()
}
const timerText = (t) =>
  names[t.stage] +
  ' · ' +
  (t.ends > Date.now() ? 'Check at ' + stamp(t.ends) : 'Time elapsed. Check machine.')
function pager(kind, read, html) {
  let revision = 0,
    offset = 0,
    delay
  const list = $('#list')
  async function load(next = 0) {
    const n = ++revision
    const result = await api('search', { kind, ...read(), offset: next })
    if (n !== revision || !list.isConnected) return
    offset = next
    list.innerHTML =
      html(result.rows) +
      (next || result.more
        ? '<div class="section">' +
          (next ? btn('Previous', 'previous', 'chevron-left', 'plain') : '') +
          (result.more ? btn('Next', 'next', 'chevron-right', 'plain') : '') +
          '</div>'
        : '')
    const prev = $('[data-act=previous]', list),
      more = $('[data-act=next]', list)
    if (prev) prev.onclick = () => load(offset - 50)
    if (more) more.onclick = () => load(offset + 50)
  }
  return (instant = false) => {
    clearTimeout(delay)
    if (instant === true) return load()
    delay = setTimeout(() => load(), 180)
  }
}
async function laundry(filter) {
  frame(
    'Laundry Orders',
    `<div class="stack">${search('Search ticket, name or mobile…')}<div class="tabs">${[
      ['', 'All'],
      ['progress', 'In Progress'],
      ['4', 'Ready'],
    ]
      .map(([k, s]) => btn(s, 'filter:' + k, '', k === filter ? 'active' : ''))
      .join('')}</div>
 <details ${filter ? 'open' : ''}><summary>${ico('list-filter')} Filter orders</summary><div class="grid2">${select('Status', 'stage', [['', 'All'], ['progress', 'In Progress'], ['late', 'Unclaimed'], ...names.map((n, i) => [i, n])], filter)}${select('Payment', 'pay', ['All', 'Unpaid', 'Partial', 'Paid'])}${field('From', 'start', filter === 'today' ? day() : '', 'date')}${field('To', 'end', filter === 'today' ? day() : '', 'date')}</div></details>
 <article class="panel" id="list"></article></div>`,
  )
  const v = (n) => $('[name=' + n + ']').value
  const draw = pager(
    'orders',
    () => ({ q: v('search'), stage: v('stage'), pay: v('pay'), start: v('start'), end: v('end') }),
    orderRows,
  )
  $$('input,select', app).forEach((e) => (e.oninput = draw))
  $$('.tabs button').forEach(
    (b) =>
      (b.onclick = () => {
        $('[name=stage]').value = b.dataset.act.split(':')[1]
        $$('.tabs button').forEach((x) => x.classList.toggle('active', x === b))
        draw()
      }),
  )
  await draw(true)
}
const search = (title) =>
  `<label class="inputIcon">${ico('search')}<input type="search" name="search" placeholder="${title}"></label>`
const profileFields = (c = {}) =>
  field('Customer name', 'name', c.name, 'text', 'required maxlength=80') +
  field('Mobile number', 'phone', c.phone, 'tel', 'required placeholder="09XX XXX XXXX"') +
  toggle('Shared family number', 'shared')
function validateCustomer(data) {
  const phone = normalize(data.phone)
  if (!phone) throw Error('Enter a complete Philippine mobile number')
  return { name: data.name.trim(), phone, shared: !!data.shared }
}
function editCustomer(c) {
  pop(c ? 'Edit Customer' : 'New Customer', profileFields(c), async (d) => {
    const r = await api('customers' + (c ? '/' + c.id : ''), validateCustomer(d))
    await go('customer', r.id)
  })
}
async function directory() {
  frame(
    'Customers',
    `<div class="stack">${search('Search name or mobile…')}${btn('New Customer', 'addCustomer', 'user-round-plus', 'primary')}<article class="panel" id="list"></article></div>`,
    'more',
  )
  const input = $('[name=search]')
  input.oninput = pager(
    'customers',
    () => ({ q: input.value }),
    (rows) =>
      rows
        .map((o) =>
          menu(
            esc(o.name),
            'customer:' + o.id,
            'user-round',
            esc(o.phone) +
              ' · ' +
              o.count +
              (o.count === 1 ? ' order · ' : ' orders · ') +
              php(o.balance) +
              ' due',
          ),
        )
        .join('') || empty('No customers found.'),
  )
  await input.oninput(true)
}
const paymentRows = (rows) =>
  rows
    .map((p) =>
      row(
        esc(p.ticket || p.username) + ' · ' + esc(p.method) + '<small>' + dt(p.created) + '</small>',
        php(p.amount) + (p.tender > p.amount ? '<small>Change ' + php(p.tender - p.amount) + '</small>' : ''),
      ),
    )
    .join('') || empty('No payments recorded.')
async function customer(id) {
  const { customer: c, orders, payments } = await api('customers/' + id)
  frame(
    c.name,
    `<div class="stack">${panel(row('Mobile', esc(c.phone)) + row('Total transactions', orders.length) + row('Outstanding', php(orders.reduce((n, o) => n + o.total - o.paid, 0))) + btn('Edit profile', 'editCustomer', 'pencil') + btn('New Order', 'new:' + c.id, 'plus', 'primary'))}${panel('<h2>Laundry History</h2>' + orderRows(orders))}${panel('<h2>Payment History</h2>' + paymentRows(payments))}</div>`,
    'customers',
  )
  $('[data-act=editCustomer]').onclick = () => editCustomer(c)
}
