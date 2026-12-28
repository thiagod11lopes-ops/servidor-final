import { describe, expect, it } from 'vitest'
import type { ListaMedicamentosFormData, ListaMedicamentosLinha } from '@/types'
import {
  createEmptyListaMedicamentosLinha,
  avaliarBloqueioLancamentoMedicamento,
  findListaMedicamentoByNomeELote,
  resolverLoteFefoLancamento,
  sortListaMedicamentosFefo,
  suggestListaMedicamentoFefo,
} from '@/utils/listaMedicamentosForm'

function brDate(offsetDays: number): string {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  d.setDate(d.getDate() + offsetDays)
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  return `${dd}/${mm}/${d.getFullYear()}`
}

function linha(partial: Partial<ListaMedicamentosLinha>): ListaMedicamentosLinha {
  return {
    ...createEmptyListaMedicamentosLinha(),
    medicamento: 'DIPIRONA 500MG',
    ...partial,
  }
}

describe('FEFO — prioridade de lote por validade', () => {
  it('ordena validade mais próxima primeiro e vencidos por último', () => {
    const sorted = sortListaMedicamentosFefo([
      linha({ id: 'vencido', lote: 'V1', validade: brDate(-30), qtd: '10' }),
      linha({ id: 'longe', lote: 'L2', validade: brDate(400), qtd: '10' }),
      linha({ id: 'perto', lote: 'L1', validade: brDate(20), qtd: '10' }),
      linha({ id: 'zerado', lote: 'Z1', validade: brDate(10), qtd: '0' }),
    ])
    expect(sorted.map((l) => l.id)).toEqual(['perto', 'longe', 'vencido', 'zerado'])
  })

  it('sugere o lote FEFO com estoque e validade mais próxima', () => {
    const form: ListaMedicamentosFormData = {
      linhas: [
        linha({ id: 'a', lote: 'A', validade: brDate(400), qtd: '20' }),
        linha({ id: 'b', lote: 'B', validade: brDate(25), qtd: '8' }),
        linha({ id: 'c', lote: 'C', validade: brDate(-10), qtd: '50' }),
      ],
    }
    const sugestao = suggestListaMedicamentoFefo('DIPIRONA 500MG', form)
    expect(sugestao?.id).toBe('b')
  })

  it('sem lote informado, resolve pelo FEFO', () => {
    const form: ListaMedicamentosFormData = {
      linhas: [
        linha({ id: 'x', lote: 'X', validade: brDate(500), qtd: '5' }),
        linha({ id: 'y', lote: 'Y', validade: brDate(40), qtd: '5' }),
      ],
    }
    const found = findListaMedicamentoByNomeELote('DIPIRONA 500MG', '', form)
    expect(found?.id).toBe('y')
  })

  it('respeita lote explícito mesmo que não seja o FEFO', () => {
    const form: ListaMedicamentosFormData = {
      linhas: [
        linha({ id: 'x', lote: 'X', validade: brDate(500), qtd: '5' }),
        linha({ id: 'y', lote: 'Y', validade: brDate(40), qtd: '5' }),
      ],
    }
    const found = findListaMedicamentoByNomeELote('DIPIRONA 500MG', 'X', form)
    expect(found?.id).toBe('x')
  })

  it('no lançamento, preenche o FEFO e avisa lote, validade ou vencimento', () => {
    const form: ListaMedicamentosFormData = {
      linhas: [
        linha({ id: 'ok', lote: 'OK', validade: brDate(30), qtd: '4' }),
        linha({ id: 'longe', lote: 'LG', validade: brDate(200), qtd: '4' }),
      ],
    }
    const ok = resolverLoteFefoLancamento('DIPIRONA 500MG', form, '1')
    expect(ok?.linha.id).toBe('ok')
    expect(ok?.semLote).toBe(false)
    expect(ok?.semValidade).toBe(false)
    expect(ok?.vencido).toBe(false)

    const semDados = resolverLoteFefoLancamento('DIPIRONA 500MG', {
      linhas: [linha({ id: 'vazio', lote: '', validade: '', qtd: '2' })],
    })
    expect(semDados?.semLote).toBe(true)
    expect(semDados?.semValidade).toBe(true)

    const vencido = resolverLoteFefoLancamento('DIPIRONA 500MG', {
      linhas: [linha({ id: 'velho', lote: 'V', validade: brDate(-5), qtd: '2' })],
    })
    expect(vencido?.vencido).toBe(true)
  })

  it('bloqueia lançamento sem lote, vencido, zerado ou sem saldo', () => {
    const form: ListaMedicamentosFormData = {
      linhas: [
        linha({ id: 'ok', lote: 'OK', validade: brDate(40), qtd: '3' }),
        linha({ id: 'zero', lote: 'Z', validade: brDate(40), qtd: '0' }),
        linha({ id: 'velho', lote: 'V', validade: brDate(-2), qtd: '5' }),
      ],
    }
    expect(
      avaliarBloqueioLancamentoMedicamento(form, {
        itemPme: 'DIPIRONA 500MG',
        lote: 'OK',
        validade: brDate(40),
        qtd: '1',
        listaMedicamentoId: 'ok',
      }).bloqueado,
    ).toBe(false)
    expect(
      avaliarBloqueioLancamentoMedicamento(form, {
        itemPme: 'DIPIRONA 500MG',
        lote: '',
        validade: brDate(40),
        qtd: '1',
      }).semLote,
    ).toBe(true)
    expect(
      avaliarBloqueioLancamentoMedicamento(form, {
        itemPme: 'DIPIRONA 500MG',
        lote: 'V',
        validade: brDate(-2),
        qtd: '1',
        listaMedicamentoId: 'velho',
      }).vencido,
    ).toBe(true)
    expect(
      avaliarBloqueioLancamentoMedicamento(form, {
        itemPme: 'DIPIRONA 500MG',
        lote: 'Z',
        validade: brDate(40),
        qtd: '1',
        listaMedicamentoId: 'zero',
      }).estoqueZerado,
    ).toBe(true)
    expect(
      avaliarBloqueioLancamentoMedicamento(form, {
        itemPme: 'DIPIRONA 500MG',
        lote: 'OK',
        validade: brDate(40),
        qtd: '4',
        listaMedicamentoId: 'ok',
      }).estoqueInsuficiente,
    ).toBe(true)
  })
})
