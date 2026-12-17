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
function operationsReport(d) {
  const mins = (n) => (n === null ? 'No data' : n + ' min')
  const peak = Math.max(...d.hours)
  const times = d.hours.map((v, i) => [String(i).padStart(2, '0') + ':00', v]).filter((x) => x[1])
  const header = [
    ['Known intake weight (kg)', d.weight],
    ['Unweighed batches', d.unknown],
    ['Mean wait to start', mins(d.wait)],
    ['Mean receipt to ready', mins(d.turnaround)],
    [
      'Busiest intake hours',
      times
        .filter((x) => x[1] === peak)
        .map((x) => x[0])
        .join(', ') || 'No data',
    ],
  ]
  const machines = d.machines.map((m) => [
    m.code,
    m.utilization,
    m.occupied,
    m.idle,
    m.down,
    m.cycles,
    m.washKg,
    m.dryKg,
  ])
  const clock = (t) => (t ? dt(t) : '')
  const html =
    '<div id="floorData" class="stack floorReport" hidden>' +
    panel(
      '<h2>Operations</h2>' +
        header.map((x) => row(...x)).join('') +
        '<small>Known intake weight counts each batch once. Stage kg count completed wash and dry cycles separately. Utilization measures occupied time during available service hours, including pauses and unloading.</small>',
    ) +
    panel(
      '<h2>Machines</h2>' +
        (d.machines
          .map((m) =>
            row(
              esc(m.code) +
                ' · ' +
                m.utilization +
                '%<small>' +
                m.cycles +
                ' cycles · Wash ' +
                m.washKg +
                ' kg · Dry ' +
                m.dryKg +
                ' kg</small>',
              m.occupied + ' min occupied<small>' + m.idle + ' idle · ' + m.down + ' down (min)</small>',
            ),
          )
          .join('') || empty('No machines')),
    ) +
    panel(
      '<h2>Operator activity</h2>' +
        d.operators.map((x) => row(esc(x.username), x.actions + ' actions')).join('') +
        '<h3>Intake by hour</h3>' +
        times.map((x) => row(...x)).join(''),
    ) +
    panel(
      '<h2>Cycle history</h2>' +
        d.cycles
          .map((c) =>
            row(
              esc(c.code) +
                ' · ' +
                c.phase +
                ' · ' +
                c.grams / 1000 +
                ' kg<small>' +
                esc(c.program) +
                ' · ' +
                esc(c.username) +
                '</small>',
              (clock(c.started) || 'Loaded') + '<small>' + (clock(c.finished) || 'Open') + '</small>',
            ),
          )
          .join(''),
    ) +
    panel(
      '<h2>Movement history</h2>' +
        d.moves
          .map((x) =>
            row(
              esc(x.action) + '<small>' + clock(x.stamp) + ' · ' + esc(x.username) + '</small>',
              esc(
                [x.oid ? 'L-' + String(x.oid).padStart(6, '0') + ' B' + x.seq : '', x.source, x.destination]
                  .filter(Boolean)
                  .join(' → '),
              ) +
                '<small>' +
                esc(x.reason) +
                '</small>',
            ),
          )
          .join(''),
    ) +
    '</div>'
  return {
    html,
    rows: [
      [],
      ...header,
      [],
      [
        'Machine',
        'Utilization %',
        'Occupied min',
        'Idle min',
        'Down min',
        'Finished cycles',
        'Wash kg',
        'Dry kg',
      ],
      ...machines,
      [],
      ['Operator', 'Actions'],
      ...d.operators.map((x) => [x.username, x.actions]),
      [],
      ['Manila hour', 'Tickets'],
      ...times,
      [],
      [
        'Machine',
        'Order',
        'Batch',
        'Stage',
        'kg',
        'Program',
        'Loaded',
        'Start',
        'Default min',
        'Extra min',
        'Paused ms',
        'Finished',
        'Released',
        'Operator',
      ],
      ...d.cycles.map((c) => [
        c.code,
        c.oid,
        c.seq,
        c.phase,
        c.grams / 1000,
        c.program,
        clock(c.loaded),
        clock(c.started),
        c.minutes,
        c.extra,
        c.pause_ms,
        clock(c.finished),
        clock(c.released),
        c.username,
      ]),
      [],
      ['Time', 'Actor', 'Ticket ID', 'Batch', 'Machine', 'Action', 'Source', 'Destination', 'Reason'],
      ...d.moves.map((x) => [
        clock(x.stamp),
        x.username,
        x.oid,
        x.seq,
        x.code,
        x.action,
        x.source,
        x.destination,
        x.reason,
      ]),
    ],
  }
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
    const ops = operationsReport(r.operations)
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
 <div class="tabs reportTabs">${['Sales', 'Laundry', 'Payments', 'Operations'].map((s, i) => btn(s, 'tab' + i, '', i ? '' : 'active')).join('')}</div>
 ${ops.html}
 <div class="stack" id="saleData">${panel(row('Total orders', r.orders.length) + row('Completed', r.completed) + row('Pending', r.orders.length - r.completed) + row('Order value', php(r.total)) + row('Outstanding now', php(r.balance)) + '<small>Orders received in this period. Collections include payments on earlier orders.</small>')}
 ${panel('<h2>Collections</h2><div class="chart">' + (values.map(([k, v]) => `<div><small>${php(v)}</small><i style="height:${Math.round((v / max) * 112) + 2}px"></i><b>${k}</b></div>`).join('') || empty('No collections yet.')) + '</div>')}
 ${breakdown('Payment Methods', r.methods)}${breakdown('Services', r.services)}</div>
 <div id="laundryData" hidden>${orderRows(r.orders)}</div><div id="paymentData" hidden>${paymentRows(r.payments)}</div>
 <div class="grid2">${btn('Export CSV', 'csv', 'download')}${btn('Print', 'reportPrint', 'printer')}</div>`
    $$('.tabs button').forEach(
      (b, i) =>
        (b.onclick = () => {
          $$('.tabs button').forEach((x) => x.classList.toggle('active', b === x))
          ;['sale', 'laundry', 'payment', 'floor'].forEach((k, j) => ($('#' + k + 'Data').hidden = i !== j))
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
        ...ops.rows,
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
    'orders',
    'reports',
    'machines',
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
const trackingFormats = [
  ['none', 'No links · text only'],
  ['direct', 'One tap (?c=)'],
  ['code', 'Domain and separate code'],
]
function testSmsDialog(s, mode) {
  if (!s.configured) return toast('Save your SMSGate credentials first.')
  if (!s.testMessages?.[mode]) return toast('Check the public tracking domain on the server.')
  const key = crypto.randomUUID()
  pop(
    'Test SMS',
    `
    <small>Send one real SMS using your saved gateway and SIM. This works even when automated messages are off. No order is created.</small>
    ${field('Your mobile number', 'phone', '', 'tel', 'required maxlength="28" placeholder="09XX XXX XXXX" autocomplete="tel"')}
    ${select('Test link format', 'linkMode', trackingFormats, mode)}
    <div class="sms-example"><small>Message preview</small><div id="test-copy"></div></div>
    <small>Tap the link on your phone. A successful test opens the confirmation page without using customer data.</small>`,
    async (d, form) => {
      const mobile = normalize(d.phone)
      if (!mobile) throw Error('Enter a valid Philippine mobile number.')
      const result = await api('sms-test', { phone: mobile, linkMode: d.linkMode }, key)
      if (!modal.open || !form.isConnected) return
      pop(
        'Test SMS',
        `<div class="sms-example" role="status" id="test-state"></div>
        <small>Checking status never sends another SMS.</small>
        ${btn('Check status', 'testStatus', 'refresh-cw')}${btn('Done', 'close', 'check', 'primary')}`,
      )
      const card = $('#test-state', modal),
        button = $('[data-act=testStatus]', modal)
      let count = 0,
        timer
      const current = () => card.isConnected && modal.open
      function show(r) {
        card.textContent = r.state + ' · ' + r.recipient + '\n' + r.detail
        button.hidden = !r.canCheck
        if (r.canCheck && count < 8) timer = setTimeout(checkStatus, 5000)
      }
      async function checkStatus() {
        clearTimeout(timer)
        if (!current() || button.disabled) return
        button.disabled = true
        count++
        try {
          const status = await api('sms-test/' + key)
          if (current()) show(status)
        } catch (e) {
          if (current()) showError(e)
        } finally {
          button.disabled = false
        }
      }
      button.onclick = checkStatus
      show(result)
    },
    'Send test SMS',
  )
  const format = $('[name=linkMode]', modal)
  format.onchange = () => {
    $('#test-copy', modal).textContent = s.testMessages[format.value]
  }
  format.onchange()
}
async function smsPage(k) {
  const s = await api('sms')
  const view =
    k === 'sms'
      ? `${toggle('Automated SMS (SMSGate)', 'enabled', s.enabled)}<small>Messages are sent automatically for enabled events. ${s.configured ? '' : 'Configure SMSGate first.'}</small>
 <h3>Notification Events</h3>${s.events.map((e) => toggle(eventNames[e.event], 'evt_' + e.event, e.enabled)).join('')}
 ${field('Reminder interval (days)', 'days', s.days, 'number', 'required min=1 max=365')}${btn('SMS Templates', 'templates', 'message-square-more')}${btn('SMSGate Configuration', 'gateway', 'settings')}`
      : k === 'templates'
        ? `<div class="auto">${ico('link')} ${s.linkMode === 'none' ? 'Text only · links removed' : 'Every SMS includes a tracking link'}</div>
           <small>Use {name}, {ticket}, {total}, {paid} and {balance}. Use {amount} for payments only. Keep {balance} in Ready. ${s.linkMode === 'none' ? 'Tracking placeholders are omitted from outgoing messages.' : 'The app adds {tracking_url} once at the end.'}</small>
           ${s.events
             .map(
               (e) => `<section class="sms-template">
             ${label(eventNames[e.event], '<textarea name="tpl_' + e.event + '" rows="3" maxlength="480" required>' + esc(e.template) + '</textarea>')}
             <div class="section"><small data-size></small>${e.defaultTemplate ? btn('Use default', 'default-' + e.event, 'rotate-cw', 'plain') : ''}</div>
             <div class="sms-example"><small>Example · demo code</small><div data-copy></div></div>
           </section>`,
             )
             .join('')}`
        : `<h3>${s.configured ? 'Credentials saved' : 'Setup required'}</h3><small>${s.connection ? esc(s.connection.msg) + ' · ' + dt(s.connection.time) : 'Connection not checked'}</small>
 ${select('Tracking link format', 'linkMode', trackingFormats, s.linkMode || 'direct')}
 <div class="sms-example" id="tracking-format"></div>
 ${btn('Test SMS', 'testSms', 'message-square-more')}
 <small>Test on your own number without creating an order. Save changes to use this format for customer messages.</small>
 ${field('API base URL', 'endpoint', s.endpoint, 'url', 'required')}${field('Gateway username', 'username', '', 'text', 'autocomplete="off"')}${field('Gateway password', 'password', '', 'password', 'autocomplete="new-password"')}<small>Leave both blank to keep saved credentials.</small>${field('Device ID (optional)', 'device', s.device)}
 ${select('Recipient format', 'format', ['E.164', 'Local'], s.format)}
 ${select(
   'Sending SIM',
   'simNumber',
   [
     [0, 'Use SMSGate settings'],
     [1, 'SIM 1'],
     [2, 'SIM 2'],
   ],
   s.simNumber || 0,
 )}
 <small>On a dual-SIM phone choose the SIM with SMS service. Carrier rules for links still apply.</small>
 ${field('Maximum send attempts', 'attempts', s.attempts, 'number', 'min=1 max=10 required')}${field('Initial retry delay (seconds)', 'delay', s.delay, 'number', 'min=5 max=3600 required')}
 <small>Temporary send failures retry automatically with increasing delays. A status check does not send another SMS.</small>
 ${btn('Check saved gateway', 'probe', 'wifi')}${btn('Notification Events', 'sms', 'bell')}`
  frame(pages[k][0], panel('<form class="stack">' + view + submit() + '</form>'), 'more')
  if (k === 'templates') templatePreview(s.events, s.trackingExample)
  if (k === 'gateway') {
    const format = $('[name=linkMode]', app)
    format.onchange = () => {
      $('#tracking-format').textContent =
        s.testMessages?.[format.value]?.split('\n').slice(1).join('\n') || 'Tracking domain unavailable.'
    }
    format.onchange()
    $('[data-act=testSms]', app).onclick = () => testSmsDialog(s, format.value)
  }
  formHandler($('form'), async (d) => {
    const next = { ...s, ...d }
    next.simNumber = Number(next.simNumber || 0)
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
function templatePreview(events, trackingExample) {
  const domain = trackingExample?.split(/[?\n]/)[0]
  const pasted =
    domain &&
    new RegExp(
      '(?:https?://)?' +
        domain.replace(/[.*+?^$(){}|[\]\\]/g, '\\$&') +
        '(?:/track\\?t=[\\w-]*|(?:\\?c=|#)[\\w-]*)?',
      'gi',
    )
  const example = {
    name: 'Maria',
    ticket: 'L-000123',
    total: '250',
    paid: '100',
    balance: '150',
    amount: '100',
  }
  for (const e of events) {
    const input = $('[name=tpl_' + e.event + ']'),
      box = input.closest('section')
    const reset = $('[data-act=default-' + e.event + ']', box)
    input.oninput = () => {
      const copy =
        (pasted ? input.value.replace(pasted, ' ') : input.value)
          .replace(/(?:(?:https?:\/\/|\?c=|#)\s*)?\{tracking_url\}/gi, ' ')
          .replace(/\{(\w+)\}/g, (token, k) => (Object.hasOwn(example, k) ? example[k] : token))
          .replace(/https?:\/\//gi, '')
          .replace(/\/+/g, ' - ')
          .replace(/\s+/g, ' ')
          .trim() + (input.value.includes('{tracking_url}') ? '' : ' Track:')
      const text = trackingExample
        ? copy + '\n' + trackingExample
        : copy.replace(/\s*(?:track(?: it here)?|show this ticket|your ticket|ticket)\s*:$/i, '')
      const gsm = /^[A-Za-z0-9 .,!?():;'"+\-=\/@#$%&*\n]*$/.test(text)
      const segments = text.length <= (gsm ? 160 : 70) ? 1 : Math.ceil(text.length / (gsm ? 153 : 67))
      $('[data-size]', box).textContent =
        'Example · about ' + segments + ' SMS ' + (segments === 1 ? 'part' : 'parts')
      $('[data-copy]', box).textContent = text
    }
    if (reset)
      reset.onclick = () => {
        input.value = e.defaultTemplate
        input.oninput()
      }
    input.oninput()
  }
}
async function reviewReset() {
  if (syncing || (await pending()).length)
    throw Error('Resolve pending transactions on this device before resetting.')
  const p = await api('reset-preview')
  pop(
    'Reset Operational Data',
    `<div class="reset-totals">
     ${row('Orders', p.orders)}${row('Payments', p.payments + ' · ' + php(p.collected))}${row('Customers', p.customers)}${row('SMS records', p.notifications)}${row('Timers', p.timers)}</div>
     <p>This deletes all orders, payments, tracking links, timers, SMS jobs and SMS history. Old tickets will stop working. Customer records will also be deleted unless you turn on Keep customer directory.</p>
     ${toggle('Keep customer directory', 'keepCustomers', false)}
     ${toggle('Restart tickets at L-000001', 'restartTickets', false)}
     <small>Accounts, rates, credentials, templates, settings, backups and audit history stay in place. A verified backup is made first.</small>
     <div class="warning">Finish syncing all devices first. Everyone will be signed out. Old offline transactions cannot sync after reset. Messages already accepted by SMSGate may still arrive.</div>
     ${field('Administrator password', 'password', '', 'password', 'autocomplete="current-password" required')}
     ${field('Type RESET to confirm', 'confirmation', '', 'text', 'pattern="RESET" required autocomplete="off" autocapitalize="characters"')}`,
    async (d) => {
      if (syncing || (await pending()).length) throw Error('Resolve pending transactions first.')
      const result = await api('reset-operational-data', {
        password: d.password,
        confirmation: d.confirmation,
        keepCustomers: !!d.keepCustomers,
        restartTickets: !!d.restartTickets,
        fingerprint: p.fingerprint,
      })
      session = null
      login()
      pop(
        'Reset complete',
        '<p>Sign in again to start a new set of orders.</p><p>Safety backup</p><strong>' +
          esc(result.guard) +
          '</strong>' +
          btn('Back to login', 'close', 'check', 'primary'),
      )
    },
    'Reset Operational Data',
  )
  $('button[type=submit]', modal).classList.add('destructive')
}
async function logs() {
  let rows = await api('logs')
  frame(
    'SMS Activity Logs',
    `<div class="stack">${search('Ticket, customer or message…')}<div class="grid2">${select('Queue status', 'status', ['All', 'Queued', 'Sending', 'Accepted', 'Sent', 'Delivered', 'Failed', 'Retrying', 'Cancelled'])}${select('Event', 'event', [['', 'All'], ...Object.entries(eventNames)])}</div>${btn('Export CSV', 'export', 'download')}<div class="stack" id="list"></div></div>`,
    'more',
  )
  const listElement = $('#list')
  function draw() {
    const expanded = new Set($$('details[open]', listElement).map((v) => v.dataset.logId))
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
          panel(`<div class="section"><b>${r.ticket} · ${esc(r.name)}</b><span class="badge sms-state ${r.state === 'Failed' ? 'destructive' : r.state === 'Delivered' ? 's4' : r.state === 'Retrying' ? 's0' : 's1'}">${r.reconcile && r.state === 'Retrying' ? 'Checking' : esc(r.state)}</span></div>
 <small>${dt(r.created)} · ${esc(r.phone)}</small><strong>${eventNames[r.event]}</strong>
 <div class="sms-example">${esc(r.body.replace('[private link]', '[Private tracking link]'))}</div>
 ${row('Send attempts', r.attempts)}${row('Gateway', esc(r.response) || '—')}${r.error ? '<div class="' + (r.due ? 'warning' : 'error') + '">' + esc(r.error) + '</div>' : ''}${r.due ? row(r.reconcile ? 'Next status check' : r.attempts ? 'Automatic retry' : 'Scheduled', dt(r.due, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit', second: '2-digit' })) : ''}
 <details data-log-id="${esc(r.id)}" ${expanded.has(r.id) ? 'open' : ''}><summary>Activity history</summary>${r.history.map((h) => row(dt(h.stamp), esc(h.state + ' ' + h.response + ' ' + h.error))).join('')}</details>`),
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
  async function refreshLogs() {
    if (!listElement.isConnected || !session) return
    if (!document.hidden && navigator.onLine) {
      try {
        const next = await api('logs')
        if (!listElement.isConnected) return
        if (JSON.stringify(next) !== JSON.stringify(rows)) {
          rows = next
          draw()
        }
      } catch (e) {
        if (listElement.isConnected) toast('Could not refresh SMS activity. Retrying automatically.')
      }
    }
    if (listElement.isConnected) setTimeout(refreshLogs, 15000)
  }
  setTimeout(refreshLogs, 15000)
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
    `<div class="stack">${btn('Create Backup', 'backup', 'database-backup', 'primary')}${panel(list.map((r, i) => menu(dt(r.time), 'restore:' + i, 'archive-restore', 'Restore · ' + Math.ceil(r.size / 1024) + ' KB')).join('') || empty('No backups yet.'))}
     ${panel('<h3>Reset Operational Data</h3><small>Clear test transactions before opening the shop. A verified backup is created first. You can keep your customer directory.</small>' + btn('Reset Operational Data', 'reviewReset', 'trash-2', 'outline destructive'))}</div>`,
    'more',
  )
  $('[data-act=reviewReset]').onclick = reviewReset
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
