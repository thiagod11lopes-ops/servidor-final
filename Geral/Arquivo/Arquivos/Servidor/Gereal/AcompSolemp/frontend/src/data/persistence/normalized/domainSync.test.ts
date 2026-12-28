import { describe, expect, it } from 'vitest'
import { fetchAllRows } from '@/data/persistence/normalized/domainSync'

/** Servidor falso que corta cada resposta em `maxRows` (como o max_rows do PostgREST). */
function fakeServer(total: number, maxRows: number) {
  const rows = Array.from({ length: total }, (_, i) => ({ id: i }))
  const calls: Array<[number, number, boolean]> = []
  const fetchPage = async (from: number, to: number, withCount: boolean) => {
    calls.push([from, to, withCount])
    const page = rows.slice(from, Math.min(to + 1, from + maxRows))
    return { data: page, error: null, count: withCount ? total : null }
  }
  return { fetchPage, calls }
}

describe('fetchAllRows', () => {
  it('pagina até esgotar (2500 linhas, max_rows 1000)', async () => {
    const { fetchPage, calls } = fakeServer(2500, 1000)
    const { rows, error } = await fetchAllRows(fetchPage)
    expect(error).toBeNull()
    expect(rows).toHaveLength(2500)
    expect(calls.map((c) => c[0])).toEqual([0, 1000, 2000])
    expect(calls.map((c) => c[2])).toEqual([true, false, false]) // count só na 1ª página
  })

  it('completa mesmo se o servidor devolver páginas menores que a pedida (max_rows 500)', async () => {
    const { fetchPage } = fakeServer(1800, 500)
    const { rows } = await fetchAllRows(fetchPage)
    expect(rows).toHaveLength(1800)
    expect(new Set(rows.map((r) => r.id)).size).toBe(1800)
  })

  it('tabela vazia e erro', async () => {
    expect((await fetchAllRows(fakeServer(0, 1000).fetchPage)).rows).toEqual([])
    const failing = await fetchAllRows(async () => ({ data: null, error: { message: 'x' }, count: null }))
    expect(failing.error).toBe('x')
  })
})
