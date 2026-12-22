import type { NormalizedDomain } from '@/config/normalizedDataFlags'
import {
  isNormalizedDualWriteEnabled,
  isNormalizedReadEnabled,
} from '@/config/normalizedDataFlags'
import { getSupabaseClient } from '@/supabase/client'
import { getTenantId } from '@/services/tenantService'

type JsonRow = { id: string; data: unknown; pedido_id?: string }

/** Rede fechada: reconfirma no servidor mesmo sem mudança só a cada 5 min (rede de segurança). */
const FORCE_REWRITE_MS = 5 * 60_000
const lastConfirmedWrite = new Map<string, { sig: string; at: number }>()

function fastSignature(text: string): string {
  let hash = 2166136261
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return `${text.length}:${hash >>> 0}`
}

/**
 * Evita regravar no servidor um domínio que não mudou desde a última gravação CONFIRMADA.
 * `commit()` só deve ser chamado depois de o servidor confirmar (sem erro).
 */
export function unchangedWriteGuard(
  key: string,
  payload: unknown,
): { skip: boolean; commit: () => void } {
  let sig = ''
  try {
    sig = fastSignature(JSON.stringify(payload))
  } catch {
    return { skip: false, commit: () => undefined }
  }
  const prev = lastConfirmedWrite.get(key)
  const skip = Boolean(prev && prev.sig === sig && Date.now() - prev.at < FORCE_REWRITE_MS)
  return {
    skip,
    commit: () => {
      lastConfirmedWrite.set(key, { sig, at: Date.now() })
    },
  }
}

/**
 * Domínios gravados (e confirmados) no servidor desde o último app_state enviado.
 * Vai como dica (`syncMeta.domains`) no blob: outras estações hidratam só esses domínios.
 */
const writtenDomains = new Set<string>()

export function markDomainWritten(domain: string): void {
  writtenDomains.add(domain)
}

export function peekWrittenDomains(): string[] {
  return [...writtenDomains]
}

/** Remove os domínios já informados num app_state enviado com sucesso. */
export function consumeWrittenDomains(sent: readonly string[]): void {
  for (const domain of sent) writtenDomains.delete(domain)
}

/** Esquece a assinatura de uma chave (ex.: linha excluída no servidor) para a próxima gravação não ser pulada. */
export function forgetUnchangedWriteGuard(key: string): void {
  lastConfirmedWrite.delete(key)
}

/** Esquece as assinaturas (ex.: troca de tenant / wipe) para forçar regravação completa. */
export function resetUnchangedWriteGuards(): void {
  lastConfirmedWrite.clear()
}

/**
 * Dual-write genérico via RPC `sync_domain_rows_from_appdata`.
 * Falhas são só warn — o monolito continua sendo a fonte de verdade até o cutover.
 */
export async function dualWriteDomainRows(
  domain: NormalizedDomain,
  table: string,
  rows: JsonRow[],
): Promise<void> {
  if (!isNormalizedDualWriteEnabled(domain)) return
  const tenantId = getTenantId()
  if (!tenantId) return

  // Só regrava o que mudou desde a última gravação confirmada.
  const guard = unchangedWriteGuard(`${tenantId}:${table}`, rows)
  if (guard.skip) return

  try {
    const client = getSupabaseClient()
    const { error } = await client.rpc('sync_domain_rows_from_appdata', {
      p_tenant_id: tenantId,
      p_table: table,
      p_rows: rows,
    })
    if (error) {
      console.warn(`[AcompOPMS] dual-write ${domain}:`, error.message)
    } else {
      guard.commit()
      markDomainWritten(domain)
    }
  } catch (error) {
    console.warn(`[AcompOPMS] dual-write ${domain} indisponível:`, error)
  }
}

/** Lê linhas `data` de uma tabela normalizada. */
export async function readDomainRows<T>(
  domain: NormalizedDomain,
  table: string,
): Promise<T[] | null> {
  if (!isNormalizedReadEnabled(domain)) return null
  const tenantId = getTenantId()
  if (!tenantId) return null

  try {
    const client = getSupabaseClient()
    const { data, error } = await client
      .from(table)
      .select('id, data')
      .eq('tenant_id', tenantId)
    if (error) {
      console.warn(`[AcompOPMS] read ${domain}:`, error.message)
      return null
    }
    return (data ?? [])
      .map((row) => row.data as T)
      .filter((row) => row != null)
  } catch (error) {
    console.warn(`[AcompOPMS] read ${domain} indisponível:`, error)
    return null
  }
}
