import type { AppData, ConsumoPlanilhaClinicaState } from '@/types'
import { getTenantId } from '@/services/tenantService'
import { getSupabaseClient } from '@/supabase/client'
import { markDomainWritten, unchangedWriteGuard } from '@/data/persistence/normalized/domainSync'
import { isNormalizedDualWriteEnabled, isNormalizedReadEnabled } from '@/config/normalizedDataFlags'

function consumoContentScore(state: ConsumoPlanilhaClinicaState | null | undefined): number {
  if (!state) return 0
  let n = 0
  n += state.extraRows?.length ?? 0
  n += state.abasExtras?.length ?? 0
  n += state.finalizedRowIds?.length ?? 0
  n += state.finalizedAuditoriaRowIds?.length ?? 0
  n += state.finalizedMaterialRowIds?.length ?? 0
  n += state.devolvidosAuditoriaRowIds?.length ?? 0
  n += state.devolvidosMaterialRowIds?.length ?? 0
  return n
}

export function omitEmptyConsumoPlanilha(data: AppData): AppData {
  const map = data.consumoPlanilha ?? {}
  const next: Record<string, ConsumoPlanilhaClinicaState> = {}
  for (const [clinicaId, state] of Object.entries(map)) {
    if (!clinicaId || !state) continue
    if (consumoContentScore(state) <= 0) continue
    next[clinicaId] = state
  }
  return { ...data, consumoPlanilha: next }
}

async function readConsumoRows(
  tenantId: string,
): Promise<{ clinica_id: string; data: ConsumoPlanilhaClinicaState }[]> {
  const client = getSupabaseClient()
  const { data: rows, error } = await client
    .from('consumo_planilha')
    .select('clinica_id, data')
    .eq('tenant_id', tenantId)
  if (error) {
    console.warn('[AcompOPMS] read consumo_planilha:', error.message)
    return []
  }
  return (rows ?? []).map((row) => ({
    clinica_id: String(row.clinica_id ?? ''),
    data: row.data as ConsumoPlanilhaClinicaState,
  }))
}

/** Grava consumoPlanilha na tabela dedicada do servidor. */
export async function dualWriteConsumoPlanilha(data: AppData): Promise<void> {
  if (!isNormalizedDualWriteEnabled('consumo')) return
  const tenantId = getTenantId()
  if (!tenantId) return
  const map = data.consumoPlanilha ?? {}

  try {
    const client = getSupabaseClient()
    const rows = Object.entries(map)
      .filter(([clinicaId, state]) => clinicaId && state && consumoContentScore(state) > 0)
      .map(([clinicaId, state]) => ({
        tenant_id: tenantId,
        clinica_id: clinicaId,
        data: state as ConsumoPlanilhaClinicaState,
        updated_at: new Date().toISOString(),
      }))

    if (rows.length === 0) return

    // Só regrava se mudou desde a última gravação confirmada.
    const guard = unchangedWriteGuard(
      `${tenantId}:consumo_planilha`,
      rows.map((row) => [row.clinica_id, row.data]),
    )
    if (guard.skip) return

    const { error } = await client.rpc('sync_consumo_planilha_from_appdata', {
      p_tenant_id: tenantId,
      p_rows: rows.map((row) => ({ clinica_id: row.clinica_id, data: row.data })),
    })
    if (error) {
      console.warn('[AcompOPMS] dual-write consumo_planilha:', error.message)
    } else {
      guard.commit()
      markDomainWritten('consumo')
    }
  } catch (error) {
    console.warn('[AcompOPMS] dual-write consumo_planilha indisponível:', error)
  }
}

/** Mescla consumo da tabela SQL no AppData. */
export async function mergeConsumoPlanilhaFromNormalized(data: AppData): Promise<AppData> {
  if (!isNormalizedReadEnabled('consumo')) return data
  const tenantId = getTenantId()
  if (!tenantId) return data

  try {
    const rows = await readConsumoRows(tenantId)
    if (!rows.length) return omitEmptyConsumoPlanilha(data)

    const next: Record<string, ConsumoPlanilhaClinicaState> = {
      ...omitEmptyConsumoPlanilha(data).consumoPlanilha,
    }
    for (const row of rows) {
      const clinicaId = row.clinica_id
      const remote = row.data
      if (!clinicaId || !remote) continue
      const local = next[clinicaId]
      const localScore = consumoContentScore(local)
      const remoteScore = consumoContentScore(remote)
      if (!local || remoteScore >= localScore) next[clinicaId] = remote
    }
    return { ...data, consumoPlanilha: next }
  } catch (error) {
    console.warn('[AcompOPMS] read consumo_planilha indisponível:', error)
    return data
  }
}
