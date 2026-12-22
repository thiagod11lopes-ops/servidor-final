import { describe, expect, it } from 'vitest'
import type { ClinicaPlanilhasLivresState } from '@/types'
import { keepLocalNormalizedDomains } from '@/data/persistence/normalized/stripFromBlob'
import type { AppData } from '@/types'
import {
  isPlanilhaNewer,
  mergePlanilhasLivresStates,
  nextPlanilhaEditedAt,
  pickNewestPlanilhasState,
  planilhaContentEqual,
} from '@/utils/planilhasLivresVersion'

const T1 = '2026-01-01T10:00:00.000Z'
const T2 = '2026-01-01T11:00:00.000Z'
const T3 = '2026-01-01T12:00:00.000Z'

function row(id: string, extra: Record<string, unknown> = {}) {
  return { id, ...extra }
}

function state(
  consumo: Array<{ id: string; [k: string]: unknown }>,
  editedAt?: string,
  extra: Record<string, unknown> = {},
): ClinicaPlanilhasLivresState {
  return {
    abas: [],
    abaAtivaId: null,
    consumoMaterialConsignado: consumo as never,
    ...(editedAt ? { editedAt } : {}),
    ...extra,
  } as ClinicaPlanilhasLivresState
}

describe('pickNewestPlanilhasState', () => {
  it('a exclusão mais recente vence a cópia antiga mais rica', () => {
    const rich = state([row('a'), row('b'), row('c')], T1)
    const afterDelete = state([row('a')], T2)
    expect(pickNewestPlanilhasState(rich, afterDelete)).toBe(afterDelete)
    expect(pickNewestPlanilhasState(afterDelete, rich)).toBe(afterDelete)
  })

  it('sem datas (legado) desempata pelo conteúdo', () => {
    const rich = state([row('a'), row('b')])
    const poor = state([row('a')])
    expect(pickNewestPlanilhasState(poor, rich)).toBe(rich)
  })

  it('cópia com data vence legado sem data', () => {
    const legacyRich = state([row('a'), row('b'), row('c')])
    const dated = state([row('a')], T1)
    expect(isPlanilhaNewer(dated, legacyRich)).toBe(true)
    expect(pickNewestPlanilhasState(legacyRich, dated)).toBe(dated)
  })

  it('lida com ausentes', () => {
    const a = state([row('a')], T1)
    expect(pickNewestPlanilhasState(undefined, a)).toBe(a)
    expect(pickNewestPlanilhasState(a, null)).toBe(a)
    expect(pickNewestPlanilhasState(undefined, undefined)).toBeUndefined()
  })
})

describe('mergePlanilhasLivresStates', () => {
  const base = state([row('a', { v: 1 }), row('b', { v: 1 })], T1)

  it('duas estações editando linhas diferentes: soma as duas edições', () => {
    const mine = state([row('a', { v: 2 }), row('b', { v: 1 })], T2)
    const theirs = state([row('a', { v: 1 }), row('b', { v: 9 })], T2)
    const merged = mergePlanilhasLivresStates(base, mine, theirs, Date.parse(T3))
    expect(merged.consumoMaterialConsignado).toEqual([row('a', { v: 2 }), row('b', { v: 9 })])
    expect(merged.editedAt).toBe(T3)
  })

  it('linha nova de cada lado é preservada', () => {
    const mine = state([row('a', { v: 1 }), row('b', { v: 1 }), row('m')], T2)
    const theirs = state([row('a', { v: 1 }), row('b', { v: 1 }), row('t')], T2)
    const merged = mergePlanilhasLivresStates(base, mine, theirs, Date.parse(T3))
    expect((merged.consumoMaterialConsignado as unknown as Array<{ id: string }>).map((r) => r.id)).toEqual(
      ['a', 'b', 'm', 't'],
    )
  })

  it('minha exclusão é mantida quando o outro não mexeu na linha', () => {
    const mine = state([row('a', { v: 1 })], T2)
    const theirs = state([row('a', { v: 5 }), row('b', { v: 1 })], T2)
    const merged = mergePlanilhasLivresStates(base, mine, theirs, Date.parse(T3))
    expect(merged.consumoMaterialConsignado).toEqual([row('a', { v: 5 })])
  })

  it('exclusão do outro não apaga linha que eu editei', () => {
    const mine = state([row('a', { v: 1 }), row('b', { v: 7 })], T2)
    const theirs = state([row('a', { v: 1 })], T2)
    const merged = mergePlanilhasLivresStates(base, mine, theirs, Date.parse(T3))
    expect(merged.consumoMaterialConsignado).toEqual([row('a', { v: 1 }), row('b', { v: 7 })])
  })

  it('mesma linha e mesmo campo: a minha edição vence', () => {
    const mine = state([row('a', { v: 2 }), row('b', { v: 1 })], T2)
    const theirs = state([row('a', { v: 3 }), row('b', { v: 1 })], T2)
    const merged = mergePlanilhasLivresStates(base, mine, theirs, Date.parse(T3))
    expect(merged.consumoMaterialConsignado).toEqual([row('a', { v: 2 }), row('b', { v: 1 })])
  })

  it('sem mudança minha devolve a versão do servidor (sem novo carimbo)', () => {
    const theirs = state([row('a', { v: 1 }), row('b', { v: 1 }), row('c')], T2)
    const merged = mergePlanilhasLivresStates(base, { ...base }, theirs, Date.parse(T3))
    expect(merged).toBe(theirs)
  })

  it('sem mudança do servidor devolve a minha versão', () => {
    const mine = state([row('a', { v: 4 }), row('b', { v: 1 })], T2)
    const merged = mergePlanilhasLivresStates(base, mine, { ...base }, Date.parse(T3))
    expect(merged).toBe(mine)
  })

  it('campos escalares independentes são mesclados (sem base: minha vence conflitos)', () => {
    const mine = state([], T2, { abaAtivaId: 'x' })
    const theirs = state([], T2, { abaAtivaId: 'y', planilhaFiltros: { imh: 'f' } })
    const merged = mergePlanilhasLivresStates(undefined, mine, theirs, Date.parse(T3))
    expect(merged.abaAtivaId).toBe('x')
    expect(merged.planilhaFiltros).toEqual({ imh: 'f' })
  })

  it('o carimbo do merge é posterior aos dois lados (relógio adiantado)', () => {
    const mine = state([row('a', { v: 2 }), row('b', { v: 1 })], '2027-01-01T00:00:00.000Z')
    const theirs = state([row('a', { v: 1 }), row('b', { v: 3 })], T2)
    const merged = mergePlanilhasLivresStates(base, mine, theirs, Date.parse(T1))
    expect(Date.parse(merged.editedAt ?? '')).toBeGreaterThan(Date.parse('2027-01-01T00:00:00.000Z'))
  })
})

describe('helpers de versão', () => {
  it('planilhaContentEqual ignora editedAt e ordem de chaves', () => {
    const a = state([row('a', { x: 1, y: 2 })], T1)
    const b = state([row('a', { y: 2, x: 1 })], T3)
    expect(planilhaContentEqual(a, b)).toBe(true)
    expect(planilhaContentEqual(a, state([row('a', { x: 2, y: 2 })], T1))).toBe(false)
  })

  it('nextPlanilhaEditedAt é sempre posterior à versão anterior', () => {
    const prev = state([], '2030-01-01T00:00:00.000Z')
    expect(Date.parse(nextPlanilhaEditedAt(prev, Date.parse(T1)))).toBe(
      Date.parse('2030-01-01T00:00:00.000Z') + 1,
    )
    expect(nextPlanilhaEditedAt(undefined, Date.parse(T1))).toBe(T1)
  })
})

describe('keepLocalNormalizedDomains', () => {
  it('mantém listas locais dos domínios stripados e atualiza o resto do blob', () => {
    const remote = { pedidos: [], clinicas: [], tenantMeta: { novo: true } } as unknown as AppData
    const local = {
      pedidos: [{ id: 'p1' }],
      clinicas: [{ id: 'c1' }],
      tenantMeta: { novo: false },
    } as unknown as AppData
    const out = keepLocalNormalizedDomains(remote, local, () => true)
    expect(out.pedidos).toEqual([{ id: 'p1' }])
    expect(out.clinicas).toEqual([{ id: 'c1' }])
    expect((out as unknown as { tenantMeta: unknown }).tenantMeta).toEqual({ novo: true })
  })

  it('não toca domínios que o blob ainda carrega', () => {
    const remote = { pedidos: [{ id: 'r1' }] } as unknown as AppData
    const local = { pedidos: [{ id: 'p1' }] } as unknown as AppData
    expect(keepLocalNormalizedDomains(remote, local, () => false).pedidos).toEqual([{ id: 'r1' }])
  })
})
