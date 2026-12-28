/* Painel do servidor em modo somente visualizacao. */
;(function () {
  const base = '/painel-servidor'
  const nativeFetch = window.fetch.bind(window)
  const nativeOpen = window.open.bind(window)

  function mapUrl(value) {
    const url = new URL(String(value), window.location.href)
    if (url.origin === window.location.origin && url.pathname.startsWith('/api/')) {
      url.pathname = base + url.pathname
      return url.pathname + url.search + url.hash
    }
    return null
  }

  window.fetch = async function (input, init) {
    const request = input instanceof Request ? input : null
    const method = String((init && init.method) || (request && request.method) || 'GET').toUpperCase()
    if (method !== 'GET' && method !== 'HEAD') {
      return new Response(
        JSON.stringify({
          ok: false,
          error: 'Modo somente visualização: alterações não permitidas.',
          code: 'dashboard_read_only',
        }),
        { status: 403, headers: { 'Content-Type': 'application/json' } },
      )
    }
    const mapped = mapUrl(request ? request.url : input)
    if (mapped) input = request ? new Request(new URL(mapped, window.location.href), request) : mapped
    return nativeFetch(input, init)
  }

  window.open = function (url, ...args) {
    const mapped = url ? mapUrl(url) : null
    return nativeOpen(mapped || url, ...args)
  }

  window.redirectDashboardReadOnly = function () {
    if (window.parent !== window) {
      window.parent.postMessage({ type: 'painel-servidor-sessao-expirada' }, window.location.origin)
    } else {
      window.location.replace('/gestor/servidor')
    }
  }

  const hiddenControls = [
    '#btn-backup-fazer',
    '#btn-backup-carregar-zip',
    '#input-carregar-zip',
    '#btn-backup-excluir',
    '#btn-carregar-confirm',
    '#form-cadastrar-usuario',
    '#form-setor-hnmd-novo',
    '#btn-server-error-retry',
    '#btn-confirm-multi-setor',
    '#btn-logout',
    '#btn-instalar-atualizacao',
    '#input-instalar-atualizacao',
    '[data-fix-check]',
    '[data-excluir-usuario]',
    '[data-editar-usuario]',
    '[data-alterar-senha]',
    '[data-copy-access-code]',
    '[data-setor-save]',
    '[data-setor-delete]',
    '.cadastrado-reset',
    '.setores-table th:nth-child(3)',
    '.setores-table td:nth-child(3)',
  ].join(',')

  const style = document.createElement('style')
  style.textContent = `
    ${hiddenControls} { display: none !important; }
    #btn-server-power { cursor: default !important; opacity: 1 !important; }
    .setor-codigo, .setor-nome {
      background: transparent !important;
      border-color: transparent !important;
      color: inherit !important;
    }
  `
  document.head.appendChild(style)

  function setText(el, text) {
    if (el && el.textContent !== text) el.textContent = text
  }

  function apply() {
    const power = document.getElementById('btn-server-power')
    if (power) {
      if (!power.disabled) power.disabled = true
      if (power.title !== 'Somente visualização') power.title = 'Somente visualização'
      const label = document.getElementById('power-label')
      if (label && /^(Parar servidor|Iniciar servidor)$/.test(label.textContent.trim())) {
        setText(label, 'Somente visualização')
      }
    }
    document.querySelectorAll('.carregar-dados-empty').forEach((el) => {
      setText(el, 'Nenhum ZIP encontrado na pasta Dados nem em Downloads.')
    })
    document.querySelectorAll('.setor-codigo, .setor-nome').forEach((el) => {
      if (!el.readOnly) el.readOnly = true
    })
    setText(document.getElementById('cadastro-form-hint'), 'Consulte os usuários cadastrados no servidor.')
  }

  window.addEventListener(
    'click',
    (event) => {
      const target = event.target instanceof Element ? event.target : null
      if (target && target.closest(hiddenControls + ', #btn-server-power')) {
        event.preventDefault()
        event.stopImmediatePropagation()
      }
    },
    true,
  )
  window.addEventListener(
    'submit',
    (event) => {
      const form = event.target
      if (!(form instanceof HTMLFormElement) || form.id !== 'form-audit-filters') {
        event.preventDefault()
        event.stopImmediatePropagation()
      }
    },
    true,
  )

  document.addEventListener('DOMContentLoaded', () => {
    setText(document.getElementById('tab-novo-cadastro'), 'Cadastrados')
    setText(document.getElementById('cadastro-form-hint'), 'Consulte os usuários cadastrados no servidor.')
    setText(document.querySelector('#stat-backup .stat-value'), 'Visualizar')
    setText(document.querySelector('#stat-backup .stat-sub'), 'somente visualização')
    const backup = document.getElementById('stat-backup')
    if (backup) backup.title = 'Visualizar backup'

    const backupHint = document.getElementById('backup-hub-hint')
    setText(backupHint, 'Somente visualização. O gerenciamento de backups é feito pelo administrador do servidor.')
    setText(document.querySelector('#modal-backup-title + .panel-desc'), 'Somente visualização')
    setText(
      document.querySelector('#modal-setores-hnmd .cadastrados-hint'),
      'Setores cadastrados no servidor.',
    )

    const backupActions = document.querySelector('.backup-hub-actions')
    if (backupActions) {
      const viewBackups = document.createElement('button')
      viewBackups.type = 'button'
      viewBackups.id = 'btn-view-backups'
      viewBackups.className = 'btn-action-block'
      viewBackups.innerHTML = '<strong>Ver backups salvos</strong><span>Lista de arquivos ZIP disponíveis</span>'
      viewBackups.addEventListener('click', () => void openCarregarDadosModal())
      backupActions.appendChild(viewBackups)
    }
    setText(document.getElementById('modal-carregar-dados-title'), 'Backups salvos')
    setText(document.getElementById('carregar-dados-hint'), 'ZIPs salvos na pasta Dados ou em Downloads.')
    document.querySelectorAll('.carregar-dados-actions [data-close-carregar-dados]').forEach((el) => setText(el, 'Fechar'))

    apply()
    let scheduled = false
    new MutationObserver(() => {
      if (scheduled) return
      scheduled = true
      requestAnimationFrame(() => {
        scheduled = false
        apply()
      })
    }).observe(document.body, {
      childList: true,
      subtree: true,
      attributes: true,
      attributeFilter: ['disabled', 'title'],
      characterData: true,
    })
  })
})()
