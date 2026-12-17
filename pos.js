function paymentFields() {
  return `<h3>Payment</h3>${select(
    'Payment arrangement',
    'plan',
    [
      ['later', 'Pay upon pickup'],
      ['full', 'Full payment'],
      ['partial', 'Partial payment'],
    ],
    'later',
  )}<section id="payBlock" hidden class="stack"><h3>Payment Method</h3>
 <div class="methods">${config.shop.methods.map((n, i) => `<label><input type="radio" name="method" value="${esc(n)}" ${i === 0 ? 'checked' : ''}><span>${ico(i === 0 ? 'banknote' : i === 1 ? 'wallet' : 'credit-card')}${esc(n)}</span></label>`).join('')}</div>
 ${field('Amount tendered (₱)', 'tender', '', 'number', numProps)}<div id="verified">${toggle('I verified this payment', 'verified')}</div></section>`
}
function payHandler(form, total, existing = 0) {
  const el = form.elements
  const due = () => total() - existing
  function refresh(reset = false) {
    const cash = el.method.value === 'Cash',
      later = el.plan.value === 'later'
    $('#payBlock', form).hidden = later
    $('#verified', form).hidden = cash
    el.tender.required = !later
    el.tender.disabled = later
    el.verified.required = !cash && !later
    if (reset || later) {
      el.tender.value = el.plan.value === 'full' ? (due() / 100).toFixed(2) : ''
      el.verified.checked = false
    }
    const n = money(el.tender.value)
    $('#summary', form).innerHTML =
      '<h3>Amount Summary</h3>' +
      amounts({ total: total(), paid: existing + Math.min(n, due()) }) +
      (n > due() && cash ? row('Cash change', php(n - due()), 'green') : '')
  }
  el.plan.onchange = () => refresh(true)
  $$('[name=method]', form).forEach((input) => (input.onchange = () => refresh(true)))
  el.tender.oninput = () => {
    el.verified.checked = false
    refresh()
  }
  refresh(true)
  return {
    refresh,
    read: () => {
      const plan = el.plan.value,
        tender = money(el.tender.value),
        method = el.method.value,
        verified = el.verified.checked
      if (plan === 'later') return
      if (
        !tender ||
        tender < 0 ||
        (plan === 'partial' && tender >= due()) ||
        (plan === 'full' && tender < due())
      )
        throw Error('Check the amount and payment arrangement.')
      if (method !== 'Cash' && (!verified || tender > due()))
        throw Error('Verify the exact electronic payment before continuing.')
      return { tender, method, verified, balance: due() }
    },
  }
}
async function transact(path, body) {
  const key = crypto.randomUUID()
  let saved = false
  try {
    await stage(path, body, key)
    saved = true
  } catch {
    if (!navigator.onLine) throw Error('Secure offline storage unavailable. Reconnect before saving.')
  }
  let result
  try {
    result = await api(path, body, key)
  } catch (e) {
    if (saved && e.status && e.status < 500 && ![401, 408, 429].includes(e.status)) {
      await localOp('delete', key)
      throw e
    }
    if (!saved) throw Error('Unable to confirm. Check the server record before retrying.')
    modal.close()
    if (session) await go('queue')
    toast('Pending sync · Not yet confirmed')
    return
  }
  if (saved)
    await localOp('delete', key).catch(() => toast('Confirmed. The local queue will reconcile on reconnect.'))
  modal.close()
  toast('Saved' + (result.change ? ' · Cash change ' + php(result.change) : ''))
  await go('order', result.id)
  if (path === 'orders' && prefs.enabled && prefs.auto && activeOrder?.id === result.id)
    printOrder(activeOrder, true)
}
async function queue() {
  const list = await pending(),
    html = []
  for (const x of list) {
    const { path, body } = await decrypt(x)
    html.push(
      panel(
        '<b>' +
          (path === 'orders'
            ? 'New order · ' + esc(body.profile.name)
            : 'Payment · Order #' + path.split('/')[1]) +
          '</b>' +
          dt(x.time) +
          '<small>Pending · no server confirmation</small>' +
          (x.error
            ? '<div class="error">' +
              esc(x.error) +
              '</div>' +
              btn('Remove rejected entry', 'discard:' + x.key, 'trash-2')
            : ''),
      ),
    )
  }
  frame(
    'Pending Sync',
    `<div class="stack"><p>Only confirmed records appear in reports. Keep this device signed in or sign back in as the same user. Browser storage can be cleared by the operating system.</p>${html.join('') || empty('No pending transactions for this account.')}${btn('Check connection & sync', 'sync', 'refresh-cw')}</div>`,
    'home',
  )
}
async function newOrder(cid) {
  let customers = [],
    selected = null,
    lookup = 0
  if (navigator.onLine)
    try {
      config = await api('config')
      if (cid) selected = (await api('customers/' + cid)).customer
    } catch (e) {
      if (!session) throw e
    }
  const services = config.services.filter((s) => s.active && s.unit !== 'extra'),
    extras = config.services.filter((s) => s.active && s.unit === 'extra')
  let service = services[0]
  const eta = new Date(Date.now() + 11 * 3600000).toISOString().slice(0, 16)
  frame(
    'New Laundry Order',
    `<form class="pos stack"><div class="stack">${panel(`<div id="customer"></div>${btn('New Customer', 'inlineCustomer', 'circle-plus', 'plain')}`)}
 <h3>${ico('washing-machine')} Service Type</h3><div class="serviceGrid">${services.map((s, i) => btn(`<b>${unit[s.unit]}</b><small>${esc(s.name)}<br>${php(s.rate)} / ${s.unit}${s.minimum ? '<br>Min ' + php(s.minimum) : ''}</small>`, 'service:' + s.id, iconUnit[s.unit], i ? 'service' : 'service active')).join('')}</div>
 <h3 id="qtyLabel"></h3><div class="stepper">${btn('', 'minus', 'minus', 'round')}<input type="number" name="quantity" value="1" min=".001" max="999" inputmode="decimal" required aria-label="Quantity">${btn('', 'plus', 'plus', 'round')}</div>
 ${extras.length ? `<details><summary>${ico('plus')} Additional Services</summary>${extras.map((s) => field(esc(s.name) + ' · ' + php(s.rate), 'extra' + s.id, 0, 'number', 'min=0 max=999 step=1')).join('')}</details>` : ''}
 ${floorUI.plan()}
 </div><div class="stack"><article class="panel" id="summary"></article>${paymentFields()}
 ${field('Estimated completion · Manila', 'eta', eta, 'datetime-local', 'required')}${field('Notes (optional)', 'notes', '', 'text', 'maxlength=500')}
 </div><div class="checkout">${submit('Create Order')}</div></form>`,
    'home',
  )
  const form = $('.pos'),
    el = form.elements,
    q = el.quantity
  const drawCustomer = (fresh = false) => {
    $('#customer').innerHTML = selected
      ? btn(
          `<div><small>Customer</small><b>${esc(selected.name)}</b><br>${esc(selected.phone)}</div>${ico('chevron-right')}`,
          'pick',
          'user-round',
          'menu',
        )
      : fresh
        ? `<div class="stack">${profileFields()}${btn('Find existing customer', 'pick', 'search', 'plain')}</div>`
        : search('Find a customer…') + '<div id="matches"></div>'
    if (el.search) {
      el.search.oninput = async () => {
        const rev = ++lookup
        const found = (await api('search', { kind: 'customers', q: el.search.value })).rows
        if (!el.search || !form.isConnected || rev !== lookup) return
        customers = found
        $('#matches').innerHTML =
          customers
            .slice(0, 6)
            .map((o) => menu(esc(o.name), 'choose:' + o.id, 'user-round', o.phone))
            .join('') || empty('No match. Add a new customer.')
        $$('[data-act^="choose:"]').forEach(
          (b) =>
            (b.onclick = () => {
              selected = customers.find((o) => o.id == b.dataset.act.split(':')[1])
              drawCustomer()
            }),
        )
      }
      if (navigator.onLine) el.search.onfocus = el.search.oninput
    }
    const pick = $('[data-act=pick]')
    if (pick)
      pick.onclick = () => {
        selected = null
        drawCustomer()
        el.search.focus()
      }
  }
  drawCustomer()
  floorUI.bindPlan(form)
  $('[data-act=inlineCustomer]').onclick = () => {
    selected = null
    drawCustomer(true)
    el.name.focus()
  }
  const line = (s, v) => ({
    id: s.id,
    qty: Math.round(v * 1000),
    rate: s.rate,
    minimum: s.minimum,
    unit: s.unit,
  })
  const lines = () => [
    line(service, +q.value),
    ...extras.filter((s) => +el['extra' + s.id].value).map((s) => line(s, +el['extra' + s.id].value)),
  ]
  const total = () =>
    lines().reduce((n, i) => n + Math.max(i.minimum, Math.floor((i.rate * i.qty + 500) / 1000)), 0)
  const payment = payHandler(form, total)
  function adjust() {
    const kg = service.unit === 'kg'
    q.step = kg ? '.001' : '1'
    q.min = q.step
    $('#qtyLabel').innerHTML = ico('weight') + (kg ? 'Weight (kg)' : 'Quantity (' + service.unit + ')')
    payment.refresh(true)
  }
  adjust()
  $$('.service').forEach(
    (b) =>
      (b.onclick = () => {
        service = services.find((s) => s.id == b.dataset.act.split(':')[1])
        $$('.service').forEach((n) => n.classList.toggle('active', n === b))
        q.value = 1
        adjust()
      }),
  )
  q.oninput = adjust
  for (const s of extras) el['extra' + s.id].oninput = adjust
  for (const [act, n] of [
    ['minus', -1],
    ['plus', 1],
  ])
    $('[data-act=' + act + ']').onclick = () => {
      q.value = Math.min(
        999,
        Math.max(service.unit === 'kg' ? 0.5 : 1, +q.value + n * (service.unit === 'kg' ? 0.5 : 1)),
      )
      adjust()
    }
  formHandler(form, async (d) => {
    if (!selected && !d.name) throw Error('Choose a customer or tap New Customer.')
    await transact('orders', {
      customer: selected?.id,
      profile: selected ? { name: selected.name, phone: selected.phone } : validateCustomer(d),
      items: lines(),
      batches: floorUI.batches(form, service.unit, lines()[0].qty),
      eta: Date.parse(d.eta + ':00+08:00'),
      notes: d.notes,
      payment: payment.read(),
    })
  })
}
let activeOrder
async function order(id) {
  const o = (activeOrder = await api('orders/' + id))
  const unpaid = o.total > o.paid
  frame(
    'Order ' + o.ticket,
    `<div class="stack detail">${panel(`<div class="section"><h2>${ico('shirt', 28)} ${o.ticket}</h2>${badge(o.status)}</div>
 <div class="section"><div><strong>${esc(o.name)}</strong><br>${esc(o.phone)}</div><a class="round green" href="tel:${o.phone}">${ico('phone')}</a></div>
 <div>${lineItems(o)}${amounts(o)}${row('Payment', payState(o))}${row('Estimated ready', stamp(o.eta))}${o.notes ? row('Notes', esc(o.notes)) : ''}</div>`)}
 ${timeline(o)}
 ${o.status < 5 ? btn('Queue & batches', 'operations:' + id, 'layers') : ''}
 ${o.status === 4 ? btn('Claim order', 'advance', 'check-check', 'primary') : ''}
 ${o.automated ? '<div class="auto">' + ico('message-square-more') + ' SMS Notifications · Automated</div>' : ''}
 ${unpaid ? btn('Record Payment', 'payment', 'wallet', 'primary') : ''}
 ${btn('View Digital Ticket', 'ticket:' + id, 'ticket')}
 ${prefs.enabled ? btn('Print / Reprint Ticket', 'print', 'printer') : ''}
 ${o.timer ? btn(timerText(o.timer), 'timer', 'timer') : ''}
 <details><summary>Payment history</summary>${paymentRows(o.payments)}</details>
 <details><summary>Status history</summary>${o.history.map((h) => row(names[h.status] + '<small>' + dt(h.stamp) + '</small>', esc(h.username) + '<small>' + esc(h.remarks) + '</small>')).join('')}</details></div>`,
    'orders',
  )
  const post = async (action, body) => {
    await api('orders/' + id + '/' + action, body)
    await go('order', id)
  }
  const advance = $('[data-act=advance]')
  if (advance)
    advance.onclick = () => {
      const claim = o.status === 4
      pop(
        'Update Status',
        `<h3>${names[o.status]} → ${names[o.status + 1]}</h3>${field('Remarks', 'remarks', '', 'text', 'maxlength=250')}${claim ? toggle('Confirm laundry was collected', 'confirmed') : ''}${claim && unpaid ? (isAdmin() ? toggle('Override unpaid balance · reason required', 'override') : '<p class="error">Payment required before pickup.</p>') : ''}`,
        claim && unpaid && !isAdmin()
          ? null
          : (d) =>
              post('status', {
                status: o.status + 1,
                remarks: d.remarks,
                confirmed: !!d.confirmed,
                override: !!d.override,
              }),
        claim ? 'Confirm Pickup' : 'Update Status',
      )
    }
  if (unpaid)
    $('[data-act=payment]').onclick = () => {
      let payment
      pop(
        'Record Payment',
        `<div id="summary"></div>${paymentFields()}`,
        async () => {
          const p = payment.read()
          if (!p) throw Error('Choose a payment amount')
          await transact('orders/' + id + '/payment', p)
        },
        'Record Payment',
      )
      const f = $('form', modal)
      f.elements.plan.options[0].remove()
      payment = payHandler(f, () => o.total, o.paid)
    }
  const timer = $('[data-act=timer]')
  if (timer)
    timer.onclick = () =>
      pop(
        'Manual Timer',
        '<p>Check the machine when time elapses. Status will stay unchanged. Set 0 to cancel.</p>' +
          field('Minutes', 'minutes', 30, 'number', 'min=0 max=720 required'),
        (d) => post('timer', { minutes: +d.minutes, stage: o.status }),
      )
}
async function showTicket(id) {
  const o = (activeOrder = await api('orders/' + id))
  frame(
    'Digital Laundry Ticket',
    `<div class="stack">${ticket(o)}${downloads(o)}${prefs.enabled ? btn('Print / Reprint Ticket', 'print', 'printer') : ''}</div>`,
    'order:' + id,
  )
  bindTicket(o)
}
