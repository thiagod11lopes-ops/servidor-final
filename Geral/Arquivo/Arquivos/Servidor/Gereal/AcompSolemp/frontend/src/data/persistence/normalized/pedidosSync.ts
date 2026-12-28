import type { AppData, Pedido, PedidoPlanilhaEnvioState } from '@/types'
import {
  isNormalizedDualWriteEnabled,
  isNormalizedReadEnabled,
} from '@/config/normalizedDataFlags'
import { getSupabaseClient } from '@/supabase/client'
import { getTenantId } from '@/services/tenantService'
import { clinicaIdDoLoginAtual } from '@/data/persistence/normalized/clinicaIdLogada'
import {
  fetchRowsWithRev,
  markDomainWritten,
  registerGuardResetHook,
} from '@/data/persistence/normalized/domainSync'
import { getKnownRow, saveRowsWithRev } from '@/data/persistence/normalized/rowRevSync'
import { restaurarEtapasPedidoConcluido } from '@/utils/pedidoConcluidoSync'
import { clearSyncConflict, markSyncConflict } from '@/utils/syncConflictStatus'
import { jsonSignature } from '@/utils/fastHash'

/**
 * Assinaturas (por pedido / por planilha-envio) da última versão CONFIRMADA no servidor.
 * Só o que mudou é enviado — não todos os pedidos nem todo o mapa de planilha-envio.
 */
const confirmedRowSigs = new Map<string, string>()
let lastFullPedidosSyncAt = 0
/** Reenvio completo de segurança (o RPC é upsert idempotente). */
const FULL_RESYNC_MS = 30 * 60_000
/** Tamanho máximo de cada chamada ao RPC. */
const PEDIDOS_BATCH = 200

/** Esquece o que foi confirmado (troca de tenant / wipe) — força reenvio completo. */
export function resetPedidosSyncSignatures(): void {
  confirmedRowSigs.clear()
  lastFullPedidosSyncAt = 0
}


const PERFIS_PORTAL = new Set(['CLINICA', 'MEDICAMENTO', 'EMPENHADO'])
const PERFIS_SETOR = new Set(['AUDITORIA', 'CONTABILIDADE_IMH', 'CONFECCAO_SOLEMP', 'FINANCEIRO'])

type PedidoServidor = {
  etapaAtualId?: string
  etapasAtivasIds?: string[]
  etapasHistorico?: Array<{ etapaId?: string; dataConclusao?: string | null }>
}

/** Espelha pedido_write_allowed: o setor só grava pedido em etapa aberta e planilha se já passou por ela. */
function setorPodeGravarPedido(
  servidor: PedidoServidor,
  etapas: AppData['workflowEtapas'],
  perfil: string,
  incluirHistorico: boolean,
): boolean {
  const refs = new Set<string>()
  if (servidor.etapaAtualId) refs.add(servidor.etapaAtualId)
  for (const id of servidor.etapasAtivasIds ?? []) refs.add(id)
  for (const item of servidor.etapasHistorico ?? []) {
    if (!item?.etapaId) continue
    if (incluirHistorico || !item.dataConclusao) refs.add(item.etapaId)
  }
  return (etapas ?? []).some(
    (etapa) =>
      String(etapa.perfilResponsavel ?? '').toUpperCase() === perfil &&
      (refs.has(etapa.id) || refs.has(etapa.chave)),
  )
}

/** A clínica só grava os próprios pedidos; os demais no cache derrubam o lote inteiro. */
async function pedidosDaClinicaLogada(
  client: ReturnType<typeof getSupabaseClient>,
  data: AppData,
): Promise<{ pedidos: Pedido[]; planilhas: Record<string, PedidoPlanilhaEnvioState> }> {
  const pedidos = data.pedidos ?? []
  const planilhas = data.pedidoPlanilhaEnvio ?? {}
  const { data: sessionData } = await client.auth.getSession()
  const userId = sessionData.session?.user?.id
  if (!userId) return { pedidos, planilhas }

  const { data: profile } = await client
    .from('profiles')
    .select('perfil, app_user_id')
    .eq('id', userId)
    .maybeSingle()
  const perfil = String(profile?.perfil ?? '').toUpperCase()
  if (PERFIS_SETOR.has(perfil)) {
    const tenantId = getTenantId()
    if (!tenantId) return { pedidos: [], planilhas: {} }
    const { data: rows, error } = await client
      .from('pedidos')
      .select('id, data')
      .eq('tenant_id', tenantId)
    if (error) return { pedidos: [], planilhas: {} }
    const servidorPorId = new Map(
      (rows ?? []).map((row) => [String(row.id), row.data as PedidoServidor]),
    )
    const pedidosSetor = pedidos.filter((pedido) => {
      const servidor = servidorPorId.get(pedido.id)
      return Boolean(servidor && setorPodeGravarPedido(servidor, data.workflowEtapas, perfil, false))
    })
    const planilhasSetor: Record<string, PedidoPlanilhaEnvioState> = {}
    for (const [pedidoId, planilha] of Object.entries(planilhas)) {
      const servidor = servidorPorId.get(pedidoId)
      if (servidor && setorPodeGravarPedido(servidor, data.workflowEtapas, perfil, true)) {
        planilhasSetor[pedidoId] = planilha
      }
    }
    return { pedidos: pedidosSetor, planilhas: planilhasSetor }
  }
  if (!PERFIS_PORTAL.has(perfil) || !profile?.app_user_id) return { pedidos, planilhas }

  const clinicaId = (await clinicaIdDoLoginAtual(client)) ?? ''
  if (!clinicaId) {
    if (pedidos.length > 0) {
      throw new Error('Clínica do login não identificada para gravar o pedido no servidor.')
    }
    return { pedidos: [], planilhas: {} }
  }

  const proprios = pedidos.filter((pedido) => pedido.clinicaId === clinicaId)
  const ids = new Set(proprios.map((pedido) => pedido.id))
  const planilhasProprias: Record<string, PedidoPlanilhaEnvioState> = {}
  for (const [pedidoId, planilha] of Object.entries(planilhas)) {
    if (ids.has(pedidoId)) planilhasProprias[pedidoId] = planilha
  }
  return { pedidos: proprios, planilhas: planilhasProprias }
}

registerGuardResetHook(resetPedidosSyncSignatures)

/** Pedido gravado pelas RPCs de fluxo: o dual-write não precisa (nem deve) reenviá-lo. */
export function markPedidoConfirmed(tenantId: string, pedido: Pedido): void {
  confirmedRowSigs.set(`${tenantId}:p:${pedido.id}`, jsonSignature(pedido))
}

/** Dual-write: espelha pedidos + planilha envio nas tabelas normalizadas (apenas os alterados). */
export async function dualWritePedidos(data: AppData): Promise<void> {
  if (!isNormalizedDualWriteEnabled('pedidos')) return
  const tenantId = getTenantId()
  if (!tenantId) return

  const escopo = await pedidosDaClinicaLogada(getSupabaseClient(), data)
  const fullResync = Date.now() - lastFullPedidosSyncAt > FULL_RESYNC_MS
  const changedPedidos: Array<{ key: string; sig: string; row: Pedido }> = []
  const concluidosCorrigidos = new Map<string, Pedido>()
  for (const original of escopo.pedidos) {
    if (!original?.id) continue
    const conhecido = getKnownRow(tenantId, 'pedidos', original.id)?.data as Pedido | undefined
    const pedido = restaurarEtapasPedidoConcluido(original, conhecido)
    if (pedido !== original) concluidosCorrigidos.set(pedido.id, pedido)
    const key = `${tenantId}:p:${pedido.id}`
    const sig = jsonSignature(pedido)
    if (fullResync || pedido !== original || confirmedRowSigs.get(key) !== sig) {
      changedPedidos.push({ key, sig, row: pedido })
    }
  }
  const changedEnvio: Array<{ key: string; sig: string; id: string; row: PedidoPlanilhaEnvioState }> =
    []
  for (const [pedidoId, state] of Object.entries(escopo.planilhas)) {
    if (!state) continue
    const key = `${tenantId}:e:${pedidoId}`
    const sig = jsonSignature(state)
    if (fullResync || confirmedRowSigs.get(key) !== sig) {
      changedEnvio.push({ key, sig, id: pedidoId, row: state })
    }
  }
  if (changedPedidos.length === 0 && changedEnvio.length === 0) {
    if (fullResync) lastFullPedidosSyncAt = Date.now()
    return
  }

  try {
    // Gravação condicional por rev (conflito => merge + nova tentativa; ver rowRevSync).
    const pedidosOut = await saveRowsWithRev(
      tenantId,
      'pedidos',
      changedPedidos.map((item) => ({ id: item.row.id, data: item.row })),
    )
    if (pedidosOut.unsupported) {
      await dualWritePedidosLegacy(tenantId, changedPedidos, changedEnvio, fullResync)
      return
    }
    const envioOut = await saveRowsWithRev(
      tenantId,
      'pedido_planilha_envio',
      changedEnvio.map((item) => ({ id: item.id, data: item.row })),
    )
    if (envioOut.unsupported) {
      await dualWritePedidosLegacy(tenantId, changedPedidos, changedEnvio, fullResync)
      return
    }

    const confirmRows = (
      items: Array<{ key: string; sig: string }>,
      ids: string[],
      out: typeof pedidosOut,
    ) => {
      items.forEach((item, index) => {
        if (!out.confirmed.has(ids[index])) return
        // Adotada/mesclada: o estado local passa a ser a versão final (assinatura própria).
        confirmedRowSigs.set(
          item.key,
          out.merged.has(ids[index]) ? jsonSignature(out.confirmed.get(ids[index])) : item.sig,
        )
      })
    }
    confirmRows(changedPedidos, changedPedidos.map((i) => i.row.id), pedidosOut)
    confirmRows(changedEnvio, changedEnvio.map((i) => i.id), envioOut)

    for (const [id, corrigido] of concluidosCorrigidos) {
      if (!pedidosOut.confirmed.has(id)) continue
      const atual = pedidosOut.merged.get(id) as Pedido | undefined
      pedidosOut.merged.set(id, atual ?? corrigido)
    }

    if (pedidosOut.merged.size > 0 || envioOut.merged.size > 0) {
      const { applyMergedRows } = await import('@/data/persistence/normalized/mergedRowsApply')
      await applyMergedRows('pedidos', pedidosOut.merged)
      await applyMergedRows('pedido_planilha_envio', envioOut.merged)
    }

    const failed = [...pedidosOut.failed.values(), ...envioOut.failed.values()]
    if (failed.length > 0) {
      console.warn('[AcompOPMS] dual-write pedidos:', failed[0].message)
      if (failed.some((f) => f.conflict)) markSyncConflict('pedidos', failed[0].message)
      throw new Error(failed[0].message || 'O servidor recusou a gravação do pedido.')
    }
    clearSyncConflict('pedidos')
    if (fullResync) lastFullPedidosSyncAt = Date.now()
    markDomainWritten('pedidos')
  } catch (error) {
    console.warn('[AcompOPMS] dual-write pedidos indisponível:', error)
    throw error
  }
}

/** Servidor sem a migration de rev: upsert sem condição (RPC antiga). */
async function dualWritePedidosLegacy(
  tenantId: string,
  changedPedidos: Array<{ key: string; sig: string; row: Pedido }>,
  changedEnvio: Array<{ key: string; sig: string; id: string; row: PedidoPlanilhaEnvioState }>,
  fullResync: boolean,
): Promise<void> {
  const client = getSupabaseClient()
  const batches = Math.max(
    Math.ceil(changedPedidos.length / PEDIDOS_BATCH),
    Math.ceil(changedEnvio.length / PEDIDOS_BATCH),
  )
  for (let i = 0; i < batches; i += 1) {
    const pedidos = changedPedidos.slice(i * PEDIDOS_BATCH, (i + 1) * PEDIDOS_BATCH)
    const envio = changedEnvio.slice(i * PEDIDOS_BATCH, (i + 1) * PEDIDOS_BATCH)
    const { error } = await client.rpc('sync_pedidos_from_appdata', {
      p_tenant_id: tenantId,
      p_pedidos: pedidos.map((item) => item.row),
      p_planilha_envio: Object.fromEntries(envio.map((item) => [item.id, item.row])),
    })
    if (error) {
      throw new Error(error.message || 'O servidor recusou a gravação do pedido.')
    }
    for (const item of [...pedidos, ...envio]) confirmedRowSigs.set(item.key, item.sig)
  }
  if (fullResync) lastFullPedidosSyncAt = Date.now()
  markDomainWritten('pedidos')
}
/** Confere se a planilha enviada do pedido já está no servidor. */
export async function planilhaEnvioEstaNoServidor(pedidoId: string): Promise<boolean> {
  const tenantId = getTenantId()
  if (!tenantId || !pedidoId) return false
  const client = getSupabaseClient()
  const { data, error } = await client
    .from('pedido_planilha_envio')
    .select('pedido_id')
    .eq('tenant_id', tenantId)
    .eq('pedido_id', pedidoId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return Boolean(data?.pedido_id)
}

/** Confere se o pedido já está na tabela do servidor. */
export async function pedidoEstaNoServidor(pedidoId: string): Promise<boolean> {
  const tenantId = getTenantId()
  if (!tenantId || !pedidoId) return false
  const client = getSupabaseClient()
  const { data, error } = await client
    .from('pedidos')
    .select('id')
    .eq('tenant_id', tenantId)
    .eq('id', pedidoId)
    .maybeSingle()
  if (error) throw new Error(error.message)
  return Boolean(data?.id)
}

/** Regrava pedidos que ficaram só no navegador depois de uma gravação recusada. */
export async function regravarPedidosAusentesNoServidor(data: AppData): Promise<void> {
  if (!isNormalizedDualWriteEnabled('pedidos')) return
  const tenantId = getTenantId()
  if (!tenantId) return
  const locais = (data.pedidos ?? []).filter((pedido) => pedido?.id)
  if (locais.length === 0) return

  const client = getSupabaseClient()
  const { data: profile } = await client.auth.getSession()
  const userId = profile.session?.user?.id
  if (!userId) return
  const { data: perfilRow } = await client
    .from('profiles')
    .select('perfil')
    .eq('id', userId)
    .maybeSingle()
  const perfil = String(perfilRow?.perfil ?? '').toUpperCase()
  if (!PERFIS_PORTAL.has(perfil)) return

  const { data: rows, error } = await client
    .from('pedidos')
    .select('id')
    .eq('tenant_id', tenantId)
    .in(
      'id',
      locais.map((pedido) => pedido.id),
    )
  if (error) throw new Error(error.message)
  const presentes = new Set((rows ?? []).map((row) => String(row.id)))
  if (locais.every((pedido) => presentes.has(pedido.id))) return
  await dualWritePedidos(data)
}

/** Leitura normalizada com fallback — mescla no AppData se a flag de read estiver on. */
export async function mergePedidosFromNormalized(data: AppData): Promise<AppData> {
  if (!isNormalizedReadEnabled('pedidos')) return data
  const tenantId = getTenantId()
  if (!tenantId) return data

  try {
    // Paginado: o servidor limita a resposta a `max_rows` (padrão 1000) e truncaria em silêncio.
    // Cada linha lida registra `rev` + dados (base das gravações condicionais).
    const [pedidosRes, planilhaRes] = await Promise.all([
      fetchRowsWithRev<{ id: string; data: unknown }>('pedidos', 'id', tenantId),
      fetchRowsWithRev<{ pedido_id: string; data: unknown }>(
        'pedido_planilha_envio',
        'pedido_id',
        tenantId,
      ),
    ])
    if (pedidosRes.error) {
      console.warn('[AcompOPMS] read pedidos:', pedidosRes.error)
      return data
    }
    const pedidos = pedidosRes.rows
      .map((row) => row.data as Pedido)
      .filter((p) => p && typeof p.id === 'string')

    // Se tabela vazia, mantém blob (migração ainda não rodou / tenant novo).
    if (pedidos.length === 0 && (data.pedidos?.length ?? 0) > 0) {
      return data
    }

    const pedidoPlanilhaEnvio: Record<string, PedidoPlanilhaEnvioState> = {
      ...(data.pedidoPlanilhaEnvio ?? {}),
    }
    if (!planilhaRes.error) {
      for (const row of planilhaRes.rows) {
        const pedidoId = String(row.pedido_id)
        pedidoPlanilhaEnvio[pedidoId] = row.data as PedidoPlanilhaEnvioState
      }
    }

    return {
      ...data,
      pedidos: pedidos.length > 0 ? pedidos : data.pedidos,
      pedidoPlanilhaEnvio,
    }
  } catch (error) {
    console.warn('[AcompOPMS] read pedidos indisponível:', error)
    return data
  }
}
