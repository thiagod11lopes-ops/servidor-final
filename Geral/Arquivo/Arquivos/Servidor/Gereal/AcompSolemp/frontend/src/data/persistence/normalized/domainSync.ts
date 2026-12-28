import type { NormalizedDomain } from '@/config/normalizedDataFlags'
import {
  isNormalizedDualWriteEnabled,
  isNormalizedReadEnabled,
} from '@/config/normalizedDataFlags'
import { getSupabaseClient } from '@/supabase/client'
import { getTenantId } from '@/services/tenantService'
import { fastSignature } from '@/utils/fastHash'
import {
  filterChangedRows,
  markRowTableLoaded,
  rememberRowIfAbsent,
  resetRowRevRegistry,
  saveRowsWithRev,
} from '@/data/persistence/normalized/rowRevSync'
import { clearSyncConflict, markSyncConflict } from '@/utils/syncConflictStatus'

type JsonRow = { id: string; data: unknown; pedido_id?: string; storage_path?: string }

/** Rede fechada: reconfirma no servidor mesmo sem mudança só a cada 5 min (rede de segurança). */
const FORCE_REWRITE_MS = 5 * 60_000
const lastConfirmedWrite = new Map<string, { sig: string; at: number }>()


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
  resetPlanilhasWriteGuards()
  for (const reset of guardResetHooks) reset()
}

const guardResetHooks = new Set<() => void>()

/** Outros módulos com assinaturas próprias (ex.: pedidos por linha) se limpam junto. */
export function registerGuardResetHook(hook: () => void): void {
  guardResetHooks.add(hook)
}

registerGuardResetHook(resetRowRevRegistry)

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
    // Gravação condicional por rev: só as linhas novas/alteradas; conflito => merge + nova tentativa.
    const changed = filterChangedRows(tenantId, table, rows)
    if (changed.length === 0) {
      guard.commit()
      return
    }
    const outcome = await saveRowsWithRev(
      tenantId,
      table,
      changed.map(({ id, data, ...extra }) => ({ id, data, extra })),
    )

    if (!outcome.unsupported) {
      if (outcome.merged.size > 0) {
        forgetUnchangedWriteGuard(`${tenantId}:${table}`)
        const { applyMergedRows } = await import('@/data/persistence/normalized/mergedRowsApply')
        await applyMergedRows(table, outcome.merged)
      }
      if (outcome.failed.size > 0) {
        const conflict = [...outcome.failed.values()].some((f) => f.conflict)
        const first = [...outcome.failed.values()][0]?.message ?? ''
        console.warn(`[AcompOPMS] dual-write ${domain}:`, first)
        if (conflict) markSyncConflict(table, first)
        // Sem confirmar: a próxima gravação tenta de novo o que falhou (o rascunho local permanece).
        return
      }
      clearSyncConflict(table)
      if (outcome.merged.size === 0) guard.commit()
      markDomainWritten(domain)
      return
    }

    // Servidor sem a migration de rev: caminho antigo (upsert sem condição).
    const client = getSupabaseClient()
    const { error } = await client.rpc('sync_domain_rows_from_appdata', {
      p_tenant_id: tenantId,
      p_table: table,
      p_rows: rows,
    })
    if (error) {
      if (options.required) throw new Error(error.message)
      console.warn(`[AcompOPMS] dual-write ${domain}:`, error.message)
    } else {
      guard.commit()
      markDomainWritten(domain)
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

/** Tamanho de página das leituras (o PostgREST do Supabase limita a resposta a `max_rows`, padrão 1000). */
export const READ_PAGE_SIZE = 1000

export interface PageResult<T> {
  data: T[] | null
  error: { message: string } | null
  count?: number | null
}

/**
 * Lê TODAS as linhas de uma consulta paginando com `.range()`.
 * Sem isso, tabelas com mais linhas que o `max_rows` do servidor voltam truncadas em silêncio.
 * A 1ª página pede `count` exato: se o servidor devolver páginas menores que o pedido
 * (max_rows menor que `pageSize`), continua até completar o total.
 */
export async function fetchAllRows<T>(
  fetchPage: (from: number, to: number, withCount: boolean) => PromiseLike<PageResult<T>>,
  pageSize: number = READ_PAGE_SIZE,
): Promise<{ rows: T[]; error: string | null }> {
  const rows: T[] = []
  let total: number | null = null
  for (let guard = 0; guard < 10_000; guard += 1) {
    const from = rows.length
    const { data, error, count } = await fetchPage(from, from + pageSize - 1, total === null)
    if (error) return { rows, error: error.message }
    const page = data ?? []
    if (total === null) total = typeof count === 'number' ? count : null
    rows.push(...page)
    if (page.length === 0) break
    if (total !== null ? rows.length >= total : page.length < pageSize) break
  }
  return { rows, error: null }
}

/**
 * Lê (paginado) as linhas de uma tabela normalizada com a versão (`rev`).
 * Registra rev + dados de cada linha como base das próximas gravações condicionais.
 * Servidor sem a coluna `rev` (migration não aplicada): lê sem versão e as gravações seguem sem condição.
 */
export async function fetchRowsWithRev<T extends { data: unknown }>(
  table: string,
  keyColumn: string,
  tenantId: string,
): Promise<{ rows: Array<T & { rev?: number }>; error: string | null }> {
  const client = getSupabaseClient()
  const select = async (columns: string) =>
    (await fetchAllRows<unknown>((from, to, withCount) =>
      client
        .from(table)
        .select(columns, withCount ? { count: 'exact' } : undefined)
        .eq('tenant_id', tenantId)
        .order(keyColumn)
        .range(from, to),
    )) as { rows: Array<T & { rev?: number }>; error: string | null }

  let result = await select(`${keyColumn}, data, rev`)
  if (result.error && /\brev\b/i.test(result.error)) {
    result = await select(`${keyColumn}, data`)
  }
  if (!result.error) {
    markRowTableLoaded(tenantId, table)
    for (const row of result.rows) {
      const id = String((row as Record<string, unknown>)[keyColumn] ?? '')
      if (id) rememberRowIfAbsent(tenantId, table, id, row.rev, row.data)
    }
  }
  return result
}

/** Lê linhas `data` de uma tabela normalizada (paginado). */
export async function readDomainRows<T>(
  domain: NormalizedDomain,
  table: string,
): Promise<T[] | null> {
  if (!isNormalizedReadEnabled(domain)) return null
  const tenantId = getTenantId()
  if (!tenantId) return null

  try {
    const { rows, error } = await fetchRowsWithRev<{ id: string; data: unknown }>(
      table,
      'id',
      tenantId,
    )
    if (error) {
      console.warn(`[AcompOPMS] read ${domain}:`, error)
      return null
    }
    return rows
      .map((row) => row.data as T)
      .filter((row) => row != null)
  } catch (error) {
    console.warn(`[AcompOPMS] read ${domain} indisponível:`, error)
    return null
  }
}