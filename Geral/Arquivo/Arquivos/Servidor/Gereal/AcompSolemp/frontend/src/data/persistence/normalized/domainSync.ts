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

const planilhasConfirmadas = new Map<string, { conteudo: string; at: number }>()
let planilhasGeneration = 0

export function getPlanilhasWriteGeneration(): number {
  return planilhasGeneration
}

export function planilhaJaConfirmada(key: string, conteudo: string): boolean {
  const prev = planilhasConfirmadas.get(key)
  return Boolean(prev && prev.conteudo === conteudo && Date.now() - prev.at < FORCE_REWRITE_MS)
}

export function confirmarPlanilha(key: string, conteudo: string, generation: number): void {
  if (generation !== planilhasGeneration) return
  planilhasConfirmadas.set(key, { conteudo, at: Date.now() })
}

export function esquecerPlanilha(key: string): void {
  planilhasConfirmadas.delete(key)
}

export function listarPlanilhasConfirmadas(prefix: string): string[] {
  return [...planilhasConfirmadas.keys()].filter((key) => key.startsWith(prefix))
}

export function getPlanilhaConfirmada(key: string): string | undefined {
  return planilhasConfirmadas.get(key)?.conteudo
}

export function resetPlanilhasWriteGuards(): void {
  planilhasGeneration += 1
  planilhasConfirmadas.clear()
}

/** Esquece as assinaturas (ex.: troca de tenant / wipe) para forçar regravação completa. */
export function resetUnchangedWriteGuards(): void {
  lastConfirmedWrite.clear()
  resetPlanilhasWriteGuards()
}

/**
 * Dual-write genérico via RPC `sync_domain_rows_from_appdata`.
 * Sem `required`, falhas são só warn. Com `required`, a falha interrompe o salvamento
 * e a linha precisa existir na tabela depois da gravação.
 */
export async function dualWriteDomainRows(
  domain: NormalizedDomain,
  table: string,
  rows: JsonRow[],
  options: { required?: boolean; missingMessage?: string } = {},
): Promise<void> {
  if (!isNormalizedDualWriteEnabled(domain)) return
  const tenantId = getTenantId()
  if (!tenantId) return

  // Só regrava o que mudou desde a última gravação confirmada.
  const guard = unchangedWriteGuard(`${tenantId}:${table}`, rows)
  if (guard.skip) return

  const client = getSupabaseClient()
  try {
    const { error } = await client.rpc('sync_domain_rows_from_appdata', {
      p_tenant_id: tenantId,
      p_table: table,
      p_rows: rows,
    })
    if (error) {
      if (options.required) throw new Error(error.message)
      console.warn(`[AcompOPMS] dual-write ${domain}:`, error.message)
      return
    }
  } catch (error) {
    if (options.required) {
      throw error instanceof Error ? error : new Error(`Falha ao gravar ${table} no servidor.`)
    }
    console.warn(`[AcompOPMS] dual-write ${domain} indisponível:`, error)
    return
  }

  if (options.required && rows.length > 0) {
    const ids = rows.map((row) => row.id).filter(Boolean)
    const presentes = new Set<string>()
    for (let i = 0; i < ids.length; i += 80) {
      const fatia = ids.slice(i, i + 80)
      const { data, error } = await client
        .from(table)
        .select('id')
        .eq('tenant_id', tenantId)
        .in('id', fatia)
      if (error) throw new Error(error.message)
      for (const row of data ?? []) presentes.add(String(row.id))
    }
    if (ids.some((id) => !presentes.has(id))) {
      throw new Error(options.missingMessage || `${table} não gravado no servidor.`)
    }
  }
  guard.commit()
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
