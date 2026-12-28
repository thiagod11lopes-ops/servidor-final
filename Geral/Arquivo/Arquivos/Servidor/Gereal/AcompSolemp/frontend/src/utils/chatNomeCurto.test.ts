import { describe, expect, it } from 'vitest'
import {
  abreviarLinhaSetorChat,
  abreviarNomeSetorChat,
  ajustarLinhaChat,
} from '@/utils/chatNomeCurto'

describe('nome curto do bate-papo', () => {
  it('troca Divisão por Div. e Departamento por Dep', () => {
    expect(abreviarNomeSetorChat('Divisão de Pesquisas')).toBe('Div. de Pesquisas')
    expect(abreviarNomeSetorChat('Departamento de Cirurgia')).toBe('Dep de Cirurgia')
  })

  it('resume os demais prefixos', () => {
    expect(abreviarNomeSetorChat('Seção de Inteligência')).toBe('Seç. de Inteligência')
    expect(abreviarNomeSetorChat('Assessoria Jurídica')).toBe('Ass. Jurídica')
    expect(abreviarLinhaSetorChat('Ordenador de Despesa · Divisão de Apoio Administrativo', 2)).toBe(
      'Ord. Despesa · Div. Apoio Administrativo',
    )
  })

  it('encurta a mensagem até a linha caber, sem reticências', () => {
    const medir = (texto: string) => texto.length * 8
    const linha = ajustarLinhaChat(
      'Clínica · Divisão de Pesquisas',
      'Mensagem bem longa para a lista',
      180,
      medir,
    )
    expect(linha.includes('…')).toBe(false)
    expect(linha.includes('...')).toBe(false)
    expect(medir(linha)).toBeLessThanOrEqual(180)
    expect(linha.startsWith('Clínica · Div.')).toBe(true)
  })
})
