import { describe, expect, it } from 'vitest'
import type { Pedido } from '@/types'
import { enrichPedido, enrichPedidoCached, type EnrichContext } from '@/utils/workflow'

const etapa = { id: 'e1', chave: 'SOLICITACAO', nome: 'Solicitação', ordem: 1, prazoDias: 5, alertaVencimentoDias: 1, prazoCorrecaoDias: 2, perfilResponsavel: 'CLINICA', ativo: true }

function context(): EnrichContext {
  return {
    clinicas: [{ id: 'c1', nome: 'Clínica', responsavel: 'R', telefone: '' }],
    empresas: [{ id: 'm1', razaoSocial: 'E', nomeFantasia: 'E', cnpj: '', contato: '', telefone: '', email: '' }],
    materiais: [{ id: 'mat1', descricao: 'M', fabricante: '', unidade: 'UN' }],
    etapas: [etapa] as never,
    usuarios: [{ id: 'u1', nome: 'U' }, { id: 'u1', nome: 'duplicado' }] as never,
    solemp: [{ id: 's1', numero: '1', pedidoId: 'p1', data: '', assinada: false, arquivoPDF: null }] as never,
    notasFiscais: [],
  }
}

const pedido = {
  id: 'p1', numero: '1/2026', clinicaId: 'c1', empresaId: 'm1', materialId: 'mat1', valor: 10,
  etapaAtualId: 'e1', etapasAtivasIds: ['e1'], responsavelAtualId: 'u1', concluido: false,
  etapasHistorico: [{ etapaId: 'e1', etapaNome: 'Solicitação', dataInicio: new Date().toISOString(), dataConclusao: null }],
} as unknown as Pedido

describe('enrichPedidoCached', () => {
  it('resultado igual ao enrichPedido (inclui 1ª ocorrência em duplicados)', () => {
    const ctx = context()
    expect(enrichPedidoCached(pedido, ctx)).toEqual(enrichPedido(pedido, ctx))
    expect(enrichPedidoCached(pedido, ctx)?.responsavelAtual?.nome).toBe('U')
    expect(enrichPedidoCached(pedido, ctx)?.solemp?.id).toBe('s1')
  })

  it('reaproveita enquanto pedido e contexto são os mesmos e recalcula quando mudam', () => {
    const ctx = context()
    const first = enrichPedidoCached(pedido, ctx)
    expect(enrichPedidoCached(pedido, { ...ctx })).toBe(first) // mesmas listas

    const edited = { ...pedido, valor: 99 } as Pedido
    expect(enrichPedidoCached(edited, ctx)?.valor).toBe(99) // outro objeto → recalcula

    const ctx2 = { ...ctx, solemp: [] }
    expect(enrichPedidoCached(pedido, ctx2)).not.toBe(first)
    expect(enrichPedidoCached(pedido, ctx2)?.solemp).toBeNull() // lista de contexto mudou
  })
})
