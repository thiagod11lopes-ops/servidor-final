import { describe, expect, it } from 'vitest'
import type { ClinicaPlanilhasLivresState } from '@/types'
import { pickRicherPlanilhasState } from '@/utils/planilhasLivresBackup'

function estado(linhas: number, atualizadaEm?: string): ClinicaPlanilhasLivresState {
  return {
    abas: [],
    abaAtivaId: null,
    imh: {
      clinica: '',
      numeroCp: '',
      linhas: Array.from({ length: linhas }, (_, index) => ({
        id: `imh-${index}`,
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
      })),
    },
    planilhaAtualizadaEm: atualizadaEm,
  }
}

describe('pickRicherPlanilhasState', () => {
  it('mantém a exclusão mais nova mesmo com a cópia antiga mais cheia', () => {
    const antiga = estado(3, '2026-12-23T10:00:00.000Z')
    const depoisDaExclusao = estado(2, '2026-12-23T10:01:00.000Z')
    expect(pickRicherPlanilhasState(antiga, depoisDaExclusao)?.imh?.linhas).toHaveLength(2)
    expect(pickRicherPlanilhasState(depoisDaExclusao, antiga)?.imh?.linhas).toHaveLength(2)
  })

  it('sem horário, continua preferindo a planilha com mais conteúdo', () => {
    expect(pickRicherPlanilhasState(estado(1), estado(4))?.imh?.linhas).toHaveLength(4)
  })
})
