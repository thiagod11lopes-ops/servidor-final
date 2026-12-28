import type { AppData, CredencialUsuario, TenantMeta } from '@/types'
import { getTenantId } from '@/services/tenantService'
import { getSupabaseClient } from '@/supabase/client'
import { markDomainWritten, unchangedWriteGuard } from '@/data/persistence/normalized/domainSync'
import { isNormalizedDualWriteEnabled, isNormalizedReadEnabled } from '@/config/normalizedDataFlags'

const KV_KEYS = ['credenciais', 'pedidosExcluidosIds', 'tenantMeta'] as const
type KvKey = (typeof KV_KEYS)[number]

function pickKvPayload(data: AppData): Partial<Record<KvKey, unknown>> {
  const out: Partial<Record<KvKey, unknown>> = {}
  if (data.credenciais && Object.keys(data.credenciais).length > 0) {
    out.credenciais = data.credenciais
  }
  if (data.pedidosExcluidosIds && data.pedidosExcluidosIds.length > 0) {
    out.pedidosExcluidosIds = data.pedidosExcluidosIds
  }
  if (data.tenantMeta) {
    out.tenantMeta = data.tenantMeta
  }
  return out
}

/** Espelha chaves pequenas (credenciais / excluídos / tenantMeta) em app_kv. */
export async function dualWriteAppKv(data: AppData): Promise<void> {
  if (!isNormalizedDualWriteEnabled('kv')) return
  const tenantId = getTenantId()
  if (!tenantId) return

  const payload = pickKvPayload(data)
  const rows = (Object.entries(payload) as [KvKey, unknown][]).map(([key, value]) => ({
    tenant_id: tenantId,
    key,
    data: value,
    updated_at: new Date().toISOString(),
  }))
  if (rows.length === 0) return

  // Só regrava se mudou desde a última gravação confirmada.
  const guard = unchangedWriteGuard(`${tenantId}:app_kv`, payload)
  if (guard.skip) return

  try {
    const client = getSupabaseClient()
    const { error } = await client.rpc('sync_app_kv_from_appdata', {
      p_tenant_id: tenantId,
      p_rows: rows.map((row) => ({ key: row.key, data: row.data })),
    })
    if (error) {
      console.warn('[AcompOPMS] dual-write app_kv:', error.message)
    } else {
      guard.commit()
      markDomainWritten('kv')
    }
  } catch (error) {
    console.warn('[AcompOPMS] dual-write app_kv indisponível:', error)
  }
}

/** Hidrata chaves de app_kv quando o blob veio vazio. */
export async function mergeAppKvFromNormalized(data: AppData): Promise<AppData> {
  if (!isNormalizedReadEnabled('kv')) return data
  const tenantId = getTenantId()
  if (!tenantId) return data

  try {
    const client = getSupabaseClient()
    const { data: rows, error } = await client
      .from('app_kv')
      .select('key, data')
      .eq('tenant_id', tenantId)
      .in('key', [...KV_KEYS])
    if (error) {
      console.warn('[AcompOPMS] read app_kv:', error.message)
      return data
    }
    if (!rows?.length) return data

    let next = data
    for (const row of rows) {
      const key = String(row.key ?? '') as KvKey
      const value = row.data
      if (!key || value == null) continue
      if (key === 'credenciais') {
        const local = next.credenciais ?? {}
        if (Object.keys(local).length === 0) {
          next = { ...next, credenciais: value as Record<string, CredencialUsuario> }
        }
      } else if (key === 'pedidosExcluidosIds') {
        const remote = Array.isArray(value) ? (value as string[]) : []
        const local = next.pedidosExcluidosIds ?? []
        if (remote.length && (!local.length || remote.length >= local.length)) {
          next = {
            ...next,
            pedidosExcluidosIds: [...new Set([...local, ...remote])],
          }
        }
      } else if (key === 'tenantMeta' && !next.tenantMeta) {
        next = { ...next, tenantMeta: value as TenantMeta }
      }
    }
    return next
  } catch (error) {
    console.warn('[AcompOPMS] read app_kv indisponível:', error)
    return data
  }
}
