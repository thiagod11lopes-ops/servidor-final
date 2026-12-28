import type { AppData, ClinicaPlanilhasLivresState } from '@/types'
import {
  APP_DATA_SEED_VERSION,
  deserializeAppData,
  serializeAppData,
  type AppDataPersistence,
  type AppDataSnapshot,
} from '@/data/persistence/types'
import { getSupabaseClient } from '@/supabase/client'
import { getTenantId, setTenantId } from '@/services/tenantService'
import { isImpersonationSession } from '@/config/dataSource'
import { adminLoadAppState, adminSaveAppState } from '@/data/persistence/supabaseAdmin'

let appStateConfirmado: {
  tenantId: string
  rev: number
  generation: number
  conteudos: Map<string, string>
} | null = null
let appStateEscritas = 0
let appStateParcialIndisponivel = false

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
    return {
      version: snapshot.version,
      payload: JSON.stringify(snapshot.payload),
      updatedAt: new Date().toISOString(),
    }
  }

  const { data, error } = await getSupabaseClient()
    .from('app_state')
    .select('version, payload, updated_at')
    .eq('tenant_id', id)
    .maybeSingle()

  if (error) throw new Error(error.message)
  if (!data) return null

  return {
    version: data.version as string,
    payload:
      typeof data.payload === 'string' ? data.payload : JSON.stringify(data.payload),
    updatedAt: data.updated_at as string,
  }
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

  // Fase 1: nunca persistir conteudoBase64 no monolito cloud (Storage + storagePath).
  const { stripAnexoBase64FromAppData } = await import(
    '@/data/persistence/appDataAnexoSanitize'
  )
  // Fase 9: dual-write primeiro precisa do AppData completo; o blob salva versão enxuta.
  const appDataLeve = stripAnexoBase64FromAppData(appData)
  const { stripNormalizedDomainsFromAppData } = await import(
    '@/data/persistence/normalized/stripFromBlob'
  )
  const {
    dualWritePlanilhasLivres,
    mergePlanilhasLivresFromNormalized,
    omitEmptyPlanilhasLivres,
  } = await import('@/data/persistence/normalized/planilhasLivresSync')
  const {
    dualWriteConsumoPlanilha,
    mergeConsumoPlanilhaFromNormalized,
    omitEmptyConsumoPlanilha,
  } = await import('@/data/persistence/normalized/consumoPlanilhaSync')
  const { dualWriteAppKv } = await import('@/data/persistence/normalized/appKvSync')
  const { dualWriteNormalizedDomains } = await import(
    '@/data/persistence/normalized/dualWriteAll'
  )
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

  // Setor (não admin): já busca o estado remoto em paralelo para o merge de segurança.
  let isAdminWriter = isImpersonationSession()
  let existingSnapPromise: ReturnType<typeof loadAppDataFromSupabase> | null = null
  if (!isAdminWriter) {
    try {
      const meta = await resolveAuthProfileMeta()
      const { isAppStateAdminPerfil } = await import('@/data/persistence/appStateScopedMerge')
      isAdminWriter = isAppStateAdminPerfil(meta?.perfil)
      if (!isAdminWriter) {
        existingSnapPromise = loadAppDataFromSupabase(id).catch(() => null)
      }
    } catch {
      // Sem meta: segue o payload; o RPC aplica o merge se existir.
    }
  }

  // 1) SQL primeiro (planilhas / consumo / kv) — antes do strip do blob.
  await Promise.all([
    dualWritePlanilhasLivres(appDataLeve),
    dualWriteConsumoPlanilha(appDataLeve),
    dualWriteAppKv(appDataLeve),
  ])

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

  const snapshot = serializeAppData(appDataComPlanilhas, version)
  let payload = JSON.parse(snapshot.payload) as AppData

  // Defesa no cliente (espelha o merge do Postgres): setor não sobrescreve
  // config sensível nem apaga gestor — o RPC no servidor é a barreira final.
  if (existingSnapPromise) {
    try {
      const existingSnap = await existingSnapPromise
      if (existingSnap?.payload) {
        const { mergeAppStatePayloadForRole } = await import(
          '@/data/persistence/appStateScopedMerge'
        )
        const existing = JSON.parse(existingSnap.payload) as AppData
        payload = mergeAppStatePayloadForRole(existing, payload, false)
      }
    } catch {
      // Sem estado prévio: segue o payload; o RPC aplica o merge se existir.
    }
  }

  // Fase 0: inventário de tamanho do monolito (diagnóstico de egress).
  const { logAppDataPayloadMetrics } = await import(
    '@/data/persistence/appDataPayloadMetrics'
  )
  logAppDataPayloadMetrics(payload, `save tenant=${id}`)

  // As tabelas já estão gravadas antes do app_state: quem recebe o evento realtime
  // hidrata pedidos/anexos atualizados (sem janela com dados velhos).
  await domainsWrite

  if (isImpersonationSession()) {
    await adminSaveAppState(id, snapshot.version, payload)
    return
  }

  const client = getSupabaseClient()

  const { getPlanilhasWriteGeneration } = await import(
    '@/data/persistence/normalized/domainSync'
  )
  const generation = getPlanilhasWriteGeneration()
  const anterior = appStateConfirmado
  const concorrente = appStateEscritas > 0
  appStateEscritas += 1
  appStateConfirmado = null

  let conteudos: Map<string, string> | null = null
  try {
    if (payload.planilhasLivres && typeof payload.planilhasLivres === 'object') {
      conteudos = new Map(
        Object.entries(payload.planilhasLivres).map(([clinicaId, state]) => [
          clinicaId,
          JSON.stringify(state) ?? '',
        ]),
      )
    }
  } catch {
    conteudos = null
  }

  let rpcError: { message: string; code?: string } | null = null
  let rpcData: unknown = null
  try {
    let salvoParcial = false
    if (
      !concorrente &&
      !appStateParcialIndisponivel &&
      anterior &&
      conteudos &&
      anterior.tenantId === id &&
      anterior.generation === generation
    ) {
      const preservar: string[] = []
      const alteradas: Record<string, ClinicaPlanilhasLivresState> = {}
      for (const [clinicaId, conteudo] of conteudos) {
        if (anterior.conteudos.get(clinicaId) === conteudo) {
          preservar.push(clinicaId)
        } else {
          alteradas[clinicaId] = payload.planilhasLivres![clinicaId]
        }
      }
      if (preservar.length > 0) {
        const parcial = await client.rpc('save_app_state_planilhas_parcial', {
          p_tenant_id: id,
          p_version: snapshot.version,
          p_payload: { ...payload, planilhasLivres: alteradas },
          p_preservar: preservar,
          p_expected_rev: anterior.rev,
        })
        const resultado = Array.isArray(parcial.data) ? parcial.data[0] : parcial.data
        if (!parcial.error && resultado?.result_status === 'ok') {
          salvoParcial = true
          rpcData = parcial.data
        } else if (
          parcial.error &&
          /could not find the function|does not exist|PGRST202/i.test(
            `${parcial.error.code ?? ''} ${parcial.error.message}`,
          )
        ) {
          appStateParcialIndisponivel = true
        } else if (parcial.error) {
          throw new Error(parcial.error.message)
        }
      }
    }

    if (!salvoParcial) {
      // RPC security definer: evita RLS no INSERT do upsert (Novo cadastro / sync).
      // A sobrecarga de 4 argumentos tem padrão em p_expected_rev; sem o 4º nome o PostgREST não escolhe.
      const completo = await client.rpc('save_app_state_for_tenant', {
        p_tenant_id: id,
        p_version: snapshot.version,
        p_payload: payload,
        p_expected_rev: null,
      })
      rpcError = completo.error
      rpcData = completo.data
    }

    const resultado = (Array.isArray(rpcData) ? rpcData[0] : rpcData) as
      | { result_status?: string; result_rev?: number | string }
      | null
    if (
      !rpcError &&
      !concorrente &&
      appStateEscritas === 1 &&
      conteudos &&
      generation === getPlanilhasWriteGeneration() &&
      resultado?.result_status === 'ok' &&
      resultado.result_rev != null &&
      Number.isFinite(Number(resultado.result_rev))
    ) {
      appStateConfirmado = {
        tenantId: id,
        rev: Number(resultado.result_rev),
        generation,
        conteudos,
      }
    } else {
      appStateConfirmado = null
    }
  } finally {
    appStateEscritas -= 1
  }

  if (!rpcError) {
    await domainsWrite
    return
  }

  // Fallback enquanto a migration não foi aplicada no projeto.
  if (/could not find the function|does not exist|PGRST202/i.test(rpcError.message)) {
    const { error } = await client.from('app_state').upsert(
      {
        tenant_id: id,
        version: snapshot.version,
        payload,
        updated_at: snapshot.updatedAt,
      },
      { onConflict: 'tenant_id' },
    )
    if (error) throw new Error(error.message)
    await domainsWrite
    return
  }

  throw new Error(rpcError.message)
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
