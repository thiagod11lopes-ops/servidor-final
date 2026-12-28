import { isDemoDataSession } from '@/config/dataSource'
import { getTenantId, setTenantId } from '@/services/tenantService'

/**
 * Garante `tenantId` antes de gravar na nuvem.
 * Usuários HNMD às vezes entram sem `setTenantId` (perfil/sessão ainda carregando);
 * tenta resolver pelo perfil do Auth algumas vezes antes de desistir.
 */
export async function ensureTenantIdForSync(
  attempts = 5,
  delayMs = 400,
): Promise<string | null> {
  // Demonstração roda só no IndexedDB local: não precisa (nem deve) resolver tenant na rede.
  if (isDemoDataSession()) return null

  const current = getTenantId()
  if (current) return current

  for (let i = 0; i < attempts; i++) {
    try {
      const { getProfileForCurrentUser } = await import('@/data/persistence/supabaseTenant')
      const profile = await getProfileForCurrentUser()
      if (profile?.tenant_id) {
        setTenantId(profile.tenant_id)
        return profile.tenant_id
      }
    } catch {
      // sessão/perfil ainda não prontos — tenta de novo.
    }
    if (i < attempts - 1) {
      await new Promise((resolve) => setTimeout(resolve, delayMs))
    }
  }
  return getTenantId()
}
