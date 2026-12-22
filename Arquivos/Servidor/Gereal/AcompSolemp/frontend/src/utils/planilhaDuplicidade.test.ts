import { describe, expect, it } from 'vitest'
import type { AppData, ImhAbaLinha, Pedido } from '@/types'
import { buscarLinhasRepetidas, normalizarCelula } from '@/utils/planilhaDuplicidade'

function linha(id: string, patch: Partial<ImhAbaLinha> = {}): ImhAbaLinha {
  return {
    id,
    data: '05/12/2026',
    nip: '12345678',
    nomeUsuario: 'Fulano de Tal',
    vinculo: 'TITULAR',
    descricao: 'Material X',
    nipTitular: '12345678',
    valorUnit: '1.234,50',
    quantidade: '2',
    valorTotal: '2.469,00',
    pctIndenizar: '100',
    ...patch,
  }
}

function montarData(opts: {
  pedidoClinica?: string
  concluido?: boolean
  arquivado?: boolean
  linhasAnteriores: ImhAbaLinha[]
}): AppData {
  const pedido = {
    id: 'ped-1',
    numero: 'PED-001',
    clinicaId: opts.pedidoClinica ?? 'clin-1',
    concluido: opts.concluido ?? false,
    etapaAtualId: 'et-1',
    etapasAtivasIds: ['et-1'],
  } as unknown as Pedido
  return {
    pedidos: [pedido],
    workflowEtapas: [{ id: 'et-1', nome: 'Auditoria' }],
    pedidoPlanilhaEnvio: {
      'ped-1': { imhAbaLinhas: opts.linhasAnteriores, enviadoEm: '2026-12-01T10:00:00.000Z' },
    },
    processosArquivados: opts.arquivado
      ? [
          {
            id: 'arq-1',
            pedidoId: 'ped-1',
            pedidoNumero: 'PED-001',
            arquivoNome: 'planilha.pdf',
            etapaNome: 'Financeiro',
            concluidoEm: '2026-12-10T10:00:00.000Z',
          },
        ]
      : [],
  } as unknown as AppData
}

describe('normalizarCelula', () => {
  it('trata datas, valores e texto em formatos diferentes como iguais', () => {
    expect(normalizarCelula('05/12/2026')).toBe(normalizarCelula('2026-12-05'))
    expect(normalizarCelula('R$ 1.234,50')).toBe(normalizarCelula('1234,5'))
    expect(normalizarCelula('  Ação  Médica ')).toBe(normalizarCelula('acao medica'))
  })

  it('mantém NIP numérico como texto (zeros à esquerda contam)', () => {
    expect(normalizarCelula('0123')).not.toBe(normalizarCelula('123'))
  })
})

describe('buscarLinhasRepetidas', () => {
  it('encontra linha idêntica já enviada e informa PED e etapa', () => {
    const data = montarData({ linhasAnteriores: [linha('antiga')] })
    const resultado = buscarLinhasRepetidas({
      data,
      clinicaId: 'clin-1',
      imhAba: [linha('nova', { descricao: 'material x' })],
    })
    expect(resultado).toHaveLength(1)
    expect(resultado[0].ocorrencias[0]).toMatchObject({
      pedidoNumero: 'PED-001',
      situacao: 'Em andamento',
    })
    expect(resultado[0].ocorrencias[0].local).toContain('Auditoria')
  })

  it('informa onde está arquivado', () => {
    const data = montarData({
      concluido: true,
      arquivado: true,
      linhasAnteriores: [linha('antiga')],
    })
    const [repetida] = buscarLinhasRepetidas({
      data,
      clinicaId: 'clin-1',
      imhAba: [linha('nova')],
    })
    expect(repetida.ocorrencias[0].situacao).toBe('Arquivado')
    expect(repetida.ocorrencias[0].local).toContain('planilha.pdf')
  })

  it('não acusa quando qualquer campo difere', () => {
    const data = montarData({ linhasAnteriores: [linha('antiga')] })
    const resultado = buscarLinhasRepetidas({
      data,
      clinicaId: 'clin-1',
      imhAba: [linha('nova', { quantidade: '3' })],
    })
    expect(resultado).toHaveLength(0)
  })

  it('só compara dentro da mesma clínica', () => {
    const data = montarData({ pedidoClinica: 'clin-2', linhasAnteriores: [linha('antiga')] })
    expect(
      buscarLinhasRepetidas({ data, clinicaId: 'clin-1', imhAba: [linha('nova')] }),
    ).toHaveLength(0)
  })

  it('ignora a mesma linha reenviada e o pedido em correção', () => {
    const data = montarData({ linhasAnteriores: [linha('mesma')] })
    expect(
      buscarLinhasRepetidas({ data, clinicaId: 'clin-1', imhAba: [linha('mesma')] }),
    ).toHaveLength(0)
    expect(
      buscarLinhasRepetidas({
        data,
        clinicaId: 'clin-1',
        ignorarPedidoId: 'ped-1',
        imhAba: [linha('outra')],
      }),
    ).toHaveLength(0)
  })

  it('ignora linhas vazias', () => {
    const vazia = linha('v', {
      data: '',
      nip: '',
      nomeUsuario: '',
      vinculo: '',
      descricao: '',
      nipTitular: '',
      valorUnit: '',
      quantidade: '',
      valorTotal: '',
      pctIndenizar: '',
    })
    const data = montarData({ linhasAnteriores: [{ ...vazia, id: 'v0' }] })
    expect(buscarLinhasRepetidas({ data, clinicaId: 'clin-1', imhAba: [vazia] })).toHaveLength(0)
  })
})
