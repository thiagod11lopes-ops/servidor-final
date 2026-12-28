import { useCloudAppDataSync } from '@/config/dataSource'
import { loadAppData, saveAppData } from '@/mocks/seed'
import { getSupabaseClient } from '@/supabase/client'
import { getTenantId } from '@/services/tenantService'
import type { Pedido, User } from '@/types'
import { revertPedidoEtapa } from '@/utils/workflowAdvance'

function newRows<T extends { id: string; pedidoId?: string | null }>(
  before: T[] | undefined,
  after: T[] | undefined,
  pedidoId: string,
): T[] {
  const known = new Set((before ?? []).map((row) => row.id))
  return (after ?? []).filter(
    (row) => row?.id && !known.has(row.id) && row.pedidoId === pedidoId,
  )
}

/** Gestor volta exatamente uma etapa pela rotina do servidor. */
export async function gestorReverterEtapa(
  pedidoId: string,
  usuario: User,
  motivo: string,
): Promise<void> {
  const texto = motivo.trim()
  if (texto.length < 10) {
    throw new Error('Informe o motivo com pelo menos 10 caracteres.')
  }

  const dadosAntes = loadAppData()
  let revEsperada: number | null = null
  if (useCloudAppDataSync()) {
    const tenantId = getTenantId()
    if (!tenantId) throw new Error('Hospital não identificado.')
    const client = getSupabaseClient()
    const { data: atual, error: leitura } = await client
      .from('pedidos')
      .select('rev, data')
      .eq('tenant_id', tenantId)
      .eq('id', pedidoId)
      .maybeSingle()
    if (leitura) throw new Error(leitura.message)
    if (!atual?.data) throw new Error('Pedido não encontrado no servidor.')
    revEsperada = atual.rev
    const pedidoServidor = atual.data as Pedido
    const indice = dadosAntes.pedidos.findIndex((item) => item.id === pedidoId)
    if (indice >= 0) dadosAntes.pedidos[indice] = pedidoServidor
    else dadosAntes.pedidos.push(pedidoServidor)
  }
  const pedido = dadosAntes.pedidos.find((item) => item.id === pedidoId)
  if (!pedido) throw new Error('Pedido não encontrado')
  const clinica = dadosAntes.clinicas.find((item) => item.id === pedido.clinicaId)
  if (!clinica) throw new Error('Clínica do pedido não encontrada')

  const dadosDepois = revertPedidoEtapa(
    structuredClone(dadosAntes),
    pedidoId,
    usuario,
    texto,
    clinica.nome,
  )
  const pedidoNovo = dadosDepois.pedidos.find((item) => item.id === pedidoId)
  if (!pedidoNovo) throw new Error('Erro ao reverter etapa')

  if (useCloudAppDataSync()) {
    const tenantId = getTenantId()
    if (!tenantId) throw new Error('Hospital não identificado.')
    const client = getSupabaseClient()
    const reversoes = newRows(dadosAntes.reversoes, dadosDepois.reversoes, pedidoId)
    const { data, error } = await client.rpc('revert_pedido_etapa', {
      p_tenant_id: tenantId,
      p_pedido_id: pedidoId,
      p_rev_esperada: revEsperada,
      p_payload: {
        pedido: pedidoNovo,
        historico: newRows(dadosAntes.historico, dadosDepois.historico, pedidoId),
        notificacoes: newRows(dadosAntes.notificacoes, dadosDepois.notificacoes, pedidoId),
        reversao: reversoes[reversoes.length - 1],
      },
    })
    if (error) throw new Error(error.message)
    const row = (Array.isArray(data) ? data[0] : data) as
      | { result_status?: string; result_message?: string | null }
      | null
    if (!row?.result_status || row.result_status !== 'ok') {
      throw new Error(row?.result_message || 'O servidor não permitiu voltar esta etapa.')
    }
  }

  saveAppData(dadosDepois)
}
