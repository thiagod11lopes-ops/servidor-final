import type { PedidoComDetalhes, PedidoPlanilhaEnvioState, WorkflowEtapa } from '@/types'
import { getEtapaByChave } from '@/utils/timelineFlow'
import type { TimelineEdgeState } from './types'

function historicoDaEtapa(
  pedido: PedidoComDetalhes,
  etapas: WorkflowEtapa[],
  chave: string,
) {
  const etapa = getEtapaByChave(etapas, chave)
  if (!etapa) return null
  return (
    pedido.etapasHistorico.find(
      (h) => h.etapaId === etapa.id || h.etapaNome === etapa.nome,
    ) ?? null
  )
}

function solicitacaoConcluida(pedido: PedidoComDetalhes, etapas: WorkflowEtapa[]): boolean {
  return Boolean(historicoDaEtapa(pedido, etapas, 'SOLICITACAO')?.dataConclusao)
}

/** Planilha / fluxo enviado do card de origem ao de destino. */
export function planilhaEnviadaEntre(
  fromChave: string,
  toChave: string,
  pedido: PedidoComDetalhes,
  etapas: WorkflowEtapa[],
  planilhaEnvio?: PedidoPlanilhaEnvioState | null,
): boolean {
  const rota = `${fromChave}->${toChave}`

  switch (rota) {
    case 'SOLICITACAO->DIV_MAT_AUDITORIA':
      return (
        solicitacaoConcluida(pedido, etapas) &&
        Boolean(historicoDaEtapa(pedido, etapas, 'DIV_MAT_AUDITORIA')?.dataInicio)
      )

    case 'SOLICITACAO->DIV_MAT_CONFECCAO_SOLEMP': {
      // Clínica → Confecção (só Confecção ou fluxo paralelo com Auditoria).
      // Qualquer uma das duas trilhas pode seguir primeiro.
      const confeccao = historicoDaEtapa(pedido, etapas, 'DIV_MAT_CONFECCAO_SOLEMP')
      return (
        solicitacaoConcluida(pedido, etapas) && Boolean(confeccao?.dataInicio)
      )
    }

    case 'DIV_MAT_AUDITORIA->DIV_MAT_CONFECCAO_SOLEMP': {
      // Legado: pedidos antigos em que a Auditoria ainda abria a Confecção.
      // Fluxo atual é paralelo (SOLICITACAO→CONFECCAO); esta aresta não é mais o caminho normal.
      const confeccao = historicoDaEtapa(pedido, etapas, 'DIV_MAT_CONFECCAO_SOLEMP')
      const auditoria = historicoDaEtapa(pedido, etapas, 'DIV_MAT_AUDITORIA')
      if (!confeccao?.dataInicio || !auditoria?.dataConclusao) return false
      const confInicio = Date.parse(confeccao.dataInicio)
      const audFim = Date.parse(auditoria.dataConclusao)
      return Number.isFinite(confInicio) && Number.isFinite(audFim) && confInicio >= audFim
    }

    case 'SOLICITACAO->DIV_MAT_CONTABILIDADE_IMH': {
      const contabilidade = historicoDaEtapa(pedido, etapas, 'DIV_MAT_CONTABILIDADE_IMH')
      const auditoria = historicoDaEtapa(pedido, etapas, 'DIV_MAT_AUDITORIA')
      const diretoImh =
        solicitacaoConcluida(pedido, etapas) &&
        Boolean(contabilidade?.dataInicio) &&
        !auditoria?.dataInicio
      const planilhaDiretaImh = Boolean(
        planilhaEnvio?.enviadoEm && !planilhaEnvio?.recebidaEm && !auditoria?.dataInicio,
      )
      return diretoImh || planilhaDiretaImh
    }

    case 'DIV_MAT_AUDITORIA->DIV_MAT_CONTABILIDADE_IMH': {
      const contabilidade = historicoDaEtapa(pedido, etapas, 'DIV_MAT_CONTABILIDADE_IMH')
      if (planilhaEnvio?.encaminhadaImhEm || planilhaEnvio?.recebidaImhEm) return true
      const auditoria = historicoDaEtapa(pedido, etapas, 'DIV_MAT_AUDITORIA')
      return Boolean(auditoria?.dataConclusao && contabilidade?.dataInicio)
    }

    case 'DIV_MAT_CONTABILIDADE_IMH->DIV_MAT_INDENIZADO': {
      const indenizado = historicoDaEtapa(pedido, etapas, 'DIV_MAT_INDENIZADO')
      const contabilidade = historicoDaEtapa(pedido, etapas, 'DIV_MAT_CONTABILIDADE_IMH')
      return Boolean(contabilidade?.dataConclusao && indenizado?.dataConclusao)
    }

    case 'DIV_MAT_CONFECCAO_SOLEMP->DIV_MAT_FINANCAS': {
      const confeccao = historicoDaEtapa(pedido, etapas, 'DIV_MAT_CONFECCAO_SOLEMP')
      const financas = historicoDaEtapa(pedido, etapas, 'DIV_MAT_FINANCAS')
      return Boolean(
        (confeccao?.dataConclusao || pedido.solemp) && financas?.dataInicio,
      )
    }

    case 'DIV_MAT_FINANCAS->DIV_MAT_EMPENHADO': {
      const financas = historicoDaEtapa(pedido, etapas, 'DIV_MAT_FINANCAS')
      const empenhado = historicoDaEtapa(pedido, etapas, 'DIV_MAT_EMPENHADO')
      return Boolean(financas?.dataConclusao && empenhado?.dataInicio)
    }

    default:
      return false
  }
}

export function resolvePlanilhaEdgeState(
  fromChave: string,
  toChave: string,
  pedido: PedidoComDetalhes,
  etapas: WorkflowEtapa[],
  planilhaEnvio?: PedidoPlanilhaEnvioState | null,
): TimelineEdgeState {
  if (
    planilhaEnviadaEntre(fromChave, toChave, pedido, etapas, planilhaEnvio)
  ) {
    return 'completed'
  }
  return 'waiting'
}
