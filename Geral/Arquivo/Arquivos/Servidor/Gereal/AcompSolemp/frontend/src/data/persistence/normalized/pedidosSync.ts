import type { AppData, Pedido, PedidoPlanilhaEnvioState } from '@/types'
import {
  isNormalizedDualWriteEnabled,
  isNormalizedReadEnabled,
} from '@/config/normalizedDataFlags'
import { getSupabaseClient } from '@/supabase/client'
import { getTenantId } from '@/services/tenantService'
import { unchangedWriteGuard } from '@/data/persistence/normalized/domainSync'
import { clinicaIdDoLoginAtual } from '@/data/persistence/normalized/clinicaIdLogada'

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

/** Dual-write: espelha pedidos + planilha envio nas tabelas normalizadas. */
export async function dualWritePedidos(data: AppData): Promise<void> {
  if (!isNormalizedDualWriteEnabled('pedidos')) return
  const tenantId = getTenantId()
  if (!tenantId) return

  const guard = unchangedWriteGuard(`${tenantId}:pedidos`, [
    data.pedidos ?? [],
    data.pedidoPlanilhaEnvio ?? {},
  ])
  if (guard.skip) return

  const client = getSupabaseClient()
  const escopo = await pedidosDaClinicaLogada(client, data)
  const { error } = await client.rpc('sync_pedidos_from_appdata', {
    p_tenant_id: tenantId,
    p_pedidos: escopo.pedidos,
    p_planilha_envio: escopo.planilhas,
  })
  if (error) {
    throw new Error(error.message || 'O servidor recusou a gravação do pedido.')
  }

  const ids = escopo.pedidos.map((pedido) => pedido.id).filter(Boolean)
  if (ids.length > 0) {
    const presentes = new Set<string>()
    for (let i = 0; i < ids.length; i += 80) {
      const fatia = ids.slice(i, i + 80)
      const { data: gravados, error: leitura } = await client
        .from('pedidos')
        .select('id')
        .eq('tenant_id', tenantId)
        .in('id', fatia)
      if (leitura) throw new Error(leitura.message)
      for (const row of gravados ?? []) presentes.add(String(row.id))
    }
    if (ids.some((id) => !presentes.has(id))) {
      throw new Error('Pedido não gravado no servidor.')
    }
  }

  const planilhaIds = Object.keys(escopo.planilhas).filter(Boolean)
  if (planilhaIds.length > 0) {
    const presentes = new Set<string>()
    for (let i = 0; i < planilhaIds.length; i += 80) {
      const fatia = planilhaIds.slice(i, i + 80)
      const { data: planilhas, error: leituraPlanilha } = await client
        .from('pedido_planilha_envio')
        .select('pedido_id')
        .eq('tenant_id', tenantId)
        .in('pedido_id', fatia)
      if (leituraPlanilha) throw new Error(leituraPlanilha.message)
      for (const row of planilhas ?? []) presentes.add(String(row.pedido_id))
    }
    if (planilhaIds.some((id) => !presentes.has(id))) {
      throw new Error('Planilha enviada não gravada no servidor.')
    }
  }
  guard.commit()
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
    const client = getSupabaseClient()
    const [pedidosRes, planilhaRes] = await Promise.all([
      client.from('pedidos').select('id, data').eq('tenant_id', tenantId),
      client.from('pedido_planilha_envio').select('pedido_id, data').eq('tenant_id', tenantId),
    ])

    if (pedidosRes.error) {
      console.warn('[AcompOPMS] read pedidos:', pedidosRes.error.message)
      return data
    }

    const pedidos = (pedidosRes.data ?? [])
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
      for (const row of planilhaRes.data ?? []) {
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
