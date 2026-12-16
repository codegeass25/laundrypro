let prefs = JSON.parse(localStorage.getItem('laundry.printer') || 'null') || {
  enabled: false,
  method: 'system',
  paper: '58',
  auto: false,
}
let bridgeToken = '',
  bleDevice = null
const modes = {
  raw: 'Android Bluetooth · RawBT',
  system: 'System Print / AirPrint',
  wifi: 'Wi-Fi · System Print',
  ble: 'Compatible Web Bluetooth',
  bridge: 'Local Print Server',
}
const instructions = {
  raw: 'Install RawBT Print Service on Android. Pair the printer in Bluetooth settings, select it in RawBT and choose the ESC/POS driver. Save settings, then test print. If the app does not open, use system printing or your digital ticket.',
  system:
    'Select Print, then choose the printer in the system dialog. On iPhone or iPad use an AirPrint printer on the same network. Set the roll width in printer settings.',
  wifi: 'Install the network printer in the operating system or its print service. Choose it in the print dialog. For raw LAN printers use the authenticated local server option.',
  ble: 'Requires a compatible ESC/POS BLE printer with a documented writable GATT characteristic and QR support, plus a supported browser. Enter the manufacturer’s exact service and characteristic UUIDs. Bluetooth Classic is unsupported.',
  bridge:
    'Run the LaundryPro print bridge on the printer network. Use a trusted HTTPS address or loopback. Enter its private key once per session.',
}
function testOrder() {
  return {
    test: true,
    ticket: 'TEST PRINT',
    name: 'Printer setup',
    phone: '',
    shop: config.shop,
    created: Date.now(),
    items: [],
    total: 0,
    paid: 0,
    link: 'https://laundrypro.mdmsportal.uk/health',
  }
}
function printer() {
  frame(
    'Printer Settings',
    panel(`<form class="stack">${toggle('Enable Thermal Printer', 'enabled', prefs.enabled)}<small>Print a physical laundry ticket on this device.</small>
 <section class="stack" id="printerFields"><h3>Printing Method</h3>${Object.entries(modes)
   .map(
     ([id, title]) =>
       `<label class="radio"><input type="radio" name="mode" value="${id}" ${prefs.method === id ? 'checked' : ''}>${title}</label>`,
   )
   .join('')}
 <p id="directions"></p><div id="btFields">${field('Service UUID', 'service', prefs.service)}${field('Write characteristic UUID', 'characteristic', prefs.characteristic)}</div>
 <div id="bridgeFields">${field('Print bridge URL', 'bridge', prefs.bridge || 'http://127.0.0.1:1851/print')}${field('Session key', 'key', '', 'password', 'autocomplete="off"')}</div>
 ${select(
   'Paper Size',
   'paper',
   [
     ['58', '58mm (Default)'],
     ['80', '80mm'],
   ],
   prefs.paper,
 )}${toggle('Auto Print After New Order', 'auto', prefs.auto)}<small>Requires a connected BLE printer or authenticated print server. Other methods require a tap.</small></section>
 <div class="auto" id="digitalOnly">${ico('ticket')} Digital Ticket Only</div>${submit('Save Settings')}</form>
 ${prefs.enabled ? btn('Ticket Preview', 'preview', 'ticket') + btn('Test Print', 'testPrint', 'printer') : ''}`),
    'more',
  )
  const f = $('form'),
    e = f.elements
  function update() {
    const m = e.mode.value
    $('#directions').textContent = instructions[m]
    $('#printerFields').hidden = !e.enabled.checked
    $('#digitalOnly').hidden = e.enabled.checked
    $('#btFields').hidden = m !== 'ble'
    $('#bridgeFields').hidden = m !== 'bridge'
    e.auto.disabled = !['bridge', 'ble'].includes(m)
    if (e.auto.disabled) e.auto.checked = false
  }
  f.onchange = update
  update()
  formHandler(f, async (d) => {
    if (
      d.enabled &&
      d.mode === 'bridge' &&
      !/^https:\/\/[^/]+\/print$|^http:\/\/(127\.0\.0\.1|localhost):\d+\/print$/.test(d.bridge)
    )
      throw Error('Use a trusted HTTPS bridge or loopback /print URL.')
    if (d.enabled && d.mode === 'ble' && (!d.service || !d.characteristic))
      throw Error('Both UUIDs are required')
    if (d.bridge !== prefs.bridge) bridgeToken = ''
    bridgeToken = d.key || bridgeToken
    prefs = {
      enabled: !!d.enabled,
      method: d.mode,
      paper: d.paper,
      auto: !!d.auto,
      service: d.service,
      characteristic: d.characteristic,
      bridge: d.bridge,
    }
    localStorage.setItem('laundry.printer', JSON.stringify(prefs))
    printer()
    toast('Printer preferences saved')
  })
}
function receipt(o) {
  const width = prefs.paper === '80' ? 46 : 30
  const tidy = (v) =>
    String(v)
      .normalize('NFKD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/[^\x20-\x7e]/g, '?')
  const wrap = (v) => tidy(v).match(new RegExp('.{1,' + width + '}', 'g')) || []
  const center = (v) => wrap(v).map((s) => ' '.repeat(Math.floor((width - s.length) / 2)) + s)
  const price = (n) => 'P' + (n / 100).toFixed(2)
  const pair = (a, b) => a + ' '.repeat(Math.max(1, width - a.length - b.length)) + b
  const rule = '-'.repeat(width)
  return [
    ...center(o.shop.name),
    ...center(o.shop.address),
    ...center(o.shop.contact),
    rule,
    ...center('LAUNDRY TICKET'),
    ...center(o.ticket),
    ...wrap(dt(o.created)),
    ...wrap(o.name),
    ...wrap(o.phone),
    rule,
    ...o.items.flatMap((i) => [...wrap(i.name), ...wrap(pair(i.qty / 1000 + ' ' + i.unit, price(i.amount)))]),
    rule,
    pair('Total', price(o.total)),
    pair('Paid', price(o.paid)),
    pair('Balance', price(o.total - o.paid)),
    ...center(payState(o)),
    ...center(o.shop.footer),
    '',
  ].join('\n')
}
function escpos(o) {
  const bytes = [27, 64, 27, 77, 0, ...new TextEncoder().encode(receipt(o)), 27, 97, 1]
  if (o.link) {
    const data = [...new TextEncoder().encode(o.link)],
      n = data.length + 3
    bytes.push(
      29,
      40,
      107,
      4,
      0,
      49,
      65,
      50,
      0,
      29,
      40,
      107,
      3,
      0,
      49,
      67,
      prefs.paper === '80' ? 7 : 5,
      29,
      40,
      107,
      3,
      0,
      49,
      69,
      49,
      29,
      40,
      107,
      n % 256,
      Math.floor(n / 256),
      49,
      80,
      48,
      ...data,
      29,
      40,
      107,
      3,
      0,
      49,
      81,
      48,
    )
  }
  return Uint8Array.from([...bytes, 10, 10, 10, 27, 64])
}
function rawURL(o) {
  return 'rawbt:base64,' + btoa(String.fromCharCode(...escpos(o)))
}
async function printOrder(o, auto = false) {
  if (!prefs.enabled) return
  try {
    if (auto && !['ble', 'bridge'].includes(prefs.method)) throw Error('Tap Print to continue.')
    if (prefs.method === 'raw') {
      if (!/Android/i.test(navigator.userAgent)) throw Error('RawBT requires Android.')
      location.href = rawURL(o)
      toast('If RawBT does not open, choose System Print in Printer Settings.')
    } else if (prefs.method === 'ble') {
      if (!navigator.bluetooth) throw Error('Web Bluetooth is unavailable.')
      const uuid = (x) => (/^[\da-f]{4}$/i.test(x) ? parseInt(x, 16) : x.toLowerCase())
      const service = uuid(prefs.service)
      if (!bleDevice?.gatt.connected) {
        if (auto) throw Error('Connect your BLE printer first.')
        bleDevice = await navigator.bluetooth.requestDevice({ filters: [{ services: [service] }] })
        await bleDevice.gatt.connect()
      }
      const s = await bleDevice.gatt.getPrimaryService(service),
        c = await s.getCharacteristic(uuid(prefs.characteristic)),
        bytes = escpos(o)
      for (let i = 0; i < bytes.length; i += 20) {
        const part = bytes.slice(i, i + 20)
        if (c.properties.write) await c.writeValueWithResponse(part)
        else await c.writeValueWithoutResponse(part)
      }
    } else if (prefs.method === 'bridge') {
      if (!bridgeToken) throw Error('Enter the print bridge session key.')
      const r = await fetch(prefs.bridge, {
        method: 'POST',
        headers: { Authorization: 'Bearer ' + bridgeToken, 'Content-Type': 'application/json' },
        body: JSON.stringify({ bytes: btoa(String.fromCharCode(...escpos(o))) }),
        redirect: 'error',
        signal: AbortSignal.timeout(8000),
      })
      if (!r.ok) throw Error('Bridge unavailable or access denied.')
      toast('Submitted to the print server.')
    } else {
      const t = $('#thermal')
      t.innerHTML = `<div class="roll p${prefs.paper}"><pre>${esc(receipt(o))}</pre>${o.link ? '<img alt="Tracking QR">' : ''}</div>`
      let src
      if (o.link) {
        if (!o.test) src = URL.createObjectURL(await getFile(o, 'qr'))
        $('img', t).src = src || 'assets/images/print-test.png'
        await $('img', t).decode()
      }
      document.body.classList.add('printing')
      try {
        window.print()
      } finally {
        document.body.classList.remove('printing')
        t.innerHTML = ''
        if (src) URL.revokeObjectURL(src)
      }
    }
  } catch (e) {
    toast('Print unavailable. ' + e.message + ' Digital tickets remain available.')
  }
}
