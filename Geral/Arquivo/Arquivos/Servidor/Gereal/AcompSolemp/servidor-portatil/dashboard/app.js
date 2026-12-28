/* Dashboard AcompOPMS — consome /api/metrics */

const $ = (id) => document.getElementById(id)

function redirectToDashboardLogin() {
  if (typeof window.redirectDashboardReadOnly === 'function') {
    window.redirectDashboardReadOnly()
    return
  }
  if (location.pathname === '/login.html') return
  location.replace('/login.html')
}

/** Garante cookie de sessao e redireciona se a API exigir login admin. */
;(function patchDashboardFetch() {
  const nativeFetch = window.fetch.bind(window)
  window.fetch = async (input, init) => {
    const nextInit = { credentials: 'same-origin', ...(init || {}) }
    const res = await nativeFetch(input, nextInit)
    if (res.status === 401) {
      let authRequired = true
      try {
        const data = await res.clone().json()
        if (data && data.code && data.code !== 'dashboard_auth_required') {
          authRequired = false
        }
      } catch (_) {
        /* 401 sem JSON → trata como sessao */
      }
      if (authRequired) redirectToDashboardLogin()
    }
    return res
  }
})()

let usageChart = null
let diskChart = null
let userUsageChart = null
let refreshTimer = null
let serverPollTimer = null
let diskList = []
let selectedDiskIndex = 0
let diskInitialized = false
let lastMetrics = null
let highchartsLoadPromise = null
let fullMetricsInFlight = false
let serverControl = {
  running: false,
  busy: false,
  action: 'idle',
  status: 'idle',
  message: '',
  _metricsSeen: false,
  _jobEnded: false,
  _jobEndedAt: 0,
  _busySince: 0,
  _errorShown: false,
  _seenJobRunning: false,
  /** Acao pedida pelo usuario (start/stop); nao some quando a API zera action para idle. */
  _busyAction: null,
  _startAttempt: null,
}

const START_ATTEMPTS_KEY = 'acompOmpsStartAttempts'
/** Tempo maximo em loading sem stack refletir o resultado. */
const SERVER_BUSY_TIMEOUT_MS = 12 * 60 * 1000
/** Apos o job terminar, espera metricas confirmarem antes de declarar erro. */
const SERVER_JOB_END_GRACE_MS = 8 * 1000

function getStartAttemptCount() {
  const n = Number(sessionStorage.getItem(START_ATTEMPTS_KEY) || '0')
  return Number.isFinite(n) && n > 0 ? n : 0
}

function bumpStartAttemptCount() {
  const next = getStartAttemptCount() + 1
  sessionStorage.setItem(START_ATTEMPTS_KEY, String(next))
  return next
}

function busyStartLabel(attempt) {
  // 1ª tentativa: frase curta; 2ª+ : mensagem bem expressa.
  if (attempt >= 2) return 'Aguarde, servidor sendo iniciado'
  return 'Iniciando servidor…'
}

function busyStopLabel() {
  return 'Servidor sendo pausado'
}

const DISK_COLORS = {
  used: '#558B71',
  usedBright: '#7AA892',
  free: '#2A3F36',
  freeBright: '#4A6B5C',
}

function fmtTime(iso) {
  try {
    const d = new Date(iso)
    return d.toLocaleString('pt-BR', { hour12: false })
  } catch {
    return iso || '—'
  }
}

/** Reduz a fonte do endereço ate caber inteiro em uma linha no card. */
function fitAddressFont(el) {
  if (!el) return
  const card = el.closest('.stat') || el.parentElement
  if (!card) return

  const cs = getComputedStyle(card)
  const padX = (parseFloat(cs.paddingLeft) || 0) + (parseFloat(cs.paddingRight) || 0)
  const available = Math.max(40, card.clientWidth - padX)

  el.style.whiteSpace = 'nowrap'
  el.style.overflow = 'visible'
  el.style.display = 'inline-block'
  el.style.width = 'auto'
  el.style.maxWidth = 'none'
  el.style.transform = 'none'

  let lo = 9
  let hi = 26
  for (let i = 0; i < 24; i++) {
    const mid = (lo + hi) / 2
    el.style.fontSize = `${mid}px`
    if (el.scrollWidth <= available) lo = mid
    else hi = mid
  }

  // Folga minima para nao encostar na borda
  let size = lo
  el.style.fontSize = `${size}px`
  while (el.scrollWidth > available && size > 8) {
    size -= 0.25
    el.style.fontSize = `${size}px`
  }

  el.style.display = 'block'
  el.style.width = '100%'
}

/** Corrige UTF-8 mal interpretado (AndrÃ©ia → Andréia). */
function repairUtf8Mojibake(text) {
  const raw = String(text ?? '')
  if (!raw || !/[ÃÂ]/.test(raw)) return raw
  try {
    const bytes = Uint8Array.from(raw, (ch) => ch.charCodeAt(0) & 0xff)
    const fixed = new TextDecoder('utf-8').decode(bytes)
    if (!fixed || fixed.includes('\uFFFD')) return raw
    return fixed
  } catch {
    return raw
  }
}

function escapeHtml(s) {
  return repairUtf8Mojibake(String(s))
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
}

function renderDiskLegend(disk) {
  const legend = $('disk-legend')
  if (!legend || !disk) {
    if (legend) legend.innerHTML = ''
    return
  }
  const pct = Number(disk.usedPct || 0)
  legend.innerHTML = `
    <div class="disk-legend-item">
      <span class="disk-swatch" style="background:${DISK_COLORS.usedBright};color:${DISK_COLORS.usedBright}"></span>
      <div class="disk-legend-text">
        <div class="disk-legend-title">Em uso · ${pct.toFixed(1)}%</div>
        <div class="disk-legend-meta">${escapeHtml(disk.usedLabel || '')} de ${escapeHtml(disk.totalLabel || '')}</div>
      </div>
    </div>
    <div class="disk-legend-item">
      <span class="disk-swatch" style="background:${DISK_COLORS.freeBright};color:${DISK_COLORS.freeBright}"></span>
      <div class="disk-legend-text">
        <div class="disk-legend-title">Livre · ${(100 - pct).toFixed(1)}%</div>
        <div class="disk-legend-meta">${escapeHtml(disk.freeLabel || '')} disponíveis</div>
      </div>
    </div>
  `
}

function renderDiskTabs() {
  const tabs = $('disk-tabs')
  if (!tabs) return
  if (diskList.length <= 1) {
    tabs.hidden = true
    tabs.innerHTML = ''
    return
  }
  tabs.hidden = false
  tabs.innerHTML = ''
  diskList.forEach((disk, idx) => {
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'disk-tab' + (idx === selectedDiskIndex ? ' is-active' : '')
    btn.textContent = disk.name || disk.label || `Disco ${idx + 1}`
    btn.addEventListener('click', () => {
      selectedDiskIndex = idx
      renderDiskTabs()
      updateDiskPie(diskList[selectedDiskIndex])
    })
    tabs.appendChild(btn)
  })
}

function loadScriptOnce(src) {
  return new Promise((resolve, reject) => {
    const existing = document.querySelector(`script[data-lazy-src="${src}"]`)
    if (existing) {
      if (existing.dataset.loaded === '1') {
        resolve()
        return
      }
      existing.addEventListener('load', () => resolve(), { once: true })
      existing.addEventListener('error', () => reject(new Error(src)), { once: true })
      return
    }
    const s = document.createElement('script')
    s.src = src
    s.async = true
    s.dataset.lazySrc = src
    s.onload = () => {
      s.dataset.loaded = '1'
      resolve()
    }
    s.onerror = () => reject(new Error(src))
    document.head.appendChild(s)
  })
}

function ensureHighcharts() {
  if (typeof Highcharts !== 'undefined') return Promise.resolve()
  if (highchartsLoadPromise) return highchartsLoadPromise
  highchartsLoadPromise = loadScriptOnce('https://code.highcharts.com/highcharts.js')
    .then(() => loadScriptOnce('https://code.highcharts.com/highcharts-3d.js'))
    .catch((err) => {
      highchartsLoadPromise = null
      throw err
    })
  return highchartsLoadPromise
}

function updateDiskPie(disk) {
  const el = $('chart-disk')
  if (!el) return
  if (!disk) {
    el.innerHTML = '<p class="panel-desc" style="padding:2rem;text-align:center">Nenhum disco encontrado.</p>'
    renderDiskLegend(null)
    return
  }
  if (typeof Highcharts === 'undefined') {
    el.innerHTML = '<p class="panel-desc" style="padding:2rem;text-align:center">Carregando gráfico 3D…</p>'
    void ensureHighcharts()
      .then(() => {
        if (diskList[selectedDiskIndex]) updateDiskPie(diskList[selectedDiskIndex])
      })
      .catch(() => {
        el.innerHTML =
          '<p class="panel-desc" style="padding:2rem;text-align:center">Não foi possível carregar o gráfico.</p>'
      })
    return
  }

  const used = Math.max(0, Number(disk.usedBytes || 0))
  const free = Math.max(0, Number(disk.freeBytes || 0))
  const title = `${disk.name || ''}${disk.label && disk.label !== disk.name ? ' · ' + disk.label : ''}`

  renderDiskLegend(disk)

  const options = {
    chart: {
      type: 'pie',
      backgroundColor: 'transparent',
      options3d: {
        enabled: true,
        alpha: 45,
        beta: 8,
        depth: 36,
        viewDistance: 24,
      },
      animation: { duration: 500 },
      spacing: [2, 2, 2, 2],
      height: null,
    },
    title: {
      text: title,
      align: 'center',
      verticalAlign: 'middle',
      y: 10,
      style: {
        color: '#E8F2EC',
        fontFamily: 'Outfit, sans-serif',
        fontSize: '0.78rem',
        fontWeight: '700',
      },
    },
    subtitle: {
      text: `${Number(disk.usedPct || 0).toFixed(1)}% usado`,
      align: 'center',
      verticalAlign: 'middle',
      y: 26,
      style: {
        color: '#8FA89B',
        fontFamily: 'JetBrains Mono, monospace',
        fontSize: '0.65rem',
      },
    },
    tooltip: {
      backgroundColor: '#10201A',
      borderColor: 'rgba(122,168,146,0.35)',
      style: { color: '#E8F2EC', fontFamily: 'Outfit, sans-serif' },
      pointFormat: '<b>{point.percentage:.1f}%</b><br/>{point.gb}',
    },
    plotOptions: {
      pie: {
        allowPointSelect: true,
        cursor: 'pointer',
        depth: 36,
        innerSize: '54%',
        size: '78%',
        borderWidth: 0,
        dataLabels: { enabled: false },
        showInLegend: false,
        states: {
          hover: { brightness: 0.08 },
        },
      },
    },
    credits: { enabled: false },
    legend: { enabled: false },
    series: [
      {
        name: 'Disco',
        type: 'pie',
        data: [
          {
            name: 'Em uso',
            y: used || 0.001,
            gb: disk.usedLabel || '',
            color: {
              linearGradient: { x1: 0, y1: 0, x2: 1, y2: 1 },
              stops: [
                [0, DISK_COLORS.usedBright],
                [1, DISK_COLORS.used],
              ],
            },
          },
          {
            name: 'Livre',
            y: free || 0.001,
            gb: disk.freeLabel || '',
            color: {
              linearGradient: { x1: 0, y1: 0, x2: 0, y2: 1 },
              stops: [
                [0, DISK_COLORS.freeBright],
                [1, DISK_COLORS.free],
              ],
            },
          },
        ],
      },
    ],
  }

  if (diskChart) {
    diskChart.destroy()
    diskChart = null
  }
  diskChart = Highcharts.chart('chart-disk', options)
}

function renderDiskSection(disks) {
  diskList = Array.isArray(disks) ? disks : []
  if (selectedDiskIndex >= diskList.length) selectedDiskIndex = 0
  if (!diskList.length) {
    renderDiskTabs()
    updateDiskPie(null)
    return
  }
  if (!diskInitialized && diskList.length) {
    const cIdx = diskList.findIndex((d) => String(d.name || '').toUpperCase().startsWith('C'))
    if (cIdx >= 0) selectedDiskIndex = cIdx
    diskInitialized = true
  }
  renderDiskTabs()
  updateDiskPie(diskList[selectedDiskIndex])
}

function renderPack(container, item) {
  const el = document.createElement('div')
  el.className = 'row'
  const fullPath = item.path || ''
  el.innerHTML = `
    <div>
      <div class="row-title">${escapeHtml(item.name)}</div>
      <span class="row-sub" title="${escapeHtml(fullPath)}">${escapeHtml(fullPath)}</span>
    </div>
    <span class="badge ok">${escapeHtml(item.label)}</span>
  `
  container.appendChild(el)
}

function renderService(container, item) {
  const ok = !!item.ok
  const el = document.createElement('div')
  el.className = 'row'
  el.innerHTML = `
    <div>
      <div class="row-title">${escapeHtml(item.name)}</div>
      <span class="row-sub">${escapeHtml(item.url || '')}</span>
    </div>
    <span class="badge ${ok ? 'ok' : 'bad'}">${escapeHtml(item.label || (ok ? 'Online' : 'Offline'))}</span>
  `
  container.appendChild(el)
}

function renderStackCheck(container, item) {
  const ok = !!item.ok
  const id = item.id || ''
  const el = document.createElement('div')
  el.className = 'row row-check'
  el.setAttribute('data-check-id', id)
  const fixBtn = ok
    ? ''
    : `<button type="button" class="btn-fix" data-fix-check="${escapeHtml(id)}">Solucionar problemas</button>`
  el.innerHTML = `
    <div class="row-check-main">
      <div>
        <div class="row-title">${escapeHtml(item.name || '')}</div>
        <span class="row-sub">${escapeHtml(item.detail || '')}</span>
      </div>
      <div class="row-check-actions">
        <span class="badge ${ok ? 'ok' : 'bad'}">${escapeHtml(item.label || (ok ? 'OK' : 'Falhou'))}</span>
        ${fixBtn}
      </div>
    </div>
    <div class="fix-guidance" hidden>
      <label class="fix-guidance-label">Como resolver</label>
      <textarea class="fix-guidance-text" readonly rows="5"></textarea>
    </div>
  `
  container.appendChild(el)
}

async function fixStackCheck(btn) {
  const id = btn.getAttribute('data-fix-check')
  if (!id) return
  const row = btn.closest('.row-check')
  const box = row && row.querySelector('.fix-guidance')
  const area = row && row.querySelector('.fix-guidance-text')
  btn.disabled = true
  const prev = btn.textContent
  btn.textContent = 'Resolvendo…'
  if (box) box.hidden = false
  if (area) area.value = 'Tentando solucionar…'
  try {
    const res = await fetch('/api/fix-check', {
      method: 'POST',
      cache: 'no-store',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ id }),
    })
    const data = await res.json().catch(() => ({}))
    const guidance =
      (data && data.guidance) ||
      (data && data.message) ||
      (data && data.error) ||
      'Nao foi possivel obter orientacao. Tente Atualizar ou o painel Iniciar Servidor.'
    if (area) area.value = guidance
    if (box) box.hidden = false
    if (data && data.started) {
      // Dá tempo da ação externa começar e atualiza o painel.
      setTimeout(() => void loadMetrics({ light: true, quiet: true }), 2500)
    }
  } catch (err) {
    if (area) {
      area.value =
        err instanceof Error
          ? err.message
          : 'Falha de rede ao chamar Solucionar problemas. Confira se o Dashboard ainda esta aberto.'
    }
    if (box) box.hidden = false
  } finally {
    btn.disabled = false
    btn.textContent = prev || 'Solucionar problemas'
  }
}

function wireFixCheckButtons() {
  const body = $('modal-detail-body')
  if (!body || body._fixWired) return
  body._fixWired = true
  body.addEventListener('click', (ev) => {
    const btn = ev.target && ev.target.closest ? ev.target.closest('[data-fix-check]') : null
    if (!btn) return
    ev.preventDefault()
    void fixStackCheck(btn)
  })
}

function renderStackChecksStore(checks) {
  const store = $('stack-checks')
  if (!store) return
  store.innerHTML = ''
  const list = Array.isArray(checks) ? checks : []
  if (!list.length) {
    store.innerHTML = '<p class="panel-desc">Sem dados de status.</p>'
    return
  }
  const pre = list.filter((c) => c.group === 'pre')
  const runtime = list.filter((c) => c.group === 'runtime')
  const appendGroup = (title, items) => {
    if (!items.length) return
    const h = document.createElement('p')
    h.className = 'panel-desc stack-check-group'
    h.textContent = title
    store.appendChild(h)
    items.forEach((c) => renderStackCheck(store, c))
  }
  appendGroup('Pré-requisitos', pre)
  appendGroup('Serviços em execução', runtime)
  if (!pre.length && !runtime.length) {
    list.forEach((c) => renderStackCheck(store, c))
  }
}

function renderContainer(container, item) {
  const ok = !!item.ok
  const el = document.createElement('div')
  el.className = 'row'
  el.innerHTML = `
    <div>
      <div class="row-title">${escapeHtml(item.name)}</div>
      <span class="row-sub">${escapeHtml(item.status || '')}</span>
    </div>
    <span class="badge ${ok ? 'ok' : 'warn'}">${ok ? 'Up' : 'Check'}</span>
  `
  container.appendChild(el)
}

function updateUsageChart(usage) {
  const labels = usage?.labels || []
  const values = usage?.values || []
  const ctx = $('chart-usage')
  if (!ctx || typeof Chart === 'undefined') return

  const data = {
    labels,
    datasets: [
      {
        label: 'Acessos',
        data: values,
        fill: true,
        tension: 0.35,
        borderColor: '#7aa892',
        backgroundColor: 'rgba(85, 139, 113, 0.22)',
        pointRadius: 0,
        pointHoverRadius: 4,
        borderWidth: 2,
      },
    ],
  }

  if (usageChart) {
    usageChart.data = data
    usageChart.update('none')
    return
  }

  usageChart = new Chart(ctx, {
    type: 'line',
    data,
    options: {
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#10201a',
          titleColor: '#e8f2ec',
          bodyColor: '#8fa89b',
          borderColor: 'rgba(122,168,146,0.3)',
          borderWidth: 1,
        },
      },
      scales: {
        x: {
          grid: { color: 'rgba(255,255,255,0.04)' },
          ticks: {
            color: '#8fa89b',
            maxRotation: 0,
            autoSkip: true,
            maxTicksLimit: 12,
            font: { family: 'JetBrains Mono', size: 10 },
          },
        },
        y: {
          beginAtZero: true,
          grid: { color: 'rgba(255,255,255,0.05)' },
          ticks: {
            color: '#8fa89b',
            precision: 0,
            font: { family: 'JetBrains Mono', size: 10 },
          },
        },
      },
      animation: { duration: 650 },
    },
  })
}

function setPowerHint(text, kind) {
  const el = $('power-hint')
  if (!el) return
  const msg = (text || '').trim()
  el.hidden = !msg
  el.textContent = msg
  el.className = 'power-hint' + (kind === 'ok' ? ' is-ok' : kind === 'bad' ? ' is-bad' : '')
}

function closeServerErrorModal() {
  const modal = $('modal-server-error')
  if (modal) modal.hidden = true
}

function showServerErrorModal(title, body, sub) {
  const modal = $('modal-server-error')
  if (!modal) {
    setPowerHint(body || title || 'Falha no servidor.', 'bad')
    return
  }
  const t = $('modal-server-error-title')
  const s = $('modal-server-error-sub')
  const area = $('modal-server-error-body')
  if (t) t.textContent = title || 'Falha no servidor'
  if (s) s.textContent = sub || 'O processo nao foi concluido'
  if (area) {
    area.value = (body || '').trim() || 'Sem detalhes adicionais. Tente Iniciar de novo ou abra o atalho Iniciar Servidor OMPS.'
  }
  modal.hidden = false
}

function getBusyAction() {
  const a = serverControl._busyAction || serverControl.action
  return a === 'start' || a === 'stop' ? a : null
}

function clearServerBusy() {
  serverControl.busy = false
  serverControl._jobEnded = false
  serverControl._jobEndedAt = 0
  serverControl._busySince = 0
  serverControl._seenJobRunning = false
  serverControl._busyAction = null
  stopServerPoll()
}

function finishServerBusySuccess() {
  clearServerBusy()
  serverControl._errorShown = false
  setPowerHint('', null)
  renderServerPowerButton()
}

function finishServerBusyError(title, detail) {
  const busyAction = getBusyAction()
  if (serverControl._errorShown) {
    clearServerBusy()
    renderServerPowerButton()
    return
  }
  serverControl._errorShown = true
  clearServerBusy()
  const msg = (detail || serverControl.message || '').trim()
  const isStop = busyAction === 'stop'
  setPowerHint(title || 'Falha na operacao.', 'bad')
  showServerErrorModal(
    title || 'Falha no servidor',
    [
      msg,
      '',
      'O que fazer:',
      isStop
        ? '1. Clique em Tentar de novo (Parar) ou feche Docker/containers manualmente.'
        : '1. Confira Docker Desktop e o painel de status (se abriu).',
      '2. Use Solucionar problemas no pill de status, se algum item estiver vermelho.',
      isStop
        ? '3. Se o botao continuar em Parar, os servicos ainda respondem — tente Parar de novo.'
        : '3. Clique em Tentar de novo ou no botao Iniciar servidor.',
    ]
      .filter(Boolean)
      .join('\n'),
    isStop ? 'A parada nao foi concluida' : 'O inicio nao foi concluido',
  )
  renderServerPowerButton()
}

/** Decide se o loading do botao pode encerrar (sucesso, erro ou timeout). */
function reconcileServerBusy(stackUp) {
  if (!serverControl.busy) return

  const busyAction = getBusyAction()
  const starting = busyAction === 'start'
  const stopping = busyAction === 'stop'
  const status = serverControl.status || 'idle'
  const now = Date.now()
  const busyFor = serverControl._busySince ? now - serverControl._busySince : 0

  // Sucesso: metricas confirmam o estado desejado — so entao sai do loading.
  if (starting && stackUp) {
    finishServerBusySuccess()
    return
  }
  if (stopping && !stackUp) {
    finishServerBusySuccess()
    return
  }

  // Erro explicito do job.
  if (status === 'error') {
    finishServerBusyError(
      starting ? 'Falha ao iniciar o servidor' : 'Falha ao parar o servidor',
      serverControl.message || 'O processo retornou erro.',
    )
    return
  }

  // Job ainda em execucao: mantem loading.
  if (status === 'running') {
    if (busyFor > SERVER_BUSY_TIMEOUT_MS) {
      finishServerBusyError(
        'Tempo esgotado',
        stopping
          ? 'A parada ficou em andamento alem do tempo esperado e os servicos ainda respondem (ou nao confirmaram a queda).'
          : 'O processo ficou em andamento alem do tempo esperado e os servicos nao confirmaram o estado final.',
      )
    }
    return
  }

  // Job terminou de fato (done ou flag apos running/error) — nao usar idle antigo sem _jobEnded.
  if (serverControl._jobEnded || status === 'done') {
    const endedAt = serverControl._jobEndedAt || serverControl._busySince || now
    const sinceEnd = now - endedAt
    if (sinceEnd < SERVER_JOB_END_GRACE_MS) {
      // Aguarda metricas atualizarem (Vite/API podem responder alguns segundos depois).
      return
    }
    if (starting && !stackUp) {
      finishServerBusyError(
        'Inicio nao concluido',
        serverControl.message ||
          'O fluxo de inicio terminou, mas o frontend/API nao responderam. O painel pode ter sido interrompido ou houve falha ao subir os servicos.',
      )
      return
    }
    if (stopping && stackUp) {
      finishServerBusyError(
        'Parada nao concluida',
        serverControl.message ||
          'O processo de parada terminou, mas o frontend e/ou a API ainda respondem. O servidor nao chegou a parar por completo.',
      )
      return
    }
    // Sem start/stop conhecido: nao declarar sucesso se o stack contradiz o pedido.
    if (!starting && !stopping) {
      if (busyFor > SERVER_BUSY_TIMEOUT_MS) {
        finishServerBusyError(
          'Tempo esgotado',
          'Nao foi possivel confirmar o resultado da operacao.',
        )
      }
      return
    }
    finishServerBusySuccess()
    return
  }

  // Ainda busy sem confirmacao (ex.: idle stale): so encerra por timeout.
  if (busyFor > SERVER_BUSY_TIMEOUT_MS) {
    finishServerBusyError(
      'Tempo esgotado',
      stopping
        ? 'Nao foi possivel confirmar que o servidor parou. Os servicos podem ainda estar no ar.'
        : 'Nao foi possivel confirmar o fim do processo. Verifique se o painel de inicializacao nao ficou aberto atras do navegador.',
    )
  }
}

function serviceResponding(service) {
  if (!service) return false
  if (service.ok) return true
  const code = Number(service.code || 0)
  return code >= 200 && code < 500
}

function computeStackRunning(m) {
  if (!m) return false
  const services = m.services || []
  const byId = Object.fromEntries(services.map((s) => [s.id, s]))
  const viteUp = serviceResponding(byId.vite)
  const gatewayUp = serviceResponding(byId.gateway)
  const supabaseUp = serviceResponding(byId.supabase)
  const authUp = serviceResponding(byId.authGw)
  // "Iniciado" = frontend + pelo menos uma API/gateway no ar.
  // Só Vite/Docker abertos (resto offline) conta como PARADO → botão Iniciar.
  const apiUp = supabaseUp || authUp || gatewayUp
  return viteUp && apiUp
}

function renderServerPowerButton() {
  const btn = $('btn-server-power')
  if (!btn) return
  const busy = !!serverControl.busy
  const running = !!serverControl.running
  const mode = busy ? 'busy' : running ? 'stop' : 'start'
  btn.className = `power-btn is-${mode}`
  btn.disabled = busy
  const label = $('power-label')
  const kicker = $('power-kicker')
  if (busy) {
    const starting = getBusyAction() === 'start'
    const attempt = serverControl._startAttempt || getStartAttemptCount() || 1
    if (starting) {
      if (label) label.textContent = busyStartLabel(attempt)
      if (kicker) kicker.textContent = attempt >= 2 ? 'Aguarde' : 'Servidor OMPS'
      btn.title = busyStartLabel(attempt)
      const waitingServices = serverControl._jobEnded && serverControl.status !== 'error'
      setPowerHint(
        waitingServices
          ? 'Fluxo finalizado — confirmando serviços…'
          : attempt >= 2
            ? 'Aguarde, servidor sendo iniciado…'
            : serverControl.message || 'Subindo serviços…',
        null,
      )
    } else {
      if (label) label.textContent = busyStopLabel()
      if (kicker) kicker.textContent = 'Aguarde'
      btn.title = busyStopLabel()
      setPowerHint(serverControl.message || 'Servidor sendo pausado…', null)
    }
  } else if (running) {
    if (label) label.textContent = 'Parar servidor'
    if (kicker) kicker.textContent = 'Em execução'
    btn.title = 'Parar Servidor OMPS'
    // Servidor no ar: não insistir em erro antigo de início cancelado/interrompido.
    if (
      serverControl.status === 'error' &&
      serverControl.action === 'start' &&
      /interrompido|cancelado/i.test(String(serverControl.message || ''))
    ) {
      serverControl.status = 'idle'
      serverControl.message = ''
      setPowerHint('', null)
    } else if (serverControl.status === 'error') {
      setPowerHint(serverControl.message || 'Falha na última operação.', 'bad')
    } else {
      setPowerHint('', null)
    }
  } else {
    if (label) label.textContent = 'Iniciar servidor'
    if (kicker) kicker.textContent = 'Servidor parado'
    btn.title = 'Iniciar Servidor OMPS'
    if (serverControl.status === 'error') setPowerHint(serverControl.message || 'Falha na última operação.', 'bad')
    else setPowerHint('', null)
  }
}

function applyServerControl(data) {
  if (!data || typeof data !== 'object') return
  const prevAttempt = serverControl._startAttempt
  const prevStatus = serverControl.status
  const wasBusy = !!serverControl.busy
  const status = data.status || 'idle'
  let action = data.action || serverControl.action || 'idle'

  // Enquanto o botao esta busy, a API pode zerar action para idle no finally —
  // preservamos start/stop em _busyAction para reconciliar certo.
  if (wasBusy && serverControl._busyAction) {
    if (action === 'idle' || !action) action = serverControl._busyAction
    else if (action === 'start' || action === 'stop') serverControl._busyAction = action
  } else if ((action === 'start' || action === 'stop') && (status === 'running' || wasBusy)) {
    serverControl._busyAction = action
  }

  serverControl.action = action
  serverControl.status = status
  serverControl.message = data.message || ''

  if (typeof data._startAttempt === 'number') {
    serverControl._startAttempt = data._startAttempt
  } else if (serverControl.busy && getBusyAction() === 'start') {
    serverControl._startAttempt = prevAttempt || getStartAttemptCount() || 1
  }

  // Job ativo na API: mantem/inicia loading.
  if (status === 'running') {
    serverControl.busy = true
    serverControl._seenJobRunning = true
    serverControl._jobEnded = false
    serverControl._jobEndedAt = 0
    if (!serverControl._busySince) serverControl._busySince = Date.now()
  } else if (wasBusy && (status === 'done' || status === 'idle' || status === 'error')) {
    // Ignora idle "antigo" da API logo apos o clique (antes do POST gravar running).
    const jobReallyEnded =
      status === 'error' ||
      status === 'done' ||
      serverControl._seenJobRunning ||
      prevStatus === 'running'
    if (jobReallyEnded && !serverControl._jobEnded) {
      serverControl._jobEnded = true
      serverControl._jobEndedAt = Date.now()
    }
  }

  // running vem das metricas (mais confiavel); API so sugere se ainda nao houver leitura.
  if (typeof data.running === 'boolean' && serverControl._metricsSeen !== true) {
    serverControl.running = !!data.running
  }
  renderServerPowerButton()
  if (serverControl.busy) startServerPoll()
  reconcileServerBusy(!!serverControl.running)
}

async function loadServerControl() {
  try {
    const res = await fetch('/api/server', { cache: 'no-store' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    applyServerControl(await res.json())
  } catch (err) {
    console.error(err)
  }
}

function startServerPoll() {
  if (serverPollTimer) return
  serverPollTimer = setInterval(() => {
    void loadServerControl()
    void loadMetrics({ light: true, quiet: true })
  }, 2000)
}

function stopServerPoll() {
  if (!serverPollTimer) return
  clearInterval(serverPollTimer)
  serverPollTimer = null
}

async function toggleServerPower() {
  const btn = $('btn-server-power')
  if (!btn || btn.disabled) return
  const action = serverControl.running ? 'stop' : 'start'
  btn.disabled = true

  serverControl._errorShown = false
  serverControl._jobEnded = false
  serverControl._jobEndedAt = 0
  serverControl._seenJobRunning = false
  serverControl._busyAction = action
  serverControl._busySince = Date.now()
  serverControl.busy = true
  serverControl.action = action
  serverControl.status = 'running'
  serverControl.message = action === 'start' ? 'Solicitando inicio…' : 'Solicitando parada…'

  if (action === 'start') {
    const attempt = bumpStartAttemptCount()
    serverControl._startAttempt = attempt
    renderServerPowerButton()
    setPowerHint(
      attempt >= 2 ? 'Aguarde, servidor sendo iniciado…' : 'Solicitando início…',
      null,
    )
  } else {
    serverControl._startAttempt = null
    renderServerPowerButton()
    setPowerHint('Servidor sendo pausado…', null)
  }
  startServerPoll()

  try {
    const res = await fetch(`/api/server/${action}`, { method: 'POST', cache: 'no-store' })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
    applyServerControl({
      ...data,
      action: data.action || action,
      status: data.status || 'running',
      _startAttempt: action === 'start' ? serverControl._startAttempt : undefined,
    })
  } catch (err) {
    finishServerBusyError(
      action === 'start' ? 'Falha ao iniciar o servidor' : 'Falha ao parar o servidor',
      err instanceof Error ? err.message : 'Falha ao acionar o servidor.',
    )
    void loadServerControl()
  }
}

function mergeLightMetrics(incoming) {
  const m = { ...(incoming || {}) }
  const prev = lastMetrics
  const isLight = String(m.mode || '').toLowerCase() === 'light'
  if (!isLight || !prev) return m

  if (!(m.packSizes || []).length && (prev.packSizes || []).length) {
    m.packSizes = prev.packSizes
  }
  if (
    (m.usageByHour?.source === 'pending' || !m.usageByHour) &&
    prev.usageByHour &&
    prev.usageByHour.source !== 'pending'
  ) {
    m.usageByHour = prev.usageByHour
  }

  const byId = new Map((m.stackChecks || []).map((c) => [c.id, c]))
  for (const c of prev.stackChecks || []) {
    if (!byId.has(c.id) && c.group === 'pre') byId.set(c.id, c)
  }
  const mergedChecks = Array.from(byId.values())
  if (mergedChecks.length) {
    const ok = mergedChecks.filter((c) => c.ok).length
    m.stackChecks = mergedChecks
    m.stackSummary = {
      ok,
      total: mergedChecks.length,
      allOk: mergedChecks.length > 0 && ok === mergedChecks.length,
    }
  }
  return m
}

function applyMetrics(raw) {
  const m = mergeLightMetrics(raw)
  const isLight = String(m.mode || '').toLowerCase() === 'light'
  lastMetrics = m

  const servicesOk = (m.services || []).filter((s) => s.ok).length
  const servicesTotal = (m.services || []).length
  const dockerOk = !!m.docker?.running
  const checks = Array.isArray(m.stackChecks) ? m.stackChecks : []
  const summary = m.stackSummary || {}
  const stackOkCount =
    typeof summary.ok === 'number' ? summary.ok : checks.filter((c) => c.ok).length
  const stackTotal =
    typeof summary.total === 'number' ? summary.total : checks.length || servicesTotal
  const allOk =
    typeof summary.allOk === 'boolean'
      ? summary.allOk
      : stackTotal > 0 && stackOkCount === stackTotal

  const stackUp = computeStackRunning(m)
  serverControl._metricsSeen = true
  serverControl.running = stackUp
  // Loading so termina com sucesso (stack ok) ou erro/timeout — nunca so porque status != running.
  reconcileServerBusy(stackUp)
  renderServerPowerButton()

  renderStackChecksStore(
    checks.length
      ? checks
      : [
          {
            id: 'docker',
            group: 'pre',
            name: 'Docker Desktop',
            ok: dockerOk,
            label: dockerOk ? 'Pronto' : 'Offline',
            detail: dockerOk ? 'Docker Desktop em execução' : 'Docker offline',
          },
          ...(m.services || []).map((s) => ({
            id: s.id,
            group: 'runtime',
            name: s.name,
            ok: !!s.ok,
            label: s.label || (s.ok ? 'Online' : 'Offline'),
            detail: s.url || '',
          })),
        ],
  )

  const pill = $('pill-status')
  const pillBase = 'pill pill-click '
  if (allOk) {
    pill.textContent = 'Sistema operacional'
    pill.className = pillBase + 'is-ok'
  } else if (stackTotal > 0) {
    pill.textContent = `${stackOkCount}/${stackTotal} itens OK`
    pill.className = pillBase + (dockerOk || stackOkCount > 0 ? 'is-warn' : 'is-bad')
  } else {
    pill.textContent = dockerOk ? `${servicesOk}/${servicesTotal} serviços OK` : 'Docker offline'
    pill.className = pillBase + (dockerOk ? 'is-warn' : 'is-bad')
  }
  const subAttr = allOk
    ? 'Todos os itens OK'
    : `${stackOkCount} de ${stackTotal} itens OK — clique para ver detalhes`
  pill.setAttribute('data-detail-sub', subAttr)

  $('updated-at').textContent = fmtTime(m.generatedAt)
  syncAddressDisplay(m.host?.publicUrl || '', m.host?.ip || '', m.host?.protocol || '')
  setNetworkIpForCopy(m.host?.ip || '')
  const ipEl = $('stat-ip')
  if (ipEl) {
    const proto = (m.host?.protocol || (String(m.host?.publicUrl || '').startsWith('http://') ? 'http' : 'https')).toUpperCase()
    ipEl.textContent = m.host?.ip ? `IP ${m.host.ip} · ${proto}` : 'Acesso pelo IP (URL completa)'
  }
  $('stat-cpu').textContent = `${Number(m.cpu?.loadPct || 0).toFixed(0)}%`
  $('stat-mem').textContent = `${Number(m.memory?.usedPct || 0).toFixed(1)}%`
  $('stat-mem-detail').textContent = `${m.memory?.usedLabel || '—'} / ${m.memory?.totalLabel || '—'}`
  $('stat-uptime').textContent = m.uptime?.label || '—'
  $('stat-host').textContent = m.host?.computer || '—'

  renderDiskSection(m.disks || [])

  const packs = $('packs')
  packs.innerHTML = ''
  ;(m.packSizes || []).forEach((p) => renderPack(packs, p))
  if (!(m.packSizes || []).length) {
    packs.innerHTML = `<p class="panel-desc">${
      isLight ? 'Calculando tamanhos das pastas…' : 'Sem pastas configuradas.'
    }</p>`
  }

  const services = $('services')
  services.innerHTML = ''
  ;(m.services || []).forEach((s) => renderService(services, s))

  const containers = $('containers')
  containers.innerHTML = ''
  const list = m.docker?.containers || []
  $('docker-summary').textContent = dockerOk
    ? `${list.length} container(s) em execução`
    : 'Docker Desktop não está pronto'
  list.forEach((c) => renderContainer(containers, c))
  if (!list.length) {
    containers.innerHTML = `<p class="panel-desc">${dockerOk ? 'Nenhum container listado.' : 'Inicie o Docker e o Servidor OMPS.'}</p>`
  }

  const note = $('usage-note')
  if (m.usageByHour?.source === 'pending') {
    note.textContent = 'Carregando histórico de acessos…'
  } else {
    updateUsageChart(m.usageByHour || {})
    const sum = (m.usageByHour?.values || []).reduce((a, b) => a + Number(b || 0), 0)
    note.textContent =
      sum > 0
        ? `Fonte: ${m.usageByHour?.source || 'logs'} · ${sum} eventos agregados nas últimas janelas.`
        : 'Ainda sem histórico de acessos. Use o sistema normalmente e atualize depois.'
  }

  syncDetailModalBody()
}

async function loadMetrics(opts = {}) {
  const light = !!opts.light
  const quiet = !!opts.quiet
  const fresh = !!opts.fresh
  const btn = $('btn-refresh')
  if (!quiet && btn) btn.disabled = true
  try {
    const qs = []
    if (light) qs.push('light=1')
    if (fresh || opts.refresh) qs.push('refresh=1')
    const url = '/api/metrics' + (qs.length ? `?${qs.join('&')}` : '')
    const res = await fetch(url, { cache: 'no-store' })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    const data = await res.json()
    applyMetrics(data)
  } catch (err) {
    if (!quiet) {
      $('pill-status').textContent = 'Falha ao ler métricas'
      $('pill-status').className = 'pill pill-click is-bad'
    }
    console.error(err)
  } finally {
    if (!quiet && btn) btn.disabled = false
  }
}

async function loadFullMetricsBackground() {
  if (fullMetricsInFlight) return
  fullMetricsInFlight = true
  try {
    await loadMetrics({ quiet: true })
  } finally {
    fullMetricsInFlight = false
  }
}

function setGestorStatus(text, kind) {
  const el = $('gestor-status')
  if (!el) return
  const msg = (text || '').trim()
  el.hidden = !msg
  el.textContent = msg
  el.className = 'gestor-hint' + (kind === 'ok' ? ' is-ok' : kind === 'bad' ? ' is-bad' : '')
}

function shortUserLabel(user) {
  const nome = (user.nome || '').trim()
  if (nome && !nome.includes('@')) {
    return nome.length > 22 ? `${nome.slice(0, 20)}…` : nome
  }
  const email = user.email || ''
  const local = email.split('@')[0] || email
  return local.length > 22 ? `${local.slice(0, 20)}…` : local
}

function updateUserUsageChart(payload) {
  const note = $('user-usage-note')
  const users = Array.isArray(payload?.users) ? payload.users : []
  if (payload?.error) {
    note.textContent = payload.error
  } else if (!users.length) {
    note.textContent = 'Nenhum usuário cadastrado para exibir.'
  } else {
    note.textContent = `${users.length} usuário(s) · tempo estimado pelas sessões no Supabase.`
  }

  const ctx = $('chart-user-usage')
  if (!ctx || typeof Chart === 'undefined') return

  const labels = users.map(shortUserLabel)
  const valuesHours = users.map((u) => Number(u.hours || 0))
  const durationLabels = users.map((u) => u.label || '0 min')

  const data = {
    labels,
    datasets: [
      {
        label: 'Horas',
        data: valuesHours,
        borderRadius: 10,
        borderSkipped: false,
        backgroundColor: (ctx) => {
          const i = ctx.dataIndex || 0
          const palette = ['#7AA892', '#558B71', '#3F6B56', '#A8C4B4', '#E0A84A']
          return palette[i % palette.length]
        },
        maxBarThickness: 28,
      },
    ],
  }

  if (userUsageChart) {
    userUsageChart.data = data
    userUsageChart.options.plugins.tooltip.callbacks = {
      label(ctx) {
        const i = ctx.dataIndex
        return durationLabels[i] || `${ctx.parsed.x} h`
      },
    }
    userUsageChart.update('none')
    return
  }

  userUsageChart = new Chart(ctx, {
    type: 'bar',
    data,
    options: {
      indexAxis: 'y',
      responsive: true,
      maintainAspectRatio: false,
      plugins: {
        legend: { display: false },
        tooltip: {
          backgroundColor: '#10201A',
          titleColor: '#E8F2EC',
          bodyColor: '#8FA89B',
          borderColor: 'rgba(122,168,146,0.3)',
          borderWidth: 1,
          callbacks: {
            label(ctx) {
              const i = ctx.dataIndex
              return durationLabels[i] || `${ctx.parsed.x} h`
            },
          },
        },
      },
      scales: {
        x: {
          beginAtZero: true,
          title: {
            display: true,
            text: 'Horas',
            color: '#8FA89B',
            font: { family: 'Outfit', size: 11 },
          },
          grid: { color: 'rgba(255,255,255,0.05)' },
          ticks: {
            color: '#8FA89B',
            font: { family: 'JetBrains Mono', size: 10 },
          },
        },
        y: {
          grid: { display: false },
          ticks: {
            color: '#E8F2EC',
            font: { family: 'Outfit', size: 11, weight: '600' },
          },
        },
      },
      animation: { duration: 650 },
    },
  })
}

async function loadUserUsage() {
  try {
    const res = await fetch('/api/gestor-usage', { cache: 'no-store' })
    const data = await res.json()
    updateUserUsageChart(data)
  } catch (err) {
    updateUserUsageChart({ users: [], error: 'Falha ao carregar tempo de uso.' })
    console.error(err)
  }
}

async function loadGestorConfig() {
  try {
    const res = await fetch('/api/usuarios-hnmd', { cache: 'no-store' })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) {
      const summaryErr = $('gestor-summary')
      if (summaryErr) summaryErr.textContent = 'Não foi possível carregar os usuários HNMD.'
      setGestorStatus(data.error || `Falha ao carregar usuários (HTTP ${res.status})`, 'bad')
      return
    }
    const summary = $('gestor-summary')
    const gestorCodigo = data.gestorCodigo || ''
    const gestorNome = repairUtf8Mojibake(data.gestorNome || '')
    const total = Array.isArray(data.cadastrados) ? data.cadastrados.length : 0
    if (summary) {
      if (gestorCodigo) {
        summary.textContent = `Gestor: ${gestorNome || '—'} · ${gestorCodigo} · ${total} usuário(s)`
      } else {
        summary.textContent = 'Nenhum usuário HNMD cadastrado. Cadastre o gestor primeiro.'
      }
    }
    applyGestorCadastroGate(gestorCodigo, gestorNome)
    setGestorStatus(data.error || '', data.error ? 'bad' : null)
  } catch (err) {
    setGestorStatus('Não foi possível carregar os usuários HNMD.', 'bad')
    console.error(err)
  }
}

/** Mostra URL completa (https://IP ou http://IP) — sem edicao de alias. */
function syncAddressDisplay(publicUrl, ip, protocol) {
  const el = $('stat-alias')
  if (!el) return
  let url = String(publicUrl || '').trim()
  if (!url && ip) {
    const proto = protocol === 'http' ? 'http' : 'https'
    url = `${proto}://${ip}`
  }
  if (url && !/^https?:\/\//i.test(url)) {
    url = `https://${url.replace(/^\/+/, '')}`
  }
  el.textContent = url || '—'
  requestAnimationFrame(() => {
    fitAddressFont(el)
    requestAnimationFrame(() => fitAddressFont(el))
  })
}

function setNetworkIpForCopy(ip) {
  const btn = $('btn-copy-network-ip')
  if (!btn) return
  const value = String(ip || '').trim()
  btn.dataset.ip = value
  btn.disabled = !value
  btn.classList.remove('is-copied')
  btn.title = value ? 'Copiar IP' : 'IP indisponível'
  btn.setAttribute('aria-label', value ? 'Copiar IP da rede' : 'IP indisponível')
  const copiedIcon = btn.querySelector('.icon-copied')
  if (copiedIcon) copiedIcon.hidden = true
}

async function copyNetworkIp() {
  const btn = $('btn-copy-network-ip')
  if (!btn || btn.disabled) return
  const ip = String(btn.dataset.ip || '').trim()
  if (!ip) return
  const ok = await copyTextToClipboard(ip)
  if (!ok) return
  btn.classList.add('is-copied')
  btn.title = 'IP copiado'
  btn.setAttribute('aria-label', 'IP copiado')
  const copiedIcon = btn.querySelector('.icon-copied')
  if (copiedIcon) copiedIcon.hidden = false
  window.setTimeout(() => {
    if (!btn.isConnected) return
    btn.classList.remove('is-copied')
    btn.title = 'Copiar IP'
    btn.setAttribute('aria-label', 'Copiar IP da rede')
    if (copiedIcon) copiedIcon.hidden = true
  }, 1600)
}

function wireNetworkIpCopy() {
  const btn = $('btn-copy-network-ip')
  if (!btn || btn.dataset.wired === '1') return
  btn.dataset.wired = '1'
  btn.addEventListener('click', () => {
    void copyNetworkIp()
  })
}

function openTutorialModal(tabId) {
  const modal = $('modal-tutorial')
  if (!modal) return
  modal.hidden = false
  activateTutorialTab(tabId || 'cadastro')
}

function closeTutorialModal() {
  const modal = $('modal-tutorial')
  if (modal) modal.hidden = true
}

function activateTutorialTab(tabId) {
  const want = String(tabId || 'cadastro')
  document.querySelectorAll('[data-tutorial-tab]').forEach((btn) => {
    const active = btn.getAttribute('data-tutorial-tab') === want
    btn.classList.toggle('is-active', active)
    btn.setAttribute('aria-selected', active ? 'true' : 'false')
  })
  document.querySelectorAll('[data-tutorial-panel]').forEach((panel) => {
    panel.hidden = panel.getAttribute('data-tutorial-panel') !== want
  })
}

function wireTutorialModal() {
  const openBtn = $('btn-open-tutorial')
  if (openBtn && openBtn.dataset.wired !== '1') {
    openBtn.dataset.wired = '1'
    openBtn.addEventListener('click', () => openTutorialModal('cadastro'))
  }
  document.querySelectorAll('[data-close-tutorial]').forEach((el) => {
    if (el.dataset.wired === '1') return
    el.dataset.wired = '1'
    el.addEventListener('click', closeTutorialModal)
  })
  document.querySelectorAll('[data-tutorial-tab]').forEach((btn) => {
    if (btn.dataset.wired === '1') return
    btn.dataset.wired = '1'
    btn.addEventListener('click', () => {
      activateTutorialTab(btn.getAttribute('data-tutorial-tab') || 'cadastro')
    })
  })
}

function renderEmailList(ul, items, emptyText) {
  ul.innerHTML = ''
  if (!items || !items.length) {
    const li = document.createElement('li')
    li.className = 'email-empty'
    li.textContent = emptyText
    ul.appendChild(li)
    return
  }
  items.forEach((item) => {
    const li = document.createElement('li')
    const nome = item.nome ? ` · ${item.nome}` : ''
    const login = item.lastSignInAt ? ` · último login ${item.lastSignInAt}` : ''
    li.innerHTML = `
      <div class="em">${escapeHtml(item.email || '')}</div>
      <div class="meta">${escapeHtml((item.perfil || 'USUARIO') + nome + login)}</div>
    `
    ul.appendChild(li)
  })
}

function closeCadastradoResetForms(exceptLi) {
  document.querySelectorAll('#list-cadastrados .cadastrado-reset').forEach((form) => {
    const li = form.closest('li')
    if (exceptLi && li === exceptLi) return
    form.hidden = true
    form.setAttribute('hidden', '')
    if (li) li.classList.remove('is-resetting')
    const msg = form.querySelector('.cadastrado-reset-msg')
    if (msg) {
      msg.hidden = true
      msg.textContent = ''
      msg.classList.remove('is-ok')
    }
    form.querySelectorAll('input').forEach((input) => {
      input.value = ''
    })
  })
}

function showCadastradosLoading(ul) {
  if (!ul) return
  ul.classList.add('is-loading')
  ul.setAttribute('aria-busy', 'true')
  ul.innerHTML = `
    <li class="cadastrados-loading" aria-live="polite">
      <div class="cadastrados-loading-orb" aria-hidden="true">
        <span class="cadastrados-loading-core"></span>
        <span class="cadastrados-loading-ring"></span>
        <span class="cadastrados-loading-ring cadastrados-loading-ring-2"></span>
      </div>
      <p class="cadastrados-loading-title">Carregando cadastrados</p>
      <p class="cadastrados-loading-sub">Sincronizando usuários HNMD…</p>
      <div class="cadastrados-skeleton" aria-hidden="true">
        <div class="cadastrados-skel-row"></div>
        <div class="cadastrados-skel-row"></div>
        <div class="cadastrados-skel-row"></div>
        <div class="cadastrados-skel-row"></div>
      </div>
    </li>
  `
}

let cachedCadastrados = []

function renderCadastradosList(ul, items, emptyText) {
  cachedCadastrados = Array.isArray(items) ? items.slice() : []
  ul.classList.remove('is-loading')
  ul.removeAttribute('aria-busy')
  ul.innerHTML = ''
  if (!items || !items.length) {
    const li = document.createElement('li')
    li.className = 'email-empty cadastrado-enter'
    li.textContent = emptyText
    ul.appendChild(li)
    return
  }

  items.forEach((item, index) => {
    const li = document.createElement('li')
    li.className = 'cadastrado-row cadastrado-enter'
    li.style.setProperty('--enter-delay', `${Math.min(index, 12) * 45}ms`)
    const codigo = item.codigo || item.email || ''
    li.dataset.codigo = codigo
    li.dataset.nome = item.nome ? String(item.nome) : ''
    li.dataset.setor = item.setorNome ? String(item.setorNome) : ''

    const nome = item.nome ? repairUtf8Mojibake(String(item.nome)) : ''
    const postoGraduacao = item.postoGraduacao ? String(item.postoGraduacao).trim() : ''
    const setorNome = item.setorNome ? repairUtf8Mojibake(String(item.setorNome)) : ''
    const accessCode = item.accessCode ? String(item.accessCode).trim().toUpperCase() : ''
    const hasPassword =
      item.hasPassword === true ||
      (Boolean(item.userId) && !accessCode && item.hasPassword !== false && item.hasAccessCode !== true)
    const isGestor = Boolean(item.isGestor) || String(item.perfil || '').toUpperCase() === 'GESTOR'
    const isAdmin = !isGestor && Boolean(item.isAdmin)
    li.dataset.isGestor = isGestor ? '1' : '0'
    li.dataset.isAdmin = isAdmin ? '1' : '0'
    li.dataset.hasPassword = hasPassword ? '1' : '0'
    if (postoGraduacao) li.dataset.posto = postoGraduacao
    else delete li.dataset.posto
    if (accessCode) li.dataset.accessCode = accessCode
    else delete li.dataset.accessCode
    const funcoesItem = Array.isArray(item.funcoes)
      ? item.funcoes
      : Array.isArray(item.tipos)
        ? item.tipos
        : []
    li.dataset.funcoes = funcoesItem.join(',')
    const showAccessCode = !hasPassword && Boolean(accessCode)
    const maskText = hasPassword
      ? '••••••••'
      : accessCode
        ? accessCode
        : 'Aguardando senha'
    const funcoesLabels = formatFuncoesLabels(item.funcoes || item.tipos || [])
    const perfilLabel = isGestor ? 'GESTOR' : isAdmin ? 'ADMIN' : funcoesLabels || 'SETOR'
    const metaParts = [perfilLabel]
    if (postoGraduacao) metaParts.push(postoGraduacao)
    if (nome) metaParts.push(nome)
    if (setorNome) metaParts.push(setorNome)
    const meta = metaParts.join(' · ')
    const excluirBtn = `<button type="button" class="btn-excluir-usuario" data-excluir-usuario title="${
      isGestor ? 'Excluir cadastro do gestor' : isAdmin ? 'Excluir cadastro do Admin' : 'Excluir cadastro deste setor'
    }">Excluir</button>`
    const copyAccessBtn = showAccessCode
      ? `<button type="button" class="btn-copy-cadastrado-code" data-copy-access-code title="Copiar token" aria-label="Copiar token">Copiar</button>`
      : ''

    li.innerHTML = `
      <div class="cadastrado-main">
        <div class="cadastrado-info">
          <div class="em">${escapeHtml(codigo)}</div>
          <div class="meta">${escapeHtml(meta)}</div>
        </div>
        <div class="cadastrado-actions">
          <div class="cadastrado-code-wrap">
            ${showAccessCode ? '<span class="cadastrado-code-label">Token</span>' : ''}
            <span class="password-mask${hasPassword ? '' : ' is-empty'}${showAccessCode ? ' is-code' : ''}" data-password-mask aria-hidden="true">${escapeHtml(maskText)}</span>
            ${copyAccessBtn}
          </div>
          <div class="cadastrado-action-btns">
            <button
              type="button"
              class="btn-editar-usuario"
              data-editar-usuario
              title="Editar cadastro"
              aria-label="Editar cadastro"
            >
              <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true">
                <path
                  fill="currentColor"
                  d="M3 17.25V21h3.75L17.81 9.94l-3.75-3.75L3 17.25zm14.06-9.31.94-.94a1.13 1.13 0 0 0 0-1.6l-2.4-2.4a1.13 1.13 0 0 0-1.6 0l-.94.94 3.75 3.75z"
                />
              </svg>
            </button>
            <button
              type="button"
              class="btn-alterar-senha"
              data-alterar-senha
              ${hasPassword ? '' : 'disabled'}
              title="Alterar senha deste usuário"
            >Alterar senha</button>
            ${excluirBtn}
          </div>
        </div>
      </div>
      <form class="cadastrado-reset" hidden autocomplete="off">
        <div class="cadastrado-reset-fields">
          <input type="password" name="password" placeholder="Nova senha (8+ com maiúscula, minúscula, número e símbolo)" minlength="8" required />
          <input type="password" name="confirm" placeholder="Confirmar senha" minlength="8" required />
        </div>
        <div class="cadastrado-reset-actions">
          <button type="submit" class="btn-refresh">Salvar senha</button>
          <button type="button" class="btn-ghost" data-cancel-reset>Cancelar</button>
        </div>
        <p class="cadastrado-reset-msg" hidden></p>
      </form>
    `
    ul.appendChild(li)
  })
}

let activeDetailTarget = null

function setCadastroMainPanel(panelId) {
  const want = panelId === 'historico' ? 'historico' : 'cadastrados'
  document.querySelectorAll('[data-main-panel]').forEach((panel) => {
    const active = panel.getAttribute('data-main-panel') === want
    panel.hidden = !active
  })
}

function setCadastroSideTab(tabId) {
  const want = tabId === 'historico-filtros' ? 'historico-filtros' : 'novo-cadastro'
  document.querySelectorAll('[data-side-tab]').forEach((btn) => {
    const active = btn.getAttribute('data-side-tab') === want
    btn.classList.toggle('is-active', active)
    btn.setAttribute('aria-selected', active ? 'true' : 'false')
    btn.tabIndex = active ? 0 : -1
  })
  document.querySelectorAll('[data-side-panel]').forEach((panel) => {
    const active = panel.getAttribute('data-side-panel') === want
    panel.hidden = !active
  })
  setCadastroMainPanel(want === 'historico-filtros' ? 'historico' : 'cadastrados')
}

function activateCadastroSideTab(tabId) {
  const want = tabId === 'historico-filtros' ? 'historico-filtros' : 'novo-cadastro'
  setCadastroSideTab(want)
  if (want === 'historico-filtros') void loadAuditAccess()
}

function wireCadastroSideTabs() {
  const tabs = Array.from(document.querySelectorAll('[data-side-tab]'))
  if (!tabs.length) return
  tabs.forEach((btn) => {
    if (btn.dataset.boundSideTab === '1') return
    btn.dataset.boundSideTab = '1'
    btn.addEventListener('click', () => {
      activateCadastroSideTab(btn.getAttribute('data-side-tab') || 'novo-cadastro')
    })
    btn.addEventListener('keydown', (ev) => {
      const key = ev.key
      if (key !== 'ArrowLeft' && key !== 'ArrowRight' && key !== 'Home' && key !== 'End') return
      ev.preventDefault()
      const idx = tabs.indexOf(btn)
      let next = idx
      if (key === 'ArrowLeft') next = (idx - 1 + tabs.length) % tabs.length
      if (key === 'ArrowRight') next = (idx + 1) % tabs.length
      if (key === 'Home') next = 0
      if (key === 'End') next = tabs.length - 1
      const target = tabs[next]
      if (!target) return
      activateCadastroSideTab(target.getAttribute('data-side-tab') || 'novo-cadastro')
      target.focus()
    })
  })
}

function closeCadastroModal() {
  const modal = $('modal-cadastro')
  if (modal) modal.hidden = true
  hideSetorSuggest($('list-setor-nome'))
  hideSetorSuggest($('list-setor-codigo'))
  hideSetorSuggest($('list-user-posto'))
  hideSetorSuggest($('list-audit-setor-nome'))
  hideSetorSuggest($('list-audit-setor-codigo'))
  hideSetorSuggest($('list-audit-nomes'))
  hideSetorSuggest($('list-audit-event'))
  setAuditExampleMode(false)
  clearCadastroEditMode()
  const err = $('cadastrar-usuario-error')
  if (err) {
    err.hidden = true
    err.textContent = ''
  }
}

/** @deprecated use closeCadastroModal */
function closeEmailsModal() {
  closeCadastroModal()
}

function closeDetailModal() {
  const modal = $('modal-detail')
  if (modal) modal.hidden = true
  activeDetailTarget = null
}

function syncDetailModalBody() {
  if (!activeDetailTarget) return
  const source = $(activeDetailTarget)
  const body = $('modal-detail-body')
  if (!source || !body) return
  body.innerHTML = source.innerHTML || '<p class="panel-desc">Sem dados para exibir.</p>'
  if (activeDetailTarget === 'containers') {
    const sub = $('modal-detail-sub')
    const summary = $('docker-summary')
    if (sub && summary) sub.textContent = summary.textContent || ''
  }
  if (activeDetailTarget === 'stack-checks') {
    const pill = $('pill-status')
    const sub = $('modal-detail-sub')
    if (sub && pill) {
      sub.textContent = pill.getAttribute('data-detail-sub') || 'Itens necessários para funcionar'
    }
  }
}

function openDetailModal(btn) {
  const target = btn.getAttribute('data-detail-target')
  const title = btn.getAttribute('data-detail-title') || 'Detalhes'
  let sub = btn.getAttribute('data-detail-sub') || ''
  if (target === 'containers') {
    sub = ($('docker-summary') && $('docker-summary').textContent) || sub
  }
  if (target === 'stack-checks') {
    sub = btn.getAttribute('data-detail-sub') || 'Itens necessários para funcionar'
  }
  activeDetailTarget = target
  const modal = $('modal-detail')
  $('modal-detail-title').textContent = title
  $('modal-detail-sub').textContent = sub
  syncDetailModalBody()
  if (modal) modal.hidden = false
}

function applyCadastradosPayload(data) {
  const err = $('modal-emails-error')
  const list = $('list-cadastrados')
  const summary = $('gestor-summary')
  if (!list || !data) return false
  const gestorCodigo = data.gestorCodigo || ''
  const gestorNome = repairUtf8Mojibake(data.gestorNome || '')
  const items = Array.isArray(data.cadastrados) ? data.cadastrados : []
  if (summary) {
    if (gestorCodigo) {
      summary.textContent = `Gestor: ${gestorNome || '—'} · ${gestorCodigo} · ${items.length} usuário(s)`
    } else {
      summary.textContent = 'Nenhum usuário HNMD cadastrado. Cadastre o gestor primeiro.'
    }
  }
  applyGestorCadastroGate(gestorCodigo, gestorNome)
  if (data.error && err) {
    err.hidden = false
    err.textContent = data.error
  }
  fillAuditNomeFromCadastrados(items)
  renderCadastradosList(list, items, 'Nenhum usuário HNMD cadastrado ainda.')
  syncUserTipoAvailability()
  return true
}

async function refreshCadastradosList() {
  const err = $('modal-emails-error')
  const ok = $('modal-emails-ok')
  const list = $('list-cadastrados')
  if (!list) return
  if (err) {
    err.hidden = true
    err.textContent = ''
  }
  if (ok) {
    ok.hidden = true
    ok.textContent = ''
  }
  showCadastradosLoading(list)
  try {
    const res = await fetch('/api/usuarios-hnmd', { cache: 'no-store' })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || `Falha ao carregar usuários (HTTP ${res.status})`)
    applyCadastradosPayload(data)
  } catch (e) {
    if (err) {
      err.hidden = false
      err.textContent = e instanceof Error ? e.message : 'Falha ao carregar usuários'
    }
    fillAuditNomeFromCadastrados([])
    renderCadastradosList(list, [], '—')
    syncUserTipoAvailability()
  }
}

const USER_TIPO_LABELS = {
  CLINICA: 'Clínica',
  MEDICAMENTO: 'Medicamento',
  AUDITORIA: 'Auditoria',
  CONTABILIDADE_IMH: 'IMH',
  CONFECCAO_SOLEMP: 'Confecção',
  FINANCEIRO: 'Aguardando NE',
}

const USER_TIPO_ORDER = [
  'CLINICA',
  'MEDICAMENTO',
  'AUDITORIA',
  'CONTABILIDADE_IMH',
  'CONFECCAO_SOLEMP',
  'FINANCEIRO',
]

/** Tipos que podem existir em vários setores ao mesmo tempo (várias clínicas). */
const USER_TIPOS_MULTI_SETOR = new Set(['CLINICA'])

function isUserTipoExclusive(tipo) {
  const key = String(tipo || '')
    .trim()
    .toUpperCase()
  return Boolean(key && USER_TIPO_LABELS[key] && !USER_TIPOS_MULTI_SETOR.has(key))
}

function formatFuncoesLabels(raw) {
  const list = Array.isArray(raw) ? raw : []
  const uniq = []
  list.forEach((item) => {
    const key = String(item || '')
      .trim()
      .toUpperCase()
    if (!key || !USER_TIPO_LABELS[key] || uniq.includes(key)) return
    uniq.push(key)
  })
  uniq.sort((a, b) => USER_TIPO_ORDER.indexOf(a) - USER_TIPO_ORDER.indexOf(b))
  return uniq.map((k) => USER_TIPO_LABELS[k]).join(', ')
}

/** Espelho das marcações — sobrevive a disabled/hidden/FormData e ao display:flex que anula [hidden]. */
const selectedUserTiposState = new Set()

function normalizeUserTipoValue(raw) {
  const value = String(raw || '')
    .trim()
    .toUpperCase()
  return value && USER_TIPO_LABELS[value] ? value : ''
}

function getTipoCheckboxNodes() {
  const root = $('input-user-tipos') || $('wrap-user-tipos')
  const list = root
    ? root.querySelectorAll(
        'input[type="checkbox"][name="user-tipo"], input[type="checkbox"][data-user-tipo]',
      )
    : document.querySelectorAll(
        'input[type="checkbox"][name="user-tipo"], input[type="checkbox"][data-user-tipo]',
      )
  return Array.from(list).filter((el) => el instanceof HTMLInputElement)
}

function syncSelectedUserTiposStateFromDom() {
  selectedUserTiposState.clear()
  getTipoCheckboxNodes().forEach((el) => {
    if (!el.checked) return
    const value = normalizeUserTipoValue(el.value || el.getAttribute('data-user-tipo'))
    if (value) selectedUserTiposState.add(value)
  })
}

/** Lê tipos marcados (estado → DOM → FormData). Não depende de :checked no seletor. */
function getSelectedUserTipos() {
  const selected = []
  const push = (raw) => {
    const value = normalizeUserTipoValue(raw)
    if (!value || selected.includes(value)) return
    selected.push(value)
  }

  selectedUserTiposState.forEach(push)
  if (selected.length) return selected

  getTipoCheckboxNodes().forEach((el) => {
    // Lê .checked mesmo se disabled (FormData ignora disabled).
    if (!el.checked) return
    push(el.value || el.getAttribute('data-user-tipo'))
  })
  if (selected.length) return selected

  const form = $('form-cadastrar-usuario')
  if (form) {
    try {
      new FormData(form).getAll('user-tipo').forEach(push)
    } catch {
      // ignore
    }
  }
  return selected
}

function clearSelectedUserTipos() {
  selectedUserTiposState.clear()
  getTipoCheckboxNodes().forEach((el) => {
    el.checked = false
  })
}

function applySelectedUserTipos(tipos) {
  clearSelectedUserTipos()
  const list = Array.isArray(tipos) ? tipos : String(tipos || '').split(',')
  list.forEach((raw) => {
    const value = normalizeUserTipoValue(raw)
    if (!value) return
    selectedUserTiposState.add(value)
  })
  getTipoCheckboxNodes().forEach((el) => {
    const value = normalizeUserTipoValue(el.value || el.getAttribute('data-user-tipo'))
    el.checked = Boolean(value && selectedUserTiposState.has(value))
  })
}

let editingUsuarioCodigo = ''
let editingUsuarioHasPassword = false

function getEditingUsuarioCodigo() {
  const form = $('form-cadastrar-usuario')
  const fromForm = form ? String(form.dataset.editCodigo || '').trim() : ''
  return fromForm || editingUsuarioCodigo || ''
}

function isEditingUsuario() {
  return Boolean(getEditingUsuarioCodigo())
}

function setCadastroEditMode({ codigo = '', hasPassword = false } = {}) {
  editingUsuarioCodigo = String(codigo || '').trim()
  editingUsuarioHasPassword = Boolean(hasPassword)
  const form = $('form-cadastrar-usuario')
  if (form) {
    if (editingUsuarioCodigo) form.dataset.editCodigo = editingUsuarioCodigo
    else delete form.dataset.editCodigo
    form.classList.toggle('is-editing', Boolean(editingUsuarioCodigo))
  }
  const hint = $('cadastro-form-hint')
  if (hint) {
    hint.textContent = editingUsuarioCodigo
      ? `Editando ${editingUsuarioCodigo} · ajuste posto, setor e demais dados`
      : 'Setor do Regimento Interno · token para primeiro acesso'
  }
  const saveBtn = $('btn-salvar-usuario')
  if (saveBtn) {
    saveBtn.textContent = editingUsuarioCodigo ? 'Salvar alterações' : 'Salvar no servidor'
  }
  const cancelBtn = $('btn-cancelar-edicao')
  if (cancelBtn) {
    cancelBtn.hidden = !editingUsuarioCodigo
    if (editingUsuarioCodigo) cancelBtn.removeAttribute('hidden')
    else cancelBtn.setAttribute('hidden', '')
  }
  const tokenWrap = $('input-user-access-code')?.closest('.field-block')
  if (tokenWrap) {
    const hideToken = Boolean(editingUsuarioCodigo && editingUsuarioHasPassword)
    tokenWrap.hidden = hideToken
    if (hideToken) tokenWrap.setAttribute('hidden', '')
    else tokenWrap.removeAttribute('hidden')
  }
  syncAccessCodeButtons()
}

function clearCadastroEditMode() {
  setCadastroEditMode({ codigo: '', hasPassword: false })
}

async function startEditUsuarioFromRow(li) {
  if (!li) return
  const codigo = String(li.dataset.codigo || '').trim()
  if (!codigo) return
  const nome = String(li.dataset.nome || '').trim()
  const setor = String(li.dataset.setor || '').trim()
  const posto = String(li.dataset.posto || '').trim()
  const funcoes = String(li.dataset.funcoes || '')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
  const isGestor = li.dataset.isGestor === '1'
  const isAdmin = li.dataset.isAdmin === '1'
  const hasPassword = li.dataset.hasPassword === '1'
  const accessCode = String(li.dataset.accessCode || '').trim().toUpperCase()

  await openCadastroModal({ resetForm: true, focusNome: false, expandHistorico: false })

  const nomeEl = $('input-user-nome')
  if (nomeEl) nomeEl.value = nome
  setPostoGraduacaoValue(posto)

  const setorEl = $('input-user-setor')
  if (setorEl) setorEl.value = setor
  const codigoEl = $('input-user-codigo')
  if (codigoEl) codigoEl.value = codigo

  const check = $('input-user-is-gestor')
  if (check) {
    check.checked = isGestor
    check.dataset.userTouched = '1'
  }
  const checkAdmin = $('input-user-is-admin')
  if (checkAdmin) {
    checkAdmin.checked = isAdmin
    checkAdmin.dataset.userTouched = '1'
  }

  const tokenEl = $('input-user-access-code')
  if (tokenEl) tokenEl.value = hasPassword ? '' : accessCode

  setCadastroEditMode({ codigo, hasPassword })
  syncUserTiposVisibility()
  if (!isGestor && !isAdmin) applySelectedUserTipos(funcoes)
  else clearSelectedUserTipos()
  syncUserTipoAvailability()
  setCadastroSideTab('novo-cadastro')
  window.setTimeout(() => {
    const postoEl = $('input-user-posto-display')
    if (postoEl) postoEl.focus()
    else if (nomeEl) nomeEl.focus()
  }, 80)
}

function enableUserTipoInputs() {
  const wrap = $('wrap-user-tipos')
  if (wrap) {
    wrap.hidden = false
    wrap.removeAttribute('hidden')
    wrap.classList.remove('is-disabled')
    wrap.setAttribute('aria-hidden', 'false')
    // Nunca usar fieldset.disabled — desabilita filhos e quebra leitura.
    wrap.disabled = false
  }
  getTipoCheckboxNodes().forEach((el) => {
    el.disabled = false
  })
  syncUserTipoAvailability()
}

/** Acinzenta tipos exclusivos já usados por outro setor (visual igual ao bloco Gestor). */
function syncUserTipoAvailability() {
  const ignore = getIgnoreCodigoForTipoConflict()
  const gestorMode = isPrivilegedCadastroChecked()
  getTipoCheckboxNodes().forEach((el) => {
    const tipo = normalizeUserTipoValue(el.value || el.getAttribute('data-user-tipo'))
    const label = el.closest('label.check-tipo')
    if (!label) return
    if (gestorMode || !tipo) {
      label.classList.remove('is-unavailable')
      label.removeAttribute('title')
      el.removeAttribute('aria-disabled')
      return
    }
    const holders = findHoldersForTipo(tipo, ignore)
    const unavailable = holders.length > 0
    label.classList.toggle('is-unavailable', unavailable)
    if (unavailable) {
      const holder = holders[0]
      const who = [holder?.nome, holder?.codigo, holder?.setorNome].filter(Boolean).join(' · ')
      label.title = who
        ? `Já em uso (${who}). Exclua o cadastro atual antes de atribuir.`
        : 'Já em uso por outro setor.'
      el.setAttribute('aria-disabled', 'true')
      if (el.checked) {
        el.checked = false
        selectedUserTiposState.delete(tipo)
      }
    } else {
      label.removeAttribute('title')
      el.setAttribute('aria-disabled', 'false')
    }
  })
  syncAccessCodeButtons()
}

function isGestorCadastroChecked() {
  const check = $('input-user-is-gestor')
  return Boolean(check && check.checked && !check.disabled)
}

function isAdminCadastroChecked() {
  const check = $('input-user-is-admin')
  return Boolean(check && check.checked)
}

function isPrivilegedCadastroChecked() {
  return isGestorCadastroChecked() || isAdminCadastroChecked()
}

function getIgnoreCodigoForTipoConflict() {
  const editing = getEditingUsuarioCodigo()
  if (editing) return normalizeHnmdCodigoClient(editing)
  return normalizeHnmdCodigoClient(($('input-user-codigo') && $('input-user-codigo').value) || '')
}

/** Setores (≠ gestor) que já usam o tipo. Clínica pode repetir em vários setores. */
function findHoldersForTipo(tipo, ignoreCodigo) {
  const key = String(tipo || '')
    .trim()
    .toUpperCase()
  if (!key || !USER_TIPO_LABELS[key]) return []
  if (!isUserTipoExclusive(key)) return []
  const ignore = normalizeHnmdCodigoClient(ignoreCodigo || '')
  return (cachedCadastrados || []).filter((item) => {
    if (!item || item.isGestor || item.isAdmin) return false
    const codigo = normalizeHnmdCodigoClient(item.codigo || '')
    if (ignore && codigo && codigo === ignore) return false
    const funcoes = Array.isArray(item.funcoes)
      ? item.funcoes
      : Array.isArray(item.tipos)
        ? item.tipos
        : []
    return funcoes.some((f) => String(f || '').trim().toUpperCase() === key)
  })
}

function closeTipoEmUsoModal() {
  const modal = $('modal-tipo-em-uso')
  if (modal) modal.hidden = true
}

function goToCadastradoCodigo(codigo) {
  closeTipoEmUsoModal()
  const want = normalizeHnmdCodigoClient(codigo || '')
  setCadastroSideTab('novo-cadastro')
  const list = $('list-cadastrados')
  if (!list || !want) return
  const rows = Array.from(list.querySelectorAll('li.cadastrado-row'))
  const target = rows.find((li) => normalizeHnmdCodigoClient(li.dataset.codigo || '') === want)
  if (!target) return
  target.classList.remove('is-flash')
  // reflow para reiniciar animação
  void target.offsetWidth
  target.classList.add('is-flash')
  target.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
  window.setTimeout(() => target.classList.remove('is-flash'), 1600)
}

function openTipoEmUsoModal(tipo, holders) {
  const modal = $('modal-tipo-em-uso')
  const msg = $('tipo-em-uso-message')
  const list = $('list-tipo-em-uso')
  const label = USER_TIPO_LABELS[tipo] || tipo
  if (msg) {
    msg.textContent =
      `O tipo "${label}" já está atribuído a outro setor. Exclua o cadastro atual em Cadastrados antes de substituir.`
  }
  if (list) {
    list.innerHTML = ''
    ;(holders || []).forEach((item) => {
      const li = document.createElement('li')
      const codigo = String(item.codigo || '')
      li.tabIndex = 0
      li.setAttribute('role', 'button')
      li.dataset.codigo = codigo
      li.title = 'Abrir em Cadastrados'
      const responsavel = String(item.nome || '').trim() || '—'
      const setorNome = String(item.setorNome || '').trim()
      li.innerHTML = `<div class="em">${escapeHtml(responsavel)}</div><div class="meta">${escapeHtml(
        [codigo, setorNome, label].filter(Boolean).join(' · ') || '—',
      )}</div>`
      list.appendChild(li)
    })
  }
  if (modal) modal.hidden = false
}

function handleUserTipoChange(ev) {
  const input = ev.target
  if (!(input instanceof HTMLInputElement)) return
  if (input.name !== 'user-tipo' && !input.hasAttribute('data-user-tipo')) return
  const tipo = normalizeUserTipoValue(input.value || input.getAttribute('data-user-tipo'))
  if (!tipo) return
  if (!input.checked) {
    selectedUserTiposState.delete(tipo)
    return
  }
  const holders = findHoldersForTipo(tipo, getIgnoreCodigoForTipoConflict())
  if (holders.length) {
    input.checked = false
    selectedUserTiposState.delete(tipo)
    openTipoEmUsoModal(tipo, holders)
    return
  }
  selectedUserTiposState.add(tipo)
}

function wireUserTipoConflictGuard() {
  const grid = $('input-user-tipos')
  if (!grid || grid.dataset.wiredTipoConflict === '1') return
  grid.dataset.wiredTipoConflict = '1'
  grid.addEventListener('change', handleUserTipoChange)
}

function wireTipoEmUsoModal() {
  document.querySelectorAll('[data-close-tipo-em-uso]').forEach((el) => {
    el.addEventListener('click', closeTipoEmUsoModal)
  })
  const list = $('list-tipo-em-uso')
  if (!list || list.dataset.wired === '1') return
  list.dataset.wired = '1'
  list.addEventListener('click', (ev) => {
    const target = ev.target
    if (!(target instanceof Element)) return
    const li = target.closest('li[data-codigo]')
    if (!li) return
    goToCadastradoCodigo(li.dataset.codigo || '')
  })
  list.addEventListener('keydown', (ev) => {
    if (ev.key !== 'Enter' && ev.key !== ' ') return
    const target = ev.target
    if (!(target instanceof HTMLElement)) return
    if (!target.matches('li[data-codigo]')) return
    ev.preventDefault()
    goToCadastradoCodigo(target.dataset.codigo || '')
  })
}

/** Gestor marcado → oculta/desabilita tipos. Gestor já existe → opção Gestor indisponível. */
function applyGestorCadastroGate(gestorCodigo, _gestorNome) {
  const wrap = $('wrap-is-gestor')
  const check = $('input-user-is-gestor')
  const suffix = $('gestor-label-suffix')
  const locked = Boolean(gestorCodigo)

  if (wrap) {
    wrap.hidden = false
    wrap.classList.toggle('is-locked', locked)
  }
  if (check) {
    if (locked) {
      check.checked = false
      check.disabled = true
    } else {
      check.disabled = false
      // Sem gestor: formulário novo começa como gestor (tipos ocultos).
      if (!check.dataset.userTouched) check.checked = true
    }
  }
  if (suffix) {
    suffix.hidden = !locked
    if (locked) suffix.removeAttribute('hidden')
    else suffix.setAttribute('hidden', '')
  }
  syncUserTiposVisibility()
}

function syncUserTiposVisibility() {
  const wrap = $('wrap-user-tipos')
  if (!wrap) return
  // Gestor marcado (e disponível) → sem tipos. Se gestor bloqueado/desmarcado → tipos ativos.
  const isGestorChecked = isPrivilegedCadastroChecked()
  wrap.hidden = isGestorChecked
  if (isGestorChecked) wrap.setAttribute('hidden', '')
  else wrap.removeAttribute('hidden')
  wrap.classList.toggle('is-disabled', isGestorChecked)
  wrap.setAttribute('aria-hidden', isGestorChecked ? 'true' : 'false')
  wrap.disabled = false
  // Não desabilitar inputs: disabled + FormData / [hidden] anulado por display:flex quebrava a leitura.
  getTipoCheckboxNodes().forEach((el) => {
    el.disabled = false
    if (isGestorChecked) el.checked = false
  })
  if (isGestorChecked) clearSelectedUserTipos()
  else syncSelectedUserTiposStateFromDom()
  syncUserTipoAvailability()
  syncAccessCodeButtons()
}

async function openCadastroModal({
  resetForm = true,
  focusNome = true,
  expandHistorico = false,
  keepEditMode = false,
} = {}) {
  const modal = $('modal-cadastro')
  if (!modal) return
  if (resetForm) {
    const form = $('form-cadastrar-usuario')
    if (form) form.reset()
    setPostoGraduacaoValue('')
    clearSelectedUserTipos()
    const check = $('input-user-is-gestor')
    if (check) delete check.dataset.userTouched
    const checkAdmin = $('input-user-is-admin')
    if (checkAdmin) {
      checkAdmin.checked = false
      delete checkAdmin.dataset.userTouched
    }
    const err = $('cadastrar-usuario-error')
    if (err) {
      err.hidden = true
      err.textContent = ''
    }
    if (!keepEditMode) clearCadastroEditMode()
  }
  hideSetorSuggest($('list-setor-nome'))
  hideSetorSuggest($('list-setor-codigo'))
  hideSetorSuggest($('list-user-posto'))
  modal.hidden = false
  setCadastroSideTab(expandHistorico ? 'historico-filtros' : 'novo-cadastro')
  // Gate Gestor/tipos após carregar cadastrados (evita reset apagar o estado).
  await refreshCadastradosList()
  syncAccessCodeButtons()
  if (expandHistorico) void loadAuditAccess({ revealResults: true })
  if (focusNome && !expandHistorico) {
    window.setTimeout(() => $('input-user-nome')?.focus(), 80)
  }
}

/** @deprecated use openCadastroModal */
async function openEmailsModal() {
  await openCadastroModal({ resetForm: false, focusNome: false })
}

async function saveCadastradoPassword(li, form) {
  const codigo = (li.dataset.codigo || '').trim().toUpperCase()
  const password = (form.password.value || '').trim()
  const confirm = (form.confirm.value || '').trim()
  const msg = form.querySelector('.cadastrado-reset-msg')
  const okBanner = $('modal-emails-ok')
  const errBanner = $('modal-emails-error')
  const submitBtn = form.querySelector('button[type="submit"]')

  const showFormError = (text) => {
    if (!msg) return
    msg.hidden = false
    msg.classList.remove('is-ok')
    msg.textContent = text
  }

  if (!codigo) {
    showFormError('Código HNMD inválido.')
    return
  }
  if (password.length < 8) {
    showFormError('A nova senha deve ter no mínimo 8 caracteres.')
    return
  }
  if (!/[A-Z]/.test(password)) {
    showFormError('A nova senha deve conter ao menos 1 letra maiúscula.')
    return
  }
  if (!/[a-z]/.test(password)) {
    showFormError('A nova senha deve conter ao menos 1 letra minúscula.')
    return
  }
  if (!/\d/.test(password)) {
    showFormError('A nova senha deve conter ao menos 1 número.')
    return
  }
  if (!/[^A-Za-z0-9]/.test(password)) {
    showFormError('A nova senha deve conter ao menos 1 símbolo (ex.: !@#$%).')
    return
  }
  if (password !== confirm) {
    showFormError('As senhas não coincidem.')
    return
  }

  if (submitBtn) submitBtn.disabled = true
  if (msg) {
    msg.hidden = true
    msg.textContent = ''
    msg.classList.remove('is-ok')
  }
  if (okBanner) {
    okBanner.hidden = true
    okBanner.textContent = ''
  }
  if (errBanner) {
    errBanner.hidden = true
    errBanner.textContent = ''
  }

  try {
    const res = await fetch('/api/gestor-reset-password', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ codigo, password }),
    })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
    form.hidden = true
    form.setAttribute('hidden', '')
    li.classList.remove('is-resetting')
    form.password.value = ''
    form.confirm.value = ''
    if (okBanner) {
      okBanner.hidden = false
      okBanner.textContent = `Senha alterada para ${codigo}.`
    }
  } catch (e) {
    showFormError(e instanceof Error ? e.message : 'Falha ao alterar a senha')
  } finally {
    if (submitBtn) submitBtn.disabled = false
  }
}

function getHnmdSetores() {
  const list = window.__HNMD_SETORES__
  return Array.isArray(list) ? list : []
}

function normalizeSetorQuery(raw) {
  return String(raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[\u2010-\u2015\u2212]/g, '-')
    .toUpperCase()
    .replace(/\s+/g, ' ')
    .trim()
}

/** Aceita HNMD-11.12, HNMD-23.4, HNMD-02.2-SEC, legado HNMD(11.12), etc. */
function normalizeHnmdCodigoClient(raw) {
  let compact = String(raw || '')
    .trim()
    .toUpperCase()
    .replace(/\s+/g, '')
    // hífens tipográficos → ASCII
    .replace(/[\u2010-\u2015\u2212]/g, '-')
  const withParens = compact.match(/^HNMD\((.+)\)$/)
  if (withParens) compact = `HNMD-${withParens[1]}`
  const glued = compact.match(/^HNMD(\d[\d.\-A-Z]*)$/)
  if (glued) compact = `HNMD-${glued[1]}`
  const onlyPath = compact.match(/^(\d+(?:\.\d+)*|[A-Z0-9]+(?:[.\-][A-Z0-9]+)*)$/)
  if (onlyPath && !compact.startsWith('HNMD-')) compact = `HNMD-${onlyPath[1]}`
  // Mesmo formato do Regimento / select (ex.: HNMD-12.14, HNMD-11.17SEC)
  const ok = compact.match(/^HNMD-([A-Z0-9]+(?:[.\-][A-Z0-9]+)*)$/)
  if (!ok) return ''
  return `HNMD-${ok[1]}`
}

function canonicalizeHnmdCodigoKey(raw) {
  const normalized = normalizeHnmdCodigoClient(raw)
  if (!normalized) return ''
  return normalized
    .slice('HNMD-'.length)
    .split(/([.\-])/)
    .map((part) => (/^\d+$/.test(part) ? String(Number(part)) : part))
    .join('')
}

function findSetorByCodigo(codigo) {
  const raw = String(codigo || '').trim()
  if (!raw) return null
  const keyExact = normalizeSetorQuery(raw).replace(/\s+/g, '')
  const keyNorm = normalizeSetorQuery(normalizeHnmdCodigoClient(raw) || '').replace(/\s+/g, '')
  const keyCanon = canonicalizeHnmdCodigoKey(raw)
  return (
    getHnmdSetores().find((s) => {
      const cod = normalizeSetorQuery(s.codigo).replace(/\s+/g, '')
      if (cod === keyExact || (keyNorm && cod === keyNorm)) return true
      return keyCanon && canonicalizeHnmdCodigoKey(s.codigo) === keyCanon
    }) || null
  )
}

function findSetorByNome(nome) {
  const key = normalizeSetorQuery(nome)
  if (!key) return null
  const all = getHnmdSetores()
  const exact = all.filter((s) => normalizeSetorQuery(s.nome) === key)
  if (exact.length === 1) return exact[0]
  if (exact.length > 1) return exact[0]
  const partial = all.filter((s) => {
    const n = normalizeSetorQuery(s.nome)
    return n.includes(key) || key.includes(n)
  })
  if (partial.length === 1) return partial[0]
  return null
}

function setorFromListItem(item) {
  if (!item) return null
  const codigo =
    normalizeHnmdCodigoClient(item.codigo) ||
    String(item.codigo || '')
      .trim()
      .toUpperCase()
      .replace(/[\u2010-\u2015\u2212]/g, '-')
  if (!codigo) return null
  return { codigo, nome: String(item.nome || '').trim() || codigo }
}

/** Resolve setor para cadastro: prioriza o select do Regimento; aceita HNMD-… com ponto. */
function resolveSetorForCadastro(codigoRaw, setorNomeRaw) {
  const setorNome = String(setorNomeRaw || '').trim()

  // 1) Valor escolhido no select / combo (fonte da verdade)
  const byCodigo = setorFromListItem(findSetorByCodigo(codigoRaw))
  if (byCodigo) return byCodigo

  const byNome = setorFromListItem(findSetorByNome(setorNome))
  if (byNome) return byNome

  // 2) Digitação livre no formato do Regimento (HNMD-12.14)
  const codigo = normalizeHnmdCodigoClient(codigoRaw)
  if (!codigo) return null
  return { codigo, nome: setorNome || codigo }
}

/** Antes de salvar, sincroniza código ↔ nome com a lista do Regimento. */
function syncCadastroSetorFields() {
  const nomeEl = $('input-user-setor')
  const codigoEl = $('input-user-codigo')
  if (!nomeEl || !codigoEl) return
  const fromCodigo = findSetorByCodigo(codigoEl.value)
  if (fromCodigo) {
    nomeEl.value = fromCodigo.nome
    codigoEl.value = fromCodigo.codigo
    return
  }
  const fromNome = findSetorByNome(nomeEl.value)
  if (fromNome) {
    nomeEl.value = fromNome.nome
    codigoEl.value = fromNome.codigo
  }
}

function filterSetores(query, mode) {
  const qRaw = normalizeSetorQuery(query)
  const qCode = qRaw.replace(/\s+/g, '')
  const all = getHnmdSetores()
  if (!qRaw) return all.slice(0, 40)
  const scored = []
  for (const s of all) {
    const nome = normalizeSetorQuery(s.nome)
    const codigo = normalizeSetorQuery(s.codigo).replace(/\s+/g, '')
    const matchNome = nome.includes(qRaw)
    const matchCodigo = codigo.includes(qCode)
    if (mode === 'codigo' ? !matchCodigo : !(matchNome || matchCodigo)) continue
    let score = 0
    if (matchCodigo) {
      if (codigo.startsWith(qCode)) score += 50
      else score += 20
    }
    if (matchNome) {
      if (nome.startsWith(qRaw)) score += 40
      else score += 15
    }
    scored.push({ s, score })
  }
  scored.sort((a, b) => b.score - a.score || a.s.codigo.localeCompare(b.s.codigo, 'pt', { numeric: true }))
  return scored.slice(0, 40).map((x) => x.s)
}

function hideSetorSuggest(listEl) {
  if (!listEl) return
  listEl.hidden = true
  listEl.innerHTML = ''
  listEl.dataset.active = ''
}

function renderSetorSuggest(listEl, items, activeIndex) {
  if (!listEl) return
  if (!items.length) {
    hideSetorSuggest(listEl)
    return
  }
  listEl.hidden = false
  listEl.innerHTML = items
    .map((s, i) => {
      const active = i === activeIndex ? ' is-active' : ''
      return `<li class="${active.trim()}" role="option" data-codigo="${escapeHtml(s.codigo)}" data-nome="${escapeHtml(s.nome)}" data-idx="${i}">
        <span class="setor-suggest-nome">${escapeHtml(s.nome)}</span>
        <span class="setor-suggest-codigo">${escapeHtml(s.codigo)}</span>
      </li>`
    })
    .join('')
  listEl.dataset.active = String(activeIndex >= 0 ? activeIndex : 0)
}

function applySetorSelectionTo(nomeInput, codigoInput, nomeList, codigoList, setor) {
  if (!setor) return
  if (nomeInput) nomeInput.value = setor.nome || ''
  if (codigoInput) codigoInput.value = setor.codigo || ''
  hideSetorSuggest(nomeList)
  hideSetorSuggest(codigoList)
  if (nomeInput && nomeInput.id === 'input-user-setor') {
    syncUserTipoAvailability()
    syncAccessCodeButtons()
  }
}

function applySetorSelection(setor) {
  applySetorSelectionTo(
    $('input-user-setor'),
    $('input-user-codigo'),
    $('list-setor-nome'),
    $('list-setor-codigo'),
    setor,
  )
}

function wireSetorComboPair(nomeInput, codigoInput, nomeList, codigoList) {
  if (!nomeInput || !codigoInput || !nomeList || !codigoList) return
  if (nomeInput.dataset.wired === '1') return
  nomeInput.dataset.wired = '1'

  const apply = (setor) => applySetorSelectionTo(nomeInput, codigoInput, nomeList, codigoList, setor)

  const bind = (input, listEl, mode) => {
    let items = []
    let active = 0

    const refresh = () => {
      items = filterSetores(input.value, mode)
      active = 0
      renderSetorSuggest(listEl, items, active)
    }

    input.addEventListener('input', () => {
      refresh()
      if (mode === 'nome') {
        const exact = findSetorByNome(input.value)
        if (exact) codigoInput.value = exact.codigo
      } else {
        const exact = findSetorByCodigo(input.value)
        if (exact) nomeInput.value = exact.nome
      }
    })

    input.addEventListener('focus', () => refresh())

    input.addEventListener('keydown', (ev) => {
      if (listEl.hidden || !items.length) return
      if (ev.key === 'ArrowDown') {
        ev.preventDefault()
        active = (active + 1) % items.length
        renderSetorSuggest(listEl, items, active)
      } else if (ev.key === 'ArrowUp') {
        ev.preventDefault()
        active = (active - 1 + items.length) % items.length
        renderSetorSuggest(listEl, items, active)
      } else if (ev.key === 'Enter' && !listEl.hidden) {
        ev.preventDefault()
        apply(items[active])
      } else if (ev.key === 'Escape') {
        hideSetorSuggest(listEl)
      }
    })

    listEl.addEventListener('mousedown', (ev) => {
      const li = ev.target instanceof Element ? ev.target.closest('li[data-codigo]') : null
      if (!li) return
      ev.preventDefault()
      apply({ codigo: li.dataset.codigo || '', nome: li.dataset.nome || '' })
    })

    input.addEventListener('blur', () => {
      window.setTimeout(() => hideSetorSuggest(listEl), 140)
    })
  }

  bind(nomeInput, nomeList, 'nome')
  bind(codigoInput, codigoList, 'codigo')
}

function wireSetorCombos() {
  wireSetorComboPair(
    $('input-user-setor'),
    $('input-user-codigo'),
    $('list-setor-nome'),
    $('list-setor-codigo'),
  )
  wireSetorComboPair(
    $('audit-setor'),
    $('audit-codigo'),
    $('list-audit-setor-nome'),
    $('list-audit-setor-codigo'),
  )
}

function closeCadastrarUsuarioModal() {
  closeCadastroModal()
}

function openCadastrarUsuarioModal() {
  void openCadastroModal({ resetForm: true, focusNome: true })
}

function closeMultiSetorModal() {
  const modal = $('modal-multi-setor')
  if (modal) modal.hidden = true
  pendingUsuarioPayload = null
  const err = $('multi-setor-error')
  if (err) {
    err.hidden = true
    err.textContent = ''
  }
}

function openMultiSetorModal(payload, matches) {
  pendingUsuarioPayload = payload
  const modal = $('modal-multi-setor')
  const msg = $('multi-setor-message')
  const list = $('list-multi-setor')
  if (msg) {
    msg.textContent = `${payload.nome} já está cadastrada(o) em outro(s) setor(es). Confirma que também faz parte de ${payload.codigo} (${payload.setorNome})?`
  }
  if (list) {
    list.innerHTML = ''
    ;(matches || []).forEach((m) => {
      const li = document.createElement('li')
      li.innerHTML = `<div class="em">${escapeHtml(m.codigo || '')}</div><div class="meta">${escapeHtml(
        [m.setorNome, m.nome].filter(Boolean).join(' · ') || '—',
      )}</div>`
      list.appendChild(li)
    })
  }
  if (modal) modal.hidden = false
}

async function postUsuarioHnmd(payload, { confirmMultiSetor = false } = {}) {
  const res = await fetch('/api/usuarios-hnmd', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, confirmMultiSetor }),
  })
  const data = await res.json().catch(() => ({}))
  return { res, data }
}

async function putUsuarioHnmd(payload, { confirmMultiSetor = false } = {}) {
  const res = await fetch('/api/usuarios-hnmd', {
    method: 'PUT',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ ...payload, confirmMultiSetor }),
  })
  const data = await res.json().catch(() => ({}))
  return { res, data }
}

function generateAccessCodeClient() {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'
  let out = ''
  for (let i = 0; i < 8; i++) {
    out += alphabet[Math.floor(Math.random() * alphabet.length)]
  }
  return out
}

function fillGeneratedAccessCode() {
  const el = $('input-user-access-code')
  if (!el) return
  el.value = generateAccessCodeClient()
}

function getAccessCodeFieldValue() {
  return (($('input-user-access-code') && $('input-user-access-code').value) || '').trim().toUpperCase()
}

/** Formulário completo (exceto token) para liberar "Gerar token". */
function isCadastroFormReadyForToken() {
  if (isEditingUsuario() && editingUsuarioHasPassword) return false
  const nome = (($('input-user-nome') && $('input-user-nome').value) || '').trim()
  if (!nome) return false
  if (!getSelectedPostoGraduacao()) return false

  const setorNome = (($('input-user-setor') && $('input-user-setor').value) || '').trim()
  const codigo = (($('input-user-codigo') && $('input-user-codigo').value) || '').trim()
  const setor = resolveSetorForCadastro(codigo, setorNome)
  if (!setor || !setor.nome || !setor.codigo) return false

  if (!isPrivilegedCadastroChecked()) {
    syncSelectedUserTiposStateFromDom()
    if (getSelectedUserTipos().length === 0) return false
  }
  return true
}

function syncAccessCodeButtons() {
  const gerarBtn = $('btn-gerar-access-code')
  const copyBtn = $('btn-copy-access-code')
  const formReady = isCadastroFormReadyForToken()
  const hasToken = getAccessCodeFieldValue().length >= 6

  if (gerarBtn) {
    gerarBtn.disabled = !formReady
    gerarBtn.title = formReady
      ? 'Gerar token de primeiro acesso'
      : 'Preencha o formulário antes de gerar o token'
    gerarBtn.setAttribute('aria-disabled', formReady ? 'false' : 'true')
  }
  if (copyBtn) {
    copyBtn.disabled = !hasToken
    copyBtn.title = hasToken ? 'Copiar token gerado' : 'Gere o token antes de copiar'
    copyBtn.setAttribute('aria-label', hasToken ? 'Copiar token gerado' : 'Gere o token antes de copiar')
    copyBtn.setAttribute('aria-disabled', hasToken ? 'false' : 'true')
    if (!hasToken) resetCopyAccessCodeButton(copyBtn)
  }
}

function resetCopyAccessCodeButton(copyBtn) {
  if (!copyBtn) return
  copyBtn.classList.remove('is-copied')
  copyBtn.title = copyBtn.disabled ? 'Gere o token antes de copiar' : 'Copiar token gerado'
  copyBtn.setAttribute('aria-label', copyBtn.title)
  const copiedIcon = copyBtn.querySelector('.icon-copied')
  if (copiedIcon) copiedIcon.hidden = true
}

function markCopyAccessCodeButtonCopied(copyBtn) {
  if (!copyBtn) return
  copyBtn.classList.add('is-copied')
  copyBtn.title = 'Token copiado'
  copyBtn.setAttribute('aria-label', 'Token copiado')
  const copiedIcon = copyBtn.querySelector('.icon-copied')
  if (copiedIcon) copiedIcon.hidden = false
}

async function copyTextToClipboard(text) {
  const value = String(text || '')
  if (!value) return false
  try {
    if (navigator.clipboard && window.isSecureContext) {
      await navigator.clipboard.writeText(value)
      return true
    }
  } catch {
    // fallback abaixo
  }
  try {
    const ta = document.createElement('textarea')
    ta.value = value
    ta.setAttribute('readonly', '')
    ta.style.position = 'fixed'
    ta.style.left = '-9999px'
    document.body.appendChild(ta)
    ta.select()
    const ok = document.execCommand('copy')
    document.body.removeChild(ta)
    return ok
  } catch {
    return false
  }
}

function wireAccessCodeGenerator() {
  const form = $('form-cadastrar-usuario')
  if (form && form.dataset.accessCodeGateWired !== '1') {
    form.dataset.accessCodeGateWired = '1'
    const refreshCadastroGates = () => {
      syncUserTipoAvailability()
      syncAccessCodeButtons()
    }
    form.addEventListener('input', refreshCadastroGates)
    form.addEventListener('change', refreshCadastroGates)
  }

  const btn = $('btn-gerar-access-code')
  if (btn && btn.dataset.wired !== '1') {
    btn.dataset.wired = '1'
    btn.addEventListener('click', () => {
      if (!isCadastroFormReadyForToken()) {
        syncAccessCodeButtons()
        setGestorStatus('Preencha o formulário antes de gerar o token.', 'bad')
        return
      }
      fillGeneratedAccessCode()
      const el = $('input-user-access-code')
      if (el) {
        el.focus()
        el.select()
      }
      resetCopyAccessCodeButton($('btn-copy-access-code'))
      syncAccessCodeButtons()
    })
  }

  const copyBtn = $('btn-copy-access-code')
  if (copyBtn && copyBtn.dataset.wired !== '1') {
    copyBtn.dataset.wired = '1'
    copyBtn.addEventListener('click', async () => {
      const code = getAccessCodeFieldValue()
      if (!code) {
        syncAccessCodeButtons()
        setGestorStatus('Gere um token antes de copiar.', 'bad')
        return
      }
      const ok = await copyTextToClipboard(code)
      if (!ok) {
        setGestorStatus('Não foi possível copiar o token.', 'bad')
        return
      }
      markCopyAccessCodeButtonCopied(copyBtn)
      setGestorStatus('Token copiado.', 'ok')
      window.setTimeout(() => {
        if (copyBtn.classList.contains('is-copied')) resetCopyAccessCodeButton(copyBtn)
      }, 1800)
    })
  }

  syncAccessCodeButtons()
}

const POSTO_GRADUACAO_OPTIONS = [
  'MN',
  'SD',
  'CB',
  '3SG',
  '2SG',
  '1SG',
  'SO',
  'GM',
  '2T',
  '1T',
  'CT',
  'CC',
  'CF',
  'CMG',
  'CA',
  'VA',
  'AE',
  'Alte',
]

function setPostoGraduacaoValue(value) {
  const hidden = $('input-user-posto')
  const display = $('input-user-posto-display')
  const sigla = String(value || '').trim()
  const valid = POSTO_GRADUACAO_OPTIONS.find((o) => o.toLowerCase() === sigla.toLowerCase()) || ''
  if (hidden) hidden.value = valid
  if (display) display.value = valid
  syncAccessCodeButtons()
}

function getSelectedPostoGraduacao() {
  const hidden = $('input-user-posto')
  const display = $('input-user-posto-display')
  const fromHidden = String((hidden && hidden.value) || '').trim()
  if (fromHidden) return fromHidden
  const fromDisplay = String((display && display.value) || '').trim()
  if (!fromDisplay) return ''
  const valid = POSTO_GRADUACAO_OPTIONS.find((o) => o.toLowerCase() === fromDisplay.toLowerCase())
  return valid || ''
}

function wirePostoGraduacaoCombo() {
  const display = $('input-user-posto-display')
  const listEl = $('list-user-posto')
  if (!display || !listEl || display.dataset.wired === '1') return
  display.dataset.wired = '1'
  let active = 0

  const refresh = () => {
    active = 0
    renderSimpleSuggest(listEl, POSTO_GRADUACAO_OPTIONS, active)
  }

  display.addEventListener('focus', refresh)
  display.addEventListener('click', refresh)
  display.addEventListener('keydown', (ev) => {
    if (listEl.hidden) {
      if (ev.key === 'ArrowDown' || ev.key === 'Enter' || ev.key === ' ') {
        ev.preventDefault()
        refresh()
      }
      return
    }
    if (ev.key === 'ArrowDown') {
      ev.preventDefault()
      active = (active + 1) % POSTO_GRADUACAO_OPTIONS.length
      renderSimpleSuggest(listEl, POSTO_GRADUACAO_OPTIONS, active)
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault()
      active = (active - 1 + POSTO_GRADUACAO_OPTIONS.length) % POSTO_GRADUACAO_OPTIONS.length
      renderSimpleSuggest(listEl, POSTO_GRADUACAO_OPTIONS, active)
    } else if (ev.key === 'Enter') {
      ev.preventDefault()
      setPostoGraduacaoValue(POSTO_GRADUACAO_OPTIONS[active] || '')
      hideSetorSuggest(listEl)
    } else if (ev.key === 'Escape') {
      hideSetorSuggest(listEl)
    }
  })
  listEl.addEventListener('mousedown', (ev) => {
    const li = ev.target instanceof Element ? ev.target.closest('li[data-idx]') : null
    if (!li) return
    ev.preventDefault()
    const idx = Number(li.getAttribute('data-idx'))
    setPostoGraduacaoValue(POSTO_GRADUACAO_OPTIONS[idx] || '')
    hideSetorSuggest(listEl)
  })
  display.addEventListener('blur', () => {
    window.setTimeout(() => hideSetorSuggest(listEl), 140)
  })
}

async function saveUsuarioHnmd(event) {
  event.preventDefault()
  const err = $('cadastrar-usuario-error')
  const btn = $('btn-salvar-usuario')
  const nome = ($('input-user-nome').value || '').trim()
  const postoGraduacao = getSelectedPostoGraduacao()
  const isGestor = isGestorCadastroChecked()
  const isAdmin = isAdminCadastroChecked()
  const privileged = isGestor || isAdmin
  const editingCodigo = getEditingUsuarioCodigo()
  const isEdit = Boolean(editingCodigo)
  // Antes de ler: garante fieldset visível e inputs habilitados; espelha marcações no Set.
  if (!privileged) {
    enableUserTipoInputs()
    syncSelectedUserTiposStateFromDom()
  }
  const funcoes = privileged ? [] : getSelectedUserTipos()
  let accessCode = (($('input-user-access-code') && $('input-user-access-code').value) || '')
    .trim()
    .toUpperCase()

  const showError = (text) => {
    if (!err) return
    err.hidden = false
    err.textContent = text
  }

  if (!nome) {
    showError('Informe o nome da pessoa.')
    return
  }
  if (!postoGraduacao) {
    showError('Selecione o Posto/Graduação.')
    const postoEl = $('input-user-posto-display')
    if (postoEl) postoEl.focus()
    return
  }
  syncCadastroSetorFields()
  const setorNomeSynced = ($('input-user-setor').value || '').trim()
  const codigoSynced = ($('input-user-codigo').value || '').trim()
  const setor = resolveSetorForCadastro(codigoSynced, setorNomeSynced)
  if (!setor) {
    const setoresOk = getHnmdSetores().length > 0
    showError(
      setoresOk
        ? 'Selecione o setor na lista sugerida (Setor/Clínica ou Identificação, ex.: HNMD-12.14).'
        : 'Lista de setores não carregou. Recarregue o Dashboard (Ctrl+F5) e tente de novo.',
    )
    return
  }
  if (!setor.nome) {
    showError('Informe o nome do setor / clínica.')
    return
  }
  if (!privileged && funcoes.length === 0) {
    const debugNodes = getTipoCheckboxNodes()
    console.warn('[cadastro-tipos]', {
      isGestor,
      isAdmin,
      nodeCount: debugNodes.length,
      ids: debugNodes.map((el) => el.id || '(no-id)'),
      values: debugNodes.map((el) => el.value),
      checked: debugNodes.map((el) => el.checked),
      disabled: debugNodes.map((el) => el.disabled),
      state: Array.from(selectedUserTiposState),
      wrapHidden: Boolean($('wrap-user-tipos') && $('wrap-user-tipos').hidden),
    })
    showError('Marque ao menos um Tipo de cadastro (o setor pode ter várias funções).')
    return
  }
  if (!privileged) {
    for (const tipo of funcoes) {
      const holders = findHoldersForTipo(tipo, isEdit ? editingCodigo : setor.codigo)
      if (holders.length) {
        openTipoEmUsoModal(tipo, holders)
        return
      }
    }
  }
  if (!(isEdit && editingUsuarioHasPassword)) {
    if (!accessCode) {
      fillGeneratedAccessCode()
      accessCode = (($('input-user-access-code') && $('input-user-access-code').value) || '')
        .trim()
        .toUpperCase()
    }
    if (accessCode.length < 6) {
      showError('Clique em Gerar token antes de salvar.')
      return
    }
  }

  const payload = {
    nome,
    posto: postoGraduacao,
    postoGraduacao,
    codigo: setor.codigo,
    setorNome: setor.nome,
    // Fallback: servidores Dashboard antigos ignoram postoGraduacao — a sigla vai no token e o PS extrai.
    accessCode: accessCode ? `${accessCode}__POSTO__${postoGraduacao}` : '',
    isGestor,
    isAdmin,
    funcoes,
  }
  if (isEdit) {
    payload.originalCodigo = editingCodigo
    payload.editCodigo = editingCodigo
  }

  if (btn) btn.disabled = true
  if (err) {
    err.hidden = true
    err.textContent = ''
  }
  try {
    const { res, data } = isEdit
      ? await putUsuarioHnmd(payload, { confirmMultiSetor: false })
      : await postUsuarioHnmd(payload, { confirmMultiSetor: false })
    if (res.status === 409 && (data.error === 'multi_setor' || Array.isArray(data.matches))) {
      openMultiSetorModal(payload, data.matches || [])
      return
    }
    if (!res.ok) throw new Error(data.message || data.error || `HTTP ${res.status}`)
    const form = $('form-cadastrar-usuario')
    if (form) form.reset()
    setPostoGraduacaoValue('')
    clearSelectedUserTipos()
    clearCadastroEditMode()
    syncAccessCodeButtons()
    const codeShown = String(data.accessCode || (isEdit ? '' : accessCode) || '')
      .trim()
      .toUpperCase()
    const actionLabel = isEdit ? 'atualizado' : 'salvo'
    setGestorStatus(
      codeShown
        ? `Usuário ${setor.codigo} ${actionLabel}. Token: ${codeShown}`
        : `Usuário ${setor.codigo} (${setor.nome}) ${actionLabel} no servidor.`,
      'ok',
    )
    const okBanner = $('modal-emails-ok')
    if (okBanner) {
      okBanner.hidden = false
      okBanner.textContent = codeShown
        ? `Usuário ${setor.codigo} ${actionLabel}. Entregue o token ${codeShown} para definir a senha no AcompOPMS.`
        : `Usuário ${setor.codigo} ${actionLabel}.`
    }
    if (!applyCadastradosPayload(data)) await refreshCadastradosList()
  } catch (e) {
    showError(e instanceof Error ? e.message : isEdit ? 'Falha ao atualizar' : 'Falha ao cadastrar')
  } finally {
    if (btn) btn.disabled = false
  }
}

async function confirmMultiSetorCadastro() {
  if (!pendingUsuarioPayload) return
  const btn = $('btn-confirm-multi-setor')
  const err = $('multi-setor-error')
  if (btn) btn.disabled = true
  if (err) {
    err.hidden = true
    err.textContent = ''
  }
  try {
    const isEdit = Boolean(pendingUsuarioPayload.originalCodigo || pendingUsuarioPayload.editCodigo)
    const { res, data } = isEdit
      ? await putUsuarioHnmd(pendingUsuarioPayload, { confirmMultiSetor: true })
      : await postUsuarioHnmd(pendingUsuarioPayload, { confirmMultiSetor: true })
    if (!res.ok) throw new Error(data.message || data.error || `HTTP ${res.status}`)
    const codigo = pendingUsuarioPayload.codigo
    const setorNome = pendingUsuarioPayload.setorNome
    closeMultiSetorModal()
    const form = $('form-cadastrar-usuario')
    if (form) form.reset()
    setPostoGraduacaoValue('')
    clearSelectedUserTipos()
    clearCadastroEditMode()
    syncAccessCodeButtons()
    setGestorStatus(
      `Usuário ${codigo} (${setorNome}) ${isEdit ? 'atualizado' : 'salvo'} com multi-setor confirmado.`,
      'ok',
    )
    const okBanner = $('modal-emails-ok')
    if (okBanner) {
      okBanner.hidden = false
      okBanner.textContent = `Usuário ${codigo} ${isEdit ? 'atualizado' : 'salvo'} (multi-setor).`
    }
    if (!applyCadastradosPayload(data)) await refreshCadastradosList()
  } catch (e) {
    if (err) {
      err.hidden = false
      err.textContent = e instanceof Error ? e.message : 'Falha ao confirmar'
    }
  } finally {
    if (btn) btn.disabled = false
  }
}

async function excluirUsuarioHnmd(li) {
  const codigo = (li?.dataset?.codigo || '').trim()
  const nome = (li?.dataset?.nome || '').trim()
  const setor = (li?.dataset?.setor || '').trim()
  if (!codigo) return
  const isGestor = li?.dataset?.isGestor === '1'
  const ok = window.confirm(
    isGestor
      ? `Excluir o cadastro do gestor ${nome || ''} (${codigo})?\n\nSerá preciso cadastrar um novo gestor antes dos demais setores. A exclusão fica registrada em vermelho no histórico.`
      : `Excluir o cadastro de ${nome || 'este usuário'} em ${codigo}${setor ? ` (${setor})` : ''}?\n\nIsso remove o acesso a este setor e fica registrado em vermelho no histórico.`,
  )
  if (!ok) return
  try {
    const res = await fetch('/api/usuarios-hnmd', {
      method: 'DELETE',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ codigo }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
    setGestorStatus(
      isGestor ? `Gestor ${codigo} excluído. Cadastre um novo gestor quando precisar.` : `Cadastro ${codigo} excluído do setor.`,
      'ok',
    )
    if (!applyCadastradosPayload(data)) {
      const list = $('list-cadastrados')
      if (list) renderCadastradosList(list, [], 'Nenhum usuário HNMD cadastrado ainda.')
    }
  } catch (e) {
    window.alert(e instanceof Error ? e.message : 'Falha ao excluir')
  }
}

function wireCadastradosModal() {
  const list = $('list-cadastrados')
  if (!list || list.dataset.wired === '1') return
  list.dataset.wired = '1'

  list.addEventListener('click', (ev) => {
    const target = ev.target
    if (!(target instanceof Element)) return

    const cancelBtn = target.closest('[data-cancel-reset]')
    if (cancelBtn) {
      const form = cancelBtn.closest('.cadastrado-reset')
      const li = cancelBtn.closest('li')
      if (form) {
        form.hidden = true
        form.setAttribute('hidden', '')
        form.querySelectorAll('input').forEach((input) => {
          input.value = ''
        })
        const msg = form.querySelector('.cadastrado-reset-msg')
        if (msg) {
          msg.hidden = true
          msg.textContent = ''
          msg.classList.remove('is-ok')
        }
      }
      if (li) li.classList.remove('is-resetting')
      return
    }

    const copyAccessBtn = target.closest('[data-copy-access-code]')
    if (copyAccessBtn) {
      const li = copyAccessBtn.closest('li')
      const code = ((li && li.dataset.accessCode) || '').trim().toUpperCase()
      if (!code) {
        setGestorStatus('Não há token para copiar.', 'bad')
        return
      }
      void (async () => {
        const ok = await copyTextToClipboard(code)
        if (!ok) {
          setGestorStatus('Não foi possível copiar o token.', 'bad')
          return
        }
        copyAccessBtn.classList.add('is-copied')
        copyAccessBtn.textContent = 'Copiado'
        setGestorStatus(`Token ${code} copiado.`, 'ok')
        window.setTimeout(() => {
          if (copyAccessBtn.textContent === 'Copiado') {
            copyAccessBtn.classList.remove('is-copied')
            copyAccessBtn.textContent = 'Copiar'
          }
        }, 1800)
      })()
      return
    }

    const excluirBtn = target.closest('[data-excluir-usuario]')
    if (excluirBtn) {
      const li = excluirBtn.closest('li')
      if (li) void excluirUsuarioHnmd(li)
      return
    }

    const editBtn = target.closest('[data-editar-usuario]')
    if (editBtn) {
      const li = editBtn.closest('li')
      if (li) void startEditUsuarioFromRow(li)
      return
    }

    const alterBtn = target.closest('[data-alterar-senha]')
    if (!alterBtn || alterBtn.disabled) return
    const li = alterBtn.closest('li')
    if (!li) return
    const form = li.querySelector('.cadastrado-reset')
    if (!form) return
    closeCadastradoResetForms(li)
    const opening = form.hidden || form.hasAttribute('hidden')
    if (opening) {
      form.hidden = false
      form.removeAttribute('hidden')
      li.classList.add('is-resetting')
      const first = form.querySelector('input[name="password"]')
      if (first) first.focus()
    } else {
      form.hidden = true
      form.setAttribute('hidden', '')
      li.classList.remove('is-resetting')
    }
  })

  list.addEventListener('submit', (ev) => {
    const form = ev.target
    if (!(form instanceof HTMLFormElement) || !form.classList.contains('cadastrado-reset')) return
    ev.preventDefault()
    const li = form.closest('li')
    if (!li) return
    void saveCadastradoPassword(li, form)
  })
}

function wireDetailPanels() {
  document.querySelectorAll('[data-detail-open]').forEach((btn) => {
    btn.addEventListener('click', () => openDetailModal(btn))
  })
  document.querySelectorAll('[data-close-detail]').forEach((el) => {
    el.addEventListener('click', closeDetailModal)
  })
}

const AUDIT_EVENT_LABELS = {
  login_ok: 'Login OK',
  login_fail: 'Login falhou',
  logout: 'Logout',
  password_change: 'Troca de senha',
  user_register: 'Inclusão de cadastro',
  user_update: 'Edição de cadastro',
  user_remove: 'Exclusão de cadastro',
}

let pendingUsuarioPayload = null

function closeAuditModal() {
  setAuditExampleMode(false)
  const err = $('audit-error')
  if (err) {
    err.hidden = true
    err.textContent = ''
  }
}

function getAuditFilterState() {
  return {
    codigo: ($('audit-codigo')?.value || '').trim(),
    setor: ($('audit-setor')?.value || '').trim(),
    pessoa: ($('audit-pessoa')?.value || '').trim(),
    event: ($('audit-event')?.value || '').trim(),
    from: ($('audit-from')?.value || '').trim(),
    to: ($('audit-to')?.value || '').trim(),
    onlySwaps: Boolean($('audit-only-swaps')?.checked),
  }
}

function getAuditFilterQuery() {
  const f = getAuditFilterState()
  const params = new URLSearchParams()
  if (f.codigo) params.set('codigo', f.codigo)
  if (f.setor) params.set('setor', f.setor)
  if (f.pessoa) params.set('pessoa', f.pessoa)
  if (f.event) {
    params.set('eventType', f.event)
    params.set('event', f.event)
  }
  if (f.from) params.set('from', f.from)
  if (f.to) params.set('to', f.to)
  if (f.onlySwaps) params.set('onlySwaps', '1')
  params.set('limit', '200')
  return params
}

function normalizeAuditItems(raw) {
  if (Array.isArray(raw)) return raw
  if (raw && typeof raw === 'object') return [raw]
  return []
}

function applyAuditFiltersLocal(items, filters) {
  const f = filters || getAuditFilterState()
  const codigo = f.codigo
  const setor = f.setor
  const pessoa = f.pessoa
  const event = f.event
  const onlySwaps = f.onlySwaps
  const from = f.from
  const to = f.to
  const swapEvents = new Set(['password_change', 'user_register', 'user_update', 'user_remove'])

  return normalizeAuditItems(items).filter((item) => {
    if (!item || typeof item !== 'object') return false
    if (event && item.event !== event) return false
    if (onlySwaps && !swapEvents.has(item.event)) return false
    if (codigo && String(item.codigo || '') !== codigo) return false
    if (setor && String(item.setorNome || '') !== setor) return false
    if (pessoa) {
      const p = String(item.pessoaNome || '').toLowerCase()
      if (!p.includes(pessoa.toLowerCase())) return false
    }
    if (from || to) {
      const when = String(item.occurredAt || '').slice(0, 10)
      if (from && when && when < from) return false
      if (to && when && when > to) return false
    }
    return true
  })
}

function uniqueSortedStrings(values) {
  const set = new Set()
  normalizeAuditItems(values).forEach((v) => {
    const s = String(v == null ? '' : v).trim()
    if (s) set.add(s)
  })
  return Array.from(set).sort((a, b) => a.localeCompare(b, 'pt-BR', { sensitivity: 'base' }))
}

let auditNomeOptions = []

const AUDIT_EVENT_OPTIONS = [
  { value: '', label: 'Todos' },
  { value: 'login_ok', label: 'Login OK' },
  { value: 'login_fail', label: 'Login falhou' },
  { value: 'logout', label: 'Logout' },
  { value: 'password_change', label: 'Troca de senha' },
  { value: 'user_register', label: 'Inclusão de cadastro' },
  { value: 'user_update', label: 'Edição de cadastro' },
  { value: 'user_remove', label: 'Exclusão de cadastro' },
]

function fillAuditNomeFromCadastrados(items) {
  auditNomeOptions = uniqueSortedStrings(
    normalizeAuditItems(items)
      .map((item) => item && item.nome)
      .filter(Boolean),
  )
}

function renderSimpleSuggest(listEl, labels, activeIndex) {
  if (!listEl) return
  if (!labels.length) {
    hideSetorSuggest(listEl)
    return
  }
  listEl.hidden = false
  listEl.innerHTML = labels
    .map((label, i) => {
      const active = i === activeIndex ? ' is-active' : ''
      return `<li class="${active.trim()}" role="option" data-value="${escapeHtml(label)}" data-idx="${i}">
        <span class="setor-suggest-nome">${escapeHtml(label)}</span>
      </li>`
    })
    .join('')
  listEl.dataset.active = String(activeIndex >= 0 ? activeIndex : 0)
}

function wireAuditNomeCombo() {
  const input = $('audit-pessoa')
  const listEl = $('list-audit-nomes')
  if (!input || !listEl || input.dataset.wired === '1') return
  input.dataset.wired = '1'
  let items = []
  let active = 0

  const refresh = () => {
    const q = normalizeSetorQuery(input.value)
    items = !q
      ? auditNomeOptions.slice(0, 40)
      : auditNomeOptions.filter((n) => normalizeSetorQuery(n).includes(q)).slice(0, 40)
    active = 0
    renderSimpleSuggest(listEl, items, active)
  }

  input.addEventListener('input', refresh)
  input.addEventListener('focus', refresh)
  input.addEventListener('keydown', (ev) => {
    if (listEl.hidden || !items.length) return
    if (ev.key === 'ArrowDown') {
      ev.preventDefault()
      active = (active + 1) % items.length
      renderSimpleSuggest(listEl, items, active)
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault()
      active = (active - 1 + items.length) % items.length
      renderSimpleSuggest(listEl, items, active)
    } else if (ev.key === 'Enter' && !listEl.hidden) {
      ev.preventDefault()
      input.value = items[active] || input.value
      hideSetorSuggest(listEl)
    } else if (ev.key === 'Escape') {
      hideSetorSuggest(listEl)
    }
  })
  listEl.addEventListener('mousedown', (ev) => {
    const li = ev.target instanceof Element ? ev.target.closest('li[data-value]') : null
    if (!li) return
    ev.preventDefault()
    input.value = li.getAttribute('data-value') || ''
    hideSetorSuggest(listEl)
  })
  input.addEventListener('blur', () => {
    window.setTimeout(() => hideSetorSuggest(listEl), 140)
  })
}

function setAuditEventValue(value) {
  const hidden = $('audit-event')
  const display = $('audit-event-display')
  const opt = AUDIT_EVENT_OPTIONS.find((o) => o.value === value) || AUDIT_EVENT_OPTIONS[0]
  if (hidden) hidden.value = opt.value
  if (display) display.value = opt.value ? opt.label : ''
}

function wireAuditEventCombo() {
  const display = $('audit-event-display')
  const listEl = $('list-audit-event')
  if (!display || !listEl || display.dataset.wired === '1') return
  display.dataset.wired = '1'
  let active = 0
  const labels = AUDIT_EVENT_OPTIONS.map((o) => o.label)

  const refresh = () => {
    active = 0
    renderSimpleSuggest(listEl, labels, active)
  }

  display.addEventListener('focus', refresh)
  display.addEventListener('click', refresh)
  display.addEventListener('keydown', (ev) => {
    if (listEl.hidden) {
      if (ev.key === 'ArrowDown' || ev.key === 'Enter') {
        ev.preventDefault()
        refresh()
      }
      return
    }
    if (ev.key === 'ArrowDown') {
      ev.preventDefault()
      active = (active + 1) % AUDIT_EVENT_OPTIONS.length
      renderSimpleSuggest(listEl, labels, active)
    } else if (ev.key === 'ArrowUp') {
      ev.preventDefault()
      active = (active - 1 + AUDIT_EVENT_OPTIONS.length) % AUDIT_EVENT_OPTIONS.length
      renderSimpleSuggest(listEl, labels, active)
    } else if (ev.key === 'Enter') {
      ev.preventDefault()
      setAuditEventValue(AUDIT_EVENT_OPTIONS[active].value)
      hideSetorSuggest(listEl)
    } else if (ev.key === 'Escape') {
      hideSetorSuggest(listEl)
    }
  })
  listEl.addEventListener('mousedown', (ev) => {
    const li = ev.target instanceof Element ? ev.target.closest('li[data-idx]') : null
    if (!li) return
    ev.preventDefault()
    const idx = Number(li.getAttribute('data-idx') || 0)
    const opt = AUDIT_EVENT_OPTIONS[idx] || AUDIT_EVENT_OPTIONS[0]
    setAuditEventValue(opt.value)
    hideSetorSuggest(listEl)
  })
  display.addEventListener('blur', () => {
    window.setTimeout(() => hideSetorSuggest(listEl), 140)
  })
}

let auditExampleActive = false
let auditExampleItems = []

function setAuditExampleBanner(visible) {
  const banner = $('audit-example-banner')
  if (!banner) return
  banner.hidden = !visible
}

function setAuditExampleMode(active) {
  auditExampleActive = Boolean(active)
  if (!auditExampleActive) auditExampleItems = []
  setAuditExampleBanner(auditExampleActive)
  const btn = $('btn-audit-example')
  if (!btn) return
  btn.textContent = auditExampleActive ? 'Exemplos carregados' : 'Carregar exemplo'
  btn.classList.toggle('is-active', auditExampleActive)
  btn.setAttribute('aria-pressed', auditExampleActive ? 'true' : 'false')
}

function refreshAuditExampleView() {
  const err = $('audit-error')
  if (err) {
    err.hidden = true
    err.textContent = ''
  }
  const items = normalizeAuditItems(auditExampleItems)
  renderAuditList(applyAuditFiltersLocal(items))
}

function getAuditExampleItems() {
  const now = new Date()
  const stamp = (minutesAgo) => {
    const d = new Date(now.getTime() - minutesAgo * 60 * 1000)
    const pad = (n) => String(n).padStart(2, '0')
    return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:00`
  }
  return [
    {
      occurredAt: stamp(12),
      event: 'login_ok',
      codigo: 'HNMD-11.1',
      setorNome: 'Clínica de Cardiologia',
      pessoaNome: 'Carlos Mendes',
      detail: 'Login gestor',
      clientIp: '10.6.168.42',
      success: true,
      isSwap: false,
    },
    {
      occurredAt: stamp(45),
      event: 'login_fail',
      codigo: 'HNMD-11.1',
      setorNome: 'Clínica de Cardiologia',
      pessoaNome: '',
      detail: 'Credenciais inválidas',
      clientIp: '10.6.168.55',
      success: false,
      isSwap: false,
    },
    {
      occurredAt: stamp(90),
      event: 'password_change',
      codigo: 'HNMD-11.1',
      setorNome: 'Clínica de Cardiologia',
      pessoaNome: 'Carlos Mendes',
      detail: 'Alteracao de senha no Dashboard',
      clientIp: '10.6.168.10',
      success: true,
    },
    {
      occurredAt: stamp(150),
      event: 'user_register',
      codigo: 'HNMD-12.14',
      setorNome: 'Clínica de Traumato-Ortopedia',
      pessoaNome: 'Ana Ribeiro',
      detail: 'Inclusao de cadastro no setor',
      clientIp: '10.6.168.10',
      success: true,
    },
    {
      occurredAt: stamp(180),
      event: 'user_remove',
      codigo: 'HNMD-11.1',
      setorNome: 'Clínica de Cardiologia',
      pessoaNome: 'Pedro Souza',
      detail: 'Exclusao de cadastro do setor',
      clientIp: '10.6.168.10',
      success: true,
    },
    {
      occurredAt: stamp(240),
      event: 'logout',
      codigo: 'HNMD-01',
      setorNome: 'Diretor',
      pessoaNome: 'Thiago Lopes de Oliveira',
      detail: 'Logout gestor',
      clientIp: '10.6.168.230',
      success: true,
    },
    {
      occurredAt: stamp(360),
      event: 'login_ok',
      codigo: 'HNMD-12.14',
      setorNome: 'Clínica de Traumato-Ortopedia',
      pessoaNome: 'Ana Ribeiro',
      detail: 'Login gestor',
      clientIp: '10.6.168.88',
      success: true,
    },
    {
      occurredAt: stamp(400),
      event: 'user_register',
      codigo: 'HNMD-11.1',
      setorNome: 'Clínica de Cardiologia',
      pessoaNome: 'Ana Ribeiro',
      detail: 'Inclusao de cadastro; multi-setor confirmado',
      clientIp: '10.6.168.10',
      success: true,
    },
    {
      occurredAt: stamp(420),
      event: 'password_change',
      codigo: 'HNMD-24',
      setorNome: 'Centro Local de Tecnologia da Informação – CLTI',
      pessoaNome: 'Equipe CLTI',
      detail: 'Alteracao de senha no Dashboard',
      clientIp: '10.6.168.10',
      success: true,
    },
  ]
}

function revealAuditResults() {
  setCadastroSideTab('historico-filtros')
}

function loadAuditExample() {
  if (auditExampleActive) {
    setAuditExampleMode(false)
    void loadAuditAccess()
    return
  }
  auditExampleItems = getAuditExampleItems()
  setAuditExampleMode(true)
  revealAuditResults()
  refreshAuditExampleView()
}

function renderAuditList(items) {
  const ul = $('list-audit-access')
  if (!ul) return
  const list = normalizeAuditItems(items)
  ul.innerHTML = ''
  if (!list.length) {
    const li = document.createElement('li')
    li.className = 'audit-empty'
    li.textContent = 'Nenhum registro encontrado para os filtros.'
    ul.appendChild(li)
    return
  }
  list.forEach((item) => {
    const li = document.createElement('li')
    if (item.event === 'user_register') li.classList.add('is-user-register')
    if (item.event === 'user_remove') li.classList.add('is-user-remove')
    if (item.event === 'password_change') li.classList.add('is-password-change')
    if (item.success === false || item.event === 'login_fail') li.classList.add('is-fail')
    const eventLabel = AUDIT_EVENT_LABELS[item.event] || item.event
    const main = [item.codigo, item.setorNome].filter(Boolean).join(' · ') || '—'
    const metaParts = []
    if (item.pessoaNome) metaParts.push(item.pessoaNome)
    if (item.detail) metaParts.push(item.detail)
    if (item.clientIp) metaParts.push(`IP ${item.clientIp}`)
    li.innerHTML = `
      <div class="audit-row-top">
        <span class="audit-when">${escapeHtml(item.occurredAt || '')}</span>
        <span class="audit-event">${escapeHtml(eventLabel)}</span>
      </div>
      <div class="audit-main">${escapeHtml(main)}</div>
      <div class="audit-meta">${escapeHtml(metaParts.join(' · ') || '—')}</div>
    `
    ul.appendChild(li)
  })
}

async function loadAuditAccess({ revealResults = false } = {}) {
  const err = $('audit-error')
  if (err) {
    err.hidden = true
    err.textContent = ''
  }
  if (revealResults) revealAuditResults()
  if (auditExampleActive) {
    refreshAuditExampleView()
    return
  }
  setAuditExampleMode(false)
  const listEl = $('list-audit-access')
  if (listEl) {
    listEl.innerHTML = '<li class="audit-empty">Filtrando…</li>'
  }
  try {
    const params = getAuditFilterQuery()
    const res = await fetch(`/api/audit-access?${params.toString()}`, { cache: 'no-store' })
    const data = await res.json()
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
    if (data.error) throw new Error(data.error)
    const items = normalizeAuditItems(data.items)
    // Filtro local garante Evento mesmo se a API ignorar o parâmetro
    renderAuditList(applyAuditFiltersLocal(items, getAuditFilterState()))
  } catch (e) {
    renderAuditList([])
    if (err) {
      err.hidden = false
      err.textContent = e instanceof Error ? e.message : 'Falha ao carregar histórico'
    }
  }
}

function openAuditModal() {
  void openCadastroModal({ resetForm: false, focusNome: false, expandHistorico: true })
}

function clearAuditFilters() {
  ;['audit-codigo', 'audit-setor', 'audit-pessoa', 'audit-from', 'audit-to'].forEach((id) => {
    const el = $(id)
    if (el) el.value = ''
  })
  setAuditEventValue('')
  hideSetorSuggest($('list-audit-nomes'))
  hideSetorSuggest($('list-audit-event'))
  const only = $('audit-only-swaps')
  if (only) only.checked = false
  if (auditExampleActive) {
    revealAuditResults()
    refreshAuditExampleView()
  } else {
    void loadAuditAccess({ revealResults: true })
  }
}

function exportAuditCsv() {
  const params = getAuditFilterQuery()
  params.set('format', 'csv')
  window.open(`/api/audit-access?${params.toString()}`, '_blank')
}

function wireAuditModal() {
  wireAuditNomeCombo()
  wireAuditEventCombo()
  setAuditEventValue('')
  const form = $('form-audit-filters')
  if (form) {
    form.addEventListener('submit', (ev) => {
      ev.preventDefault()
      void loadAuditAccess({ revealResults: true })
    })
  }
  const clearBtn = $('btn-audit-clear')
  if (clearBtn) clearBtn.addEventListener('click', clearAuditFilters)
  const exampleBtn = $('btn-audit-example')
  if (exampleBtn) exampleBtn.addEventListener('click', loadAuditExample)
  const exportBtn = $('btn-audit-export')
  if (exportBtn) exportBtn.addEventListener('click', exportAuditCsv)
}

function closeAnyModal() {
  closeCadastroModal()
  closeMultiSetorModal()
  closeTipoEmUsoModal()
  closeAuditModal()
  closeDetailModal()
  closeServerErrorModal()
  closeBackupModal()
  closeCarregarDadosModal()
  closeRestoreOkModal()
  closeSetoresHnmdModal()
}

function setSetoresHnmdMessage(kind, text) {
  const err = $('setores-hnmd-error')
  const ok = $('setores-hnmd-ok')
  if (err) {
    err.hidden = kind !== 'error'
    err.textContent = kind === 'error' ? text || '' : ''
  }
  if (ok) {
    ok.hidden = kind !== 'ok'
    ok.textContent = kind === 'ok' ? text || '' : ''
  }
}

function applyHnmdSetoresCatalog(setores) {
  if (!Array.isArray(setores)) return
  window.__HNMD_SETORES__ = setores.map((s) => ({
    codigo: String(s.codigo || '').trim(),
    nome: String(s.nome || '').trim(),
  }))
  // Reconstrói combos do cadastro com a lista oficial do servidor.
  try {
    wireSetorCombos()
  } catch {
    /* combos podem ainda nao estar no DOM */
  }
}

async function refreshHnmdSetoresCatalog() {
  const res = await fetch('/api/setores-hnmd', { cache: 'no-store' })
  const data = await res.json().catch(() => ({}))
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`)
  }
  applyHnmdSetoresCatalog(data.setores || [])
  return data
}

function renderSetoresHnmdTable(setores) {
  const tbody = $('tbody-setores-hnmd')
  if (!tbody) return
  const rows = Array.isArray(setores) ? setores : []
  if (!rows.length) {
    tbody.innerHTML =
      '<tr><td colspan="3" class="muted">Nenhum setor no catálogo. Inclua o primeiro acima.</td></tr>'
    return
  }
  tbody.innerHTML = rows
    .map((s) => {
      const codigo = String(s.codigo || '').replace(/"/g, '&quot;')
      const nome = String(s.nome || '').replace(/"/g, '&quot;')
      return `<tr data-original-codigo="${codigo}">
        <td><input class="setor-codigo" type="text" value="${codigo}" spellcheck="false" autocomplete="off" /></td>
        <td><input class="setor-nome" type="text" value="${nome}" autocomplete="off" /></td>
        <td class="setor-actions">
          <button type="button" class="btn-refresh" data-setor-save>Salvar</button>
          <button type="button" class="btn-ghost" data-setor-delete>Excluir</button>
        </td>
      </tr>`
    })
    .join('')
}

async function openSetoresHnmdModal() {
  const modal = $('modal-setores-hnmd')
  if (!modal) return
  setSetoresHnmdMessage('', '')
  modal.hidden = false
  try {
    const data = await refreshHnmdSetoresCatalog()
    renderSetoresHnmdTable(data.setores || [])
  } catch (err) {
    renderSetoresHnmdTable(getHnmdSetores())
    setSetoresHnmdMessage(
      'error',
      err instanceof Error ? err.message : 'Não foi possível carregar os setores.',
    )
  }
}

function closeSetoresHnmdModal() {
  const modal = $('modal-setores-hnmd')
  if (modal) modal.hidden = true
  setSetoresHnmdMessage('', '')
}

async function saveSetorHnmdRow(tr) {
  if (!tr) return
  const previousCodigo = String(tr.dataset.originalCodigo || '').trim()
  const codigo = String(tr.querySelector('.setor-codigo')?.value || '').trim()
  const nome = String(tr.querySelector('.setor-nome')?.value || '').trim()
  setSetoresHnmdMessage('', '')
  const res = await fetch('/api/setores-hnmd', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ codigo, nome, previousCodigo }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `HTTP ${res.status}`)
  }
  applyHnmdSetoresCatalog(data.setores || [])
  renderSetoresHnmdTable(data.setores || [])
  setSetoresHnmdMessage('ok', data.message || 'Setor salvo.')
  void loadGestorConfig()
}

async function deleteSetorHnmdRow(tr) {
  if (!tr) return
  const codigo = String(tr.dataset.originalCodigo || tr.querySelector('.setor-codigo')?.value || '').trim()
  if (!codigo) return
  if (!window.confirm(`Excluir o setor ${codigo} do catálogo?`)) return
  setSetoresHnmdMessage('', '')
  const res = await fetch('/api/setores-hnmd', {
    method: 'DELETE',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ codigo }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `HTTP ${res.status}`)
  }
  applyHnmdSetoresCatalog(data.setores || [])
  renderSetoresHnmdTable(data.setores || [])
  setSetoresHnmdMessage('ok', data.message || 'Setor excluído.')
}

async function includeSetorHnmdNovo(ev) {
  ev.preventDefault()
  const codigo = String($('input-setor-novo-codigo')?.value || '').trim()
  const nome = String($('input-setor-novo-nome')?.value || '').trim()
  setSetoresHnmdMessage('', '')
  const res = await fetch('/api/setores-hnmd', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ codigo, nome }),
  })
  const data = await res.json().catch(() => ({}))
  if (!res.ok || data.ok === false) {
    throw new Error(data.error || `HTTP ${res.status}`)
  }
  applyHnmdSetoresCatalog(data.setores || [])
  renderSetoresHnmdTable(data.setores || [])
  setSetoresHnmdMessage('ok', data.message || 'Setor incluído.')
  const form = $('form-setor-hnmd-novo')
  if (form) form.reset()
  const codigoEl = $('input-setor-novo-codigo')
  if (codigoEl) codigoEl.focus()
}

function wireSetoresHnmdModal() {
  const openBtn = $('btn-open-setores-hnmd')
  if (openBtn) openBtn.addEventListener('click', () => void openSetoresHnmdModal())
  document.querySelectorAll('[data-close-setores-hnmd]').forEach((el) => {
    el.addEventListener('click', closeSetoresHnmdModal)
  })
  const formNovo = $('form-setor-hnmd-novo')
  if (formNovo) {
    formNovo.addEventListener('submit', (ev) => {
      void includeSetorHnmdNovo(ev).catch((err) => {
        setSetoresHnmdMessage('error', err instanceof Error ? err.message : 'Falha ao incluir.')
      })
    })
  }
  const tbody = $('tbody-setores-hnmd')
  if (tbody) {
    tbody.addEventListener('click', (ev) => {
      const target = ev.target
      if (!(target instanceof Element)) return
      const tr = target.closest('tr')
      if (!tr) return
      if (target.closest('[data-setor-save]')) {
        void saveSetorHnmdRow(tr).catch((err) => {
          setSetoresHnmdMessage('error', err instanceof Error ? err.message : 'Falha ao salvar.')
        })
      }
      if (target.closest('[data-setor-delete]')) {
        void deleteSetorHnmdRow(tr).catch((err) => {
          setSetoresHnmdMessage('error', err instanceof Error ? err.message : 'Falha ao excluir.')
        })
      }
    })
  }
}

function wireServerErrorModal() {
  document.querySelectorAll('[data-close-server-error]').forEach((el) => {
    el.addEventListener('click', closeServerErrorModal)
  })
  const retry = $('btn-server-error-retry')
  if (retry) {
    retry.addEventListener('click', () => {
      closeServerErrorModal()
      if (!serverControl.busy) void toggleServerPower()
    })
  }
}

function setBootLoaderProgress(percent, text) {
  const clamped = Math.max(0, Math.min(100, Math.round(Number(percent) || 0)))
  const fill = $('boot-loader-fill') || document.querySelector('.boot-bar-fill')
  const pctEl = $('boot-loader-pct')
  const bar = $('boot-loader-bar')
  const textEl = $('boot-loader-text')
  if (fill) fill.style.width = `${clamped}%`
  if (pctEl) pctEl.textContent = `${clamped}%`
  if (bar) bar.setAttribute('aria-valuenow', String(clamped))
  if (text && textEl) textEl.textContent = text
}

function hideBootLoader() {
  const loader = $('boot-loader')
  document.body.classList.remove('is-loading')
  if (!loader) return
  loader.classList.add('is-done')
  loader.setAttribute('aria-busy', 'false')
  window.setTimeout(() => {
    loader.hidden = true
  }, 420)
}

function rotuloAtualizacao(numero) {
  const texto = String(numero ?? '').trim().replace(',', '.')
  if (!texto || texto === '0') return 'Sem atualização instalada'
  if (/^\d+$/.test(texto)) {
    const legado = Number(texto)
    if (!Number.isFinite(legado) || legado <= 0) return 'Sem atualização instalada'
    if (legado <= 9) return `Atualização 1.${legado}`
    const deslocado = legado - 10
    return `Atualização ${Math.floor(deslocado / 10) + 2}.${deslocado % 10}`
  }
  if (/^[1-9]\d*\.\d$/.test(texto)) return `Atualização ${texto}`
  return 'Sem atualização instalada'
}

async function loadAtualizacaoRotulo() {
  const el = $('atualizacao-rotulo')
  if (!el) return
  try {
    const res = await fetch('/api/atualizacao', { credentials: 'same-origin' })
    const data = await res.json().catch(() => ({}))
    if (!res.ok) throw new Error(data.error || `HTTP ${res.status}`)
    el.textContent = rotuloAtualizacao(data.atual)
  } catch {
    el.textContent = 'Sem atualização instalada'
  }
}

async function bootLoad() {
  const steps = [
    { label: 'Coletando métricas do servidor…', run: () => loadMetrics({ light: true }) },
    { label: 'Lendo a atualização instalada…', run: () => loadAtualizacaoRotulo() },
    { label: 'Carregando catálogo de setores HNMD…', run: () => refreshHnmdSetoresCatalog() },
    { label: 'Lendo configuração do gestor…', run: () => loadGestorConfig() },
    { label: 'Verificando controle do servidor…', run: () => loadServerControl() },
  ]
  const total = steps.length
  let done = 0
  setBootLoaderProgress(0, 'Iniciando…')

  await Promise.all(
    steps.map(async (step) => {
      try {
        await step.run()
      } catch {
        // Mantém progresso mesmo se uma etapa falhar (equivalente ao allSettled).
      }
      done += 1
      const pct = Math.round((done / total) * 100)
      setBootLoaderProgress(pct, step.label)
    }),
  )

  setBootLoaderProgress(100, 'Pronto')
  requestAnimationFrame(() => {
    fitAddressFont($('stat-alias'))
    window.setTimeout(() => hideBootLoader(), 220)
  })

  // Pesado: tamanhos de pasta, logs, Node/WSL/firewall + gráfico de usuários.
  window.setTimeout(() => {
    void loadFullMetricsBackground()
    void loadUserUsage()
  }, 80)
}

let carregarDadosSelection = null
let carregarDadosBusy = false
let backupHubBusy = false
let backupProgressTimer = null
let backupProgressValue = 0

function closeBackupModal() {
  if (backupHubBusy) return
  const modal = $('modal-backup')
  if (modal) modal.hidden = true
  setBackupHubMessage(null, '')
  hideBackupProgress()
}

function openBackupModal() {
  const modal = $('modal-backup')
  if (!modal) return
  setBackupHubMessage(null, '')
  hideBackupProgress()
  modal.hidden = false
}

function setBackupProgress(pct, label, { danger = false } = {}) {
  const wrap = $('backup-progress')
  const fill = $('backup-progress-fill')
  const pctEl = $('backup-progress-pct')
  const labelEl = $('backup-progress-label')
  const bar = $('backup-progress-bar')
  const value = Math.max(0, Math.min(100, Math.round(pct)))
  backupProgressValue = value
  if (wrap) {
    wrap.hidden = false
    wrap.classList.toggle('is-danger', Boolean(danger))
  }
  if (fill) fill.style.width = `${value}%`
  if (pctEl) pctEl.textContent = `${value}%`
  if (labelEl && label) labelEl.textContent = label
  if (bar) bar.setAttribute('aria-valuenow', String(value))
}

function hideBackupProgress() {
  if (backupProgressTimer) {
    window.clearInterval(backupProgressTimer)
    backupProgressTimer = null
  }
  backupProgressValue = 0
  const wrap = $('backup-progress')
  const fill = $('backup-progress-fill')
  const pctEl = $('backup-progress-pct')
  const labelEl = $('backup-progress-label')
  const bar = $('backup-progress-bar')
  if (wrap) {
    wrap.hidden = true
    wrap.classList.remove('is-danger')
  }
  if (fill) fill.style.width = '0%'
  if (pctEl) pctEl.textContent = '0%'
  if (labelEl) labelEl.textContent = 'Processando…'
  if (bar) bar.setAttribute('aria-valuenow', '0')
}

/**
 * Anima 0→~92% enquanto a API roda; ao terminar sobe a 100%.
 * stages: [{ at: number, label: string }, ...]
 */
function startBackupProgress(stages, { danger = false } = {}) {
  hideBackupProgress()
  const list = Array.isArray(stages) && stages.length ? stages : [{ at: 15, label: 'Processando…' }]
  let stageIdx = 0
  setBackupProgress(list[0].at || 5, list[0].label || 'Iniciando…', { danger })
  backupProgressTimer = window.setInterval(() => {
    if (backupProgressValue >= 92) return
    const nextStage = list[Math.min(stageIdx + 1, list.length - 1)]
    if (backupProgressValue >= (list[stageIdx]?.at ?? 0) && stageIdx < list.length - 1) {
      stageIdx += 1
    }
    const target = Math.min(92, (nextStage?.at ?? 90) + 2)
    const step = backupProgressValue < 40 ? 3 : backupProgressValue < 70 ? 2 : 1
    const next = Math.min(target, backupProgressValue + step)
    setBackupProgress(next, list[stageIdx]?.label || nextStage?.label || 'Processando…', { danger })
  }, 280)
}

async function finishBackupProgress(okLabel) {
  if (backupProgressTimer) {
    window.clearInterval(backupProgressTimer)
    backupProgressTimer = null
  }
  setBackupProgress(100, okLabel || 'Concluído')
  await new Promise((resolve) => window.setTimeout(resolve, 350))
}

function setBackupHubMessage(kind, text) {
  const err = $('backup-hub-error')
  const ok = $('backup-hub-ok')
  if (err) {
    err.hidden = kind !== 'error'
    err.textContent = kind === 'error' ? text || '' : ''
  }
  if (ok) {
    ok.hidden = kind !== 'ok'
    ok.textContent = kind === 'ok' ? text || '' : ''
  }
}

function closeCarregarDadosModal() {
  const modal = $('modal-carregar-dados')
  if (modal) modal.hidden = true
  carregarDadosSelection = null
  carregarDadosBusy = false
  const confirmBtn = $('btn-carregar-confirm')
  if (confirmBtn) confirmBtn.disabled = true
}

function closeRestoreOkModal() {
  const modal = $('modal-restore-ok')
  if (modal) modal.hidden = true
}

function openRestoreOkModal(message) {
  const text = $('modal-restore-ok-text')
  if (text) text.textContent = message || 'Sistema restaurado com sucesso'
  const modal = $('modal-restore-ok')
  if (modal) modal.hidden = false
}

function setCarregarDadosMessage(kind, text) {
  const err = $('carregar-dados-error')
  const ok = $('carregar-dados-ok')
  if (err) {
    err.hidden = kind !== 'error'
    err.textContent = kind === 'error' ? text || '' : ''
  }
  if (ok) {
    ok.hidden = kind !== 'ok'
    ok.textContent = kind === 'ok' ? text || '' : ''
  }
}

function fmtCarregarModified(iso) {
  try {
    return new Date(iso).toLocaleString('pt-BR', { hour12: false })
  } catch {
    return iso || '—'
  }
}

function isZipRestorable(file) {
  const ext = String(file?.extension || '').toLowerCase()
  const name = String(file?.name || '').toLowerCase()
  return ext === '.zip' || name.endsWith('.zip')
}

function renderCarregarDadosList(files) {
  const list = $('list-carregar-dados')
  if (!list) return
  list.innerHTML = ''
  const zipFiles = (files || []).filter(isZipRestorable)
  if (!zipFiles.length) {
    list.innerHTML =
      '<li><p class="carregar-dados-empty">Nenhum ZIP encontrado na pasta Dados nem em Downloads. Use “Carregar dados ZIP” para escolher um arquivo.</p></li>'
    return
  }
  zipFiles.forEach((file, index) => {
    const li = document.createElement('li')
    const btn = document.createElement('button')
    btn.type = 'button'
    btn.className = 'carregar-dados-item'
    btn.dataset.index = String(index)
    const checked = carregarDadosSelection && carregarDadosSelection.path === file.path
    if (checked) btn.classList.add('is-selected')
    btn.innerHTML = `
      <input type="radio" name="carregar-dados-file" ${checked ? 'checked' : ''} />
      <span>
        <strong>${escapeHtml(file.name)}</strong>
        <span>${escapeHtml(file.source)} · ${escapeHtml(file.sizeLabel || '')} · ${escapeHtml(fmtCarregarModified(file.modifiedAt))}</span>
      </span>
    `
    btn.addEventListener('click', () => {
      carregarDadosSelection = {
        path: file.path,
        name: file.name,
        contentBase64: null,
      }
      renderCarregarDadosList(zipFiles)
      const confirmBtn = $('btn-carregar-confirm')
      if (confirmBtn) confirmBtn.disabled = false
      setCarregarDadosMessage(null, '')
    })
    li.appendChild(btn)
    list.appendChild(li)
  })
}

async function loadCarregarDadosList() {
  setCarregarDadosMessage(null, '')
  try {
    const res = await fetch('/api/dados-files')
    const data = await res.json().catch(() => ({}))
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || `HTTP ${res.status}`)
    }
    renderCarregarDadosList(data.files || [])
  } catch (err) {
    renderCarregarDadosList([])
    setCarregarDadosMessage('error', err instanceof Error ? err.message : 'Falha ao listar arquivos.')
  }
}

async function openCarregarDadosModal() {
  closeBackupModal()
  const modal = $('modal-carregar-dados')
  if (!modal) return
  carregarDadosSelection = null
  const confirmBtn = $('btn-carregar-confirm')
  if (confirmBtn) confirmBtn.disabled = true
  setCarregarDadosMessage(null, '')
  modal.hidden = false
  await loadCarregarDadosList()
}

function fileToBase64(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => {
      const result = String(reader.result || '')
      const comma = result.indexOf(',')
      resolve(comma >= 0 ? result.slice(comma + 1) : result)
    }
    reader.onerror = () => reject(reader.error || new Error('Falha ao ler o arquivo.'))
    reader.readAsDataURL(file)
  })
}

async function restoreDadosSelection(selection, { onError, onBusy, withProgress = false } = {}) {
  if (!selection) return false
  const label = selection.name || 'arquivo'
  if (
    !window.confirm(
      `Restaurar "${label}"?\n\nIsso substitui os dados atuais do servidor. Atualize o AcompOPMS (F5) depois.`,
    )
  ) {
    return false
  }
  if (typeof onBusy === 'function') onBusy(true)
  if (withProgress) {
    setBackupHubMessage(null, '')
    setBackupHubButtonsDisabled(true)
    startBackupProgress([
      { at: 8, label: 'Lendo arquivo ZIP…' },
      { at: 28, label: 'Enviando para o servidor…' },
      { at: 55, label: 'Gravando dados restaurados…' },
      { at: 78, label: 'Recriando tabelas…' },
      { at: 90, label: 'Finalizando restauração…' },
    ])
  }
  try {
    const body = selection.contentBase64
      ? {
          fileName: selection.name,
          contentBase64: selection.contentBase64,
        }
      : { path: selection.path }
    const res = await fetch('/api/restore-dados', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || `HTTP ${res.status}`)
    }
    if (withProgress) await finishBackupProgress('Restauração concluída (100%)')
    closeCarregarDadosModal()
    backupHubBusy = false
    closeBackupModal()
    openRestoreOkModal('Sistema restaurado com sucesso')
    return true
  } catch (err) {
    if (withProgress) hideBackupProgress()
    const msg = err instanceof Error ? err.message : 'Falha ao restaurar.'
    if (typeof onError === 'function') onError(msg)
    else window.alert(msg)
    return false
  } finally {
    if (typeof onBusy === 'function') onBusy(false)
    if (withProgress) setBackupHubButtonsDisabled(false)
  }
}

async function confirmCarregarDados() {
  if (carregarDadosBusy || !carregarDadosSelection) return
  const confirmBtn = $('btn-carregar-confirm')
  await restoreDadosSelection(carregarDadosSelection, {
    onError: (msg) => setCarregarDadosMessage('error', msg),
    onBusy: (busy) => {
      carregarDadosBusy = busy
      if (confirmBtn) {
        confirmBtn.disabled = busy || !carregarDadosSelection
        confirmBtn.textContent = busy ? 'Restaurando…' : 'Restaurar selecionado'
      }
    },
  })
}

async function onCarregarZipPicked(ev) {
  const input = ev.target
  const file = input?.files?.[0]
  input.value = ''
  if (!file) return
  if (backupHubBusy) return
  const name = String(file.name || '').toLowerCase()
  if (!name.endsWith('.zip')) {
    setBackupHubMessage('error', 'Selecione um arquivo .zip de backup.')
    return
  }
  try {
    setBackupHubMessage(null, '')
    setBackupProgress(5, 'Lendo arquivo ZIP…')
    setBackupHubButtonsDisabled(true)
    backupHubBusy = true
    const contentBase64 = await fileToBase64(file)
    setBackupProgress(18, 'Arquivo lido — confirme a restauração…')
    const ok = await restoreDadosSelection(
      {
        path: null,
        name: file.name,
        contentBase64,
      },
      {
        onError: (msg) => setBackupHubMessage('error', msg),
        onBusy: (busy) => {
          backupHubBusy = busy
        },
        withProgress: true,
      },
    )
    if (!ok) {
      hideBackupProgress()
      backupHubBusy = false
      setBackupHubButtonsDisabled(false)
    }
  } catch (err) {
    hideBackupProgress()
    setBackupHubMessage('error', err instanceof Error ? err.message : 'Falha ao ler o ZIP.')
    backupHubBusy = false
    setBackupHubButtonsDisabled(false)
  }
}

function setBackupHubButtonsDisabled(disabled) {
  ;['btn-backup-fazer', 'btn-backup-carregar-zip', 'btn-backup-excluir'].forEach((id) => {
    const btn = $(id)
    if (btn) btn.disabled = disabled
  })
  const closeBtns = document.querySelectorAll('[data-close-backup]')
  closeBtns.forEach((el) => {
    if ('disabled' in el) el.disabled = disabled
  })
}

async function fazerBackupSistema() {
  if (backupHubBusy) return
  backupHubBusy = true
  setBackupHubMessage(null, '')
  setBackupHubButtonsDisabled(true)
  const fazerBtn = $('btn-backup-fazer')
  const strong = fazerBtn?.querySelector('strong')
  if (strong) strong.textContent = 'Gerando backup…'
  startBackupProgress([
    { at: 10, label: 'Lendo dados do servidor…' },
    { at: 35, label: 'Montando appdata.json…' },
    { at: 60, label: 'Compactando ZIP…' },
    { at: 82, label: 'Salvando em Downloads…' },
  ])
  try {
    const res = await fetch('/api/backup-dados', { method: 'POST' })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || data.ok === false) {
      if (res.status === 404) {
        throw new Error(
          'API de backup não encontrada. Feche e abra o Dashboard de novo, depois atualize a página (Ctrl+F5).',
        )
      }
      throw new Error(data.error || `Falha no backup (HTTP ${res.status}).`)
    }
    await finishBackupProgress('Backup concluído (100%)')
    const name = data.fileName || 'Backup AcompOPMS.zip'
    setBackupHubMessage('ok', data.message || `Backup salvo em Downloads: ${name}`)
  } catch (err) {
    hideBackupProgress()
    setBackupHubMessage('error', err instanceof Error ? err.message : 'Falha ao gerar backup.')
  } finally {
    backupHubBusy = false
    setBackupHubButtonsDisabled(false)
    if (strong) strong.textContent = 'Fazer Backup'
  }
}

async function excluirDadosSistema() {
  if (backupHubBusy) return
  if (
    !window.confirm(
      'EXCLUIR TODOS OS DADOS?\n\nIsso zera o servidor e remove os dados de todos os usuários do sistema. Esta ação não pode ser desfeita.\n\nDeseja continuar?',
    )
  ) {
    return
  }
  if (
    !window.confirm(
      'Confirmação final: excluir definitivamente pedidos, clínicas, planilhas, chat e demais dados do AcompOPMS?',
    )
  ) {
    return
  }
  backupHubBusy = true
  setBackupHubMessage(null, '')
  setBackupHubButtonsDisabled(true)
  const excluirBtn = $('btn-backup-excluir')
  const strong = excluirBtn?.querySelector('strong')
  if (strong) strong.textContent = 'Excluindo…'
  startBackupProgress(
    [
      { at: 12, label: 'Preparando exclusão…' },
      { at: 40, label: 'Limpando tabelas do servidor…' },
      { at: 68, label: 'Zerando dados dos usuários…' },
      { at: 88, label: 'Finalizando…' },
    ],
    { danger: true },
  )
  try {
    const res = await fetch('/api/wipe-dados', { method: 'POST' })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || `HTTP ${res.status}`)
    }
    await finishBackupProgress('Exclusão concluída (100%)')
    backupHubBusy = false
    closeBackupModal()
    openRestoreOkModal('Dados do sistema excluídos com sucesso. Atualize o AcompOPMS (F5) em cada estação.')
  } catch (err) {
    hideBackupProgress()
    setBackupHubMessage('error', err instanceof Error ? err.message : 'Falha ao excluir dados.')
  } finally {
    backupHubBusy = false
    setBackupHubButtonsDisabled(false)
    if (strong) strong.textContent = 'Excluir dados'
  }
}

function wireBackupCard() {
  const backupBtn = $('stat-backup')
  if (backupBtn) backupBtn.addEventListener('click', openBackupModal)

  document.querySelectorAll('[data-close-backup]').forEach((el) => {
    el.addEventListener('click', closeBackupModal)
  })
  document.querySelectorAll('[data-close-carregar-dados]').forEach((el) => {
    el.addEventListener('click', closeCarregarDadosModal)
  })
  document.querySelectorAll('[data-close-restore-ok]').forEach((el) => {
    el.addEventListener('click', closeRestoreOkModal)
  })

  const fazerBtn = $('btn-backup-fazer')
  if (fazerBtn) fazerBtn.addEventListener('click', () => void fazerBackupSistema())

  const excluirBtn = $('btn-backup-excluir')
  if (excluirBtn) excluirBtn.addEventListener('click', () => void excluirDadosSistema())

  const zipBtn = $('btn-backup-carregar-zip')
  const zipInput = $('input-carregar-zip')
  if (zipBtn && zipInput) {
    zipBtn.addEventListener('click', () => zipInput.click())
    zipInput.addEventListener('change', (ev) => void onCarregarZipPicked(ev))
  }

  const refreshBtn = $('btn-carregar-refresh')
  if (refreshBtn) refreshBtn.addEventListener('click', () => void loadCarregarDadosList())
  const confirmBtn = $('btn-carregar-confirm')
  if (confirmBtn) confirmBtn.addEventListener('click', () => void confirmCarregarDados())
}

async function onInstalarAtualizacaoPicked(ev) {
  const input = ev.target
  const file = input?.files?.[0]
  if (input) input.value = ''
  if (!file) return
  const name = String(file.name || '')
  if (!name.toLowerCase().endsWith('.exe')) {
    window.alert('Selecione o executável da atualização.')
    return
  }
  if (
    !window.confirm(
      `Instalar "${name}"?\n\nO servidor vai aplicar esta atualização. Banco, certificados, config.env e cadastros serão preservados.`,
    )
  ) {
    return
  }
  const btn = $('btn-instalar-atualizacao')
  const label = btn ? btn.textContent : ''
  if (btn) {
    btn.disabled = true
    btn.textContent = 'Instalando…'
  }
  try {
    const contentBase64 = await fileToBase64(file)
    const res = await fetch('/api/instalar-atualizacao', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ fileName: name, contentBase64 }),
    })
    const data = await res.json().catch(() => ({}))
    if (!res.ok || data.ok === false) {
      throw new Error(data.error || `HTTP ${res.status}`)
    }
    window.alert(data.message || 'Atualização instalada.')
    window.location.reload()
  } catch (err) {
    window.alert(err instanceof Error ? err.message : 'Falha ao instalar a atualização.')
  } finally {
    if (btn) {
      btn.disabled = false
      btn.textContent = label || 'Instalar atualização'
    }
  }
}

function wireInstalarAtualizacao() {
  const btn = $('btn-instalar-atualizacao')
  const input = $('input-instalar-atualizacao')
  if (!btn || !input) return
  btn.addEventListener('click', () => input.click())
  input.addEventListener('change', (ev) => void onInstalarAtualizacaoPicked(ev))
}

async function logoutDashboard() {
  try {
    await fetch('/api/dashboard-logout', { method: 'POST', credentials: 'same-origin' })
  } catch (_) {
    /* segue para login mesmo se a API falhar */
  }
  redirectToDashboardLogin()
}

function abrirTecnologiaFuncionalidade() {
  if (window.parent && window.parent !== window) {
    window.parent.postMessage({ type: 'painel-servidor-abrir-tecnologia' }, window.location.origin)
    return
  }
  const host = window.location.hostname || '127.0.0.1'
  const proto = window.location.protocol === 'https:' ? 'https:' : 'http:'
  window.location.href = `${proto}//${host}/admin/tecnologia`
}

function boot() {
  const btnTecnologia = $('btn-tecnologia-funcionalidade')
  if (btnTecnologia) btnTecnologia.addEventListener('click', abrirTecnologiaFuncionalidade)
  $('btn-refresh').addEventListener('click', () => {
    void loadMetrics({ fresh: true })
    void loadAtualizacaoRotulo()
  })
  const logoutBtn = $('btn-logout')
  if (logoutBtn) logoutBtn.addEventListener('click', () => void logoutDashboard())
  wireBackupCard()
  wireInstalarAtualizacao()
  wireSetoresHnmdModal()
  const powerBtn = $('btn-server-power')
  if (powerBtn) powerBtn.addEventListener('click', () => void toggleServerPower())
  window.addEventListener('resize', () => fitAddressFont($('stat-alias')))
  wireNetworkIpCopy()
  wireTutorialModal()
  const btnCadastro = $('btn-open-cadastro')
  if (btnCadastro) btnCadastro.addEventListener('click', () => void openCadastroModal())
  const formCadastrar = $('form-cadastrar-usuario')
  if (formCadastrar) formCadastrar.addEventListener('submit', (ev) => void saveUsuarioHnmd(ev))
  const btnCancelEdit = $('btn-cancelar-edicao')
  if (btnCancelEdit) {
    btnCancelEdit.addEventListener('click', () => {
      const form = $('form-cadastrar-usuario')
      if (form) form.reset()
      setPostoGraduacaoValue('')
      clearSelectedUserTipos()
      clearCadastroEditMode()
      syncUserTiposVisibility()
      syncAccessCodeButtons()
      const err = $('cadastrar-usuario-error')
      if (err) {
        err.hidden = true
        err.textContent = ''
      }
    })
  }
  const checkGestor = $('input-user-is-gestor')
  if (checkGestor) {
    checkGestor.addEventListener('change', () => {
      checkGestor.dataset.userTouched = '1'
      if (checkGestor.checked) {
        const checkAdminOff = $('input-user-is-admin')
        if (checkAdminOff) checkAdminOff.checked = false
      }
      syncUserTiposVisibility()
    })
  }
  const checkAdmin = $('input-user-is-admin')
  if (checkAdmin) {
    checkAdmin.addEventListener('change', () => {
      checkAdmin.dataset.userTouched = '1'
      if (checkAdmin.checked) {
        const gestorOff = $('input-user-is-gestor')
        if (gestorOff && !gestorOff.disabled) gestorOff.checked = false
      }
      syncUserTiposVisibility()
    })
  }
  syncUserTiposVisibility()
  wireUserTipoConflictGuard()
  wireTipoEmUsoModal()
  wireAccessCodeGenerator()
  wireSetorCombos()
  wirePostoGraduacaoCombo()
  document.querySelectorAll('[data-close-cadastro]').forEach((el) => {
    el.addEventListener('click', closeCadastroModal)
  })
  wireCadastroSideTabs()
  wireAuditModal()
  wireCadastradosModal()
  document.querySelectorAll('[data-close-multi-setor]').forEach((el) => {
    el.addEventListener('click', closeMultiSetorModal)
  })
  const btnMulti = $('btn-confirm-multi-setor')
  if (btnMulti) btnMulti.addEventListener('click', () => void confirmMultiSetorCadastro())
  document.addEventListener('keydown', (ev) => {
    if (ev.key === 'Escape') closeAnyModal()
  })
  wireDetailPanels()
  wireFixCheckButtons()
  wireServerErrorModal()
  void bootLoad()
  refreshTimer = setInterval(() => {
    void loadMetrics({ light: true, quiet: true })
    void loadServerControl()
  }, 20000)
  // Uso por usuário e métricas full: mais espaçado (não bloqueia o poll leve).
  window.setInterval(() => {
    void loadUserUsage()
    void loadFullMetricsBackground()
  }, 90000)
}

document.addEventListener('DOMContentLoaded', boot)
window.addEventListener('beforeunload', () => {
  if (refreshTimer) clearInterval(refreshTimer)
  stopServerPoll()
})
