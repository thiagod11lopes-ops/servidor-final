import { useCloudAppDataSync } from '@/config/dataSource'
import {
  deserializeAppData,
  loadAppDataFromSupabase,
  saveAppDataToSupabase,
} from '@/data/persistence/supabaseAppDataPersistence'
import { APP_DATA_SEED_VERSION } from '@/data/persistence/types'
import type { AppData } from '@/types'
import { getTenantId } from '@/services/tenantService'
import { getSupabaseClient } from '@/supabase/client'
import { resetPlanilhasWriteGuards } from '@/data/persistence/normalized/domainSync'

let syncTimer: ReturnType<typeof setTimeout> | null = null
let pendingData: AppData | null = null
let pendingVersion = APP_DATA_SEED_VERSION
let flushPromise: Promise<void> | null = null
/** Marca o último flush local para o poll não aplicar snapshot mais antigo. */
let lastLocalFlushAtMs = 0
/** Momento da última mutação local (saveAppData) — bloqueia overwrite remoto prematuro. */
let lastLocalMutationAtMs = 0
/** Sequência monotônica dos schedules — descarta import() atrasado com snapshot velho. */
let latestScheduleSeq = 0
/** Invalida uploads em voo (ex.: seed fictício) para o restore real prevalecer. */
let writeEpoch = 0

function isFictionalDashboardSeedActive(): boolean {
  return false
}

export function getLastLocalAppDataFlushAtMs(): number {
  return lastLocalFlushAtMs
}

export function getLastLocalAppDataMutationAtMs(): number {
  return lastLocalMutationAtMs
}

/** True enquanto há upload local pendente ou em andamento. */
export function isLocalAppDataSyncInFlight(): boolean {
  return Boolean(flushPromise || syncTimer || pendingData)
}

/** True nos segundos após mutação/flush local — prioriza o fluxo da planilha. */
export function shouldPreferLocalAppData(graceMs = 12_000): boolean {
  if (isLocalAppDataSyncInFlight()) return true
  const localMark = Math.max(lastLocalFlushAtMs, lastLocalMutationAtMs)
  if (!localMark) return false
  return Date.now() - localMark < graceMs
}

/**
 * True quando o remoto não deve sobrescrever o estado local.
 * Cobre: snapshot mais antigo, flush em voo e janela de graça pós-mutação.
 */
export function shouldIgnoreRemoteAppData(remoteUpdatedAtMs: number): boolean {
  if (!Number.isFinite(remoteUpdatedAtMs)) return false
  // Nunca aplicar remoto enquanto ainda estamos gravando o estado local.
  if (isLocalAppDataSyncInFlight()) return true

  const localMark = Math.max(lastLocalFlushAtMs, lastLocalMutationAtMs)
  if (!localMark) return false

  // Janela ampla: sync antigo não pode apagar receber/enviar/pedido no fluxo.
  const GRACE_MS = 12_000
  if (Date.now() - localMark < GRACE_MS) {
    // Só aceita remoto claramente posterior ao flush (outro usuário / eco do próprio save).
    return remoteUpdatedAtMs <= localMark + 1_500
  }

  return remoteUpdatedAtMs < localMark - 2_000
}

/** Cancela sync pendente e invalida uploads em andamento do seed fictício. */
export function invalidateSupabaseAppDataSyncGeneration(): void {
  resetPlanilhasWriteGuards()
  writeEpoch += 1
  latestScheduleSeq += 1
  pendingData = null
  if (syncTimer) {
    clearTimeout(syncTimer)
    syncTimer = null
  }
}

export async function hydrateLocalCacheFromSupabase(
  apply: (data: AppData) => void,
): Promise<boolean> {
  if (!useCloudAppDataSync()) return false
  const tenantId = getTenantId()
  if (!tenantId) return false

  const snapshot = await loadAppDataFromSupabase(tenantId)
  if (!snapshot) return false

  const { hydrateAppDataFromCloudSnapshot } = await import(
    '@/data/persistence/normalized/hydrateNormalized'
  )
  const hydrated = await hydrateAppDataFromCloudSnapshot(snapshot)
  apply(hydrated)
  try {
    const { loadAppData } = await import('@/mocks/seed')
    const { regravarPedidosAusentesNoServidor } = await import(
      '@/data/persistence/normalized/pedidosSync'
    )
    await regravarPedidosAusentesNoServidor(loadAppData())
  } catch (error) {
    console.warn('[AcompOPMS] Pedidos locais ainda não estão no servidor:', error)
  }
  return true
}

export async function refreshAppDataFromCloud(): Promise<AppData | null> {
  const snapshot = await loadAppDataFromSupabase()
  if (!snapshot) return null
  const { hydrateAppDataFromCloudSnapshot } = await import(
    '@/data/persistence/normalized/hydrateNormalized'
  )
  return hydrateAppDataFromCloudSnapshot(snapshot)
}

/**
 * Agenda sync com a nuvem.
 * @param scheduleSeq sequência do persist local — schedules atrasados (import dinâmico) são ignorados.
 */
export function scheduleSupabaseAppDataSync(
  data: AppData,
  version: string = APP_DATA_SEED_VERSION,
  scheduleSeq?: number,
  adiarCopia = false,
): void {
  if (!useCloudAppDataSync()) return
  // Seed fictício do dashboard nunca sobe para o Supabase.
  if (isFictionalDashboardSeedActive()) return

  const seq = scheduleSeq ?? ++latestScheduleSeq
  if (seq < latestScheduleSeq) return
  latestScheduleSeq = seq
  lastLocalMutationAtMs = Date.now()
  // A planilha substitui objetos no cache; a cópia isolada é feita somente no envio.
  if (adiarCopia) {
    pendingData = data
  } else {
    // Clone profundo: evita que mutações/strip no cache alterem o snapshot pendente.
    try {
      pendingData = JSON.parse(JSON.stringify(data)) as AppData
    } catch {
      pendingData = data
    }
  }
  pendingVersion = version
  if (syncTimer) clearTimeout(syncTimer)
  // 400 ms: edições seguidas (planilha) viram um único upload; fluxos críticos chamam flush direto.
  syncTimer = setTimeout(() => {
    syncTimer = null
    void flushSupabaseAppDataSync()
  }, 400)
}

export async function flushSupabaseAppDataSync(): Promise<void> {
  if (!useCloudAppDataSync()) return
  if (isFictionalDashboardSeedActive()) {
    pendingData = null
    if (syncTimer) {
      clearTimeout(syncTimer)
      syncTimer = null
    }
    return
  }
  if (syncTimer) {
    clearTimeout(syncTimer)
    syncTimer = null
  }

  // Se já há upload em andamento, espera e em seguida envia o snapshot mais recente
  // (evita descartar anexos/planilha gravados enquanto o flush anterior ainda rodava).
  let waitedForInFlight = false
  if (flushPromise) {
    waitedForInFlight = true
    try {
      await flushPromise
    } catch {
      // Continua para tentar o pending/local atual.
    }
  }

  // Seed pode ter sido ativado enquanto aguardávamos um flush antigo.
  if (isFictionalDashboardSeedActive()) {
    pendingData = null
    return
  }

  // O upload que acabou de terminar já levou o estado mais recente (nenhuma mutação nova
  // agendou pendingData; se ele falhou, pendingData foi restaurado): não reenvia tudo de novo.
  if (waitedForInFlight && !pendingData) return

  // saveAppData agenda o sync via import() dinâmico — se flush rodar antes,
  // pendingData ainda é null e a gravação na nuvem era ignorada (1º cadastro sumia).
  if (!pendingData) {
    const { loadAppData, peekAppDataCache } = await import('@/mocks/seed')
    // A cópia isolada é feita abaixo, na borda do upload.
    pendingData = peekAppDataCache() ?? loadAppData()
    pendingVersion = APP_DATA_SEED_VERSION
  }

  const data = pendingData
  const version = pendingVersion
  pendingData = null
  const epoch = writeEpoch

  // Segundo clone na borda do upload (strip faz shallow copy de planilhasLivres).
  let dataToSave = data
  try {
    dataToSave = JSON.parse(JSON.stringify(data)) as AppData
  } catch {
    dataToSave = data
  }

  // Proteção: não sobrescrever restore/servidor rico com memória oca do navegador.
  try {
    const { appDataSubstanceScore, isHollowAppData, applyRemoteAppData } = await import(
      '@/mocks/seed'
    )
    const localScore = appDataSubstanceScore(dataToSave)
    if (isHollowAppData(dataToSave) || localScore < 8) {
      const remote = await refreshAppDataFromCloud()
      if (remote && appDataSubstanceScore(remote) > localScore) {
        console.warn(
          '[AcompOPMS] Upload oco bloqueado — servidor tem restore/dados mais ricos; reaplicando remoto.',
        )
        applyRemoteAppData(remote)
        return
      }
    }
  } catch (error) {
    console.warn('[AcompOPMS] Falha ao validar upload vs remoto:', error)
  }

  flushPromise = saveAppDataToSupabase(dataToSave, version)
    .then(() => {
      if (epoch !== writeEpoch) return
      lastLocalFlushAtMs = Date.now()
    })
    .catch((error) => {
      if (epoch === writeEpoch) {
        pendingData = data
        pendingVersion = version
      }
      throw error
    })
    .finally(() => {
      flushPromise = null
    })

  return flushPromise
}

// Fechar/recarregar a aba com upload pendente perderia o envio recém-feito: avisa o usuário.
if (typeof window !== 'undefined') {
  window.addEventListener('beforeunload', (event) => {
    if (!isLocalAppDataSyncInFlight()) return
    event.preventDefault()
    event.returnValue = ''
  })
}

/**
 * Envia ao servidor com novas tentativas (rede instável / servidor ocupado).
 * Resolve `true` quando sincronizou; `false` se esgotou as tentativas (o estado pendente é mantido).
 */
export async function flushSupabaseAppDataSyncWithRetry(
  retryDelaysMs: number[] = [800, 2_500, 6_000],
): Promise<boolean> {
  for (let attempt = 0; attempt <= retryDelaysMs.length; attempt += 1) {
    try {
      await flushSupabaseAppDataSync()
      return true
    } catch (error) {
      if (attempt === retryDelaysMs.length) {
        console.warn('[AcompOPMS] Sincronização com o servidor falhou após novas tentativas:', error)
        return false
      }
      await new Promise((resolve) => setTimeout(resolve, retryDelaysMs[attempt]))
    }
  }
  return false
}

/**
 * Escuta alterações de `app_state` no Supabase e aplica o payload remoto.
 * Necessário para que outro usuário (ex.: ordenador) veja envio/devolução na hora.
 */
export function subscribeAppStateRealtime(
  onRemote: (data: AppData, updatedAtMs: number) => void,
): () => void {
  if (!useCloudAppDataSync()) return () => undefined
  const tenantId = getTenantId()
  if (!tenantId) return () => undefined

  const client = getSupabaseClient()
  const channel = client
    .channel(`app_state:${tenantId}`)
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'app_state',
        filter: `tenant_id=eq.${tenantId}`,
      },
      (payload) => {
        const row = (payload.new ?? null) as {
          payload?: unknown
          version?: string
          updated_at?: string
        } | null
        if (!row?.payload) return
        try {
          const updatedAt = row.updated_at ?? new Date().toISOString()
          const updatedAtMs = Date.parse(updatedAt)
          const snapshot = {
            version: row.version ?? APP_DATA_SEED_VERSION,
            payload:
              typeof row.payload === 'string'
                ? row.payload
                : JSON.stringify(row.payload),
            updatedAt,
          }
          const remoteData = deserializeAppData(snapshot)
          // Wipe/restore global do Dashboard: nunca ignorar por janela de mutação local.
          const authority =
            remoteData && typeof remoteData === 'object'
              ? (remoteData as { systemWipeId?: string; systemRestoreId?: string })
              : null
          const wipeId = String(authority?.systemWipeId || '').trim()
          const restoreId = String(authority?.systemRestoreId || '').trim()
          if (!wipeId && !restoreId && shouldIgnoreRemoteAppData(updatedAtMs)) return
          onRemote(remoteData, updatedAtMs)
        } catch (error) {
          console.warn('[AcompOPMS] Falha ao aplicar app_state remoto', error)
        }
      },
    )
    .subscribe()

  return () => {
    void client.removeChannel(channel)
  }
}
