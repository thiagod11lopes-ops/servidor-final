import type { AppData, User, UserRole } from '@/types'

/** Chaves que só gestor/dono podem alterar no blob app_state. */
export const APP_STATE_ADMIN_ONLY_KEYS = [
  'tenantMeta',
  'credenciais',
  'workflowEtapas',
  'pedidosExcluidosIds',
  'systemWipeId',
  'systemWipeAt',
  'systemRestoreId',
  'systemRestoreAt',
] as const satisfies readonly (keyof AppData)[]

const PRIVILEGED_ROLES: UserRole[] = ['GESTOR', 'ADMINISTRADOR']

function isPrivilegedUser(user: User | null | undefined): boolean {
  if (!user) return false
  if (PRIVILEGED_ROLES.includes(user.perfil)) return true
  return (user.perfis ?? []).some((p) => PRIVILEGED_ROLES.includes(p))
}

/**
 * Une `usuarios` sem permitir que setor apague contas ou rebaixe gestor.
 * Espelha `merge_app_state_usuarios` do Postgres (defesa no fallback upsert).
 */
export function mergeAppStateUsuarios(
  existing: User[] | null | undefined,
  incoming: User[] | null | undefined,
): User[] {
  const prev = Array.isArray(existing) ? existing : []
  const next = Array.isArray(incoming) ? incoming : []
  if (!prev.length) return next
  if (!next.length) return prev

  const seen = new Set<string>()
  const out: User[] = []

  for (const incomingUser of next) {
    const id = String(incomingUser?.id || '').trim()
    if (!id) continue
    seen.add(id)
    const prevUser = prev.find((u) => u.id === id)
    if (!prevUser) {
      out.push(incomingUser)
      continue
    }
    if (isPrivilegedUser(prevUser)) {
      out.push({
        ...prevUser,
        nome: incomingUser.nome || prevUser.nome,
        posto: incomingUser.posto ?? prevUser.posto,
        email: incomingUser.email || prevUser.email,
        login: incomingUser.login || prevUser.login,
        setorNome: incomingUser.setorNome ?? prevUser.setorNome,
        ativo: prevUser.ativo !== false,
        perfil: prevUser.perfil,
        perfis: prevUser.perfis,
      })
      continue
    }
    out.push(incomingUser)
  }

  for (const prevUser of prev) {
    if (!prevUser?.id || seen.has(prevUser.id)) continue
    out.push(prevUser)
  }

  return out
}

/**
 * Aplica restrição por papel no payload antes de gravar.
 * Admin / primeiro estado: payload integral.
 * Setor: preserva chaves sensíveis do servidor e faz merge seguro de usuarios.
 */
export function mergeAppStatePayloadForRole(
  existing: AppData | null | undefined,
  incoming: AppData,
  isAdmin: boolean,
): AppData {
  if (isAdmin || !existing) return incoming

  const merged: AppData = { ...incoming }
  const mergedByKey = merged as unknown as Record<string, unknown>

  for (const key of APP_STATE_ADMIN_ONLY_KEYS) {
    if (Object.prototype.hasOwnProperty.call(existing, key)) {
      const value = existing[key]
      if (value !== undefined) {
        mergedByKey[key] = value
      }
    } else {
      delete mergedByKey[key]
    }
  }

  merged.usuarios = mergeAppStateUsuarios(existing.usuarios, incoming.usuarios)
  return merged
}

export function isAppStateAdminPerfil(perfil: string | null | undefined): boolean {
  const p = String(perfil || '')
    .trim()
    .toUpperCase()
  return p === 'GESTOR' || p === 'ADMINISTRADOR'
}
