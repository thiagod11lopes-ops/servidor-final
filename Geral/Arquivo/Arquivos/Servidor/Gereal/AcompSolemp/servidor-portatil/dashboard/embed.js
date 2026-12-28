/* Painel do servidor com acesso total do Admin, embutido no portal. */
;(function () {
  const base = '/painel-servidor'
  const nativeFetch = window.fetch.bind(window)
  const nativeOpen = window.open.bind(window)

  function mapUrl(value) {
    const url = new URL(String(value), window.location.href)
    if (url.origin !== window.location.origin) return null
    if (url.pathname.startsWith('/api/') || url.pathname === '/login.html') {
      url.pathname = base + url.pathname
      return url.pathname + url.search + url.hash
    }
    return null
  }

  window.fetch = async function (input, init) {
    const request = input instanceof Request ? input : null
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

  const style = document.createElement('style')
  style.textContent = '#btn-logout { display: none !important; }'
  document.head.appendChild(style)
})()
