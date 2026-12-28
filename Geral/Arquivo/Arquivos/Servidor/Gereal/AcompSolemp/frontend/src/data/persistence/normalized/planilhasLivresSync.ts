import type { AppData, ClinicaPlanilhasLivresState } from '@/types'
import { isDemoDataSession } from '@/config/dataSource'
import { getTenantId } from '@/services/tenantService'
import { getSupabaseClient } from '@/supabase/client'
import {
  pickRicherPlanilhasState,
  planilhasLivresContentScore,
} from '@/utils/planilhasLivresBackup'
import { clinicaIdDoLoginAtual } from '@/data/persistence/normalized/clinicaIdLogada'
import {
  confirmarPlanilha,
  esquecerPlanilha,
  getPlanilhaConfirmada,
  getPlanilhasWriteGeneration,
  planilhaJaConfirmada,
  listarPlanilhasConfirmadas,
  resetPlanilhasWriteGuards,
} from '@/data/persistence/normalized/domainSync'

const escritasAtivas = new Map<string, number>()

function chavePlanilha(tenantId: string, clinicaId: string): string {
  return `${tenantId}:${clinicaId}`
}

function mesmoConteudo(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    return a.every((item, index) => mesmoConteudo(item, b[index]))
  }
  const aa = a as Record<string, unknown>
  const bb = b as Record<string, unknown>
  const ak = Object.keys(aa)
  const bk = Object.keys(bb)
  if (ak.length !== bk.length) return false
  return ak.every(
    (key) => Object.prototype.hasOwnProperty.call(bb, key) && mesmoConteudo(aa[key], bb[key]),
  )
}

function conferirPlanilhasRemotas(
  tenantId: string,
  rows: { clinica_id: string; data: ClinicaPlanilhasLivresState }[],
): void {
  const confirmadas = listarPlanilhasConfirmadas(`${tenantId}:`)
  if (confirmadas.length === 0) return
  const remotas = new Map(rows.map((row) => [chavePlanilha(tenantId, row.clinica_id), row.data]))
  for (const key of confirmadas) {
    const anterior = getPlanilhaConfirmada(key)
    if (anterior === undefined) continue
    try {
      if (!remotas.has(key) || !mesmoConteudo(JSON.parse(anterior), remotas.get(key))) {
        esquecerPlanilha(key)
      }
    } catch {
      esquecerPlanilha(key)
    }
  }
}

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

async function readPlanilhasLivresRows(
  tenantId: string,
): Promise<{ clinica_id: string; data: ClinicaPlanilhasLivresState }[]> {
  const client = getSupabaseClient()

  // Preferência: RPC security definer (robusto após F5).
  const { data: rpcRows, error: rpcError } = await client.rpc(
    'fetch_planilhas_livres_for_tenant',
    { p_tenant_id: tenantId },
  )
  if (!rpcError && Array.isArray(rpcRows)) {
    const result = rpcRows.map((row) => ({
      clinica_id: String((row as { clinica_id?: string }).clinica_id ?? ''),
      data: (row as { data?: ClinicaPlanilhasLivresState }).data as ClinicaPlanilhasLivresState,
    }))
    conferirPlanilhasRemotas(tenantId, result)
    return result
  }
  if (rpcError && !/could not find the function|does not exist|PGRST202/i.test(rpcError.message)) {
    console.warn('[AcompOPMS] RPC planilhas_livres:', rpcError.message)
  }

  const { data: rows, error } = await client
    .from('planilhas_livres')
    .select('clinica_id, data')
    .eq('tenant_id', tenantId)
  if (error) {
    console.warn('[AcompOPMS] read planilhas_livres:', error.message)
    return []
  }
  const result = (rows ?? []).map((row) => ({
    clinica_id: String(row.clinica_id ?? ''),
    data: row.data as ClinicaPlanilhasLivresState,
  }))
  conferirPlanilhasRemotas(tenantId, result)
  return result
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

/** Grava planilhasLivres na tabela dedicada do servidor (além do app_state). */
export async function dualWritePlanilhasLivres(data: AppData): Promise<void> {
  // Demonstração: dados só no IndexedDB local — nunca grava na rede.
  if (isDemoDataSession()) return
  const tenantId = getTenantId()
  if (!tenantId) return
  const map = data.planilhasLivres ?? {}
  const generation = getPlanilhasWriteGeneration()

  try {
    const client = getSupabaseClient()
    const clinicaDona = await clinicaIdDaPlanilhaLivre(client)
    // undefined: sessão ainda não identificada. null: setor sem permissão de gravar planilha livre.
    if (clinicaDona === null) return
    // Não grava rascunho vazio por cima do SQL. Conteúdo > 0 sobe mesmo se o score
    // caiu (apagar um mês / linhas) — saveState local já bloqueia flush acidental vazio.
    const rows = Object.entries(map)
      .filter(([clinicaId, state]) => {
        if (!clinicaId || !state) return false
        if (clinicaDona && clinicaId !== clinicaDona) return false
        return planilhasLivresContentScore(state) > 0
      })
      .map(([clinicaId, state]) => ({
        tenant_id: tenantId,
        clinica_id: clinicaId,
        data: state as ClinicaPlanilhasLivresState,
        updated_at: new Date().toISOString(),
      }))

    for (const [clinicaId, state] of Object.entries(map)) {
      if (clinicaDona && clinicaId !== clinicaDona) continue
      if (!state || planilhasLivresContentScore(state) <= 0) {
        esquecerPlanilha(chavePlanilha(tenantId, clinicaId))
      }
    }

    const alteradas = rows
      .map((row) => {
        const key = chavePlanilha(tenantId, row.clinica_id)
        let conteudo: string | null = null
        try {
          conteudo = JSON.stringify(row.data) ?? ''
        } catch {
          // Sem assinatura: envia a planilha.
        }
        return { row, key, conteudo }
      })
      .filter(
        ({ key, conteudo }) => conteudo === null || !planilhaJaConfirmada(key, conteudo),
      )

    if (alteradas.length === 0) return

    // Enquanto o envio não termina, outro envio não deve considerar este conteúdo confirmado.
    const sobrepostas = new Set<string>()
    for (const { key } of alteradas) {
      esquecerPlanilha(key)
      const ativos = escritasAtivas.get(key) ?? 0
      if (ativos > 0) sobrepostas.add(key)
      escritasAtivas.set(key, ativos + 1)
    }

    try {
      const { error } = await client
        .from('planilhas_livres')
        .upsert(
          alteradas.map(({ row }) => row),
          { onConflict: 'tenant_id,clinica_id' },
        )
      if (error) {
        console.warn('[AcompOPMS] dual-write planilhas_livres:', error.message)
      } else {
        for (const { key, conteudo } of alteradas) {
          if (
            conteudo !== null &&
            !sobrepostas.has(key) &&
            escritasAtivas.get(key) === 1
          ) {
            confirmarPlanilha(key, conteudo, generation)
          } else {
            esquecerPlanilha(key)
          }
        }
      }
    } finally {
      for (const { key } of alteradas) {
        const ativos = (escritasAtivas.get(key) ?? 1) - 1
        if (ativos > 0) escritasAtivas.set(key, ativos)
        else escritasAtivas.delete(key)
      }
    }
  } catch (error) {
    console.warn('[AcompOPMS] dual-write planilhas_livres indisponível:', error)
  }
}

/** Remove planilha da tabela SQL (apagar tudo / clearState). */
export async function deletePlanilhaLivresForClinica(clinicaId: string): Promise<void> {
  if (isDemoDataSession()) return
  const tenantId = getTenantId()
  if (!tenantId || !clinicaId) return
  resetPlanilhasWriteGuards()
  try {
    const client = getSupabaseClient()
    const { error } = await client
      .from('planilhas_livres')
      .delete()
      .eq('tenant_id', tenantId)
      .eq('clinica_id', clinicaId)
    if (error) {
      console.warn('[AcompOPMS] delete planilhas_livres:', error.message)
    }
  } catch (error) {
    console.warn('[AcompOPMS] delete planilhas_livres indisponível:', error)
  } finally {
    resetPlanilhasWriteGuards()
  }
}

/** Mescla planilhas da tabela SQL no AppData (fonte servidor). */
export async function mergePlanilhasLivresFromNormalized(data: AppData): Promise<AppData> {
  const tenantId = getTenantId()
  if (!tenantId) return data

  try {
    const rows = await readPlanilhasLivresRows(tenantId)
    if (!rows.length) return omitEmptyPlanilhasLivres(data)

    const next: Record<string, ClinicaPlanilhasLivresState> = {
      ...omitEmptyPlanilhasLivres(data).planilhasLivres,
    }
    for (const row of rows) {
      const clinicaId = row.clinica_id
      const remote = row.data
      if (!clinicaId || !remote) continue
      const local = next[clinicaId]
      const richer = pickRicherPlanilhasState(local, remote)
      if (richer) next[clinicaId] = richer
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
    const rows = await readPlanilhasLivresRows(tenantId)
    const row = rows.find((r) => r.clinica_id === clinicaId)
    return row?.data ?? null
  } catch (error) {
    console.warn('[AcompOPMS] fetch planilhas_livres indisponível:', error)
    return null
  }
}
