async function go(k, arg = '') {
  if (!session) return login()
  if (restricted.includes(k) && !isAdmin()) throw Error('Administrator access required')
  modal.close()
  modal.replaceChildren()
  document.body.classList.remove('drawer')
  current = k
  params = arg
  const handlers = {
    home,
    orders: laundry,
    operations: (arg) => floorUI.open('queue', arg),
    machines: (arg) => floorUI.open('machines', arg),
    new: newOrder,
    order,
    ticket: showTicket,
    customers: directory,
    customer,
    reports,
    more,
    printer,
    services: () => accountsOrRates(false),
    users: () => accountsOrRates(true),
    shop: () => shop(k),
    digital: () => shop(k),
    sms: () => smsPage(k),
    templates: () => smsPage(k),
    gateway: () => smsPage(k),
    logs,
    audit,
    queue,
    backups,
    about: () =>
      frame(
        'App Information',
        panel(
          img +
            '<h2>LaundryPro 1.0.0</h2><p>Shop operations · Asia/Manila · PHP</p><p>Digital tickets are order records, not tax invoices.</p>' +
            btn('Install app', 'install', 'download') +
            btn('Check for updates', 'updates', 'refresh-cw'),
        ),
        'more',
      ),
  }
  if (!handlers[k]) return
  app.setAttribute('aria-busy', 'true')
  try {
    await handlers[k](arg)
  } finally {
    app.removeAttribute('aria-busy')
  }
}
async function act(key, arg) {
  if (key.startsWith('op-')) return floorUI.act(key.slice(3), arg)
  switch (key) {
    case 'close':
      modal.close()
      modal.replaceChildren()
      return
    case 'eye': {
      const p = $('[name=password]')
      p.type = p.type === 'password' ? 'text' : 'password'
      break
    }
    case 'sidebar':
      document.body.classList.toggle(innerWidth < 1000 ? 'drawer' : 'collapsed')
      break
    case 'logout': {
      if (
        (await pending()).length &&
        !confirm(
          'Unsynced transactions remain encrypted here. Sign back in on this device to sync. Sign out?',
        )
      )
        return
      try {
        await api('logout', {})
      } catch {}
      session = null
      activeOrder = null
      bridgeToken = ''
      config = {}
      login()
      break
    }
    case 'install':
      if (installed) {
        await installed.prompt()
        installed = null
      } else
        pop(
          'Install LaundryPro',
          '<p>iPhone or iPad · Open in Safari. Tap Share, then Add to Home Screen. Enable Open as Web App if shown, then tap Add.</p><p>Android · Open the browser menu and choose Install app or Add to Home screen when available.</p>',
        )
      break
    case 'updates': {
      const r = await navigator.serviceWorker?.getRegistration()
      await r?.update()
      if (r?.waiting && confirm('Apply update and sign in again?')) r.waiting.postMessage('apply')
      else toast(r?.waiting ? 'Update pending' : 'No waiting update.')
      break
    }
    case 'backup':
      await api('backup', {})
      return go('backups')
    case 'probe':
      await api('probe', {})
      return go('gateway')
    case 'sync':
      await api('config')
      await sync()
      return go('queue')
    case 'discard':
      if (confirm('Remove this rejected local transaction?')) {
        await localOp('delete', arg)
        await go('queue')
      }
      break
    case 'addCustomer':
      return editCustomer()
    case 'print':
      return printOrder(activeOrder)
    case 'testPrint':
      return printOrder(testOrder())
    case 'preview':
      return pop('Ticket Preview', '<pre class="preview">' + esc(receipt(testOrder())) + '</pre>')
    default:
      if (pages[key] || ['order', 'ticket', 'customer'].includes(key)) return go(key, arg)
  }
}
document.addEventListener('click', async (e) => {
  if (document.body.classList.contains('drawer') && !e.target.closest('aside')) {
    document.body.classList.remove('drawer')
    return
  }
  const b = e.target.closest('[data-act]')
  if (!b || b.onclick || b.disabled) return
  b.disabled = true
  try {
    await act(...b.dataset.act.split(':'))
  } catch (error) {
    showError(error)
  } finally {
    b.disabled = false
  }
})
window.addEventListener('offline', () => {
  online = false
  connection()
})
window.addEventListener('online', async () => {
  online = true
  await sync()
  if (session && current === 'queue') await queue()
})
setInterval(async () => {
  if (session && !document.hidden && navigator.onLine && (await pending()).length && !$('form[data-busy]')) {
    await sync()
    if (current === 'queue') await queue()
  }
}, 30000)
window.addEventListener('beforeinstallprompt', (e) => {
  e.preventDefault()
  installed = e
})
if ('serviceWorker' in navigator) {
  navigator.serviceWorker
    .register('./sw.js')
    .then((r) => {
      r.onupdatefound = () => {
        const w = r.installing
        w.onstatechange = () => {
          if (w.state === 'installed' && navigator.serviceWorker.controller)
            toast('Update available in App Information.')
        }
      }
    })
    .catch(() => toast('Offline shell unavailable.'))
  navigator.serviceWorker.addEventListener('controllerchange', () => location.reload())
}
login()
