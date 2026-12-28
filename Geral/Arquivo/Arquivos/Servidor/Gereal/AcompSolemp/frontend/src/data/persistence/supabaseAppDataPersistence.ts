import type { AppData } from '@/types'
import {
  APP_DATA_SEED_VERSION,
  createAppDataSnapshot,
  deserializeAppData,
  serializeAppData,
  type AppDataPersistence,
  type AppDataSnapshot,
} from '@/data/persistence/types'
import { getSupabaseClient } from '@/supabase/client'
import { getTenantId, setTenantId } from '@/services/tenantService'
import { isImpersonationSession } from '@/config/dataSource'
import { adminLoadAppState, adminSaveAppState } from '@/data/persistence/supabaseAdmin'
import {
  consumeWrittenDomains,
  peekWrittenDomains,
  registerGuardResetHook,
} from '@/data/persistence/normalized/domainSync'
import {
  noteAppStateRev,
  resetAppStateRev,
  saveAppStateWithRev,
} from '@/data/persistence/appStateRev'

// Troca de tenant / wipe: esquece a versão conhecida do app_state.
registerGuardResetHook(resetAppStateRev)

/** Identifica esta aba/sessão como escritora do app_state (para detectar eventos perdidos). */
const SYNC_WRITER_ID =
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `w-${Date.now()}-${Math.random().toString(36).slice(2)}`
let syncWriterSeq = 0


type AuthProfileMeta = { tenantId: string; perfil: string }

/** Perfil/tenant mudam raramente: evita 1–2 consultas `profiles` a cada salvamento. */
const PROFILE_META_TTL_MS = 5 * 60_000
let profileMetaCache: { userId: string; at: number; meta: AuthProfileMeta } | null = null

/** Resolve tenant + perfil do Auth sem importar supabaseTenant (evita ciclo). */
async function resolveAuthProfileMeta(): Promise<AuthProfileMeta | null> {
  const client = getSupabaseClient()
  const { data: sessionData } = await client.auth.getSession()
  const userId = sessionData.session?.user?.id
  if (!userId) return null
  if (
    profileMetaCache &&
    profileMetaCache.userId === userId &&
    Date.now() - profileMetaCache.at < PROFILE_META_TTL_MS
  ) {
    return profileMetaCache.meta
  }
  const { data, error } = await client
    .from('profiles')
    .select('tenant_id, perfil')
    .eq('id', userId)
    .maybeSingle()
  if (error || !data?.tenant_id) return null
  const meta: AuthProfileMeta = {
    tenantId: String(data.tenant_id),
    perfil: String(data.perfil || ''),
  }
  profileMetaCache = { userId, at: Date.now(), meta }
  return meta
}

async function resolveAuthProfileTenantId(): Promise<string | null> {
  const meta = await resolveAuthProfileMeta()
  return meta?.tenantId ?? null
}

export async function loadAppDataFromSupabase(
  tenantId?: string | null,
): Promise<AppDataSnapshot | null> {
  const id = tenantId ?? getTenantId()
  if (!id) return null

  if (isImpersonationSession()) {
    const snapshot = await adminLoadAppState(id)
    if (!snapshot) return null
    return createAppDataSnapshot(snapshot.version, snapshot.payload, new Date().toISOString())
  }

  const client = getSupabaseClient()
  const readState = (columns: string) =>
    client.from('app_state').select(columns).eq('tenant_id', id).maybeSingle()
  let { data, error } = await readState('version, payload, updated_at, rev')
  if (error && /\brev\b/i.test(error.message)) {
    // Servidor sem a migration de rev: lê sem versão.
    ;({ data, error } = await readState('version, payload, updated_at'))
  }

  if (error) throw new Error(error.message)
  if (!data) return null

  const row = data as unknown as {
    version: string
    payload: unknown
    updated_at: string
    rev?: unknown
  }
  // Versão lida + payload: base da gravação condicional e do merge em caso de conflito.
  noteAppStateRev(row.rev, row.payload)

  // Sem JSON.stringify -> JSON.parse: o jsonb já chegou como objeto.
  return createAppDataSnapshot(row.version, row.payload, row.updated_at)
}
export async function saveAppDataToSupabase(
  appData: AppData,
  version: string = APP_DATA_SEED_VERSION,
  tenantId?: string | null,
): Promise<void> {
  let id = tenantId ?? getTenantId()

  if (!isImpersonationSession()) {
    // Evita TENANT_ID local obsoleto (outra sessão) — causa
    // "Sem permissão para salvar o estado da organização".
    try {
      const profileTenantId = await resolveAuthProfileTenantId()
      if (profileTenantId && (!id || id !== profileTenantId)) {
        id = profileTenantId
        setTenantId(profileTenantId)
      }
    } catch {
      // Segue com o tenant informado/local.
    }
  }

  if (!id && !isImpersonationSession()) {
    // Sessão HNMD pode ainda estar carregando o perfil: tenta de novo antes de falhar.
    for (let attempt = 0; attempt < 5 && !id; attempt++) {
      await new Promise((resolve) => setTimeout(resolve, 400))
      try {
        const profileTenantId = await resolveAuthProfileTenantId()
        if (profileTenantId) {
          id = profileTenantId
          setTenantId(profileTenantId)
        }
      } catch {
        // tenta novamente
      }
    }
  }

  if (!id) {
    throw new Error('Tenant não definido para salvar AppData no Supabase.')
  }

  // Módulos carregados em paralelo (antes eram 6 imports dinâmicos em sequência).
  const [
    { stripAnexoBase64FromAppData },
    { stripNormalizedDomainsFromAppData },
    {
      dualWritePlanilhasLivres,
      mergePlanilhasLivresFromNormalized,
      omitEmptyPlanilhasLivres,
    },
    {
      dualWriteConsumoPlanilha,
      mergeConsumoPlanilhaFromNormalized,
      omitEmptyConsumoPlanilha,
    },
    { dualWriteAppKv },
    { dualWriteNormalizedDomains },
  ] = await Promise.all([
    import('@/data/persistence/appDataAnexoSanitize'),
    import('@/data/persistence/normalized/stripFromBlob'),
    import('@/data/persistence/normalized/planilhasLivresSync'),
    import('@/data/persistence/normalized/consumoPlanilhaSync'),
    import('@/data/persistence/normalized/appKvSync'),
    import('@/data/persistence/normalized/dualWriteAll'),
  ])
  // Fase 1: nunca persistir conteudoBase64 no monolito cloud (Storage + storagePath).
  // Fase 9: dual-write primeiro precisa do AppData completo; o blob salva versão enxuta.
  let appDataLeve = stripAnexoBase64FromAppData(appData)
  const { dualWritePedidos } = await import('@/data/persistence/normalized/pedidosSync')
  const { dualWriteAnexos } = await import('@/data/persistence/normalized/anexosSync')
  const { dualWriteSimpleArray } = await import('@/data/persistence/normalized/simpleArraySync')

  // Pedido e planilha enviada precisam estar na tabela antes do blob.
  // Falha aqui interrompe o salvamento; o histórico sozinho não confirma o pedido.
  await dualWritePedidos(appDataLeve)
  // O próximo setor abre anexo, histórico e auditoria. Sem a linha, o fluxo para.
  await dualWriteAnexos(appDataLeve)
  await dualWriteSimpleArray('historico', 'pedido_historico', appDataLeve.historico, {
    required: true,
    missingMessage: 'Histórico não gravado no servidor.',
  })
  await dualWriteSimpleArray('auditoria', 'auditoria', appDataLeve.auditoria, {
    required: true,
    missingMessage: 'Auditoria não gravada no servidor.',
  })

  // Demais domínios normalizados não dependem do blob:
  // sobem EM PARALELO com o restante e só os que mudaram (ver unchangedWriteGuard).
  const domainsWrite = dualWriteNormalizedDomains(appDataLeve, {
    skipSqlAlreadyWritten: true,
    skipPedidosAlreadyWritten: true,
    skipFluxoAlreadyWritten: true,
  }).catch((error) => {
    console.warn('[AcompOPMS] dual-write domínios:', error)
  })

  // 1) SQL primeiro (planilhas / consumo / kv) — antes do strip do blob.
  // Planilhas: só clínicas alteradas, com versão (conflito → merge + nova tentativa).
  const [planilhasResult] = await Promise.all([
    dualWritePlanilhasLivres(appDataLeve),
    dualWriteConsumoPlanilha(appDataLeve),
    dualWriteAppKv(appDataLeve),
  ])
  if (Object.keys(planilhasResult.merged).length > 0) {
    // Outra estação editou a mesma clínica: o blob e o cache local passam a usar o resultado mesclado.
    appDataLeve = {
      ...appDataLeve,
      planilhasLivres: { ...appDataLeve.planilhasLivres, ...planilhasResult.merged },
    }
    try {
      const { applyMergedPlanilhas } = await import('@/services/clinicaPlanilhasLivresService')
      applyMergedPlanilhas(planilhasResult.merged)
    } catch (error) {
      console.warn('[AcompOPMS] Falha ao aplicar planilha mesclada no cache local:', error)
    }
  }

  // 2) Blob: sem cascas vazias; remescla o que já está na tabela SQL (leituras em paralelo).
  const appDataBlob = omitEmptyConsumoPlanilha(
    omitEmptyPlanilhasLivres(stripNormalizedDomainsFromAppData(appDataLeve)),
  )
  const [comPlanilhasLivres, comConsumo] = await Promise.all([
    mergePlanilhasLivresFromNormalized(appDataBlob),
    mergeConsumoPlanilhaFromNormalized(appDataBlob),
  ])
  const appDataComPlanilhas: AppData = {
    ...appDataBlob,
    planilhasLivres: comPlanilhasLivres.planilhasLivres,
    consumoPlanilha: comConsumo.consumoPlanilha,
  }

  // Cópia rasa basta (o RPC serializa uma única vez): antes era stringify + parse só para clonar.
  // A planilha livre fica só na tabela por clínica; o blob não pode reexpor o mapa inteiro.
  const payload: AppData = { ...appDataComPlanilhas, planilhasLivres: {} }
  const snapshot = { version, updatedAt: new Date().toISOString() }

  // Fase 0: inventário de tamanho do monolito (diagnóstico). Custa uma serialização extra: só em dev.
  if (import.meta.env.DEV) {
    const { logAppDataPayloadMetrics } = await import('@/data/persistence/appDataPayloadMetrics')
    logAppDataPayloadMetrics(payload, `save tenant=${id}`)
  }

  // As tabelas já estão gravadas antes do app_state: quem recebe o evento realtime
  // hidrata pedidos/anexos atualizados (sem janela com dados velhos).
  await domainsWrite

  // Dica para as outras estações: quais domínios normalizados mudaram nesta gravação e a
  // sequência do escritor (lacuna na sequência => evento perdido => hidratação completa).
  const domainsSent = peekWrittenDomains()
  const seq = syncWriterSeq + 1
  ;(payload as AppData & { syncMeta?: unknown }).syncMeta = {
    writer: SYNC_WRITER_ID,
    seq,
    domains: domainsSent,
  }
  const confirmSent = () => {
    syncWriterSeq = seq
    consumeWrittenDomains(domainsSent)
  }

  if (isImpersonationSession()) {
    await adminSaveAppState(id, snapshot.version, payload)
    confirmSent()
    return
  }

  const client = getSupabaseClient()

  // RPC security definer: evita RLS no INSERT do upsert (Novo cadastro / sync).
  // Condicional por rev: conflito => merge com a versão do servidor + nova tentativa (até 3).
  // Sem RPC o servidor não aplica o merge por papel nem a checagem de permissão: não há gravação direta
  // em app_state (a escrita direta foi revogada no banco). Aplique supabase/migration_app_state_scoped_write.sql.
  await saveAppStateWithRev({
    rpc: (rpcArgs) => client.rpc('save_app_state_for_tenant', rpcArgs),
    tenantId: id,
    version: snapshot.version,
    payload,
  })
  await domainsWrite
  confirmSent()
}
export function createSupabaseAppDataPersistence(
  resolveTenantId: () => string | null = getTenantId,
): AppDataPersistence {
  return {
    async load() {
      return loadAppDataFromSupabase(resolveTenantId())
    },
    async save(data, version) {
      await saveAppDataToSupabase(data, version, resolveTenantId())
    },
  }
}

export { deserializeAppData, serializeAppData }
