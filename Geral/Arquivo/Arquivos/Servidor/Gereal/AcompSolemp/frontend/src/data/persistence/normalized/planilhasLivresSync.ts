import type { AppData, ClinicaPlanilhasLivresState } from '@/types'
import { isDemoDataSession } from '@/config/dataSource'
import { getTenantId } from '@/services/tenantService'
import { getSupabaseClient } from '@/supabase/client'
import { clinicaIdDoLoginAtual } from '@/data/persistence/normalized/clinicaIdLogada'
import {
  fetchAllRows,
  forgetUnchangedWriteGuard,
  markDomainWritten,
  unchangedWriteGuard,
} from '@/data/persistence/normalized/domainSync'
import {
  clearPlanilhasLivresBackupIfConfirmed,
  planilhasLivresContentScore,
} from '@/utils/planilhasLivresBackup'
import {
  jsonEqual,
  mergePlanilhasLivresStates,
  pickNewestPlanilhasState,
  isPlanilhaNewer,
} from '@/utils/planilhasLivresVersion'
import {
  errorMessage,
  markPlanilhaSyncFailed,
  markPlanilhaSyncOk,
} from '@/utils/planilhasSyncStatus'

/** Remove clínicas com planilha vazia — evita casca oca no blob apagar o SQL no F5. */
export function omitEmptyPlanilhasLivres(data: AppData): AppData {
  const map = data.planilhasLivres ?? {}
  const next: Record<string, ClinicaPlanilhasLivresState> = {}
  for (const [clinicaId, state] of Object.entries(map)) {
    if (!clinicaId || !state) continue
    if (planilhasLivresContentScore(state) <= 0) continue
    next[clinicaId] = state
  }
  return { ...data, planilhasLivres: next }
}

interface PlanilhaRow {
  clinica_id: string
  data: ClinicaPlanilhasLivresState
  /** Versão do servidor (coluna rev); ausente se a migration ainda não foi aplicada. */
  rev?: number
}

/** Última versão do servidor conhecida por clínica — base do merge de 3 vias. */
const serverSnapshots = new Map<string, { rev: number; state: ClinicaPlanilhasLivresState }>()

const MAX_WRITE_ATTEMPTS = 4

function snapshotKey(tenantId: string, clinicaId: string): string {
  return `${tenantId}|${clinicaId}`
}

function cloneState(state: ClinicaPlanilhasLivresState): ClinicaPlanilhasLivresState {
  return JSON.parse(JSON.stringify(state)) as ClinicaPlanilhasLivresState
}

function rememberServerSnapshot(
  tenantId: string,
  clinicaId: string,
  rev: number | undefined,
  state: ClinicaPlanilhasLivresState,
): void {
  if (typeof rev !== 'number' || !Number.isFinite(rev)) return
  serverSnapshots.set(snapshotKey(tenantId, clinicaId), { rev, state: cloneState(state) })
}

/** Esquece as versões conhecidas (troca de tenant / wipe). */
export function resetPlanilhasLivresServerSnapshots(): void {
  serverSnapshots.clear()
}

function isMissingRpcError(message: string): boolean {
  return /could not find the function|does not exist|PGRST202/i.test(message)
}

function toRev(value: unknown): number | undefined {
  const n = typeof value === 'string' ? Number(value) : value
  return typeof n === 'number' && Number.isFinite(n) ? n : undefined
}

/**
 * Lê planilhas do servidor. Com `clinicaId` busca só aquela clínica (RPC com parâmetro,
 * depois filtro no banco); sem ele, todas (paginado).
 */
async function readPlanilhasLivresRows(
  tenantId: string,
  clinicaId?: string,
): Promise<PlanilhaRow[]> {
  const client = getSupabaseClient()

  const toRows = (rows: unknown[]): PlanilhaRow[] => {
    const parsed = rows.map((row) => ({
      clinica_id: String((row as { clinica_id?: string }).clinica_id ?? ''),
      data: (row as { data?: ClinicaPlanilhasLivresState }).data as ClinicaPlanilhasLivresState,
      rev: toRev((row as { rev?: unknown }).rev),
    }))
    // Primeiro contato com a clínica: a versão lida vira a base. Depois disso a base só avança
    // ao mesclar/adotar/gravar (senão uma edição local ainda não enviada perderia a referência).
    for (const row of parsed) {
      if (row.clinica_id && row.data && !serverSnapshots.has(snapshotKey(tenantId, row.clinica_id))) {
        rememberServerSnapshot(tenantId, row.clinica_id, row.rev, row.data)
      }
    }
    return parsed
  }

  // Preferência: RPC security definer (robusto após F5). Uma clínica => RPC com parâmetro.
  const rpcName = clinicaId ? 'fetch_planilha_livre_for_clinica' : 'fetch_planilhas_livres_for_tenant'
  const { data: rpcRows, error: rpcError } = await client.rpc(
    rpcName,
    clinicaId ? { p_tenant_id: tenantId, p_clinica_id: clinicaId } : { p_tenant_id: tenantId },
  )
  if (!rpcError && Array.isArray(rpcRows)) return toRows(rpcRows)
  if (rpcError && !isMissingRpcError(rpcError.message)) {
    console.warn(`[AcompOPMS] RPC ${rpcName}:`, rpcError.message)
  }

  // Fallback: tabela (paginada; filtrada por clínica quando pedido).
  const selectTable = async (columns: string) => {
    const result = await fetchAllRows<unknown>((from, to, withCount) => {
      let query = client
        .from('planilhas_livres')
        .select(columns, withCount ? { count: 'exact' } : undefined)
        .eq('tenant_id', tenantId)
      if (clinicaId) query = query.eq('clinica_id', clinicaId)
      return query.order('clinica_id').range(from, to)
    })
    return result
  }

  const withRev = await selectTable('clinica_id, data, rev')
  if (!withRev.error) return toRows(withRev.rows)

  // Migration de rev ainda não aplicada: lê sem versão.
  const plain = await selectTable('clinica_id, data')
  if (plain.error) {
    console.warn('[AcompOPMS] read planilhas_livres:', plain.error)
    return []
  }
  return toRows(plain.rows)
}

export interface PlanilhasWriteResult {
  /** True quando toda clínica alterada foi confirmada pelo servidor. */
  ok: boolean
  /** Clínicas que falharam (id → mensagem). O backup local permanece. */
  failed: Record<string, string>
  /** Estados resultantes de merge com edição de outra estação (o cliente deve adotá-los). */
  merged: Record<string, ClinicaPlanilhasLivresState>
}

type SaveRpcRow = {
  result_status?: string
  result_rev?: unknown
  result_data?: ClinicaPlanilhasLivresState | null
}

let conditionalRpcMissing = false


type WriteOutcome =
  | { ok: true; state: ClinicaPlanilhasLivresState; changed: boolean }
  | { ok: false; message: string }

/** Grava uma clínica de forma condicional (rev); em conflito mescla com a versão do servidor e repete. */
async function writeClinicaConditional(
  tenantId: string,
  clinicaId: string,
  initial: ClinicaPlanilhasLivresState,
): Promise<WriteOutcome> {
  const client = getSupabaseClient()
  const key = snapshotKey(tenantId, clinicaId)
  let current = initial

  // Base desconhecida (ex.: nada lido ainda nesta sessão): busca a versão do servidor antes de gravar.
  if (!serverSnapshots.has(key)) {
    await readPlanilhasLivresRows(tenantId, clinicaId)
    const firstContact = serverSnapshots.get(key)
    // Sem base comum não há merge confiável: a cópia do servidor mais nova que a minha é adotada.
    if (firstContact && isPlanilhaNewer(firstContact.state, current)) {
      return { ok: true, state: firstContact.state, changed: true }
    }
  }

  for (let attempt = 0; attempt < MAX_WRITE_ATTEMPTS; attempt += 1) {
    const base = serverSnapshots.get(key)

    const { data, error } = await client.rpc('save_planilha_livre_for_clinica', {
      p_tenant_id: tenantId,
      p_clinica_id: clinicaId,
      p_data: current,
      p_base_rev: base?.rev ?? 0,
    })

    if (error) {
      if (isMissingRpcError(error.message)) {
        // Sem gravação direta na tabela (revogada no banco): a migration é obrigatória.
        conditionalRpcMissing = true
        return {
          ok: false,
          message: 'Servidor sem a RPC save_planilha_livre_for_clinica (aplique migration_planilhas_livres_rev.sql)',
        }
      }
      return { ok: false, message: error.message }
    }

    const row = (Array.isArray(data) ? data[0] : data) as SaveRpcRow | undefined
    if (!row?.result_status) return { ok: false, message: 'Resposta inválida do servidor' }

    if (row.result_status === 'ok') {
      rememberServerSnapshot(tenantId, clinicaId, toRev(row.result_rev), current)
      return { ok: true, state: current, changed: current !== initial }
    }

    // Conflito: outra estação gravou depois da versão que conheço.
    const theirs = row.result_data ?? null
    if (!theirs) {
      // Linha excluída por outra estação: minha edição prevalece (recria).
      serverSnapshots.delete(key)
      continue
    }
    const merged = mergePlanilhasLivresStates(base?.state, current, theirs)
    rememberServerSnapshot(tenantId, clinicaId, toRev(row.result_rev), theirs)
    if (jsonEqual(merged, theirs)) {
      // Nada meu a acrescentar: basta adotar a versão do servidor.
      return { ok: true, state: theirs, changed: true }
    }
    current = merged
  }

  return { ok: false, message: 'Conflito de versão persistente ao gravar a planilha' }
}

const PERFIS_PORTAL = new Set(['CLINICA', 'MEDICAMENTO', 'EMPENHADO'])

/** Só a clínica dona grava a planilha livre. Setor que reenvia o cache inteiro é recusado. */
async function clinicaIdDaPlanilhaLivre(
  client: ReturnType<typeof getSupabaseClient>,
): Promise<string | null | undefined> {
  const { data: sessionData } = await client.auth.getSession()
  const userId = sessionData.session?.user?.id
  if (!userId) return undefined
  const { data: profile } = await client
    .from('profiles')
    .select('perfil, app_user_id')
    .eq('id', userId)
    .maybeSingle()
  const perfil = String(profile?.perfil ?? '').toUpperCase()
  if (!PERFIS_PORTAL.has(perfil)) return null
  if (!profile?.app_user_id) return null
  return clinicaIdDoLoginAtual(client)
}

/**
 * Grava no servidor (tabela dedicada) apenas as clínicas alteradas desde a última gravação
 * confirmada, com controle de versão: escrita sobre versão mais nova é rejeitada, mesclada e repetida.
 */
export async function dualWritePlanilhasLivres(data: AppData): Promise<PlanilhasWriteResult> {
  const result: PlanilhasWriteResult = { ok: true, failed: {}, merged: {} }
  // Demonstração: dados só no IndexedDB local — nunca grava na rede.
  if (isDemoDataSession()) return result
  const tenantId = getTenantId()
  if (!tenantId) return result
  const map = data.planilhasLivres ?? {}
  if (Object.keys(map).length === 0) return result
  let clinicaDona: string | null | undefined
  try {
    clinicaDona = await clinicaIdDaPlanilhaLivre(getSupabaseClient())
  } catch (error) {
    console.warn('[AcompOPMS] dual-write planilhas_livres indisponível:', error)
    result.ok = false
    for (const clinicaId of Object.keys(map)) {
      result.failed[clinicaId] = errorMessage(error)
      markPlanilhaSyncFailed(clinicaId, errorMessage(error))
    }
    return result
  }
  // null: setor sem permissão de gravar planilha livre.
  if (clinicaDona === null) return result

  // Não grava rascunho vazio por cima do SQL. Conteúdo > 0 sobe mesmo se o score
  // caiu (apagar um mês / linhas) — saveState local já bloqueia flush acidental vazio.
  const pending = Object.entries(map)
    .filter(([clinicaId, state]) => {
      if (!clinicaId || !state) return false
      if (clinicaDona && clinicaId !== clinicaDona) return false
      return planilhasLivresContentScore(state) > 0
    })
    .map(([clinicaId, state]) => ({
      clinicaId,
      state,
      guard: unchangedWriteGuard(`planilhas_livres:${tenantId}:${clinicaId}`, state),
    }))
    .filter((item) => !item.guard.skip)

  await Promise.all(
    pending.map(async ({ clinicaId, state, guard }) => {
      let outcome: WriteOutcome
      try {
        outcome = await writeClinicaConditional(tenantId, clinicaId, state)
      } catch (error) {
        outcome = { ok: false, message: errorMessage(error) }
      }

      if (!outcome.ok) {
        result.ok = false
        result.failed[clinicaId] = outcome.message
        markPlanilhaSyncFailed(clinicaId, outcome.message)
        console.warn('[AcompOPMS] dual-write planilhas_livres:', clinicaId, outcome.message)
        return
      }

      markPlanilhaSyncOk(clinicaId)
      markDomainWritten('planilhas')
      if (outcome.changed) {
        result.merged[clinicaId] = outcome.state
        forgetUnchangedWriteGuard(`planilhas_livres:${tenantId}:${clinicaId}`)
      } else {
        guard.commit()
      }
      // Servidor confirmou: só agora a cópia de segurança local pode sair.
      clearPlanilhasLivresBackupIfConfirmed(clinicaId, outcome.state)
    }),
  )

  if (conditionalRpcMissing) {
    console.warn(
      '[AcompOPMS] Aplique supabase/migration_planilhas_livres_rev.sql para ativar o controle de versão das planilhas.',
    )
  }
  return result
}

/** Remove planilha da tabela SQL (apagar tudo / clearState). `true` quando o servidor confirmou. */
export async function deletePlanilhaLivresForClinica(clinicaId: string): Promise<boolean> {
  if (isDemoDataSession()) return true
  const tenantId = getTenantId()
  if (!tenantId || !clinicaId) return true
  try {
    const client = getSupabaseClient()
    const { error } = await client.rpc('delete_planilha_livre_for_clinica', {
      p_tenant_id: tenantId,
      p_clinica_id: clinicaId,
    })
    if (error) {
      console.warn('[AcompOPMS] delete planilhas_livres:', error.message)
      markPlanilhaSyncFailed(clinicaId, error.message)
      return false
    }
    serverSnapshots.delete(snapshotKey(tenantId, clinicaId))
    forgetUnchangedWriteGuard(`planilhas_livres:${tenantId}:${clinicaId}`)
    markPlanilhaSyncOk(clinicaId)
    return true
  } catch (error) {
    console.warn('[AcompOPMS] delete planilhas_livres indisponível:', error)
    markPlanilhaSyncFailed(clinicaId, errorMessage(error))
    return false
  }
}

/**
 * Mescla planilhas da tabela SQL no AppData (fonte servidor): vence a edição mais recente.
 * Com onlyClinicaId lê só essa clínica do servidor.
 */
export async function mergePlanilhasLivresFromNormalized(
  data: AppData,
  onlyClinicaId?: string,
): Promise<AppData> {
  const tenantId = getTenantId()
  if (!tenantId) return data

  try {
    const rows = await readPlanilhasLivresRows(tenantId, onlyClinicaId)
    if (!rows.length) {
      // Tabela vazia ou sem permissão: o blob não é mais a fonte da planilha livre.
      return { ...data, planilhasLivres: {} }
    }

    const next: Record<string, ClinicaPlanilhasLivresState> = {
      ...omitEmptyPlanilhasLivres(data).planilhasLivres,
    }
    for (const row of rows) {
      const clinicaId = row.clinica_id
      const remote = row.data
      if (!clinicaId || !remote) continue
      const local = next[clinicaId]
      const base = serverSnapshots.get(snapshotKey(tenantId, clinicaId))
      const localDirty = Boolean(local && base && !jsonEqual(local, base.state))
      const remoteChanged = Boolean(base && !jsonEqual(remote, base.state))

      if (local && localDirty && remoteChanged && base) {
        // Edição local ainda não enviada + edição de outra estação: mescla em vez de descartar uma delas.
        next[clinicaId] = mergePlanilhasLivresStates(base.state, local, remote)
        rememberServerSnapshot(tenantId, clinicaId, row.rev, remote)
        continue
      }
      const newest = pickNewestPlanilhasState(local, remote)
      if (newest) next[clinicaId] = newest
      // Cópia local sem alterações pendentes: acompanha o servidor.
      if (newest === remote && !localDirty) {
        rememberServerSnapshot(tenantId, clinicaId, row.rev, remote)
      }
    }
    return { ...data, planilhasLivres: next }
  } catch (error) {
    console.warn('[AcompOPMS] read planilhas_livres indisponível:', error)
    return data
  }
}

/** Lê planilha de uma clínica direto da tabela SQL do servidor. */
export async function fetchPlanilhaLivresForClinica(
  clinicaId: string,
): Promise<ClinicaPlanilhasLivresState | null> {
  const tenantId = getTenantId()
  if (!tenantId || !clinicaId) return null
  try {
    const rows = await readPlanilhasLivresRows(tenantId, clinicaId)
    const row = rows.find((r) => r.clinica_id === clinicaId)
    return row?.data ?? null
  } catch (error) {
    console.warn('[AcompOPMS] fetch planilhas_livres indisponível:', error)
    return null
  }
}
