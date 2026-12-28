/* Service worker mínimo — ajuda o Chrome a oferecer instalação PWA.
 * Não intercepta API/Auth/REST (evita quebrar health-check e login).
 * Navegação vai sempre à rede. Se a rede falhar, não devolve o HTML antigo. */
const CACHE = 'acompopms-shell-v3'
const OFFLINE_HTML = `<!DOCTYPE html>
<html lang="pt-BR">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>AcompOPMS</title>
</head>
<body>
  <p>Sem conexão com o servidor. A página antiga não foi reaberta. Tente de novo quando a rede voltar.</p>
</body>
</html>`

self.addEventListener('install', (event) => {
  event.waitUntil(
    (async () => {
      try {
        const cache = await caches.open(CACHE)
        await cache.addAll(['/manifest.webmanifest'])
      } catch {
        // Certificado local / rede: não impedir ativação do SW.
      }
      await self.skipWaiting()
    })(),
  )
})

self.addEventListener('activate', (event) => {
  event.waitUntil(
    caches
      .keys()
      .then((keys) => Promise.all(keys.filter((key) => key !== CACHE).map((key) => caches.delete(key))))
      .then(() => self.clients.claim()),
  )
})

self.addEventListener('fetch', (event) => {
  const { request } = event
  if (request.method !== 'GET') return
  if (request.mode !== 'navigate') return
  if (new URL(request.url).pathname.startsWith('/painel-servidor/')) return

  event.respondWith(
    fetch(request).catch(
      () =>
        new Response(OFFLINE_HTML, {
          status: 503,
          headers: { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' },
        }),
    ),
  )
})
