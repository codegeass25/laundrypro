const token = new URLSearchParams(location.search).get('t') || ''
let last = '',
  running = false,
  lastTime = ''
async function refresh() {
  if (running || document.hidden) return
  running = true
  try {
    const r = await fetch('/api/track', {
      headers: { 'X-Tracking-Token': token },
      cache: 'no-store',
      signal: AbortSignal.timeout(9000),
    })
    if (r.status === 404) {
      $('#app').innerHTML =
        '<section class="panel empty">This tracking link is invalid or has expired.</section>'
      last = ''
      return
    }
    if (!r.ok) throw Error()
    const o = await r.json(),
      data = JSON.stringify(o)
    if (data !== last) {
      last = data
      const expanded = $('details')?.open
      $('#app').innerHTML =
        `<header class="trackHead"><div>${img}<div>${brand}<div>Track Your Laundry</div></div></div>${img}</header>
 <section class="trackBody stack"><div class="trackCols"><article class="panel">
 <h2>Order ${o.ticket}</h2><b>${ico('user-round', 16)} ${esc(o.name)}</b>${timeline(o, true)}</article>
 <div class="trackSide"><div class="estimate">Estimated Ready<b>${stamp(o.eta)}</b></div>${lineItems(o)}${amounts(o)}${row('Payment', payState(o))}</div></div>
 <div id="last" role="status"></div>${downloads(o)}
 <details ${expanded ? 'open' : ''}><summary>${ico('ticket')} View Digital Ticket</summary>${ticket(o)}</details>
 <article class="panel"><b>${esc(o.shop.name)}</b><p>${esc(o.shop.address)}</p>${o.shop.contact ? `<a class="outline" href="tel:${o.shop.contact.replace(/[^\d+]/g, '')}">${ico('phone')} ${esc(o.shop.contact)}</a>` : ''}</article></section>`
      bindTicket(o)
    }
    lastTime = 'Updated ' + time(Date.now()) + ' · Manila'
    $('#last').textContent = lastTime
    $('#last').className = ''
  } catch (e) {
    if ($('#last')) {
      $('#last').className = 'error'
      $('#last').textContent = 'Offline · information may be stale. ' + lastTime
    } else $('#app').innerHTML = '<div class="empty">Unable to load the order. Retrying automatically…</div>'
  } finally {
    running = false
  }
}
refresh()
setInterval(refresh, 10000)
document.addEventListener('visibilitychange', refresh)
