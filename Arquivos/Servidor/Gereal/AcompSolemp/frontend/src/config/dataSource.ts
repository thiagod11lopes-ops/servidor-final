import { env, isSupabaseConfigured } from '@/config/env'
import { STORAGE_KEYS, storageRemove } from '@/storage/indexedDb'
import { getAppRoutePath, isDemoRoutePath } from '@/utils/portalPaths'

/** Sessão de demonstração (/gestor/demo/*) — dados locais isolados da nuvem */
export function isDemoDataSession(): boolean {
  if (typeof window === 'undefined') return false
  return isDemoRoutePath(getAppRoutePath())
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

export function useSupabaseDataSource(): boolean {
  return env.isSupabase && isSupabaseConfigured()
}

/**
 * AppData no servidor (Supabase).
 * Com servidor configurado, IndexedDB NÃO é fonte de verdade —
 * pode existir só como cache read-through (CLOUD_APP_CACHE).
 * Demonstração isolada (/gestor/demo) usa store local próprio.
 */
export function useCloudAppDataSync(): boolean {
  return useSupabaseDataSource() && !isDemoDataSession()
}

/** AppData durável no IndexedDB como SoT — apenas demo ou instalação sem Supabase. */
export function usesIndexedDbAppData(): boolean {
  if (isDemoDataSession()) return true
  if (useSupabaseDataSource()) return false
  return true
}

export function getActiveDataSourceLabel(): string {
  if (isDemoDataSession()) return 'Demonstração (IndexedDB)'
  if (useSupabaseDataSource()) return 'Servidor (Supabase)'
  return 'Local (IndexedDB)'
}
