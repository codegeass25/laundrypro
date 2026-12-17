const floorUI = (() => {
  const modes = [
    'All',
    'Available',
    'Loaded',
    'Washing',
    'Drying',
    'Paused',
    'Awaiting unload',
    'Maintenance',
    'Archived',
  ]
  const types = ['All', 'Washer', 'Dryer', 'Combo']
  const stages = {
    all: 'All tickets',
    received: 'Received',
    drying: 'Drying',
    running: 'In process',
    folding: 'Fold & pack',
    packed: 'Pickup',
    review: 'Check location',
  }
  const routes = [
    ['both', 'Wash + dry'],
    ['wash', 'Wash only'],
    ['dry', 'Dry only'],
    ['fold', 'Fold only'],
  ]
  const plan = () =>
    `<article class="panel stack loadPlan"><div class="section"><h3>Processing batches</h3>${btn('Add batch', 'addBatch', 'plus', 'plain')}</div><small>One ticket and one bill. A single batch uses the billed kg. Weigh pieces or loads before assigning.</small><div id="batchRows" class="stack"></div></article>`
  function bindPlan(form) {
    const box = $('#batchRows', form)
    function add() {
      const i = box.children.length
      if (i >= 60) return toast('Maximum 60 batches per intake.')
      const key = crypto.randomUUID()
      box.insertAdjacentHTML(
        'beforeend',
        `<section class="batchEntry"><div class="section"><b>Batch ${i + 1}</b>${i ? btn('Remove', 'removeBatch', 'minus', 'plain') : ''}</div><div class="grid2">${select('Route', 'route' + key, routes, $('select', box)?.value || 'both')}${field('Weight (kg)', 'weight' + key, '', 'number', 'min=".001" max="999" step=".001" placeholder="Optional"')}${field('Basket', 'place' + key, 'Receiving', 'text', 'maxlength="60" required')}${field('Contents', 'contents' + key, '', 'text', 'maxlength="160" placeholder="e.g. Sheets"')}</div></section>`,
      )
      const entry = box.lastElementChild
      if (i)
        $('button', entry).onclick = () => {
          entry.remove()
          $$('.batchEntry .section b', box).forEach((n, j) => (n.textContent = 'Batch ' + (j + 1)))
        }
    }
    $('[data-act=addBatch]', form).onclick = add
    add()
  }
  function batches(form, unit, qty) {
    const rows = $$('.batchEntry', form)
    const list = rows.map((e) => {
      const [weight, place, contents] = $$('input', e)
      return {
        grams: weight.value
          ? Math.round(+weight.value * 1000)
          : unit === 'kg' && rows.length === 1
            ? qty
            : null,
        place: place.value,
        contents: contents.value,
        route: $('select', e).value,
      }
    })
    if (unit === 'kg' && (list.some((b) => !b.grams) || list.reduce((s, b) => s + b.grams, 0) !== qty))
      throw Error('Enter each batch weight. Their total must match the billed kg.')
    return list
  }
  let data,
    selected,
    tab = 'all',
    type = 'All',
    mode = 'All',
    searchTerm = '',
    last = 0,
    offset = 0,
    busy = null,
    stale = true,
    modalRev,
    alarm,
    speaker = false,
    seen = new Set()
  const photos = new Map()
  const now = () => Date.now() + offset
  const isOps = () => ['operations', 'machines'].includes(current)
  const list = () => data?.batches || []
  const machine = (mid) => data?.machines.find((m) => m.id === +mid)
  const batch = (id) => list().find((b) => b.id === +id)
  const kg = (g) => (g ? g / 1000 + ' kg' : 'Weigh first')
  const number = (b) => 'B' + b.seq + ' of ' + list().filter((x) => x.oid === b.oid).length
  const route = (b) => routes.find((x) => x[0] === b.route)?.[1]
  const capacity = (m) =>
    [m.wash ? 'Wash ' + kg(m.wash) : '', m.dry ? 'Dry ' + kg(m.dry) : ''].filter(Boolean).join(' · ')
  const action = (title, k, arg = '', cl = 'outline', icon = '') =>
    btn(title, 'op-' + k + ':' + arg, icon, cl)
  const badgeFor = (s) => `<span class="state tone${modes.indexOf(s)}">${esc(s)}</span>`
  function image(m) {
    const src = 'assets/illustrations/' + m.kind.toLowerCase() + '.svg'
    return `<img class="drum" src="${src}" alt="${m.kind} ${esc(m.code)}" ${m.photoVersion ? 'data-photo="' + m.id + '-' + m.photoVersion + '"' : ''}>`
  }
  function loadPhotos() {
    for (const el of $$('[data-photo]')) {
      const key = el.dataset.photo
      if (!photos.has(key))
        photos.set(
          key,
          api('operations/photo/' + key.split('-')[0])
            .then((r) => r.photo)
            .catch(() => {
              photos.delete(key)
              return null
            }),
        )
      const fallback = el.src
      photos.get(key).then((src) => {
        if (src && el.isConnected) {
          el.onerror = () => {
            el.onerror = null
            el.src = fallback
          }
          el.src = src
        }
      })
    }
  }
  const format = (ms) => {
    const t = Math.max(0, Math.ceil(ms / 1000))
    return [Math.floor(t / 60), t % 60].map((x) => String(x).padStart(2, '0')).join(':')
  }
  function countdown(m) {
    const c = m.cycle
    if (!c) return ''
    const duration = (c.minutes + c.extra) * 60000
    const left = c.finished ? 0 : c.started ? Math.max(0, c.ends - (c.paused || now())) : duration
    const pct = Math.min(100, Math.round(100 * (1 - left / duration)))
    return `<strong>${format(left)}</strong><progress aria-label="Cycle progress" value="${pct}" max="100"></progress><small>${pct}% · ${!c.started ? 'Not started' : c.paused ? 'Paused' : c.finished ? 'Check drum' : 'ETA ' + time(c.ends)}</small>`
  }
  const clock = (m) => `<div class="cycleClock" data-clock="${m.id}">${countdown(m)}</div>`
  function tick() {
    if (!session || !data || document.hidden) return
    for (const el of $$('[data-clock]')) {
      const m = machine(el.dataset.clock)
      if (m?.cycle && (!el.closest('dialog') || modalRev === data.revision)) el.innerHTML = countdown(m)
    }
    for (const el of $$('[data-wait]')) el.textContent = wait(+el.dataset.wait)
    if (Date.now() - last > 18500 && !stale) {
      stale = true
      status()
    }
  }
  const wait = (t) => Math.max(0, Math.floor((now() - t) / 60000)) + ' min'
  function status() {
    const e = $('#floorStatus')
    if (e)
      e.innerHTML = stale
        ? `<span class="warning">${navigator.onLine ? 'Stale' : 'Offline'} · ${last ? 'Read only · last sync ' + time(last) : 'No recent data'}</span>${action('Retry', 'retry', '', 'plain', 'refresh-cw')}`
        : '<span class="green">● Live</span> · ' + time(last)
    const warning = $('#floorWarning')
    if (warning)
      warning.textContent = stale
        ? 'Offline or stale · read only. Reconnect before confirming.'
        : modalRev !== data?.revision
          ? 'Queue changed. Close and review before confirming.'
          : ''
    for (const e of $$('.qCount')) {
      e.hidden = !data
      e.textContent = data?.waiting ?? 0
      e.parentNode.setAttribute('aria-label', 'Queue · ' + (data?.waiting ?? 0) + ' waiting tickets')
    }
    for (const b of $$('dialog:has(#floorWarning) [type=submit]'))
      b.disabled = stale || modalRev !== data?.revision
  }
  function clear() {
    data = null
    last = 0
    selected = null
    seen.clear()
    photos.clear()
    stale = true
    busy = null
    alarm?.close().catch(() => {})
    speaker = false
    alarm = null
  }
  async function refresh(force = false) {
    if (!session || document.hidden) return
    if (busy) {
      await busy
      if (!force) return
    }
    const owner = session,
      t0 = Date.now()
    const req = (async () => {
      try {
        const result = await api('operations' + (!force && data ? '?revision=' + data.revision : ''))
        if (owner !== session) return
        last = Date.now()
        offset = result.now - (last + t0) / 2
        stale = false
        if (!result.unchanged) {
          const changed = data?.revision !== result.revision
          data = result
          const alerts = data.machines.filter((m) => m.cycle?.finished)
          const fresh = alerts.filter((m) => !seen.has(m.cycle.id))
          seen = new Set(alerts.map((m) => m.cycle.id))
          if (fresh.length) {
            toast('Check machine · ' + fresh.map((m) => m.code).join(', '))
            if (speaker && alarm?.state === 'running') {
              const o = alarm.createOscillator(),
                g = alarm.createGain()
              o.connect(g)
              g.connect(alarm.destination)
              g.gain.value = 0.12
              o.frequency.value = 740
              o.start()
              o.stop(alarm.currentTime + 0.4)
            }
          }
          if (changed || force) {
            if (isOps()) draw()
            if (current === 'home') {
              home()
              if (changed && $('#homeQueues') && result.revision !== homeRevision)
                updateSummary(owner, result.revision)
            }
          }
        }
      } catch (e) {
        if (session === owner) stale = true
      } finally {
        if (owner === session) status()
      }
    })()
    busy = req
    await req
    if (busy === req) busy = null
  }
  setInterval(tick, 1000)
  setInterval(() => {
    if (session && !document.hidden && navigator.onLine) refresh()
  }, 6000)
  window.addEventListener('online', () => refresh(true))
  window.addEventListener('offline', () => {
    stale = true
    status()
    if (current === 'home') home()
  })
  document.addEventListener('visibilitychange', () => {
    if (!document.hidden) {
      stale = true
      status()
      refresh(true)
    }
  })
  const frameReady = () => {
    status()
    if (!data || Date.now() - last > 5000) refresh()
  }
  function groups(bs) {
    const byTicket = new Map()
    for (const b of bs) {
      if (!byTicket.has(b.oid)) byTicket.set(b.oid, [])
      byTicket.get(b.oid).push(b)
    }
    return [...byTicket.values()]
  }
  const queueFor = (key) => {
    if (key === 'all') return list()
    if (key === 'packed') return list().filter((b) => b.status === 4)
    return list().filter((b) => b.stage === key)
  }
  let homeRevision = 0
  async function updateSummary(owner, revision) {
    homeRevision = revision
    try {
      const d = await api('home')
      if (owner !== session || current !== 'home' || !$('.dashboard') || homeRevision !== revision) return
      const c = d.counts
      $('.metrics .metric b').forEach(
        (n, i) => (n.textContent = [isAdmin() ? php(d.sales) : c[0], d.today, c[1] + c[2] + c[3], c[4]][i]),
      )
      $('.dashboard .panel .quick b').forEach((n, i) => (n.textContent = c[i]))
      const recent = $('.dashboard>section:last-child>.panel:first-child')
      if (recent)
        recent.innerHTML =
          '<div class="section"><h2>Laundry Orders</h2>' +
          btn('View All', 'orders', 'arrow-right', 'plain') +
          '</div>' +
          orderRows(d.recent)
    } catch {}
  }
  function home() {
    if (!$('#homeMachines')) return
    if (!data) {
      $('#homeMachines').innerHTML = stale ? action('Load operations', 'retry') : empty('Loading machines…')
      return
    }
    const live = data.machines.filter((m) => m.mode !== 'Archived')
    $('#homeQueues').innerHTML = panel(
      '<h2>Customer queues</h2>' +
        ['received', 'drying', 'folding', 'packed', 'review']
          .filter((k) => k !== 'review' || queueFor(k).length)
          .map((k) =>
            menu(
              stages[k] + ' · ' + groups(queueFor(k)).length,
              'operations:' + k,
              k === 'packed' ? 'package' : 'layers',
              queueFor(k).length + (queueFor(k).length === 1 ? ' batch' : ' batches'),
            ),
          )
          .join(''),
    )
    $('#homeMachines').innerHTML = panel(
      '<div class="section"><h2>Machine timers</h2>' +
        btn('View all', 'machines', 'arrow-right', 'plain') +
        '</div>' +
        (stale ? '<small>Last known status · read only</small>' : '') +
        (live
          .map((m) =>
            btn(
              image(m) +
                '<span>' +
                esc(m.code) +
                ' ' +
                badgeFor(m.state) +
                '</span>' +
                (m.cycle ? clock(m) : '<small>' + capacity(m) + '</small>'),
              'machines:' + m.id,
              '',
              'homeUnit',
            ),
          )
          .join('') || btn(isAdmin() ? 'Set up machines' : 'View machines', 'machines', 'washing-machine')) +
        '<div class="basket"><img src="assets/illustrations/basket.svg" alt=""><strong>' +
        esc(config.shop.name) +
        '</strong></div>',
    )
    loadPhotos()
  }
  function metrics() {
    const ms = data.machines.filter((m) => m.mode !== 'Archived'),
      occupied = ms.filter((m) => m.cycle).length
    return [
      ['received', 'Received', 'package'],
      ['running', 'In process', 'washing-machine'],
      ['drying', 'Drying queue', 'wind'],
      ['folding', 'Fold & pack', 'shirt'],
      ['packed', 'Pickup', 'check-check'],
      ['units', 'Machines', 'chart-column'],
    ]
      .map(([key, s, i]) => {
        const items = queueFor(key),
          n = groups(items).length
        return action(
          `<span class="opIcon">${ico(i, 22)}</span><span>${s}<b>${key === 'units' ? occupied + '/' + ms.length : key === 'running' ? items.length : n}</b><small>${key === 'units' ? 'Occupied' : key === 'running' ? 'Batches' : items.length + (items.length === 1 ? ' batch' : ' batches')}</small></span>`,
          'tab',
          key,
          'floorStat',
        )
      })
      .join('')
  }
  function tickets() {
    const qs = groups(queueFor(tab))
    return (
      qs
        .map((group, i) => {
          const b = group[0],
            all = list().filter((x) => x.oid === b.oid),
            done = all.filter((x) => x.stage === 'packed').length
          if (
            ![b.name, b.ticket, b.service, ...all.flatMap((x) => [x.place, x.contents])]
              .join(' ')
              .toLowerCase()
              .includes(searchTerm.toLowerCase())
          )
            return ''
          const next =
            group.find((x) => data.pairs.some((p) => p.bid === x.id && p.suggested)) ||
            group.find((x) => x.stage !== 'packed') ||
            b
          const heading =
            b.status === 4
              ? 'Claim'
              : next.held
                ? 'On hold'
                : !next.grams && ['received', 'drying'].includes(next.stage)
                  ? 'Weigh'
                  : next.stage === 'running'
                    ? next.state
                    : next.stage === 'folding'
                      ? 'Pack'
                      : next.stage === 'review'
                        ? 'Check'
                        : next.stage === 'packed'
                          ? 'Waiting'
                          : 'Assign'
          const total = all.every((x) => x.grams)
            ? kg(all.reduce((s, x) => s + x.grams, 0))
            : 'Weight pending'
          return action(
            `<span class="rank">${i + 1}</span><span class="ticketBody"><b>${esc(b.name)}</b><strong>${b.ticket} ${b.priority ? ' · Priority' : ''}</strong><small>${stamp(b.created)} · <span data-wait="${b.queued}">${wait(b.queued)}</span></small><small>${esc(b.service)} · ${total}</small><small>${all.length - done} pending · ${done} packed</small><span class="nextLine"><span>${number(next)} · ${esc(next.place)}</span><b>${heading}</b></span></span>`,
            'ticket',
            b.oid,
            'floorTicket',
          )
        })
        .join('') || empty(searchTerm ? 'No matching tickets.' : 'No tickets in this queue.')
    )
  }
  function card(m) {
    const b = batch(m.cycle?.bid),
      p = data.pairs.find((x) => x.mid === m.id && x.suggested)
    return action(
      `<span class="unitName">${esc(m.code)}<small>${m.kind}</small></span>${image(m)}${badgeFor(m.state)}<small>${capacity(m)}</small>${b ? `<b>${esc(b.name)}</b><small>${b.ticket} · ${number(b)}</small><small>${kg(b.grams)} · ${m.cycle.phase}</small>${clock(m)}${m.cycle.verify ? '<strong class="warning">Check after restart</strong>' : ''}` : `<small>${esc(m.note) || (p ? (p.continued ? 'Continue ' : 'Suggested ') + batch(p.bid).ticket + ' · B' + p.seq : 'No assignment')}</small>`}`,
      'unit',
      m.id,
      'unitCard tone' + modes.indexOf(m.state) + (m.id === selected ? ' picked' : ''),
    )
  }
  function grid() {
    const ms = data.machines.filter(
      (m) =>
        (type === 'All' || m.kind === type) && (mode === 'All' ? m.mode !== 'Archived' : mode === m.state),
    )
    return (
      ms.map(card).join('') ||
      empty(
        data.machines.length
          ? 'No matching machines.'
          : 'No machines yet. An administrator can register the first unit.',
      )
    )
  }
  function draw() {
    const board = $('#floor')
    if (!board || !data) return
    const focus = document.activeElement?.dataset.act
    const y = $('.tickets')?.scrollTop || 0
    $('#floorMetrics').innerHTML = metrics()
    $('#ticketList').innerHTML = tickets()
    $('.tickets').scrollTop = y
    $('#unitList').innerHTML = grid()
    $('#ticketTotal').textContent = data.waiting + ' waiting'
    for (const b of $$('[data-act^="op-type:"]'))
      b.classList.toggle('chosen', b.dataset.act === 'op-type:' + type)
    $('#filterStage').value = tab
    $('#filterState').value = mode
    $('#floorControls').innerHTML = !$('.controlsPanel').offsetWidth
      ? ''
      : selected && machine(selected)
        ? details(machine(selected))
        : empty('Select a machine to see its program and next action.')
    if (focus && !modal.open)
      $$('[data-act]', board)
        .find((b) => b.dataset.act === focus)
        ?.focus({ preventScroll: true })
    loadPhotos()
    status()
  }
  function fieldSelect(id, title, values, v) {
    return `<select id="${id}" aria-label="${title}">${values.map(([k, s]) => `<option value="${k}" ${k === v ? 'selected' : ''}>${s}</option>`).join('')}</select>`
  }
  matchMedia('(min-width:1290px)').addEventListener('change', () => {
    if (isOps()) draw()
  })
  async function open(view, arg) {
    tab = Object.hasOwn(stages, arg) ? arg : 'all'
    type = mode = 'All'
    searchTerm = ''
    selected = view === 'machines' && +arg ? +arg : null
    frame(
      view === 'machines' ? 'Machines' : 'Operations queue',
      `<section id="floor" class="${view}View">
 <div class="floorTools"><div id="floorStatus" role="status">Loading operations…</div><div>${btn('Orders', 'orders', 'clipboard-list', 'plain')}${action(speaker ? 'Sound on' : 'Sound off', 'sound', '', 'plain', 'bell')}</div></div>
 <div id="floorMetrics"></div>
 <div class="floorGrid"><section class="floorPanel queuePanel"><h2>Ticket queue <span id="ticketTotal"></span></h2>
 <div class="floorFilters">${search('Ticket, customer or basket')}${fieldSelect('filterStage', 'Queue stage', Object.entries(stages), tab)}</div><div class="tickets" id="ticketList"></div></section>
 <section class="floorPanel unitPanel"><h2>Live machines ${isAdmin() ? action('Add machine', 'edit', '', 'mini', 'plus') : ''}</h2>
 <div class="floorFilters"><div class="typeFilters">${types.map((t) => action(t, 'type', t, 'filterBtn')).join('')}</div>
 ${fieldSelect(
   'filterState',
   'Machine state',
   modes.map((t) => [t, t === 'All' ? 'All active states' : t]),
   mode,
 )}</div>
 <div class="unitGrid" id="unitList"></div></section>
 <section class="floorPanel controlsPanel"><h2>Machine details</h2><div id="floorControls"></div></section></div></section>`,
    )
    $('#filterStage').onchange = (e) => {
      tab = e.target.value
      draw()
    }
    $('#filterState').onchange = (e) => {
      mode = e.target.value
      draw()
    }
    $('[name=search]').oninput = (e) => {
      searchTerm = e.target.value.trim()
      if (data) $('#ticketList').innerHTML = tickets()
    }
    if (data) draw()
    await refresh(true)
    if (!isOps() || !data) return
    selected = selected || data.machines.find((m) => m.mode !== 'Archived')?.id
    draw()
    if (+arg) {
      if (view === 'machines') showMachine(+arg)
      else ticketSheet(+arg)
    }
  }

  function sheet(title, html, fn, ok) {
    modalRev = data.revision
    pop(title, '<div id="floorWarning" class="warning" role="status"></div>' + html, fn, ok)
    modal.className = 'floorSheet'
    $('h2', modal).tabIndex = -1
    $('h2', modal).focus({ preventScroll: true })
    status()
    loadPhotos()
  }
  const batchInfo = (b) =>
    `<div class="batchInfo"><strong>${esc(b.name)} · ${b.ticket}</strong><b>Batch ${b.seq} of ${list().filter((x) => x.oid === b.oid).length} · ${kg(b.grams)}</b><span>${route(b)} · ${esc(b.place)}</span><small>${esc(b.contents)}</small></div>`
  function ticketSheet(oid) {
    const bs = list().filter((b) => b.oid === +oid)
    if (!bs.length) return toast('No open batches on this ticket.')
    const first = bs[0]
    sheet(
      first.ticket,
      `<h3>${esc(first.name)} · ${esc(first.service)}</h3>${btn(first.status === 4 ? 'Payment & pickup · ' + php(first.due) + ' due' : 'View order & payment', 'order:' + oid, 'ticket', 'primary')}
 ${bs
   .map((b) => {
     const p = data.pairs.find((x) => x.bid === b.id && x.suggested)
     let tools = ''
     if (b.mid) tools = action('View ' + esc(b.place), 'unit', b.mid)
     else if (b.stage !== 'packed') {
       if (!b.held) {
         if (b.stage === 'review')
           tools +=
             `<small>Previous assignment unknown. Check the drum. ${b.legacy ? 'Previous timer · ' + stamp(b.legacy) : ''}</small>` +
             action('Confirm location', 'review', b.id, 'primary')
         else if (b.stage === 'folding') tools += action('Pack & shelve', 'pack', b.id, 'primary')
         else if (!b.grams) tools += action('Enter weight', 'weight', b.id, 'primary')
         else if (data.pairs.some((x) => x.bid === b.id))
           tools += action('Assign' + (p ? ' · ' + esc(machine(p.mid).code) : ''), 'assign', b.id, 'primary')
         else
           tools +=
             '<small class="warning">No compatible free unit. Check capacity or split the batch.</small>'
       }
       tools +=
         '<details><summary>Batch options</summary><div class="stack">' +
         action(b.held ? 'Release hold' : 'Place on hold', 'hold', b.id) +
         (b.grams && !b.held && b.stage !== 'review' ? action('Split by weight', 'split', b.id) : '') +
         (isAdmin() && b.stage === 'received' && !b.held ? action('Correct route', 'route', b.id) : '') +
         '</div></details>'
     }
     return `<article class="batchLine stack"><b>${number(b)} · ${b.held ? 'On hold' : b.stage === 'packed' ? 'Packed' : b.state || stages[b.stage]}</b>${route(b)} · ${kg(b.grams)} · ${esc(b.place)}<small>${esc(b.contents)}</small>${tools}</article>`
   })
   .join(
     '',
   )}${isAdmin() && bs.some((x) => !x.mid && x.stage !== 'packed') ? action(first.priority ? 'Remove priority' : 'Grant priority', 'priority', bs.find((x) => !x.mid && x.stage !== 'packed').id) : ''}`,
    )
  }
  function details(m) {
    const c = m.cycle,
      b = batch(c?.bid)
    const p = data.pairs.find((p) => p.mid === m.id && p.suggested)
    const def = m.programs.find((x) => x.name === m.preset)
    const pair = data.pairs.find((p) => p.bid === b?.id && p.suggested)
    const cmd = (label, key, cl = 'outline') => action(label, key, m.id, cl)
    let actions = ''
    if (b) {
      if (c.verify) actions = cmd('Confirm physical check', 'verify', 'primary')
      else if (!c.started)
        actions = cmd('Confirm start', 'start', 'primary') + cmd('Return to queue', 'return')
      else if (c.finished) {
        if (c.next_minutes) actions = cmd('Start drying · ' + c.next_minutes + ' min', 'switch', 'primary')
        else if (c.phase === 'wash' && b.route === 'both') {
          actions =
            (data.pairs.some((x) => x.bid === b.id)
              ? action(
                  'Transfer & Auto-Start' + (pair ? ' · ' + esc(machine(pair.mid).code) : ''),
                  'assign',
                  b.id,
                  'primary',
                )
              : '<small>No free dryer. Leave inside or unload to a drying basket.</small>') +
            cmd('Unload to drying basket', 'unload')
        } else actions = cmd('Unload to folding', 'unload', 'primary')
      } else
        actions =
          cmd(c.paused ? 'Resume' : 'Pause', c.paused ? 'resume' : 'pause', 'primary') +
          cmd('Finish early', 'finish')
      if (c.started && !c.verify)
        actions += `<div class="extensions">${[5, 10, 15].map((n) => action('+' + n + ' min', 'extend', m.id + '-' + n)).join('')}</div>`
      actions += action('Ticket & batches', 'ticket', b.oid, 'plain', 'ticket')
    } else if (m.mode === 'Available') {
      if (p) {
        const next = batch(p.bid)
        const steps = list()
          .filter((b) => b.oid === next.oid)
          .sort((a, b) => a.seq - b.seq)
        const after = data.pairs.find((x) => x.mid === m.id && x.oid !== p.oid && !x.suggested)
        actions =
          `<div class="recommend"><strong>${p.continued ? 'Continue Batch ' + p.seq + ' of ' + list().filter((x) => x.oid === p.oid).length : p.priority ? 'Priority ticket' : 'Suggested next'}</strong>${batchInfo(next)}<small>${next.mid ? 'Transfer from ' + esc(next.place) : 'Ready to load'} · ${def[p.phase]} min${p.combo ? ' + ' + def.dry + ' min' : ''}</small></div>` +
          cmd('Review & start', 'suggest', 'primary') +
          '<details class="batchSummary"><summary>Ticket progress · ' +
          steps.filter((x) => x.stage === 'packed').length +
          ' of ' +
          steps.length +
          ' packed</summary>' +
          steps
            .map((x) =>
              row(
                'B' + x.seq + ' · ' + kg(x.grams),
                esc(x.place) +
                  '<small>' +
                  esc(x.state || (x.stage === 'packed' ? 'Packed' : stages[x.stage])) +
                  '</small>',
              ),
            )
            .join('') +
          (after
            ? '<small>Also eligible · ' +
              batch(after.bid).ticket +
              ' · ' +
              esc(batch(after.bid).name) +
              '</small>'
            : '') +
          '</details>'
      } else actions = '<small>No compatible batch suggested.</small>'
      if (data.pairs.some((x) => x.mid === m.id)) actions += cmd('Change · choose batch', 'change')
    }
    if (isAdmin())
      actions +=
        '<details><summary>Machine settings</summary><div class="stack">' +
        cmd('Edit machine & programs', 'edit') +
        (!c
          ? m.mode === 'Available'
            ? cmd('Maintenance', 'maintenance') + cmd('Archive', 'archive')
            : cmd('Restore to service', 'restore')
          : '') +
        '</div></details>'
    return `<section class="machineInfo stack"><div class="unitHeader">${image(m)}<div><h3>${esc(m.code)} · ${m.kind}</h3>${badgeFor(m.state)}<small>${esc(m.brand + ' ' + m.model)}</small>${capacity(m)}<small>${esc(m.note)}</small></div></div>
 ${b ? batchInfo(b) + clock(m) + `<small>${esc(c.program)} · ${c.phase} · ${c.minutes + c.extra} min${c.next_minutes ? ' · then dry ' + c.next_minutes + ' min (' + (c.automatic ? 'auto' : 'manual') + ')' : ''}${c.started ? ' · Started ' + time(c.started) : ''}</small>` : row(esc(m.preset), [def.wash, def.dry].filter(Boolean).join(' + ') + ' min')}
 ${actions}${cmd('Activity history', 'history', 'plain')}<small>Timers are estimates. Operate and check the physical machine.</small></section>`
  }
  function showMachine(id, force = false) {
    const m = machine(id)
    if (!m) return
    selected = m.id
    if (isOps()) draw()
    if (!isOps() || force || modal.open || !$('.controlsPanel')?.offsetWidth)
      sheet('Machine details', details(m))
    else {
      const n = $('#floorControls')
      n.tabIndex = -1
      n.focus({ preventScroll: true })
      n.scrollTop = 0
    }
  }
  const reasonField = (required = true) =>
    field(
      required ? 'Reason required' : 'Reason (optional)',
      'reason',
      '',
      'text',
      'maxlength=240 ' + (required ? 'required minlength=4' : ''),
    )
  function checkFresh() {
    if (!navigator.onLine || stale || !data || Date.now() - last > 18500)
      throw Error('Reconnect and refresh before confirming.')
    if (modal.open && modalRev !== data.revision) throw Error('Queue changed. Close and review first.')
  }
  async function send(payload) {
    checkFresh()
    const owner = session
    const revision = data.revision
    let result
    try {
      result = await api('operations', { revision, confirmed: true, ...payload })
    } catch (e) {
      if (e.status === 409 || !e.status) {
        await refresh(true)
        throw Error(
          e.status === 409 ? e.message : 'Action unconfirmed. Check the machine and refresh before retrying.',
        )
      }
      throw e
    }
    if (session !== owner) return
    modal.close()
    modal.replaceChildren()
    selected = result.mid || selected
    await refresh(true)
    if (!isOps()) return
    if (stale) return toast('Saved. Reconnect to verify current status.')
    if (result.freed) {
      const p = data.pairs.find((x) => x.mid === result.freed && x.suggested)
      showMachine(result.freed, true)
      if (p?.continued)
        toast('Continue Batch ' + p.seq + ' of ' + list().filter((x) => x.oid === p.oid).length)
    } else if (payload.action === 'pack' && batch(payload.bid)?.status === 4) {
      tab = 'packed'
      draw()
      ticketSheet(batch(payload.bid).oid)
    } else if (result.mid) showMachine(result.mid)
    else if (result.bid && batch(result.bid)) ticketSheet(batch(result.bid).oid)
  }
  function assign(p, byMachine) {
    if (!p) throw Error('Check weight, stage and machine availability.')
    const b = batch(p.bid),
      m = machine(p.mid)
    const options = data.pairs.filter((x) => (byMachine ? x.mid === m.id : x.bid === b.id))
    const name = (x) =>
      byMachine
        ? batch(x.bid).ticket + ' · ' + batch(x.bid).name + ' · B' + x.seq + ' · ' + kg(batch(x.bid).grams)
        : machine(x.mid).code + ' · ' + capacity(machine(x.mid))
    const picker = select(
      byMachine ? 'Change batch' : 'Change machine',
      'choice',
      options.map((x, i) => [i, name(x)]),
      options.indexOf(p),
    )
    const program = m.programs.find((x) => x.name === m.preset)
    const label = b.mid
      ? 'Transfer & Auto-Start'
      : p.continued
        ? 'Continue Batch ' + p.seq + ' & start'
        : 'Confirm loaded & start'
    sheet(
      b.mid ? 'Transfer to dryer' : 'Confirm assignment',
      batchInfo(b) +
        picker +
        `<div class="unitHeader">${image(m)}<div><strong>${esc(m.code)} · ${m.kind}</strong><small>${capacity(m)} · ${p.combo ? 'Wash + dry' : p.phase}</small><span class="green">Fits · Available</span></div></div>` +
        select(
          'Program',
          'program',
          m.programs.map((x) => [
            x.name,
            x.name + ' · ' + x[p.phase] + (p.combo ? ' + ' + x.dry : '') + ' min',
          ]),
          m.preset,
        ) +
        '<div class="estimate" id="opEta"></div>' +
        (isAdmin() && p.suggested ? '<details><summary>Adjust duration</summary>' : '') +
        (isAdmin()
          ? field('Override first stage (optional minutes)', 'minutes', '', 'number', 'min=1 max=720')
          : '') +
        (!p.suggested
          ? '<small class="warning">Different from the queue recommendation. Record why.</small>'
          : '') +
        (!p.suggested || isAdmin() ? reasonField(!p.suggested) : '') +
        (isAdmin() && p.suggested ? '</details>' : '') +
        (b.mid ? '' : toggle('Loaded only · timer not started', 'load')) +
        '<small>Confirm only after the physical action. Changing time requires a reason.</small>',
      (d) =>
        send({
          action: b.mid ? 'transfer' : d.load ? 'load' : 'assign',
          mid: m.id,
          bid: b.id,
          program: d.program,
          minutes: d.minutes ? +d.minutes : undefined,
          reason: d.reason,
        }),
      label,
    )
    const f = $('form', modal)
    f.elements.choice.onchange = (e) => {
      checkFresh()
      assign(options[+e.target.value], byMachine)
    }
    const calc = () => {
      const pr = m.programs.find((x) => x.name === f.elements.program.value) || program
      const minutes = (+f.elements.minutes?.value || pr[p.phase]) + (p.combo ? pr.dry : 0)
      const loaded = f.elements.load?.checked
      $('#opEta').textContent = loaded
        ? 'Drum reserved · no timer'
        : minutes + ' min · Est. finish ' + stamp(now() + minutes * 60000)
      $('[type=submit]', f).textContent = loaded ? 'Confirm loaded only' : label
      if (f.elements.reason) f.elements.reason.required = !p.suggested || !!f.elements.minutes?.value
    }
    f.oninput = calc
    calc()
  }
  function promptAction(k, id) {
    const useMachine = [
      'maintenance',
      'archive',
      'restore',
      'unload',
      'return',
      'finish',
      'verify',
      'switch',
      'start',
    ].includes(k)
    const m = useMachine ? machine(id) : null,
      b = useMachine ? batch(m?.cycle?.bid) : batch(id)
    const titles = {
      return: 'Unload without starting',
      hold: b?.held ? 'Release hold' : 'Place on hold',
      priority: b?.priority ? 'Remove priority' : 'Grant priority',
      review: 'Check legacy assignment',
      route: 'Correct route',
      weight: 'Weigh batch',
      split: 'Split batch',
      pack: 'Pack & shelve',
      unload: 'Confirm unload',
      finish: 'Finish early',
      verify: 'Confirm machine check',
      switch: 'Start drying',
      start: 'Confirm start',
      archive: 'Archive machine',
      maintenance: 'Start maintenance',
      restore: 'Restore to service',
    }
    const place = {
      return: 'Return to basket',
      review: 'Verified basket or station',
      split: 'New basket',
      pack: 'Pickup shelf',
      unload: b?.route === 'both' && b.phase === 'wash' ? 'Drying basket' : 'Folding station',
    }[k]
    sheet(
      titles[k],
      (b ? batchInfo(b) : '<b>' + esc(m.code) + '</b>') +
        (k === 'review'
          ? select('Verified next step', 'stage', [
              ...(b.status === 1 ? [['received', 'Queue for washing']] : []),
              ['drying', 'Queue for drying'],
              ['folding', 'Already unloaded to folding'],
            ])
          : '') +
        (k === 'route' ? select('Required service', 'route', routes, b.route) : '') +
        (place ? field(place, 'place', '', 'text', 'maxlength=60 required') : '') +
        (['weight', 'split'].includes(k)
          ? field(
              k === 'split' ? 'Move to new batch (kg)' : 'Measured kg',
              'kg',
              '',
              'number',
              'required min=.001 step=.001 max=999',
            )
          : '') +
        reasonField(!['start', 'unload', 'pack', 'switch', 'verify'].includes(k)) +
        '<small>Confirm the physical location and action before saving.</small>',
      (d) =>
        send({
          action: k,
          bid: b?.id,
          mid: m?.id,
          grams: d.kg ? Math.round(d.kg * 1000) : undefined,
          place: d.place,
          stage: d.stage,
          route: d.route,
          reason: d.reason,
        }),
      'Confirm',
    )
  }

  async function photo(file) {
    if (!file?.size) return
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5000000)
      throw Error('Choose a JPEG, PNG or WebP up to 5 MB.')
    const bitmap = await createImageBitmap(file)
    const ratio = Math.min(192 / bitmap.width, 192 / bitmap.height, 1),
      canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(bitmap.width * ratio))
    canvas.height = Math.max(1, Math.round(bitmap.height * ratio))
    canvas.getContext('2d').drawImage(bitmap, 0, 0, canvas.width, canvas.height)
    bitmap.close()
    return canvas.toDataURL()
  }
  function edit(m) {
    if (!isAdmin()) return
    const defaults = [
      ['Quick', 25, 30],
      ['Normal', 35, 60],
      ['Heavy Load', 45, 90],
      ['Bedding', 60, 120],
    ].map(([name, wash, dry]) => ({ name, wash, dry }))
    sheet(
      m ? 'Edit machine' : 'Add machine',
      field('Machine code', 'code', m?.code, 'text', 'required maxlength=18 placeholder="W-01"') +
        select('Machine type', 'kind', types.slice(1), m?.kind) +
        '<div class="grid2">' +
        field('Brand', 'brand', m?.brand, 'text', 'maxlength=40') +
        field('Model', 'model', m?.model, 'text', 'maxlength=48') +
        field(
          'Wash capacity (kg)',
          'wash',
          m?.wash ? m.wash / 1000 : '',
          'number',
          'min=.001 step=.001 required',
        ) +
        field(
          'Dry capacity (kg)',
          'dry',
          m?.dry ? m.dry / 1000 : '',
          'number',
          'min=.001 step=.001 required',
        ) +
        '</div>' +
        toggle('Automatic wash to dry', 'automatic', m ? m.automatic : true) +
        '<h3>Programs · minutes</h3><small>Choose the default using the radio button. Settings apply to future loads.</small><div id="programList"></div>' +
        btn('Add custom preset', 'addProgram', 'plus') +
        '<label>Machine photo<input name="photo" type="file" accept="image/png,image/jpeg,image/webp"></label>' +
        (m?.photoVersion ? toggle('Remove photo', 'remove') : ''),
      async (d, form) => {
        const ps = $$('.programRow', form).map((e) => ({
          name: $('[data-name]', e).value.trim(),
          wash: +$('[data-wash]', e).value,
          dry: +$('[data-dry]', e).value,
          selected: $('[type=radio]', e).checked,
        }))
        await send({
          action: 'machine',
          machine: {
            id: m?.id,
            code: d.code,
            kind: d.kind,
            brand: d.brand,
            model: d.model,
            wash: Math.round((+d.wash || 0) * 1000),
            dry: Math.round((+d.dry || 0) * 1000),
            automatic: !!d.automatic,
            preset: ps.find((p) => p.selected)?.name,
            programs: ps,
            photo: d.remove ? null : await photo(d.photo),
          },
        })
      },
      'Save machine',
    )
    const f = $('form', modal),
      box = $('#programList')
    function syncType() {
      const kind = f.elements.kind.value
      for (const stage of ['wash', 'dry']) {
        const hide = kind === (stage === 'wash' ? 'Dryer' : 'Washer')
        for (const input of $$('[name=' + stage + '],[data-' + stage + ']', f)) {
          input.disabled = hide
          input.parentNode.hidden = hide
          if (!hide && input.hasAttribute('data-' + stage) && input.value === '0') input.value = ''
        }
      }
      f.elements.automatic.parentNode.hidden = kind !== 'Combo'
    }
    function add(p = { name: '', wash: '', dry: '' }) {
      if (box.children.length >= 16) return
      box.insertAdjacentHTML(
        'beforeend',
        `<div class="programRow"><input name="preset" type="radio" aria-label="Use as default" required ${p.name === (m?.preset || 'Normal') ? 'checked' : ''}><label>Program<input data-name required maxlength="32" value="${esc(p.name)}"></label><label>Wash<input data-wash type="number" min="1" max="720" required value="${p.wash}"></label><label>Dry<input data-dry type="number" min="1" max="720" required value="${p.dry}"></label>${btn('', 'removePreset', 'x', 'plain')}</div>`,
      )
      const el = box.lastElementChild
      $('button', el).onclick = () => {
        if (box.children.length > 1) el.remove()
      }
      syncType()
    }
    ;(m?.programs || defaults).forEach(add)
    f.elements.kind.onchange = syncType
    $('[data-act=addProgram]', modal).onclick = () => add()
  }
  async function act(k, arg) {
    if (k === 'retry') return refresh(true)
    if (k === 'sound') {
      if (!speaker) {
        alarm ??= new AudioContext()
        await alarm.resume()
      }
      speaker = !speaker
      $('[data-act="op-sound:"]').innerHTML = ico('bell') + (speaker ? 'Sound on' : 'Sound off')
      return
    }
    if (k === 'tab') {
      if (arg === 'units') return go('machines')
      tab = arg
      draw()
      $('.queuePanel').scrollIntoView({ block: 'nearest' })
      return
    }
    if (k === 'type') {
      type = arg
      draw()
      return
    }
    if (k === 'unit') return showMachine(+arg)
    if (k === 'ticket') return ticketSheet(+arg)
    if (k === 'history') {
      const h = await api('operations/history/' + arg)
      return sheet(
        'Activity history',
        h
          .map(
            (x) =>
              `<div class="batchLine"><b>${esc(x.action)} ${x.seq ? ' · B' + x.seq : ''}</b><small>${stamp(x.stamp)} · ${esc(x.username)}</small>${esc([x.source, x.destination].filter(Boolean).join(' → '))}<small>${esc(x.reason)}</small></div>`,
          )
          .join('') || empty('No activity'),
      )
    }
    checkFresh()
    if (k === 'edit') return edit(machine(arg))
    if (k === 'assign' || k === 'change' || k === 'suggest') {
      const options = data.pairs.filter((p) => (k === 'assign' ? p.bid === +arg : p.mid === +arg))
      return assign(options.find((p) => p.suggested) || options[0], k !== 'assign')
    }
    if (['extend', 'pause', 'resume'].includes(k)) {
      const [mid, minutes] = arg.split('-').map(Number)
      return send({ action: k, mid, minutes: minutes || undefined, bid: machine(mid).cycle.bid })
    }
    promptAction(k, +arg)
  }
  return { frameReady, home, open, clear, act, plan, bindPlan, batches }
})()
