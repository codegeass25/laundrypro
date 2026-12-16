function csv(name, rows) {
  const quote = (v) => {
    let s = String(v ?? '')
    if (/^[\s]*[=+@-]/.test(s)) s = "'" + s
    return '"' + s.replaceAll('"', '""') + '"'
  }
  const link = document.createElement('a')
  link.href = URL.createObjectURL(
    new Blob(['\ufeff' + rows.map((r) => r.map(quote).join(',')).join('\r\n')], {
      type: 'text/csv;charset=utf-8',
    }),
  )
  link.download = name + '.csv'
  link.click()
  setTimeout(() => URL.revokeObjectURL(link.href), 15000)
}
async function reports() {
  frame(
    'Reports',
    `<div class="stack"><form class="stack" id="range">${select('Period', 'period', ['Today', 'Daily', 'Monthly', 'Yearly', 'Custom range'])}<div class="grid2">${field('From', 'from', day(), 'date', 'required')}${field('To', 'to', day(), 'date', 'required')}</div>${submit('View Report', 'calendar-days')}</form><div class="stack" id="results"></div></div>`,
  )
  const f = $('#range'),
    el = f.elements
  function dates() {
    const p = el.period.value
    if (p === 'Today') el.from.value = day()
    const d = el.from.value || day(),
      year = d.slice(0, 4),
      month = d.slice(0, 7)
    if (p === 'Monthly') {
      el.from.value = month + '-01'
      el.to.value = day(Date.UTC(+year, +d.slice(5, 7), 0))
    } else if (p === 'Yearly') {
      el.from.value = year + '-01-01'
      el.to.value = year + '-12-31'
    } else if (p !== 'Custom range') el.to.value = el.from.value
    el.to.readOnly = p !== 'Custom range'
  }
  async function load() {
    dates()
    const r = await api('reports?from=' + el.from.value + '&to=' + el.to.value)
    const breakdown = (title, rows) =>
      panel(
        '<h2>' +
          title +
          '</h2>' +
          (rows.map((x) => row(esc(x.name) + ' × ' + x.count, php(x.total))).join('') ||
            empty('No transactions')),
      )
    let values = Object.entries(r.chart).sort()
    if (r.from === r.to) {
      const hours = Array(6).fill(0)
      for (const p of r.payments)
        hours[Math.floor(new Date(p.created + 28800000).getUTCHours() / 4)] += p.amount
      values = hours.map((n, i) => [String(i * 4).padStart(2, '0') + ':00', n])
    }
    const max = Math.max(1, ...values.map((x) => x[1]))
    $('#results').innerHTML =
      `<div class="sales">${ico('coins', 42)}<div><b>${php(r.collected)}</b>Payments collected</div></div>
 <h3>${r.from} – ${r.to} · Manila</h3>
 <div class="tabs">${['Sales', 'Laundry', 'Payments'].map((s, i) => btn(s, 'tab' + i, '', i ? '' : 'active')).join('')}</div>
 <div class="stack" id="saleData">${panel(row('Total orders', r.orders.length) + row('Completed', r.completed) + row('Pending', r.orders.length - r.completed) + row('Order value', php(r.total)) + row('Outstanding now', php(r.balance)) + '<small>Orders received in this period. Collections include payments on earlier orders.</small>')}
 ${panel('<h2>Collections</h2><div class="chart">' + (values.map(([k, v]) => `<div><small>${php(v)}</small><i style="height:${Math.round((v / max) * 112) + 2}px"></i><b>${k}</b></div>`).join('') || empty('No collections yet.')) + '</div>')}
 ${breakdown('Payment Methods', r.methods)}${breakdown('Services', r.services)}</div>
 <div id="laundryData" hidden>${orderRows(r.orders)}</div><div id="paymentData" hidden>${paymentRows(r.payments)}</div>
 <div class="grid2">${btn('Export CSV', 'csv', 'download')}${btn('Print', 'reportPrint', 'printer')}</div>`
    $$('.tabs button').forEach(
      (b, i) =>
        (b.onclick = () => {
          $$('.tabs button').forEach((x) => x.classList.toggle('active', b === x))
          ;['sale', 'laundry', 'payment'].forEach((k, j) => ($('#' + k + 'Data').hidden = i !== j))
        }),
    )
    $('[data-act=csv]').onclick = () =>
      csv('LaundryPro-' + r.from + '-' + r.to, [
        ['From', 'To', 'Order value', 'Collected', 'Outstanding', 'Completed', 'Pending'],
        [
          r.from,
          r.to,
          r.total / 100,
          r.collected / 100,
          r.balance / 100,
          r.completed,
          r.orders.length - r.completed,
        ],
        [],
        ['Order', 'Received', 'Service', 'Stage', 'Value', 'Balance'],
        ...r.orders.map((o) => [
          o.ticket,
          dt(o.created),
          o.service,
          names[o.status],
          o.total / 100,
          (o.total - o.paid) / 100,
        ]),
        [],
        ['Payment', 'Date', 'Method', 'Applied'],
        ...r.payments.map((p) => [p.ticket, dt(p.created), p.method, p.amount / 100]),
        [],
        ['Service', 'Count', 'Sales'],
        ...r.services.map((s) => [s.name, s.count, s.total / 100]),
        [],
        ['Method', 'Count', 'Collected'],
        ...r.methods.map((s) => [s.name, s.count, s.total / 100]),
      ])
    $('[data-act=reportPrint]').onclick = () => window.print()
  }
  el.period.onchange = () => {
    dates()
    load()
  }
  el.from.onchange = dates
  formHandler(f, load)
  await load()
}
function more() {
  const items = [
    'customers',
    'services',
    'users',
    'shop',
    'gateway',
    'sms',
    'templates',
    'logs',
    'printer',
    'digital',
    'backups',
    'audit',
    'queue',
    'about',
    'logout',
  ]
  frame(
    'More',
    `<div class="menus">${items
      .filter((k) => isAdmin() || !restricted.includes(k))
      .map((k) => menu(k === 'sms' ? 'Automated SMS Notifications' : pages[k][0], k, pages[k][1]))
      .join('')}</div>`,
  )
}
const savePage = async (path, data, page = path) => {
  await api(path, data)
  config = await api('config')
  await go(page)
  toast('Changes saved')
}
async function accountsOrRates(users) {
  const k = users ? 'users' : 'services',
    list = users ? await api(k) : (await api('config')).services
  frame(
    pages[k][0],
    `<div class="stack">${btn(users ? 'New User' : 'New Service', 'add', 'plus', 'primary')}${panel(list.map((s) => menu(esc(users ? s.username : s.name) + (s.active ? '' : ' · Disabled'), 'edit:' + s.id, users ? 'user-round' : iconUnit[s.unit], users ? s.role : unit[s.unit] + ' · ' + php(s.rate) + ' · Min ' + php(s.minimum))).join(''))}</div>`,
    'more',
  )
  $$('[data-act^="edit:"],[data-act=add]').forEach(
    (b) =>
      (b.onclick = () => {
        const x = list.find((o) => o.id == b.dataset.act.split(':')[1]) || { active: true }
        pop(
          (x.id ? 'Edit ' : 'New ') + (users ? 'User' : 'Service'),
          (users
            ? field('Username', 'username', x.username, 'text', 'required minlength=3') +
              select('Role', 'role', ['cashier', 'admin'], x.role) +
              field(
                x.id ? 'New password (blank to keep)' : 'Password · 12+ characters',
                'password',
                '',
                'password',
                'autocomplete="new-password" minlength=12 ' + (x.id ? '' : 'required'),
              )
            : field('Service name', 'name', x.name, 'text', 'required') +
              select('Pricing', 'unit', Object.entries(unit), x.unit) +
              field('Unit price (₱)', 'rate', (x.rate || 0) / 100, 'number', numProps + ' required') +
              field('Minimum (₱)', 'minimum', (x.minimum || 0) / 100, 'number', numProps + ' required')) +
            toggle('Enabled', 'active', x.active),
          async (d) => {
            const data = { ...d, id: x.id, active: !!d.active }
            if (!users) {
              data.rate = money(d.rate)
              data.minimum = money(d.minimum)
            }
            if (users && x.username === session.username) {
              await api(k, data)
              session = null
              login()
              toast('Account updated. Sign in again.')
              return
            }
            await savePage(k, data)
          },
        )
      }),
  )
}
async function shop(k) {
  const s = (await api('config')).shop
  frame(
    pages[k][0],
    panel(
      `<form class="stack">${k === 'shop' ? field('Shop name', 'name', s.name) + field('Branch', 'branch', s.branch) + field('Contact number', 'contact', s.contact, 'tel') + field('Address', 'address', s.address) + field('Other payment methods · comma separated', 'methods', s.methods.slice(4).join(', ')) + field('SMS log retention (days)', 'retention', s.retention, 'number', 'min=7 max=3650 required') : field('Tracking expiry · days after pickup', 'expire', s.expire, 'number', 'min=1 max=3650 required') + field('Ticket footer', 'footer', s.footer)}${submit()}</form>`,
    ),
    'more',
  )
  formHandler($('form'), (d) =>
    savePage(
      'shop',
      {
        ...s,
        ...d,
        methods:
          d.methods === undefined
            ? s.methods
            : [
                ...s.methods.slice(0, 4),
                ...d.methods
                  .split(',')
                  .map((x) => x.trim())
                  .filter(Boolean),
              ],
        retention: +(d.retention || s.retention),
        expire: +(d.expire || s.expire),
      },
      k,
    ),
  )
}
const eventNames = {
  received: 'Order Received',
  washing: 'Washing Started',
  drying: 'Drying Started',
  folding: 'Folding Started',
  ready: 'Ready for Pickup',
  payment: 'Payment Received',
  claimed: 'Laundry Claimed',
  reminder: 'Unclaimed Reminder',
}
async function smsPage(k) {
  const s = await api('sms')
  const view =
    k === 'sms'
      ? `${toggle('Automated SMS (SMSGate)', 'enabled', s.enabled)}<small>Messages are sent automatically for enabled events. ${s.configured ? '' : 'Configure SMSGate first.'}</small>
 <h3>Notification Events</h3>${s.events.map((e) => toggle(eventNames[e.event], 'evt_' + e.event, e.enabled)).join('')}
 ${field('Reminder interval (days)', 'days', s.days, 'number', 'required min=1 max=365')}${btn('SMS Templates', 'templates', 'message-square-more')}${btn('SMSGate Configuration', 'gateway', 'settings')}`
      : k === 'templates'
        ? `<small>Available fields are {name}, {ticket}, {total}, {paid}, {balance} and {tracking_url}. Use {amount} for payments only. Include the link in Received and Ready, and the balance in Ready.</small>${s.events.map((e) => label(eventNames[e.event], '<textarea name="tpl_' + e.event + '" rows="4" maxlength="480" required>' + esc(e.template) + '</textarea>')).join('')}`
        : `<h3>${s.configured ? 'Credentials saved' : 'Setup required'}</h3><small>${s.connection ? esc(s.connection.msg) + ' · ' + dt(s.connection.time) : 'Connection not checked'}</small>
 ${field('API base URL', 'endpoint', s.endpoint, 'url', 'required')}${field('Gateway username', 'username', '', 'text', 'autocomplete="off"')}${field('Gateway password', 'password', '', 'password', 'autocomplete="new-password"')}<small>Leave both blank to keep saved credentials.</small>${field('Device ID (optional)', 'device', s.device)}
 ${select('Recipient format', 'format', ['E.164', 'Local'], s.format)}${field('Maximum attempts', 'attempts', s.attempts, 'number', 'min=1 max=10 required')}${field('Initial retry delay (seconds)', 'delay', s.delay, 'number', 'min=5 max=3600 required')}
 ${btn('Check saved gateway', 'probe', 'wifi')}${btn('Notification Events', 'sms', 'bell')}`
  frame(pages[k][0], panel('<form class="stack">' + view + submit() + '</form>'), 'more')
  formHandler($('form'), async (d) => {
    const next = { ...s, ...d }
    for (const key of ['days', 'delay', 'attempts']) next[key] = +next[key]
    if (k === 'sms') next.enabled = !!d.enabled
    next.events = s.events.map((e) => ({
      ...e,
      enabled: k === 'sms' ? !!d['evt_' + e.event] : !!e.enabled,
      template: d['tpl_' + e.event] || e.template,
    }))
    await savePage('sms', next, k)
  })
}
async function logs() {
  const rows = await api('logs')
  frame(
    'SMS Activity Logs',
    `<div class="stack">${search('Ticket, customer or message…')}<div class="grid2">${select('Queue status', 'status', ['All', 'Queued', 'Sending', 'Accepted', 'Sent', 'Delivered', 'Failed', 'Retrying', 'Cancelled'])}${select('Event', 'event', [['', 'All'], ...Object.entries(eventNames)])}</div>${btn('Export CSV', 'export', 'download')}<div class="stack" id="list"></div></div>`,
    'more',
  )
  function draw() {
    const val = (k) => $('[name=' + k + ']').value
    const list = rows.filter(
      (r) =>
        (val('status') === 'All' || val('status') === r.state) &&
        (!val('event') || val('event') === r.event) &&
        [r.name, r.ticket, r.body, r.phone].join(' ').toLowerCase().includes(val('search').toLowerCase()),
    )
    $('#list').innerHTML =
      list
        .map((r) =>
          panel(`<div class="section"><b>${r.ticket} · ${esc(r.name)}</b><span class="badge s1">${r.state}</span></div>
 <small>${dt(r.created)} · ${esc(r.phone)}</small><strong>${eventNames[r.event]}</strong>${esc(r.body)}
 ${row('Attempts', r.attempts)}${row('Gateway', esc(r.response) || '—')}${r.error ? '<div class="error">' + esc(r.error) + '</div>' : ''}${r.due ? row(r.reconcile ? 'Next check' : 'Next attempt', dt(r.due)) : ''}
 <details><summary>Activity history</summary>${r.history.map((h) => row(dt(h.stamp), esc(h.state + ' ' + h.response + ' ' + h.error))).join('')}</details>`),
        )
        .join('') || empty('No matching notifications.')
    $('[data-act=export]').onclick = () =>
      csv('SMS-activity', [
        [
          'Ticket',
          'Customer',
          'Recipient',
          'Event',
          'Content',
          'Status',
          'Response',
          'Attempts',
          'Created',
          'Next activity',
          'Error',
        ],
        ...list.map((r) => [
          r.ticket,
          r.name,
          r.phone,
          r.event,
          r.body,
          r.state,
          r.response,
          r.attempts,
          dt(r.created),
          r.due ? dt(r.due) : '',
          r.error,
        ]),
      ])
  }
  $$('input,select', app).forEach((e) => (e.oninput = draw))
  draw()
}
async function audit() {
  const rows = await api('audit')
  frame(
    'Audit Trail',
    panel(
      rows
        .map((r) =>
          row(
            esc(r.action) + '<small>' + dt(r.stamp) + ' · ' + esc(r.username || 'System') + '</small>',
            esc(r.detail),
          ),
        )
        .join(''),
    ),
    'more',
  )
}
async function backups() {
  const list = await api('backups')
  frame(
    'Backup & Maintenance',
    `<div class="stack">${btn('Create Backup', 'backup', 'database-backup', 'primary')}${panel(list.map((r, i) => menu(dt(r.time), 'restore:' + i, 'archive-restore', 'Restore · ' + Math.ceil(r.size / 1024) + ' KB')).join('') || empty('No backups yet.'))}</div>`,
    'more',
  )
  $$('[data-act^="restore:"]').forEach(
    (b) =>
      (b.onclick = () => {
        const { name } = list[b.dataset.act.split(':')[1]]
        pop(
          'Restore Backup',
          `<p>Replace current records with ${esc(name)}? Newer transactions will only remain in a safety backup. This signs out all staff and cancels pending messages. Finish syncing all devices first.</p>${field('Administrator password', 'password', '', 'password', 'required')}${field('Type RESTORE', 'confirmation', '', 'text', 'required')}`,
          async (d) => {
            await api('restore', { ...d, name })
            session = null
            login()
            toast('Backup restored. Sign in again.')
          },
          'Restore',
        )
      }),
  )
}
