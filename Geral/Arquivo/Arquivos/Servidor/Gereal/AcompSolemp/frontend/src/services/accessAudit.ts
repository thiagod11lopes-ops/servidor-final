import { getSupabaseClient } from '@/supabase/client'
import { isSupabaseDataSource } from '@/config/dataSource'
import {
  authEmailToHnmd,
  hnmdToAuthEmail,
  isHnmdCodigo,
  normalizeHnmdCodigo,
  resolveLoginToHnmdCodigo,
} from '@/utils/hnmdCodigo'

export type AccessAuditEvent =
  | 'login_ok'
  | 'login_fail'
  | 'logout'
  | 'password_change'
  | 'user_register'
  | 'user_remove'

export type AccessAuditPayload = {
  event: AccessAuditEvent
  codigo?: string
  setorNome?: string
  pessoaNome?: string
  authEmail?: string
  userId?: string | null
  success?: boolean
  detail?: string
}

function resolveCodigo(raw?: string, authEmail?: string): string {
  const fromRaw = raw?.trim() ? normalizeHnmdCodigo(raw) || (isHnmdCodigo(raw) ? raw.trim().toUpperCase() : '') : ''
  if (fromRaw) return fromRaw
  if (authEmail) {
    try {
      return authEmailToHnmd(authEmail) || ''
    } catch {
      return ''
    }
  }
  return ''
}

async function insertViaRest(payload: Record<string, unknown>): Promise<boolean> {
  try {
    const client = getSupabaseClient()
    const { error } = await client.from('access_audit_log').insert(payload)
    if (error) throw error
    return true
  } catch {
    return false
  }
}

async function insertViaDashboardApi(payload: AccessAuditPayload): Promise<boolean> {
  try {
    const { data } = await getSupabaseClient().auth.getSession()
    const token = data.session?.access_token
    // Falha de login acontece antes da sessão. Os outros eventos continuam exigindo token.
    if (!token && payload.event !== 'login_fail') return false
    const headers: Record<string, string> = { 'Content-Type': 'application/json' }
    if (token) headers.Authorization = `Bearer ${token}`
    const res = await fetch('/api/audit-access', {
      method: 'POST',
      headers,
      body: JSON.stringify({
        event: payload.event,
        codigo: payload.codigo || '',
        setorNome: payload.setorNome || '',
        pessoaNome: payload.pessoaNome || '',
        authEmail: payload.authEmail || '',
        userId: payload.userId || '',
        success: payload.success !== false,
        detail: payload.detail || '',
        userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : '',
      }),
    })
    return res.ok
  } catch {
    return false
  }
}

/** Grava evento de auditoria sem bloquear o fluxo de login/logout. */
export async function recordAccessAudit(payload: AccessAuditPayload): Promise<void> {
  if (!isSupabaseDataSource()) return

  let codigo = resolveCodigo(payload.codigo, payload.authEmail)
  let authEmail = (payload.authEmail || '').trim()
  if (!authEmail && codigo) {
    try {
      authEmail = hnmdToAuthEmail(codigo)
    } catch {
      authEmail = ''
    }
  }
  if (!codigo && payload.codigo) {
    try {
      codigo = resolveLoginToHnmdCodigo(payload.codigo)
    } catch {
      codigo = payload.codigo.trim().toUpperCase()
    }
  }

  const row = {
    event: payload.event,
    codigo: codigo || '',
    setor_nome: (payload.setorNome || '').trim(),
    pessoa_nome: (payload.pessoaNome || '').trim(),
    auth_email: authEmail,
    user_id: payload.userId || null,
    success: payload.success !== false,
    detail: (payload.detail || '').trim().slice(0, 400),
    user_agent: typeof navigator !== 'undefined' ? navigator.userAgent.slice(0, 400) : null,
  }

  const ok = await insertViaRest(row)
  if (!ok) {
    await insertViaDashboardApi({
      ...payload,
      codigo,
      authEmail,
      success: payload.success !== false,
    })
  }
}

export function auditCodigoFromLogin(login: string): string {
  try {
    return resolveLoginToHnmdCodigo(login)
  } catch {
    return login.trim().toUpperCase()
  }
}
