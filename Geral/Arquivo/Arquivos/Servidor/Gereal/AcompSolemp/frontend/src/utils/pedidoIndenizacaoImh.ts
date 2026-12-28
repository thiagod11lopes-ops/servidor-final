import type { AppData, ImhAbaLinha, ImhMedicamentoLinha, Pedido } from '@/types'
import { loadAppData, peekAppDataCache } from '@/mocks/seed'
import { linhaImhValorIndenizarNumerico } from '@/utils/imhAbaForm'
import { linhaImhMedicamentoValorIndenizarNumerico } from '@/utils/imhMedicamentoForm'
import { parsePctIndenizar, pctIndenizarFromVinculo } from '@/utils/pctIndenizarVinculo'
import { pedidoPlanilhaArquivada } from '@/utils/pedidoPlanilhaArquivo'
import { pedidoEtapaConcluidaParaChave } from '@/utils/perfilEtapa'
import { somarPctIndenizarDoPedido } from '@/utils/totalIndenizado'

export interface PedidoIndenizacaoImh {
  valor: number
  label: string
  percentual: string
}

/** Confecção, Aguardando NE/empenho e Empenhado não usam valor a indenizar. */
const ETAPAS_SEM_VALOR_INDENIZAR = new Set([
  'DIV_MAT_CONFECCAO_SOLEMP',
  'DIV_MAT_FINANCAS',
  'DIV_MAT_EMPENHADO',
])

export function etapaExibeValorIndenizar(chave?: string | null): boolean {
  if (!chave) return true
  return !ETAPAS_SEM_VALOR_INDENIZAR.has(chave)
}

function valorImh(linha: ImhAbaLinha): number {
  return linhaImhValorIndenizarNumerico({
    ...linha,
    quantidade: linha.quantidade ?? '',
    valorUnit: linha.valorUnit ?? '',
    valorTotal: linha.valorTotal ?? '',
    pctIndenizar: pctIndenizarFromVinculo(linha.vinculo ?? '') ?? linha.pctIndenizar ?? '',
  })
}

function valorMedicamento(linha: ImhMedicamentoLinha): number {
  return linhaImhMedicamentoValorIndenizarNumerico({
    ...linha,
    qtd: linha.qtd ?? '',
    valorUnitario: linha.valorUnitario ?? '',
    total: linha.total ?? '',
    vinculo: linha.vinculo ?? '',
    pctIndenizar: linha.pctIndenizar ?? '',
  })
}

export function resolverIndenizacaoPedidoImh(
  pedido: Pedido,
  data: AppData = peekAppDataCache() ?? loadAppData(),
): PedidoIndenizacaoImh | null {
  const etapas = data.workflowEtapas ?? []
  const envio = data.pedidoPlanilhaEnvio?.[pedido.id]
  const refs = new Set<string>([
    pedido.etapaAtualId,
    ...(pedido.etapasAtivasIds ?? []),
    ...(pedido.etapasHistorico ?? []).flatMap((h) => [h.etapaId, h.etapaNome]),
  ])
  for (const arquivo of data.processosArquivados ?? []) {
    if (arquivo.pedidoId === pedido.id) refs.add(arquivo.etapaChave)
  }

  const passouPor = (chave: string, nome: string) => {
    if (refs.has(chave) || refs.has(`etapa-${chave.toLowerCase()}`) || refs.has(nome)) {
      return true
    }
    return etapas.some((e) => e.chave === chave && (refs.has(e.id) || refs.has(e.nome)))
  }

  const indenizado = passouPor('DIV_MAT_INDENIZADO', 'Indenizado')
  const arquivado = pedidoPlanilhaArquivada(
    pedido.id,
    data.pedidoPlanilhaEnvio,
    data.processosArquivados,
  )
  const passouImh =
    indenizado ||
    arquivado ||
    passouPor('DIV_MAT_CONTABILIDADE_IMH', 'IMH') ||
    Boolean(envio?.recebidaImhEm || envio?.encaminhadaImhEm)
  if (!passouImh) return null

  const livres = data.planilhasLivres?.[pedido.clinicaId]
  let valor = 0
  const percentuais = new Set<number>()
  const registrarPercentual = (vinculo: string | undefined, pct: string | undefined) => {
    const fracao = parsePctIndenizar(pctIndenizarFromVinculo(vinculo ?? '') ?? pct ?? '')
    if (fracao > 0) percentuais.add(fracao)
  }
  if (envio?.imhAbaLinhas?.length) {
    const atuais = new Map((livres?.imh?.linhas ?? []).map((l) => [l.id, l]))
    valor = envio.imhAbaLinhas.reduce((soma, original) => {
      const linha = atuais.get(original.id) ?? original
      const indenizacao = valorImh(linha)
      if (indenizacao > 0) registrarPercentual(linha.vinculo, linha.pctIndenizar)
      return soma + indenizacao
    }, 0)
  } else if (envio?.imhMedicamentoLinhas?.length) {
    const atuais = new Map((livres?.imhMedicamento?.linhas ?? []).map((l) => [l.id, l]))
    valor = envio.imhMedicamentoLinhas.reduce((soma, original) => {
      const linha = atuais.get(original.id) ?? original
      const indenizacao = valorMedicamento(linha)
      if (indenizacao > 0) registrarPercentual(linha.vinculo, linha.pctIndenizar)
      return soma + indenizacao
    }, 0)
  }
  if (valor <= 0) valor = somarPctIndenizarDoPedido(data, pedido)
  if (percentuais.size === 0 && valor > 0 && pedido.valor > 0) {
    percentuais.add(valor / pedido.valor)
  }
  const percentual = [...percentuais]
    .sort((a, b) => a - b)
    .map((p) => `${(p * 100).toLocaleString('pt-BR', { maximumFractionDigits: 2 })}%`)
    .join(' / ')

  const emImh =
    pedidoEtapaConcluidaParaChave(
      { ...pedido, etapasHistorico: pedido.etapasHistorico ?? [] },
      etapas,
      'DIV_MAT_CONTABILIDADE_IMH',
      data.processosArquivados,
    )
  const ativoImh = [pedido.etapaAtualId, ...(pedido.etapasAtivasIds ?? [])].some((id) =>
    etapas.some((e) => e.id === id && e.chave === 'DIV_MAT_CONTABILIDADE_IMH'),
  )
  const concluido = emImh || (!ativoImh && (indenizado || arquivado))

  return {
    valor,
    percentual,
    label: concluido ? 'Valor indenizado' : 'Valor a indenizar',
  }
}
