import { describe, expect, it } from 'vitest'
import type { AppData, Pedido } from '@/types'
import { aplicarExclusoesIndividuais, excluirPedidoIndividual } from './exclusaoIndividual'

function criarDados(): AppData {
  const pedido = (id: string, rows?: string[]) =>
    ({
      id,
      clinicaId: 'c1',
      consumoRowIds: rows,
      etapasHistorico: [],
    }) as unknown as Pedido

  return {
    pedidos: [
      pedido('pedido-lote-1', ['imh1', 'div1']),
      pedido('pedido-lote-2', ['imh2']),
      pedido('pedido-lote-3'),
    ],
    workflowEtapas: [{ id: 'auditoria', chave: 'DIV_MAT_AUDITORIA' }],
    historico: [
      { id: 'h1', pedidoId: 'pedido-lote-1' },
      { id: 'h2', pedidoId: 'pedido-lote-2' },
    ],
    notificacoes: [{ id: 'n1', pedidoId: 'pedido-lote-1' }],
    solemp: [{ id: 's1', pedidoId: 'pedido-lote-1' }],
    notasFiscais: [],
    arquivos: [{ id: 'a1', pedidoId: 'pedido-lote-1' }],
    reversoes: [{ id: 'r1', pedidoId: 'pedido-lote-1' }],
    processosArquivados: [],
    auditoria: [
      { id: 'au1', pedidoId: 'pedido-lote-1' },
      { id: 'au2', pedidoId: 'pedido-lote-2' },
    ],
    pedidoPlanilhaEnvio: {
      'pedido-lote-1': { linhas: [] },
      'pedido-lote-2': { linhas: [] },
      'pedido-lote-3': { linhas: [], imhMedicamentoLinhas: [{ id: 'med1' }] },
    },
    planilhaAnexosPorPedido: {},
    planilhasLivres: {
      c1: {
        abas: [],
        abaAtivaId: null,
        imh: { linhas: [], finalizedImhIds: ['imh1', 'imh2'] },
        imhMedicamento: { linhas: [], finalizedImhIds: ['med1'] },
        finalizedDivMaterialIds: ['div1'],
      },
    },
    pedidosExcluidosIds: [],
  } as unknown as AppData
}

describe('exclusão individual de PED', () => {
  it('remove o PED e seus vínculos, preserva os demais e libera as linhas', () => {
    const data = criarDados()
    const antigo = structuredClone(data)
    excluirPedidoIndividual(data, 'pedido-lote-1')

    expect(data.pedidos.map((p) => p.id)).toEqual(['pedido-lote-2', 'pedido-lote-3'])
    expect(data.historico.map((h) => h.id)).toEqual(['h2'])
    expect(data.auditoria?.map((a) => a.id)).toEqual(['au2'])
    expect(data.arquivos).toEqual([])
    expect(data.solemp).toEqual([])
    expect(data.pedidoPlanilhaEnvio?.['pedido-lote-1']).toBeUndefined()
    expect(data.workflowEtapas).toHaveLength(1)
    expect(data.planilhasLivres?.c1.imh?.finalizedImhIds).toEqual(['imh2'])
    expect(data.planilhasLivres?.c1.finalizedDivMaterialIds).toEqual([])

    antigo.pedidosExclusoes = data.pedidosExclusoes
    expect(aplicarExclusoesIndividuais(antigo)).toBe(true)
    expect(antigo.pedidos.some((p) => p.id === 'pedido-lote-1')).toBe(false)
    expect(antigo.planilhasLivres?.c1.imh?.finalizedImhIds).toEqual(['imh2'])
  })

  it('libera linhas de medicação', () => {
    const data = criarDados()
    excluirPedidoIndividual(data, 'pedido-lote-3')
    expect(data.planilhasLivres?.c1.imhMedicamento?.finalizedImhIds).toEqual([])
  })

  it('mantém enviadas as linhas de um novo PED criado após a exclusão', () => {
    const data = criarDados()
    excluirPedidoIndividual(data, 'pedido-lote-1')
    data.pedidos.push({
      id: 'pedido-lote-4',
      clinicaId: 'c1',
      consumoRowIds: ['imh1', 'div1'],
      etapasHistorico: [],
    } as unknown as Pedido)
    data.planilhasLivres!.c1.imh!.finalizedImhIds = ['imh1', 'imh2']
    data.planilhasLivres!.c1.finalizedDivMaterialIds = ['div1']

    aplicarExclusoesIndividuais(data)
    expect(data.planilhasLivres?.c1.imh?.finalizedImhIds).toEqual(['imh1', 'imh2'])
    expect(data.planilhasLivres?.c1.finalizedDivMaterialIds).toEqual(['div1'])
  })
})
