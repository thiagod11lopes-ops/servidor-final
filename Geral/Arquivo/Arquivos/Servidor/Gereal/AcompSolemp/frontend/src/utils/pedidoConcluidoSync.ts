import type { Pedido } from '@/types'

/**
 * Versões anteriores ativavam a última etapa de pedidos concluídos ao carregar os dados.
 * Restaura a lista vazia do servidor, preservando as demais alterações locais.
 */
export function restaurarEtapasPedidoConcluido(
  local: Pedido,
  servidor: Partial<Pedido> | null | undefined,
): Pedido {
  if (
    local.concluido &&
    servidor?.concluido &&
    local.etapaAtualId === servidor.etapaAtualId &&
    Array.isArray(servidor.etapasAtivasIds) &&
    servidor.etapasAtivasIds.length === 0 &&
    local.etapasAtivasIds?.length === 1 &&
    local.etapasAtivasIds[0] === local.etapaAtualId
  ) {
    return { ...local, etapasAtivasIds: [] }
  }
  return local
}
