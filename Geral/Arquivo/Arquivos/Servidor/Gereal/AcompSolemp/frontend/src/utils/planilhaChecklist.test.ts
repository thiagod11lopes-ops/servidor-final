import { describe, expect, it } from 'vitest'
import type { PedidoPlanilhaEnvioState } from '@/types'
import { contarLinhasPendentes, linhasDoChecklist } from '@/utils/planilhaChecklist'

function envio(patch: Partial<PedidoPlanilhaEnvioState>): PedidoPlanilhaEnvioState {
  return {
    formato: 'imhAba',
    cabecalho: {},
    linhas: [],
    enviadoEm: '2026-12-01T10:00:00.000Z',
    ...patch,
  } as unknown as PedidoPlanilhaEnvioState
}

describe('planilhaChecklist', () => {
  it('usa as linhas da aba IMH quando existem', () => {
    const planilha = envio({ imhAbaLinhas: [{ id: 'a' }, { id: 'b' }] as never })
    expect(linhasDoChecklist(planilha, 'imh')).toEqual({ formato: 'imhAba', ids: ['a', 'b'] })
  })

  it('usa Div. Material quando a preferência não é IMH', () => {
    const planilha = envio({ divMaterialLinhas: [{ id: 'x' }] as never })
    expect(linhasDoChecklist(planilha, 'divMaterial')?.formato).toBe('divMaterial')
    expect(linhasDoChecklist(planilha, 'imh')).toBeNull()
  })

  it('conta as linhas ainda sem marca', () => {
    const planilha = envio({
      imhAbaLinhas: [{ id: 'a' }, { id: 'b' }, { id: 'c' }] as never,
      auditadasLinhaIds: ['a', 'c'],
    })
    expect(contarLinhasPendentes(planilha, 'auditoria', 'imh')).toEqual({ total: 3, pendentes: 1 })
    expect(contarLinhasPendentes(planilha, 'indenizacao', 'imh')).toEqual({ total: 3, pendentes: 3 })
  })

  it('sem formato com checklist não há linhas pendentes', () => {
    expect(contarLinhasPendentes(envio({}), 'auditoria', 'imh')).toEqual({ total: 0, pendentes: 0 })
    expect(contarLinhasPendentes(null, 'auditoria')).toEqual({ total: 0, pendentes: 0 })
  })
})
