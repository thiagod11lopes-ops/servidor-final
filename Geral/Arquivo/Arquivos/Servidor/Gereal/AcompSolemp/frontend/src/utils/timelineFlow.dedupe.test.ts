import { describe, expect, it } from 'vitest'
import type { WorkflowEtapa } from '@/types'
import {
  buildTimelineBlocos,
  dedupeWorkflowEtapasByChave,
  filtrarEtapasParaTimeline,
} from '@/utils/timelineFlow'

function etapa(
  partial: Pick<WorkflowEtapa, 'id' | 'chave' | 'ordem'> & Partial<WorkflowEtapa>,
): WorkflowEtapa {
  return {
    nome: partial.chave,
    prazoDias: 3,
    alertaVencimentoDias: 2,
    prazoCorrecaoDias: 3,
    perfilResponsavel: 'AUDITORIA',
    ativo: true,
    ...partial,
  }
}

describe('dedupeWorkflowEtapasByChave', () => {
  it('mantém uma etapa por chave e remove cópias', () => {
    const etapas = [
      etapa({ id: 'a1', chave: 'DIV_MAT_AUDITORIA', ordem: 2 }),
      etapa({ id: 'etapa-div-mat-auditoria', chave: 'DIV_MAT_AUDITORIA', ordem: 2 }),
      etapa({ id: 'c1', chave: 'DIV_MAT_CONFECCAO_SOLEMP', ordem: 5 }),
      etapa({ id: 'c2', chave: 'DIV_MAT_CONFECCAO_SOLEMP', ordem: 5, ativo: false }),
    ]

    const deduped = dedupeWorkflowEtapasByChave(etapas)
    expect(deduped).toHaveLength(2)
    expect(deduped.map((e) => e.chave).sort()).toEqual([
      'DIV_MAT_AUDITORIA',
      'DIV_MAT_CONFECCAO_SOLEMP',
    ])
    expect(deduped.find((e) => e.chave === 'DIV_MAT_AUDITORIA')?.id).toBe(
      'etapa-div-mat-auditoria',
    )
    expect(deduped.find((e) => e.chave === 'DIV_MAT_CONFECCAO_SOLEMP')?.id).toBe('c1')
  })

  it('timeline não gera cards duplicados com etapas repetidas', () => {
    const etapas = [
      etapa({
        id: 's1',
        chave: 'SOLICITACAO',
        ordem: 1,
        perfilResponsavel: 'CLINICA',
      }),
      etapa({ id: 'a1', chave: 'DIV_MAT_AUDITORIA', ordem: 2 }),
      etapa({ id: 'a2', chave: 'DIV_MAT_AUDITORIA', ordem: 2 }),
      etapa({ id: 'i1', chave: 'DIV_MAT_CONTABILIDADE_IMH', ordem: 3 }),
      etapa({ id: 'i2', chave: 'DIV_MAT_CONTABILIDADE_IMH', ordem: 3 }),
    ]

    const visiveis = filtrarEtapasParaTimeline(etapas)
    expect(visiveis).toHaveLength(3)

    const blocos = buildTimelineBlocos(visiveis)
    const nodes = blocos.flatMap((b) =>
      b.tipo === 'etapa' ? [b.etapa] : b.divisoes.flatMap((d) => d.etapas.map((e) => e.etapa)),
    )
    const chaves = nodes.map((n) => n.chave)
    expect(chaves).toEqual([...new Set(chaves)])
  })
})
