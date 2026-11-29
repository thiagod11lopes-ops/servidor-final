import { describe, expect, it } from 'vitest'
import {
  buildImhPctIndenizarNipSpans,
  calcImhSomasValorEIndenizar,
  createEmptyImhAbaLinha,
  normalizeImhVinculo,
  pctIndenizarFromVinculoETotal,
  withRecalculatedImhLinha,
} from '@/utils/imhAbaForm'

describe('IMH clínica — % a indenizar alinhado ao PME', () => {
  it('normaliza PENSIONISTA e OUTRO', () => {
    expect(normalizeImhVinculo('pensionista')).toBe('PENSIONISTA')
    expect(normalizeImhVinculo('OUTRO')).toBe('OUTROS')
  })

  it('aplica 20% / 100% / manual conforme vínculo', () => {
    expect(pctIndenizarFromVinculoETotal('TITULAR', '100,00')).toBe('20%')
    expect(pctIndenizarFromVinculoETotal('DEPENDENTE DIRETO', '100,00')).toBe('20%')
    expect(pctIndenizarFromVinculoETotal('PENSIONISTA', '100,00')).toBe('20%')
    expect(pctIndenizarFromVinculoETotal('DEPENDENTE INDIRETO', '100,00')).toBe('100%')
    expect(pctIndenizarFromVinculoETotal('OUTROS', '100,00')).toBe('')
  })

  it('grava percentual (não moeda) e soma o valor a indenizar', () => {
    const linha = withRecalculatedImhLinha({
      ...createEmptyImhAbaLinha(),
      vinculo: 'TITULAR',
      valorUnit: '100,00',
      quantidade: '1',
    })
    expect(linha.pctIndenizar).toBe('20%')
    expect(linha.valorTotal.replace(/\s/g, '')).toMatch(/100,00/)

    const somas = calcImhSomasValorEIndenizar([linha])
    expect(somas.valorTotal).toBe(100)
    expect(somas.pctIndenizar).toBe(20)
  })

  it('dependente direto: valor a indenizar = 20% do total da tabela', () => {
    const linha = withRecalculatedImhLinha({
      ...createEmptyImhAbaLinha(),
      vinculo: 'DEPENDENTE DIRETO',
      valorUnit: '2.000,00',
      quantidade: '1',
    })
    expect(linha.pctIndenizar).toBe('20%')
    expect(calcImhSomasValorEIndenizar([linha]).pctIndenizar).toBe(400)

    const spans = buildImhPctIndenizarNipSpans([linha])
    expect(spans[0]?.text).toBe('20%')
    expect(spans[0]?.soma).toBe(400)
  })

  it('dependente indireto: valor a indenizar = 100% do total', () => {
    const linha = withRecalculatedImhLinha({
      ...createEmptyImhAbaLinha(),
      vinculo: 'DEPENDENTE INDIRETO',
      valorUnit: '400,00',
      quantidade: '1',
    })
    expect(linha.pctIndenizar).toBe('100%')
    expect(calcImhSomasValorEIndenizar([linha]).pctIndenizar).toBe(400)
  })

  it('preserva % manual em OUTROS', () => {
    const linha = withRecalculatedImhLinha({
      ...createEmptyImhAbaLinha(),
      vinculo: 'OUTROS',
      valorUnit: '200,00',
      quantidade: '1',
      pctIndenizar: '30%',
    })
    expect(linha.pctIndenizar).toBe('30%')
    expect(calcImhSomasValorEIndenizar([linha]).pctIndenizar).toBe(60)
  })
})
