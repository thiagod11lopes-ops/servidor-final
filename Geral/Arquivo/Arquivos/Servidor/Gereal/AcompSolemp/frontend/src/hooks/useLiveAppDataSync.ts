import { useEffect, useRef } from 'react'
import { useQueryClient } from '@tanstack/react-query'
import { isCloudAppDataSync } from '@/config/dataSource'
import {
  applyRemoteAppData,
  subscribeAppDataChanged,
  type AppDataChange,
} from '@/mocks/seed'
import { loadAppDataFromSupabase } from '@/data/persistence/supabaseAppDataPersistence'
import { queryKeysForChangedFields } from '@/utils/liveQueryKeys'

// Alertas de estoque e indicadores do painel usam o conteúdo das planilhas.
const PLANILHA_QUERY_KEYS = ['notifications', 'dashboard'] as const

function invalidateLiveQueries(
  queryClient: ReturnType<typeof useQueryClient>,
  change?: AppDataChange & { changedFields?: readonly string[] },
): void {
  // Só as queries afetadas pelos campos que de fato mudaram (sem detalhe = todas).
  const keys =
    change?.tipo === 'planilha'
      ? PLANILHA_QUERY_KEYS
      : queryKeysForChangedFields(change?.changedFields)
  for (const key of keys) {
    void queryClient.invalidateQueries({ queryKey: [key] })
  }
}
/**
 * Mantém timelines/notificações sincronizadas quando planilha é enviada ou devolvida
 * (mesma aba, outras abas e outras sessões via Supabase Realtime + refresh no mount/foco).
 */
const FOCUS_HYDRATE_MIN_MS = 20_000
/** Mesmo com sequência contígua, força hidratação completa de tempos em tempos (rede de segurança). */
const FULL_HYDRATE_BACKSTOP_MS = 10 * 60_000

export function useLiveAppDataSync(): void {
  const queryClient = useQueryClient()
  const cloud = isCloudAppDataSync()
  const lastRemoteUpdatedAt = useRef<string | null>(null)
  const lastFocusHydrateAt = useRef(0)
  /** Última sequência vista por escritor (lacuna = evento realtime perdido => hidratação completa). */
  const lastSeqByWriter = useRef(new Map<string, number>())
  const lastFullHydrateAt = useRef(0)

  useEffect(() => {
    return subscribeAppDataChanged((change) => {
      invalidateLiveQueries(queryClient, change)
    })
  }, [queryClient])

  useEffect(() => {
    if (!cloud) return

    let unsubscribe: () => void = () => undefined
    let unsubscribeProcesso: (() => void) | undefined
    let cancelled = false

    const applyIfNewer = async (force = false, allowSameStamp = false) => {
      try {
        const now = Date.now()
        if (!force && now - lastFocusHydrateAt.current < FOCUS_HYDRATE_MIN_MS) {
          return
        }
        lastFocusHydrateAt.current = now

        if (!force) {
          // Foco/visibilidade: só 1 consulta de `updated_at`; baixa tudo apenas se mudou.
          const { refreshAppDataIfRemoteChanged } = await import(
            '@/data/persistence/supabaseSync'
          )
          await refreshAppDataIfRemoteChanged(0)
          return
        }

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
          (allowSameStamp
            ? snapshot.updatedAt < lastRemoteUpdatedAt.current
            : snapshot.updatedAt <= lastRemoteUpdatedAt.current)
        ) {
          return
        }
        if (!lastRemoteUpdatedAt.current || snapshot.updatedAt > lastRemoteUpdatedAt.current) {
          lastRemoteUpdatedAt.current = snapshot.updatedAt
        }
        lastFullHydrateAt.current = Date.now()
        const { noteRemoteAppStateSeen } = await import('@/data/persistence/supabaseSync')
        noteRemoteAppStateSeen(remoteMs)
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

    void import('@/data/persistence/supabaseSync').then(({ subscribeAppStateRealtime, subscribeProcessoRealtime }) => {
      if (cancelled) return
      unsubscribeProcesso = subscribeProcessoRealtime(() => {
        void applyIfNewer(true, true)
      })
      unsubscribe = subscribeAppStateRealtime((remote, updatedAtMs, meta) => {
        lastRemoteUpdatedAt.current = new Date(updatedAtMs).toISOString()

        // Hidrata só os domínios que o escritor informou ter alterado — se a sequência dele
        // estiver contígua (senão algum evento se perdeu) e houve hidratação completa recente.
        let onlyDomains: Set<string> | undefined
        if (meta) {
          const last = lastSeqByWriter.current.get(meta.writer)
          lastSeqByWriter.current.set(meta.writer, meta.seq)
          const recentFull = Date.now() - lastFullHydrateAt.current < FULL_HYDRATE_BACKSTOP_MS
          if (last !== undefined && meta.seq === last + 1 && recentFull) {
            onlyDomains = new Set(meta.domains)
          }
        }
        if (!onlyDomains) lastFullHydrateAt.current = Date.now()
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
            const { loadAppData } = await import('@/mocks/seed')
            const options = onlyDomains ? { onlyDomains, local: loadAppData() } : {}
            let hydrated
            try {
              hydrated = await hydrateAppDataFromCloudSnapshot(snapshot, options)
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
      unsubscribeProcesso?.()
      document.removeEventListener('visibilitychange', refreshWhenVisible)
      window.removeEventListener('focus', refreshWhenVisible)
    }
  }, [cloud, queryClient])
}
