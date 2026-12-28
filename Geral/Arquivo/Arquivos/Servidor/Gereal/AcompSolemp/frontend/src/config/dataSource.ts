import { env, isSupabaseConfigured } from '@/config/env'
import { STORAGE_KEYS, storageRemove } from '@/storage/indexedDb'

/** Demonstração e dados fictícios foram removidos. O sistema usa só os dados reais. */
export function isDemoDataSession(): boolean {
  return false
}

/**
 * Remove flag legado de "acesso sem senha" (AUTH_OPEN_ACCESS).
 * O modo aberto foi desligado de vez — não há mais API para reativá-lo.
 */
export function clearLegacyOpenAccessFlag(): void {
  if (typeof window === 'undefined') return
  storageRemove(STORAGE_KEYS.AUTH_OPEN_ACCESS)
}

/** Super-admin personificando outro e-mail */
export function isImpersonationSession(): boolean {
  if (typeof window === 'undefined') return false
  return Boolean(sessionStorage.getItem(STORAGE_KEYS.AUTH_IMPERSONATION))
}

export function isSupabaseDataSource(): boolean {
  return env.isSupabase && isSupabaseConfigured()
}

/**
 * AppData no servidor (Supabase).
 * Com servidor configurado, IndexedDB NÃO é fonte de verdade —
 * pode existir só como cache read-through (CLOUD_APP_CACHE).
 * Demonstração isolada (/gestor/demo) usa store local próprio.
 */
export function isCloudAppDataSync(): boolean {
  return isSupabaseDataSource() && !isDemoDataSession()
}

export const useSupabaseDataSource = isSupabaseDataSource
export const useCloudAppDataSync = isCloudAppDataSync

/** AppData durável no IndexedDB como SoT — apenas demo ou instalação sem Supabase. */
export function usesIndexedDbAppData(): boolean {
  if (isDemoDataSession()) return true
  if (isSupabaseDataSource()) return false
  return true
}

export function getActiveDataSourceLabel(): string {
  if (isDemoDataSession()) return 'Demonstração (IndexedDB)'
  if (isSupabaseDataSource()) return 'Servidor (Supabase)'
  return 'Local (IndexedDB)'
}
