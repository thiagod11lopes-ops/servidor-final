import type { PedidoPlanilhaEnvioState, ProcessoArquivado } from '@/types'

export function pedidoPlanilhaArquivada(
  pedidoId: string,
  planilhaEnvio?: Record<string, PedidoPlanilhaEnvioState>,
  processosArquivados?: ProcessoArquivado[],
): boolean {
  if (planilhaEnvio?.[pedidoId]?.arquivadaEm) return true
  return Boolean(
    processosArquivados?.some(
      (item) => item.pedidoId === pedidoId && item.etapaChave === 'DIV_MAT_CONTABILIDADE_IMH',
    ),
  )
}
