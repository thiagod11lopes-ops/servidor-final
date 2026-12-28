import { getSupabaseClient } from '@/supabase/client'
import { jsonEqual, mergeJsonThreeWay } from '@/utils/planilhasLivresVersion'

/**
 * Gravação condicional (por `rev`) de linhas das tabelas normalizadas via RPC `save_rows_with_rev`.
 *
 * - Cada linha lida/gravada com sucesso fica no registro: `rev` do servidor + dados (base do merge de 3 vias).
 * - A gravação envia `base_rev`. Se outra estação gravou antes, o servidor devolve `conflict` com a versão
 *   atual: aqui ela é mesclada (campos que eu alterei prevalecem; o resto vem do servidor) e reenviada,
 *   no máximo `ROW_WRITE_MAX_ATTEMPTS` vezes. Persistindo o conflito, a linha vai para `failed`
 *   (o chamador não confirma nada e o rascunho local permanece).
 */

export const ROW_WRITE_MAX_ATTEMPTS = 3
/** Linhas por chamada ao RPC. */
const ROWS_BATCH = 200
/** Linhas iguais à base conhecida só são regravadas após este tempo (rede de segurança). */
export const ROW_REWRITE_AFTER_MS = 5 * 60_000

interface KnownRow {
  rev: number
  data: unknown
  at: number
}

const registry = new Map<string, KnownRow>()
const loadedTables = new Set<string>()

function rowKey(tenantId: string, table: string, id: string): string {
  return `${tenantId}|${table}|${id}`
}

function tableKey(tenantId: string, table: string): string {
  return `${tenantId}|${table}`
}

function toRev(value: unknown): number | undefined {
  const n = typeof value === 'string' ? Number(value) : value
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined
}

export function isMissingRpcError(message: string): boolean {
  return /could not find the function|does not exist|PGRST202/i.test(message)
}

/** Esquece revs/bases conhecidas (troca de tenant / wipe). */
export function resetRowRevRegistry(): void {
  registry.clear()
  loadedTables.clear()
}

/** Marca que a tabela foi lida por inteiro nesta sessão (linha ausente do registro => linha nova). */
export function markRowTableLoaded(tenantId: string, table: string): void {
  loadedTables.add(tableKey(tenantId, table))
}

/** Primeiro contato com a linha: a versão lida vira a base. Depois só avança ao gravar/mesclar. */
export function rememberRowIfAbsent(
  tenantId: string,
  table: string,
  id: string,
  rev: unknown,
  data: unknown,
): void {
  const n = toRev(rev)
  if (n === undefined) return
  const key = rowKey(tenantId, table, id)
  if (!registry.has(key)) registry.set(key, { rev: n, data, at: Date.now() })
}

function remember(tenantId: string, table: string, id: string, rev: number, data: unknown): void {
  registry.set(rowKey(tenantId, table, id), { rev, data, at: Date.now() })
}

/** Linha confirmada por outra RPC do servidor (ex.: advance_pedido_etapa): passa a ser a base conhecida. */
export function confirmRowFromServer(
  tenantId: string,
  table: string,
  id: string,
  rev: unknown,
  data: unknown,
): void {
  const n = toRev(rev)
  if (n !== undefined) remember(tenantId, table, id, n, data)
}

export function getKnownRow(tenantId: string, table: string, id: string): KnownRow | undefined {
  return registry.get(rowKey(tenantId, table, id))
}

/** Só as linhas novas ou diferentes da base conhecida (ou com base antiga demais). */
export function filterChangedRows<T extends { id: string; data: unknown }>(
  tenantId: string,
  table: string,
  rows: T[],
  now: number = Date.now(),
): T[] {
  return rows.filter((row) => {
    const known = registry.get(rowKey(tenantId, table, row.id))
    if (!known) return true
    if (now - known.at >= ROW_REWRITE_AFTER_MS) return true
    return !jsonEqual(known.data, row.data)
  })
}

export interface RowToSave {
  id: string
  data: unknown
  /** Campos extras da linha (ex.: pedido_id, storage_path de anexos). */
  extra?: Record<string, unknown>
}

export interface RowsWriteResult {
  /** Servidor não tem a RPC (migration de rev não aplicada): usar o caminho antigo. */
  unsupported: boolean
  /** Linhas confirmadas pelo servidor (id → dados finais gravados/adotados). */
  confirmed: Map<string, unknown>
  /** Linhas cujo conteúdo final difere do que o cliente tinha (merge ou adoção da versão do servidor). */
  merged: Map<string, unknown>
  /** Linhas não gravadas (id → motivo). `conflict` = conflito persistente. */
  failed: Map<string, { message: string; conflict: boolean }>
  /** Número de chamadas ao RPC (diagnóstico/testes). */
  calls: number
}

type SaveRow = {
  row_id?: string
  status?: string
  rev?: unknown
  data?: unknown
}

interface Pending {
  id: string
  extra?: Record<string, unknown>
  original: unknown
  local: unknown
  /** Força "linha nova" (base 0) — a linha foi excluída por outra estação. */
  forceNew?: boolean
}

export async function saveRowsWithRev(
  tenantId: string,
  table: string,
  rows: RowToSave[],
): Promise<RowsWriteResult> {
  const result: RowsWriteResult = {
    unsupported: false,
    confirmed: new Map(),
    merged: new Map(),
    failed: new Map(),
    calls: 0,
  }
  if (rows.length === 0) return result

  const client = getSupabaseClient()
  const tableLoaded = loadedTables.has(tableKey(tenantId, table))
  let pending: Pending[] = rows.map((row) => ({
    id: row.id,
    extra: row.extra,
    original: row.data,
    local: row.data,
  }))

  for (let attempt = 1; attempt <= ROW_WRITE_MAX_ATTEMPTS && pending.length > 0; attempt += 1) {
    const stillPending: Pending[] = []

    for (let from = 0; from < pending.length; from += ROWS_BATCH) {
      const batch = pending.slice(from, from + ROWS_BATCH)
      const payload = batch.map((item) => {
        const known = registry.get(rowKey(tenantId, table, item.id))
        const base = item.forceNew ? 0 : known ? known.rev : tableLoaded ? 0 : null
        return { ...(item.extra ?? {}), id: item.id, data: item.local, base_rev: base }
      })

      result.calls += 1
      const { data, error } = await client.rpc('save_rows_with_rev', {
        p_tenant_id: tenantId,
        p_table: table,
        p_rows: payload,
      })

      if (error) {
        if (isMissingRpcError(error.message)) {
          result.unsupported = true
          return result
        }
        for (const item of batch) result.failed.set(item.id, { message: error.message, conflict: false })
        continue
      }

      const byId = new Map<string, SaveRow>()
      for (const row of Array.isArray(data) ? (data as SaveRow[]) : []) {
        if (row?.row_id) byId.set(String(row.row_id), row)
      }

      for (const item of batch) {
        const res = byId.get(item.id)
        if (!res?.status) {
          result.failed.set(item.id, { message: 'Resposta inválida do servidor', conflict: false })
          continue
        }
        if (res.status === 'ok') {
          const rev = toRev(res.rev)
          if (rev !== undefined) remember(tenantId, table, item.id, rev, item.local)
          result.confirmed.set(item.id, item.local)
          if (item.local !== item.original) result.merged.set(item.id, item.local)
          continue
        }

        if (res.status === 'denied') {
          // Regra de perfil/clínica no servidor: não é conflito de versão (repetir não adianta).
          result.failed.set(item.id, {
            message: 'Sem permissão para gravar este registro com o seu perfil',
            conflict: false,
          })
          continue
        }

        // Conflito: outra estação gravou depois da versão que conheço.
        const theirsRev = toRev(res.rev) ?? 0
        if (res.data == null || theirsRev === 0) {
          // Linha excluída por outra estação: minha edição prevalece (recria como nova).
          item.forceNew = true
          stillPending.push(item)
          continue
        }
        const known = registry.get(rowKey(tenantId, table, item.id))
        const mergedData = mergeJsonThreeWay(known?.data, item.local, res.data)
        remember(tenantId, table, item.id, theirsRev, res.data)
        if (jsonEqual(mergedData, res.data)) {
          // Nada meu a acrescentar: adota a versão do servidor.
          result.confirmed.set(item.id, res.data)
          result.merged.set(item.id, res.data)
          continue
        }
        item.local = mergedData
        item.forceNew = false
        stillPending.push(item)
      }
    }

    pending = stillPending
  }

  for (const item of pending) {
    result.failed.set(item.id, {
      message: 'Conflito de versão persistente: outra estação alterou o mesmo registro',
      conflict: true,
    })
  }
  return result
}
