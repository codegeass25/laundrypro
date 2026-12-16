const query = new URLSearchParams(location.search)
let token = query.get('t') || ''
let last = '',
  running = false,
  lastTime = ''
async function refresh() {
  if (!token || running || document.hidden) return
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
function entryCard(title, content) {
  $('#app').innerHTML =
    `<header class="trackHead"><div>${img}<div>${brand}<div>Track Your Laundry</div></div></div>${img}</header>
    <section class="trackBody stack"><article class="panel stack"><h2>${title}</h2>${content}</article>
    <a class="plain staff-link" href="/index.html">${ico('lock-keyhole', 16)} Staff login</a></section>`
}
function entry(message = '') {
  entryCard(
    'Track my laundry',
    `<form id="track-code" class="stack">
    <p>Enter the 12-character code from your SMS. If the link ends in ?c= followed by a code, enter just that code or paste the full link.</p>
    <label>Tracking code<input name="code" placeholder="XXXX-XXXX-XXXX" autocomplete="off" autocapitalize="characters" autocorrect="off" spellcheck="false" maxlength="200" required></label>
    <div class="error" role="alert">${esc(message)}</div>
    <button type="submit" class="primary">${ico('search')} Track my laundry</button></form>`,
  )
  const f = $('#track-code')
  f.onsubmit = async (e) => {
    e.preventDefault()
    const raw = f.elements.code.value.trim()
    const code = raw.split(/#|\?c=/i).at(-1)
    $('button', f).disabled = true
    await openCode(code)
  }
}
async function openCode(code) {
  try {
    const r = await fetch('/api/track-code', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ code }),
      cache: 'no-store',
      signal: AbortSignal.timeout(9000),
    })
    if (r.status === 404) return entry('This code is invalid or has expired. Check the code in your SMS.')
    if (r.status === 429) return entry('Too many attempts. Wait a minute before trying again.')
    if (!r.ok) throw Error()
    const data = await r.json()
    if (data.demo) {
      entryCard(
        'Tracking test successful',
        `<div class="auto">${ico('check-check')} The test code was recognized.</div>
        <p>This is a LaundryPro test. No order was created and no customer details were used.</p>
        <a class="outline" href="/track">Track another order</a>`,
      )
      return
    }
    if (!/^[A-Za-z0-9_-]{32}$/.test(data.token || '')) throw Error()
    token = data.token
    await refresh()
  } catch {
    entry('Unable to reach LaundryPro. Check your connection and try again.')
  }
}
const smsCode = location.hash.slice(1) || query.get('c')
if (token) refresh()
else if (smsCode) openCode(smsCode)
else entry()
window.addEventListener('hashchange', () => location.reload())
setInterval(refresh, 10000)
document.addEventListener('visibilitychange', refresh)
