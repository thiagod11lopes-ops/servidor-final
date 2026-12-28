import { describe, expect, it } from 'vitest'
import type { Pedido, ProcessoArquivado, WorkflowEtapa } from '@/types'
import {
  getEtapasAtivasIds,
  pedidoEtapaConcluidaParaChave,
  pedidoRelacionadoParaChave,
  pedidoRelacionadoParaPerfil,
} from '@/utils/perfilEtapa'

const etapas = [
  { id: 'etapa-div_mat_financas', chave: 'DIV_MAT_FINANCAS', nome: 'Aguardando NE' },
  { id: 'etapa-div_mat_empenhado', chave: 'DIV_MAT_EMPENHADO', nome: 'Empenhado' },
] as WorkflowEtapa[]

const pedidoConcluido = {
  id: 'pedido-lote-1798494854207',
  concluido: true,
  etapaAtualId: 'etapa-div_mat_empenhado',
  etapasAtivasIds: [],
  etapasHistorico: [
    {
      etapaId: 'etapa-div_mat_financas',
      etapaNome: 'Aguardando NE',
      dataConclusao: '2026-12-28T21:56:05.095Z',
    },
    {
      etapaId: 'etapa-div_mat_empenhado',
      etapaNome: 'Empenhado',
      dataConclusao: '2026-12-28T21:56:05.095Z',
    },
  ],
} as unknown as Pedido

const arquivos = [
  {
    pedidoId: pedidoConcluido.id,
    etapaChave: 'DIV_MAT_EMPENHADO',
  },
] as ProcessoArquivado[]

describe('aba Empenhado depois do envio de Aguardando NE', () => {
  it('não trata a última etapa como ativa quando o processo já concluiu', () => {
    expect(getEtapasAtivasIds(pedidoConcluido)).toEqual([])
  })

  it('mantém o processo concluído na lista e no detalhe de Empenhado', () => {
    expect(
      pedidoEtapaConcluidaParaChave(pedidoConcluido, etapas, 'DIV_MAT_EMPENHADO', arquivos),
    ).toBe(true)
    expect(
      pedidoRelacionadoParaChave(pedidoConcluido, etapas, 'DIV_MAT_EMPENHADO', arquivos),
    ).toBe(true)
    expect(
      pedidoRelacionadoParaPerfil(
        pedidoConcluido,
        etapas,
        'FINANCEIRO',
        arquivos,
        { perfil: 'FINANCEIRO', perfis: ['FINANCEIRO'] },
      ),
    ).toBe(true)
  })

  it('continua usando a etapa atual quando o processo ainda está aberto e a fila veio vazia', () => {
    const aberto = {
      ...pedidoConcluido,
      concluido: false,
      etapasAtivasIds: [],
    } as unknown as Pedido
    expect(getEtapasAtivasIds(aberto)).toEqual(['etapa-div_mat_empenhado'])
  })
})
