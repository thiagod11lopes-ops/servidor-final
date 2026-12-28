import type { Pedido, WorkflowEtapa } from '@/types'
import { resolveEtapaFromRef } from '@/utils/workflow'

type PedidoEtapa = Pick<
  Pedido,
  'concluido' | 'etapasAtivasIds' | 'etapasHistorico' | 'etapaAtualId'
> & {
  etapaAtual?: Pick<WorkflowEtapa, 'id' | 'nome'>
}

function etapaDoHistorico(
  pedido: PedidoEtapa,
  etapaId: string,
  etapas: WorkflowEtapa[],
): WorkflowEtapa | undefined {
  const direta = etapas.find((etapa) => etapa.id === etapaId)
  if (direta) return direta
  const hist = pedido.etapasHistorico.find((item) => item.etapaId === etapaId)
  return resolveEtapaFromRef(etapaId, hist?.etapaNome, etapas)
}

/** Etapas ainda abertas. Processo concluído não mantém a última etapa como atual. */
export function etapasAtivasExibidas(
  pedido: PedidoEtapa,
  etapas: WorkflowEtapa[],
): WorkflowEtapa[] {
  if (pedido.concluido) return []
  const ids = pedido.etapasAtivasIds?.length
    ? pedido.etapasAtivasIds
    : pedido.etapaAtualId
      ? [pedido.etapaAtualId]
      : []
  const vistas = new Set<string>()
  const ativas: WorkflowEtapa[] = []
  for (const id of ids) {
    const etapa = etapaDoHistorico(pedido, id, etapas)
    if (!etapa || vistas.has(etapa.id)) continue
    vistas.add(etapa.id)
    ativas.push(etapa)
  }
  return ativas.sort((a, b) => a.ordem - b.ordem)
}

function nomesDoHistorico(pedido: PedidoEtapa): string[] {
  const ids = pedido.etapasAtivasIds?.length
    ? pedido.etapasAtivasIds
    : pedido.etapaAtualId
      ? [pedido.etapaAtualId]
      : []
  const nomes: string[] = []
  for (const id of ids) {
    const aberto = pedido.etapasHistorico.find(
      (item) => item.etapaId === id && !item.dataConclusao,
    )
    const hist = aberto ?? pedido.etapasHistorico.find((item) => item.etapaId === id)
    if (hist?.etapaNome && !nomes.includes(hist.etapaNome)) nomes.push(hist.etapaNome)
  }
  return nomes
}

/** Texto da etapa nas listas: etapas ativas em paralelo, ou Concluído. */
export function nomeEtapaExibida(pedido: PedidoEtapa, etapas?: WorkflowEtapa[]): string {
  if (pedido.concluido) return 'Concluído'
  if (etapas?.length) {
    const nomes = etapasAtivasExibidas(pedido, etapas).map((etapa) => etapa.nome)
    if (nomes.length) return nomes.join(' · ')
  }
  const nomes = nomesDoHistorico(pedido)
  if (nomes.length) return nomes.join(' · ')
  return pedido.etapaAtual?.nome ?? '—'
}

/**
 * No cartão do setor, a etapa mostrada é a etapa ativa daquele setor.
 * No fluxo paralelo a Confecção pode continuar aberta enquanto a IMH também age.
 */
export function nomeEtapaExibidaNoSetor(
  pedido: PedidoEtapa,
  etapas: WorkflowEtapa[],
  chavesSetor: string[],
): string {
  if (pedido.concluido) return 'Concluído'
  const ativas = etapasAtivasExibidas(pedido, etapas)
  const doSetor = chavesSetor
    .map((chave) => ativas.find((etapa) => etapa.chave === chave))
    .filter((etapa): etapa is WorkflowEtapa => Boolean(etapa))
  if (doSetor.length) return doSetor.map((etapa) => etapa.nome).join(' · ')

  const concluidasDoSetor = chavesSetor
    .map((chave) => etapas.find((etapa) => etapa.chave === chave))
    .filter((etapa): etapa is WorkflowEtapa => Boolean(etapa))
    .filter((etapa) =>
      pedido.etapasHistorico.some((item) => {
        if (!item.dataConclusao) return false
        const resolvida = resolveEtapaFromRef(item.etapaId, item.etapaNome, etapas)
        return resolvida?.id === etapa.id || item.etapaId === etapa.id
      }),
    )
  if (concluidasDoSetor.length && ativas.length) {
    return concluidasDoSetor.map((etapa) => etapa.nome).join(' · ')
  }
  return nomeEtapaExibida(pedido, etapas)
}
