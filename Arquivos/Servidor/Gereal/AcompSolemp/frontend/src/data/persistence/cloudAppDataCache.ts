/**
 * Cache local (IndexedDB) do AppData quando a fonte de verdade é o Supabase.
 * - Acelera F5 / troca de aba (mostra snapshot recente na hora)
 * - Nunca substitui o servidor como SoT
 * - Sempre amarrado ao tenantId
 */
import type { AppData } from '@/types'
import { STORAGE_KEYS, storageGet, storageRemove, storageSet } from '@/storage/indexedDb'
import { stripAnexoBase64FromAppData } from '@/data/persistence/appDataAnexoSanitize'
import { APP_DATA_SEED_VERSION } from '@/data/persistence/types'

export interface CloudAppDataCacheEnvelope {
  format: 'acomp-cloud-cache-v1'
  tenantId: string
  updatedAt: string
  version: string
  data: AppData
}

function parseEnvelope(raw: string | null): CloudAppDataCacheEnvelope | null {
  if (!raw) return null
  try {
    const obj = JSON.parse(raw) as CloudAppDataCacheEnvelope
    if (obj?.format !== 'acomp-cloud-cache-v1') return null
    if (!obj.tenantId || !obj.data || typeof obj.data !== 'object') return null
    return obj
  } catch {
    return null
  }
}

/** Lê cache válido para o tenant (sync via memória do IndexedDB). */
export function readCloudAppDataCache(tenantId: string | null | undefined): CloudAppDataCacheEnvelope | null {
  if (!tenantId) return null
  const env = parseEnvelope(storageGet(STORAGE_KEYS.CLOUD_APP_CACHE))
  if (!env) return null
  if (env.tenantId !== tenantId) return null
  return env
}

/** Grava espelho local (sem base64) após sync com o servidor. */
export function writeCloudAppDataCache(
  tenantId: string | null | undefined,
  data: AppData,
  updatedAt: string = new Date().toISOString(),
): void {
  if (!tenantId) return
  // Uma gravação direta substitui qualquer espelho agendado (que seria mais antigo).
  cancelScheduledCloudCacheWrite()
  try {
    const leve = stripAnexoBase64FromAppData(data)
    const envelope: CloudAppDataCacheEnvelope = {
      format: 'acomp-cloud-cache-v1',
      tenantId,
      updatedAt,
      version: APP_DATA_SEED_VERSION,
      data: leve,
    }
    storageSet(STORAGE_KEYS.CLOUD_APP_CACHE, JSON.stringify(envelope))
  } catch (error) {
    console.warn('[AcompOPMS] falha ao gravar cache local cloud:', error)
  }
}

export function clearCloudAppDataCache(): void {
  cancelScheduledCloudCacheWrite()
  storageRemove(STORAGE_KEYS.CLOUD_APP_CACHE)
}

/** Espelho do IndexedDB com debounce: edições em rajada gravam (strip + stringify) uma única vez. */
const CLOUD_CACHE_DEBOUNCE_MS = 1_500
let scheduledCacheWrite: { tenantId: string; data: AppData } | null = null
let scheduledCacheTimer: ReturnType<typeof setTimeout> | null = null

function cancelScheduledCloudCacheWrite(): void {
  scheduledCacheWrite = null
  if (scheduledCacheTimer) {
    clearTimeout(scheduledCacheTimer)
    scheduledCacheTimer = null
  }
}

/** Grava agora o espelho agendado (ex.: ao fechar/ocultar a aba). */
export function flushScheduledCloudAppDataCache(): void {
  const pending = scheduledCacheWrite
  if (!pending) return
  writeCloudAppDataCache(pending.tenantId, pending.data) // também cancela o agendamento
}

/** Agenda o espelho local; só a última versão da rajada é gravada. */
export function scheduleCloudAppDataCacheWrite(
  tenantId: string | null | undefined,
  data: AppData,
): void {
  if (!tenantId) return
  scheduledCacheWrite = { tenantId, data }
  if (scheduledCacheTimer) clearTimeout(scheduledCacheTimer)
  scheduledCacheTimer = setTimeout(() => {
    scheduledCacheTimer = null
    flushScheduledCloudAppDataCache()
  }, CLOUD_CACHE_DEBOUNCE_MS)
}

if (typeof window !== 'undefined') {
  window.addEventListener('pagehide', flushScheduledCloudAppDataCache)
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'hidden') flushScheduledCloudAppDataCache()
  })
}
