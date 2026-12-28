import { describe, expect, it } from 'vitest'
import { DEFAULT_WORKFLOW_ETAPAS } from '@/mocks/seed'
import type { Pedido, WorkflowEtapa } from '@/types'
import {
  nomeEtapaExibida,
  nomeEtapaExibidaNoSetor,
} from '@/utils/etapaExibida'

const etapas: WorkflowEtapa[] = DEFAULT_WORKFLOW_ETAPAS.map((etapa, index) => ({
  ...etapa,
  id: `etapa-${etapa.chave.toLowerCase()}`,
  ordem: etapa.ordem ?? index + 1,
}))

function etapa(chave: string): WorkflowEtapa {
  const found = etapas.find((item) => item.chave === chave)
  if (!found) throw new Error(chave)
  return found
}

function pedidoBase(parcial: Partial<Pedido>): Pedido {
  const confeccao = etapa('DIV_MAT_CONFECCAO_SOLEMP')
  const imh = etapa('DIV_MAT_CONTABILIDADE_IMH')
  return {
    id: 'p1',
    numero: 'PED-1',
    clinicaId: 'c1',
    empresaId: 'e1',
    materialId: 'm1',
    valor: 1,
    dataSolicitacao: '2026-01-01',
    etapaAtualId: confeccao.id,
    etapasAtivasIds: [confeccao.id, imh.id],
    responsavelAtualId: null,
    concluido: false,
    etapasHistorico: [
      {
        etapaId: confeccao.id,
        etapaNome: confeccao.nome,
        responsavelId: null,
        responsavelNome: null,
        dataInicio: '2026-01-01',
        dataConclusao: null,
        observacao: '',
        arquivos: [],
      },
      {
        etapaId: imh.id,
        etapaNome: imh.nome,
        responsavelId: null,
        responsavelNome: null,
        dataInicio: '2026-01-02',
        dataConclusao: null,
        observacao: '',
        arquivos: [],
      },
    ],
    ...parcial,
  } as unknown as Pedido
}

describe('etapa exibida', () => {
  it('lista as etapas ativas do fluxo paralelo', () => {
    const pedido = pedidoBase({})
    expect(nomeEtapaExibida(pedido, etapas)).toBe(
      `${etapa('DIV_MAT_CONTABILIDADE_IMH').nome} · ${etapa('DIV_MAT_CONFECCAO_SOLEMP').nome}`,
    )
  })

  it('no cartão da IMH mostra a IMH, mesmo com a Confecção ainda ativa', () => {
    const pedido = pedidoBase({})
    expect(
      nomeEtapaExibidaNoSetor(pedido, etapas, ['DIV_MAT_CONTABILIDADE_IMH']),
    ).toBe(etapa('DIV_MAT_CONTABILIDADE_IMH').nome)
  })

  it('depois do pagamento mostra Concluído, sem ficar em Finanças', () => {
    const financas = etapa('DIV_MAT_FINANCAS')
    const pedido = pedidoBase({
      etapaAtualId: financas.id,
      etapasAtivasIds: [],
      concluido: true,
      etapasHistorico: [
        {
          etapaId: financas.id,
          etapaNome: financas.nome,
          responsavelId: null,
          responsavelNome: null,
          dataInicio: '2026-01-01',
          dataConclusao: '2026-01-03',
          observacao: '',
          arquivos: [],
        },
      ],
    })
    expect(nomeEtapaExibida(pedido, etapas)).toBe('Concluído')
    expect(nomeEtapaExibidaNoSetor(pedido, etapas, ['DIV_MAT_FINANCAS'])).toBe('Concluído')
  })
})
