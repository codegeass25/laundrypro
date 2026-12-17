const $ = (s, p = document) => p.querySelector(s),
  $$ = (s, p = document) => [...p.querySelectorAll(s)]
const apiBase =
  location.pathname === '/track' || ['127.0.0.1', 'localhost'].includes(location.hostname)
    ? location.origin
    : 'https://laundrypro.mdmsportal.uk'
const esc = (v) =>
  String(v ?? '').replace(
    /[&<>"']/g,
    (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c],
  )
const ico = (name, size = 22) =>
  `<svg aria-hidden="true" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.25" stroke-linecap="round" stroke-linejoin="round">${icons[name] || ''}</svg>`
const img = '<img class="machine" alt="" src="assets/illustrations/washer.svg">'
const brand = '<span class="brand">Laundry<span>Pro</span></span>'
const names = ['Received', 'Washing', 'Drying', 'Folding', 'Ready for Pickup', 'Claimed']
const symbols = ['package', 'washing-machine', 'wind', 'layers', 'check', 'check-check']
const php = (n) =>
  '₱' + (n / 100).toLocaleString('en-PH', { minimumFractionDigits: 2, maximumFractionDigits: 2 })
const day = (t = Date.now()) => new Date(t + 28800000).toISOString().slice(0, 10)
const dt = (
  t,
  fmt = { month: 'short', day: 'numeric', year: 'numeric', hour: 'numeric', minute: '2-digit' },
) => new Date(t).toLocaleString('en-PH', { timeZone: 'Asia/Manila', ...fmt })
const time = (t) => dt(t, { hour: 'numeric', minute: '2-digit' })
const stamp = (t) => dt(t, { month: 'short', day: 'numeric', hour: 'numeric', minute: '2-digit' })
const badge = (i) => `<span class="badge s${i}">${names[i]}</span>`
const payState = (o) => (o.paid === o.total ? 'Paid' : o.paid ? 'Partial' : 'Unpaid')
const row = (key, value, cl = '') => `<div class="row ${cl}"><span>${key}</span><b>${value}</b></div>`
const lineItems = (o) =>
  o.items.map((i) => row(esc(i.name), i.qty / 1000 + ' ' + i.unit + ' · ' + php(i.amount))).join('')
const amounts = (o) =>
  row('Total Amount', php(o.total), 'blue') +
  row('Amount Paid', php(o.paid)) +
  row('Balance', php(o.total - o.paid), o.total > o.paid ? 'red' : 'green')
function timeline(o, vertical = false) {
  return `<div class="timeline ${vertical ? 'vertical' : ''}">${names.map((n, i) => `<div class="stage ${i < o.status ? 'done' : i === o.status ? 'current' : ''}"><span class="dot">${ico(i < o.status ? 'check' : symbols[i], 18)}</span><div>${n}${o.history.find((x) => x.status === i) ? '<small>' + (vertical ? stamp : time)(o.history.find((x) => x.status === i).stamp) + '</small>' : i < o.status ? '<small>Skipped</small>' : ''}</div></div>`).join('')}</div>${o.batches?.length ? '<section class="panel"><h3>Batch progress</h3>' + o.batches.map((b) => row('Batch ' + b.seq, esc(b.label))).join('') + '</section>' : ''}`
}
let nt
function toast(s) {
  clearTimeout(nt)
  $('#notice').textContent = s
  nt = setTimeout(() => ($('#notice').textContent = ''), 5000)
}
const downloads = (o) =>
  o.link
    ? `<div class="stack actions"><button class="primary" data-file="pdf">${ico('download')} Download Ticket (PDF)</button><button class="outline" data-file="png">${ico('download')} Download Ticket (PNG)</button>${navigator.share ? '<button class="outline" data-file="share">' + ico('share-2') + ' Share Ticket</button>' : ''}</div>`
    : '<p>Tracking link expired</p>'
const ticket = (o) =>
  `<article class="paper">${img}<h2>${esc(o.shop.name)}</h2><strong>LAUNDRY TICKET</strong><p>${esc(o.shop.address)} ${esc(o.shop.contact)}</p>${row('Ticket', o.ticket)}${row('Date', dt(o.created))}${row('Customer', esc(o.name))}${row('Mobile', esc(o.phone))}<hr>${lineItems(o)}<hr>${amounts(o)}<strong>${payState(o)}</strong>${o.link ? `<img class="qr" alt="Tracking QR code"><b>${o.ticket}</b><a class="trackingLink" href="${esc(o.link)}">${esc(o.link)}</a>` : ''}<hr>${esc(o.shop.footer)}<small>Order ticket · Not a tax invoice</small></article>`
async function getFile(o, type) {
  const r = await fetch(apiBase + '/api/ticket/' + type, {
    cache: 'no-store',
    headers: { 'X-Tracking-Token': new URL(o.link).searchParams.get('t') },
  })
  if (!r.ok) throw Error('Ticket unavailable. Check your connection or link.')
  return r.blob()
}
async function bindTicket(o) {
  for (const b of $$('[data-file]'))
    b.onclick = async () => {
      const type = b.dataset.file
      try {
        if (type === 'share') return await navigator.share({ title: o.ticket, url: o.link })
        b.disabled = true
        const blob = await getFile(o, type),
          link = document.createElement('a')
        link.href = URL.createObjectURL(blob)
        link.download = o.ticket + '.' + type
        link.target = '_blank'
        document.body.append(link)
        link.click()
        link.remove()
        setTimeout(() => URL.revokeObjectURL(link.href), 60000)
      } catch (e) {
        if (e.name !== 'AbortError') toast(e.message)
      } finally {
        b.disabled = false
      }
    }
  const q = $('.qr')
  if (q && o.link)
    try {
      const blob = await getFile(o, 'qr')
      q.onload = () => URL.revokeObjectURL(q.src)
      q.src = URL.createObjectURL(blob)
    } catch (e) {
      toast(e.message)
    }
}
