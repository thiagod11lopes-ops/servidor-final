import type {
  AppData,
  ClinicaPlanilhasLivresState,
  ConsumoPlanilhaClinicaState,
  Pedido,
  PedidoPlanilhaEnvioState,
} from '@/types'
import { isPedidoLote, rowIdFromPedidoId } from '@/utils/consumoMaterialIds'
import { removePedidosFromAppData } from '@/utils/pedidoCleanup'
import { nextPlanilhaEditedAt } from '@/utils/planilhasLivresVersion'

export type PedidoExclusao = NonNullable<AppData['pedidosExclusoes']>[string]

export function linhasDoPedido(pedido: Pedido, envio?: PedidoPlanilhaEnvioState): string[] {
  const ids = new Set<string>(pedido.consumoRowIds ?? [])
  for (const linhas of [envio?.imhMedicamentoLinhas, envio?.imhAbaLinhas, envio?.divMaterialLinhas]) {
    for (const linha of linhas ?? []) {
      if (linha?.id) ids.add(linha.id)
    }
  }
  if (ids.size === 0) {
    for (const linha of envio?.linhas ?? []) {
      const id = linha.pacienteGrupoId || linha.id
      if (id) ids.add(id)
    }
  }
  if (ids.size === 0 && !isPedidoLote(pedido.id)) {
    ids.add(rowIdFromPedidoId(pedido.id))
  }
  ids.delete('')
  return [...ids]
}

function filtrar(lista: string[] | undefined, ids: Set<string>): string[] | undefined {
  if (!lista || !lista.some((id) => ids.has(id))) return lista
  return lista.filter((id) => !ids.has(id))
}

export function linhasLiberadasDaClinica(data: AppData, clinicaId: string): Set<string> {
  const liberadas = new Set<string>()
  if (!data.pedidosExclusoes) return liberadas
  for (const exclusao of Object.values(data.pedidosExclusoes)) {
    if (!exclusao) continue
    if (exclusao.clinicaId && exclusao.clinicaId !== clinicaId) continue
    for (const id of exclusao.rowIds ?? []) liberadas.add(id)
  }
  if (liberadas.size === 0) return liberadas

  for (const pedido of data.pedidos ?? []) {
    if (pedido.clinicaId !== clinicaId) continue
    if (data.pedidosExclusoes[pedido.id]) continue
    for (const id of linhasDoPedido(pedido, data.pedidoPlanilhaEnvio?.[pedido.id])) {
      liberadas.delete(id)
    }
  }
  return liberadas
}

export function liberarPlanilhaLivre(
  state: ClinicaPlanilhasLivresState,
  ids: Set<string>,
): ClinicaPlanilhasLivresState {
  if (!state || ids.size === 0) return state
  let next = state
  const div = filtrar(state.finalizedDivMaterialIds, ids)
  if (div !== state.finalizedDivMaterialIds) next = { ...next, finalizedDivMaterialIds: div }
  if (state.imh) {
    const imh = filtrar(state.imh.finalizedImhIds, ids)
    if (imh !== state.imh.finalizedImhIds) {
      next = { ...next, imh: { ...state.imh, finalizedImhIds: imh ?? [] } }
    }
  }
  if (state.imhMedicamento) {
    const med = filtrar(state.imhMedicamento.finalizedImhIds, ids)
    if (med !== state.imhMedicamento.finalizedImhIds) {
      next = {
        ...next,
        imhMedicamento: { ...state.imhMedicamento, finalizedImhIds: med ?? [] },
      }
    }
  }
  if (next !== state) next.editedAt = nextPlanilhaEditedAt(state)
  return next
}

function liberarConsumo(
  state: ConsumoPlanilhaClinicaState,
  ids: Set<string>,
): ConsumoPlanilhaClinicaState {
  if (!state || ids.size === 0) return state
  const todos = filtrar(state.finalizedRowIds, ids)
  const auditoria = filtrar(state.finalizedAuditoriaRowIds, ids)
  const material = filtrar(state.finalizedMaterialRowIds, ids)
  if (
    todos === state.finalizedRowIds &&
    auditoria === state.finalizedAuditoriaRowIds &&
    material === state.finalizedMaterialRowIds
  ) {
    return state
  }
  return {
    ...state,
    finalizedRowIds: todos ?? [],
    ...(auditoria !== undefined ? { finalizedAuditoriaRowIds: auditoria } : {}),
    ...(material !== undefined ? { finalizedMaterialRowIds: material } : {}),
  }
}

/** Remove qualquer cópia local de PEDs excluídos definitivamente. */
export function aplicarExclusoesIndividuais(data: AppData): boolean {
  const exclusoes = data.pedidosExclusoes
  if (!exclusoes) return false
  const ids = new Set(Object.keys(exclusoes))
  if (ids.size === 0) return false
  let changed = false

  const pedidos = (data.pedidos ?? []).filter((p) => !ids.has(p.id))
  if (pedidos.length !== (data.pedidos ?? []).length) {
    data.pedidos = pedidos
    changed = true
  }

  const filtrarVinculos = <T extends { pedidoId?: string | null }>(lista: T[] | undefined) => {
    if (!lista) return lista
    const next = lista.filter((item) => !item?.pedidoId || !ids.has(item.pedidoId))
    if (next.length !== lista.length) {
      changed = true
      return next
    }
    return lista
  }

  data.historico = filtrarVinculos(data.historico) ?? []
  data.notificacoes = filtrarVinculos(data.notificacoes) ?? []
  data.solemp = filtrarVinculos(data.solemp) ?? []
  data.notasFiscais = filtrarVinculos(data.notasFiscais) ?? []
  data.arquivos = filtrarVinculos(data.arquivos) ?? []
  if (data.reversoes) data.reversoes = filtrarVinculos(data.reversoes) ?? []
  if (data.processosArquivados) {
    data.processosArquivados = filtrarVinculos(data.processosArquivados) ?? []
  }
  if (data.auditoria) data.auditoria = filtrarVinculos(data.auditoria) ?? []
  if (data.chatMensagens) {
    const chat = data.chatMensagens.filter((m) => {
      const pedidoId = (m as { pedidoId?: string }).pedidoId
      return !pedidoId || !ids.has(pedidoId)
    })
    if (chat.length !== data.chatMensagens.length) {
      data.chatMensagens = chat
      changed = true
    }
  }

  for (const mapa of [data.pedidoPlanilhaEnvio, data.planilhaAnexosPorPedido] as Array<
    Record<string, unknown> | undefined
  >) {
    if (!mapa) continue
    for (const id of ids) {
      if (id in mapa) {
        delete mapa[id]
        changed = true
      }
    }
  }

  const atuais = data.pedidosExcluidosIds ?? []
  if ([...ids].some((id) => !atuais.includes(id))) {
    data.pedidosExcluidosIds = [...new Set([...atuais, ...ids])]
    changed = true
  }

  if (data.planilhasLivres) {
    let next = data.planilhasLivres
    for (const [clinicaId, state] of Object.entries(data.planilhasLivres)) {
      const liberada = liberarPlanilhaLivre(state, linhasLiberadasDaClinica(data, clinicaId))
      if (liberada !== state) {
        if (next === data.planilhasLivres) next = { ...next }
        next[clinicaId] = liberada
        changed = true
      }
    }
    data.planilhasLivres = next
  }

  if (data.consumoPlanilha) {
    let next = data.consumoPlanilha
    for (const [clinicaId, state] of Object.entries(data.consumoPlanilha)) {
      const liberada = liberarConsumo(state, linhasLiberadasDaClinica(data, clinicaId))
      if (liberada !== state) {
        if (next === data.consumoPlanilha) next = { ...next }
        next[clinicaId] = liberada
        changed = true
      }
    }
    data.consumoPlanilha = next
  }

  return changed
}

export function excluirPedidoIndividual(
  data: AppData,
  pedidoId: string,
  info?: PedidoExclusao,
): void {
  const pedido = data.pedidos.find((p) => p.id === pedidoId)
  const exclusao =
    info ??
    (pedido
      ? {
          clinicaId: pedido.clinicaId || null,
          rowIds: linhasDoPedido(pedido, data.pedidoPlanilhaEnvio?.[pedidoId]),
        }
      : data.pedidosExclusoes?.[pedidoId])

  const reversoes = new Set(
    (data.reversoes ?? []).filter((r) => r.pedidoId === pedidoId).map((r) => r.id),
  )
  if (reversoes.size > 0) {
    data.notificacoes = (data.notificacoes ?? []).filter(
      (n) => !n.reversaoId || !reversoes.has(n.reversaoId),
    )
  }

  removePedidosFromAppData(data, new Set([pedidoId]))
  if (exclusao) {
    data.pedidosExclusoes = { ...(data.pedidosExclusoes ?? {}), [pedidoId]: exclusao }
  }
  aplicarExclusoesIndividuais(data)
}
