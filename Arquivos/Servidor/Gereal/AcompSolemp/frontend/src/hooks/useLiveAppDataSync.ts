import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { isCloudAppDataSync } from '@/config/dataSource'
import { applyRemoteAppData, subscribeAppDataChanged } from '@/mocks/seed'
import { loadAppDataFromSupabase } from '@/data/persistence/supabaseAppDataPersistence'

const LIVE_QUERY_KEYS = [
  'notifications',
  'pedidos',
  'pedido',
  'dashboard',
  'clinica-pedidos',
  'clinica-pedido',
  'ordenador-pedidos',
  'ordenador-pedido',
  'financeiro-pedidos',
  'financeiro-pedido',
  'financeiro-aguardando-empenho',
  'historico',
  'demo-pedidos',
  'demo-pedido',
  'demo-historico',
  'demo-workflow-etapas',
  'reversoes',
  'consumo-planilha',
  'processos-arquivados',
  'chat-unread',
  'chat-threads',
  'chat-messages',
  'usuarios',
  'clinicas',
] as const

function invalidateLiveQueries(queryClient: ReturnType<typeof useQueryClient>): void {
  for (const key of LIVE_QUERY_KEYS) {
    void queryClient.invalidateQueries({ queryKey: [key] })
  }
}

/**
 * Mantém timelines/notificações sincronizadas quando planilha é enviada ou devolvida
 * (mesma aba, outras abas e outras sessões via Supabase Realtime + refresh no mount/foco).
 */
const FOCUS_HYDRATE_MIN_MS = 20_000

export function useLiveAppDataSync(): void {
  const queryClient = useQueryClient()
  const cloud = isCloudAppDataSync()
  const lastRemoteUpdatedAt = useRef<string | null>(null)
  const lastFocusHydrateAt = useRef(0)

  useEffect(() => {
    return subscribeAppDataChanged(() => {
      invalidateLiveQueries(queryClient)
    })
  }, [queryClient])

  useEffect(() => {
    if (!cloud) return

    let unsubscribe: () => void = () => undefined
    let cancelled = false

    const applyIfNewer = async (force = false) => {
      try {
        const now = Date.now()
        if (!force && now - lastFocusHydrateAt.current < FOCUS_HYDRATE_MIN_MS) {
          return
        }
        lastFocusHydrateAt.current = now

        const snapshot = await loadAppDataFromSupabase()
        if (!snapshot || cancelled) return
        const { shouldIgnoreRemoteAppData } = await import(
          '@/data/persistence/supabaseSync'
        )
        const remoteMs = Date.parse(snapshot.updatedAt)
        // Snapshot antigo não pode apagar cadastro acabado de criar.
        if (shouldIgnoreRemoteAppData(remoteMs)) {
          return
        }
        if (
          lastRemoteUpdatedAt.current &&
          snapshot.updatedAt <= lastRemoteUpdatedAt.current
        ) {
          return
        }
        lastRemoteUpdatedAt.current = snapshot.updatedAt
        const { hydrateAppDataFromCloudSnapshot } = await import(
          '@/data/persistence/normalized/hydrateNormalized'
        )
        // applyRemoteAppData já notifica → invalidateLiveQueries via subscribeAppDataChanged
        applyRemoteAppData(await hydrateAppDataFromCloudSnapshot(snapshot))
      } catch {
        // Rede/realtime indisponível — próxima tentativa ao focar a aba ou remount.
      }
    }

    const refreshWhenVisible = () => {
      if (document.visibilityState !== 'visible') return
      void applyIfNewer(false)
    }

    void import('@/data/persistence/supabaseSync').then(({ subscribeAppStateRealtime }) => {
      if (cancelled) return
      unsubscribe = subscribeAppStateRealtime((remote, updatedAtMs) => {
        lastRemoteUpdatedAt.current = new Date(updatedAtMs).toISOString()
        // Blob stripa chat/pedidos/etc.: reidratar tabelas normalizadas antes de aplicar.
        void (async () => {
          try {
            const { APP_DATA_SEED_VERSION } = await import('@/data/persistence/types')
            const { hydrateAppDataFromCloudSnapshot } = await import(
              '@/data/persistence/normalized/hydrateNormalized'
            )
            const snapshot = {
              version: APP_DATA_SEED_VERSION,
              payload: JSON.stringify(remote),
              updatedAt: new Date(updatedAtMs).toISOString(),
            }
            let hydrated
            try {
              hydrated = await hydrateAppDataFromCloudSnapshot(snapshot)
            } catch {
              // Uma nova tentativa antes de recorrer ao fallback (falha transitória de rede).
              await new Promise((resolve) => setTimeout(resolve, 700))
              hydrated = await hydrateAppDataFromCloudSnapshot(snapshot)
            }
            applyRemoteAppData(hydrated)
          } catch {
            // Reidratação falhou (rede/tabela): o blob não traz pedidos, cadastros, chat etc.
            // Nunca aplicá-lo "cru" (esvaziaria as listas): mantém as listas locais desses
            // domínios e só atualiza o que o blob de fato carrega.
            try {
              const { loadAppData } = await import('@/mocks/seed')
              const { keepLocalNormalizedDomains } = await import(
                '@/data/persistence/normalized/stripFromBlob'
              )
              const kept = keepLocalNormalizedDomains(remote, loadAppData())
              try {
                const { mergePlanilhasLivresFromNormalized } = await import(
                  '@/data/persistence/normalized/planilhasLivresSync'
                )
                applyRemoteAppData(await mergePlanilhasLivresFromNormalized(kept))
              } catch {
                applyRemoteAppData(kept)
              }
            } catch {
              // Sem cache local utilizável: mantém a tela atual em vez de esvaziá-la.
            }
          }
          // Sem invalidate extra: applyRemoteAppData já dispara o invalidate via evento.
        })()
      })
    })

    // Hidratação inicial + sync ao voltar à aba (throttle — evita lentidão a cada foco).
    void applyIfNewer(true)
    document.addEventListener('visibilitychange', refreshWhenVisible)
    window.addEventListener('focus', refreshWhenVisible)

    return () => {
      cancelled = true
      unsubscribe()
      document.removeEventListener('visibilitychange', refreshWhenVisible)
      window.removeEventListener('focus', refreshWhenVisible)
    }
  }, [cloud, queryClient])
}
