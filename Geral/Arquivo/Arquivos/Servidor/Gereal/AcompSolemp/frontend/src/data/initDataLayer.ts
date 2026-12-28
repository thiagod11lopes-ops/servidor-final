import {
  getActiveDataSourceLabel,
  useCloudAppDataSync,
  useSupabaseDataSource,
} from '@/config/dataSource'
import { getRepositories } from '@/data/repositories'
import {
  applyRemoteAppData,
  initAppData,
  replaceAppDataCache,
  seedAppDataCacheFromLocalCloudCache,
  setLocalSeedFactory,
} from '@/mocks/seed'
import { getProfileForCurrentUser } from '@/data/persistence/supabaseTenant'
import { hydrateLocalCacheFromSupabase } from '@/data/persistence/supabaseSync'
import { supabaseAuthAdapter } from '@/supabase/authAdapter'
import { setTenantId } from '@/services/tenantService'
import { STORAGE_KEYS, storageGet, storageRemove } from '@/storage/indexedDb'
import { clearCloudAppDataCache } from '@/data/persistence/cloudAppDataCache'
import { clearAllPlanilhasLivresBackups } from '@/utils/planilhasLivresBackup'
import { clearAllPlanilhaDrafts } from '@/utils/planilhaDraftStorage'
import type { AppData } from '@/types'

/**
 * Chaves que não podem ser SoT no navegador com servidor na rede.
 * CLOUD_APP_CACHE também é limpo antes da hidratação para o servidor prevalecer
 * após wipe/restore do Dashboard.
 */
const CLOUD_WIPE_KEYS = [
  STORAGE_KEYS.APP_DATA,
  STORAGE_KEYS.DEMO_APP_DATA,
  STORAGE_KEYS.FICTIONAL_BACKUP,
  STORAGE_KEYS.FICTIONAL_SNAPSHOT,
  STORAGE_KEYS.FICTIONAL_ACTIVE,
  STORAGE_KEYS.ENVIO_ANEXOS_DRAFT,
] as const

function wipeBrowserDomainCaches(): void {
  for (const key of CLOUD_WIPE_KEYS) {
    storageRemove(key)
  }
  clearAllPlanilhasLivresBackups()
  clearAllPlanilhaDrafts()
}

/** Apaga restos locais da demonstração e do preenchimento fictício. */
function discardDemoAndFictionalLocalData(): void {
  const fictionalWasActive = storageGet(STORAGE_KEYS.FICTIONAL_ACTIVE) === '1'
  const backupRaw = storageGet(STORAGE_KEYS.FICTIONAL_BACKUP)
  const realStored = storageGet(STORAGE_KEYS.APP_DATA)

  // Sem servidor, o seed fictício guardava os dados reais no backup.
  // Só restaura se o armazenamento real estiver vazio, para não sobrescrever dados atuais.
  if (!useCloudAppDataSync() && fictionalWasActive && backupRaw && !realStored) {
    try {
      replaceAppDataCache(JSON.parse(backupRaw) as AppData)
    } catch {
      // Backup ilegível: segue com o armazenamento real que existir.
    }
  }

  storageRemove(STORAGE_KEYS.FICTIONAL_ACTIVE)
  storageRemove(STORAGE_KEYS.FICTIONAL_SNAPSHOT)
  storageRemove(STORAGE_KEYS.FICTIONAL_BACKUP)
  storageRemove(STORAGE_KEYS.DEMO_APP_DATA)
  storageRemove(STORAGE_KEYS.AUTH_DEMO_MODE)
  if (typeof sessionStorage !== 'undefined') {
    sessionStorage.removeItem(STORAGE_KEYS.AUTH_DEMO_MODE)
    sessionStorage.removeItem('acomp:auth-demo-guest')
  }
}

export async function initDataLayer(): Promise<void> {
  discardDemoAndFictionalLocalData()

  if (!useCloudAppDataSync()) {
    const { generateSeedData } = await import('@/mocks/localSeedData')
    setLocalSeedFactory(generateSeedData)
    initAppData()
    if (import.meta.env.DEV) {
      console.info(`[AcompOPMS] Fonte de dados: ${getActiveDataSourceLabel()}`)
    }
    return
  }

  // Servidor na rede: limpa resíduos SoT locais.
  wipeBrowserDomainCaches()
  initAppData()

  try {
    await supabaseAuthAdapter.waitForAuthReady()
    const profile = await getProfileForCurrentUser()
    if (profile) {
      setTenantId(profile.tenant_id)

      // 1) Servidor primeiro (SoT). Não deixar espelho IndexedDB oco pintar a UI.
      const hydrated = await hydrateLocalCacheFromSupabase((data: AppData) => {
        applyRemoteAppData(data)
      })

      // 2) Só usa espelho local se a hidratação falhou e o cache ainda tem conteúdo.
      if (!hydrated) {
        const seeded = seedAppDataCacheFromLocalCloudCache(profile.tenant_id)
        if (!seeded) {
          clearCloudAppDataCache()
        }
        if (import.meta.env.DEV) {
          console.warn('[AcompOPMS] Hidratação remota falhou; espelho local como fallback')
        }
      }
    }
  } catch (error) {
    console.warn('[AcompOPMS] Hidratação Supabase adiada:', error)
  }

  if (import.meta.env.DEV) {
    console.info(`[AcompOPMS] Fonte de dados: ${getActiveDataSourceLabel()}`)
  }
}

export { getRepositories }

export function loadAppDataSnapshot(): AppData {
  return getRepositories().appData.load()
}

export function saveAppDataSnapshot(data: AppData): void {
  getRepositories().appData.save(data)
}

export function reloadAppDataSnapshot(): AppData {
  return getRepositories().appData.reload()
}

export async function syncRemoteDataWhenAuthenticated(): Promise<boolean> {
  if (!useSupabaseDataSource()) return false
  const profile = await getProfileForCurrentUser()
  if (!profile) return false
  setTenantId(profile.tenant_id)
  const hydrated = await hydrateLocalCacheFromSupabase((data: AppData) => {
    applyRemoteAppData(data)
  })
  if (!hydrated) {
    seedAppDataCacheFromLocalCloudCache(profile.tenant_id)
  }
  return hydrated
}
