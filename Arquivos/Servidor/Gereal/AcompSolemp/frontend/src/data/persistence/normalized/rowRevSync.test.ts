import { beforeEach, describe, expect, it, vi } from 'vitest'

type ServerRow = { rev: number; data: Record<string, unknown> }
const server = new Map<string, ServerRow>()
let rpcCalls = 0
/** Simula outra estação gravando entre a minha leitura e a minha gravação. */
let beforeSave: ((attempt: number) => void) | null = null
let missingRpc = false
const deniedIds = new Set<string>()

vi.mock('@/supabase/client', () => ({
  getSupabaseClient: () => ({
    rpc: async (
      fn: string,
      args: { p_table: string; p_rows: Array<{ id: string; data: Record<string, unknown>; base_rev: number | null }> },
    ) => {
      if (fn !== 'save_rows_with_rev') return { data: null, error: { message: 'unexpected rpc' } }
      if (missingRpc) return { data: null, error: { message: 'Could not find the function (PGRST202)' } }
      rpcCalls += 1
      beforeSave?.(rpcCalls)
      const out = args.p_rows.map((row) => {
        const key = `${args.p_table}:${row.id}`
        if (deniedIds.has(row.id)) return { row_id: row.id, status: 'denied', rev: 0, data: null }
        const cur = server.get(key)
        if (!cur) {
          if ((row.base_rev ?? 0) > 0) return { row_id: row.id, status: 'conflict', rev: 0, data: null }
          server.set(key, { rev: 1, data: row.data })
          return { row_id: row.id, status: 'ok', rev: 1, data: null }
        }
        if (row.base_rev !== null && row.base_rev !== cur.rev) {
          return { row_id: row.id, status: 'conflict', rev: cur.rev, data: cur.data }
        }
        const same = JSON.stringify(cur.data) === JSON.stringify(row.data)
        const rev = same ? cur.rev : cur.rev + 1
        server.set(key, { rev, data: row.data })
        return { row_id: row.id, status: 'ok', rev, data: null }
      })
      return { data: out, error: null }
    },
  }),
}))

import {
  ROW_WRITE_MAX_ATTEMPTS,
  filterChangedRows,
  markRowTableLoaded,
  rememberRowIfAbsent,
  resetRowRevRegistry,
  saveRowsWithRev,
} from '@/data/persistence/normalized/rowRevSync'
import { applyMergedRowsToData } from '@/data/persistence/normalized/mergedRowsApply'
import type { AppData } from '@/types'

const T = 'tenant-1'

beforeEach(() => {
  server.clear()
  rpcCalls = 0
  beforeSave = null
  missingRpc = false
  deniedIds.clear()
  resetRowRevRegistry()
})

describe('saveRowsWithRev', () => {
  it('sem conflito: uma única chamada e a rev fica registrada', async () => {
    markRowTableLoaded(T, 'pedidos')
    const out = await saveRowsWithRev(T, 'pedidos', [{ id: 'p1', data: { a: 1 } }])
    expect(out.calls).toBe(1)
    expect(out.confirmed.has('p1')).toBe(true)
    expect(out.merged.size).toBe(0)
    expect(out.failed.size).toBe(0)
    expect(server.get('pedidos:p1')?.rev).toBe(1)

    const again = await saveRowsWithRev(T, 'pedidos', [{ id: 'p1', data: { a: 2 } }])
    expect(again.calls).toBe(1)
    expect(server.get('pedidos:p1')?.rev).toBe(2)
  })

  it('conflito resolvido na 2ª tentativa: campos de cada estação são preservados', async () => {
    server.set('pedidos:p1', { rev: 1, data: { a: 1, b: 1 } })
    rememberRowIfAbsent(T, 'pedidos', 'p1', 1, { a: 1, b: 1 })
    // Outra estação altera "b" antes da minha gravação.
    server.set('pedidos:p1', { rev: 2, data: { a: 1, b: 99 } })

    const out = await saveRowsWithRev(T, 'pedidos', [{ id: 'p1', data: { a: 5, b: 1 } }]) // eu mudei só "a"
    expect(out.calls).toBe(2)
    expect(out.failed.size).toBe(0)
    expect(server.get('pedidos:p1')?.data).toEqual({ a: 5, b: 99 })
    expect(server.get('pedidos:p1')?.rev).toBe(3)
    // O estado local deve adotar o resultado mesclado.
    expect(out.merged.get('p1')).toEqual({ a: 5, b: 99 })
  })

  it('conflito em que eu nada acrescento: adota a versão do servidor sem regravar', async () => {
    server.set('pedidos:p1', { rev: 4, data: { a: 7 } })
    rememberRowIfAbsent(T, 'pedidos', 'p1', 3, { a: 1 })
    const out = await saveRowsWithRev(T, 'pedidos', [{ id: 'p1', data: { a: 1 } }]) // igual à base
    expect(out.calls).toBe(1)
    expect(out.merged.get('p1')).toEqual({ a: 7 })
    expect(server.get('pedidos:p1')?.rev).toBe(4)
  })

  it('conflito persistente: falha após o máximo de tentativas e não confirma', async () => {
    server.set('pedidos:p1', { rev: 1, data: { a: 1 } })
    rememberRowIfAbsent(T, 'pedidos', 'p1', 1, { a: 1 })
    // A cada chamada, outra estação grava de novo antes de mim.
    beforeSave = () => {
      const cur = server.get('pedidos:p1') as ServerRow
      server.set('pedidos:p1', { rev: cur.rev + 1, data: { ...cur.data, outro: cur.rev } })
    }
    const out = await saveRowsWithRev(T, 'pedidos', [{ id: 'p1', data: { a: 2 } }])
    expect(out.calls).toBe(ROW_WRITE_MAX_ATTEMPTS)
    expect(out.confirmed.size).toBe(0)
    expect(out.failed.get('p1')?.conflict).toBe(true)
  })

  it('linha excluída por outra estação: recria como nova', async () => {
    rememberRowIfAbsent(T, 'pedidos', 'p1', 3, { a: 1 })
    const out = await saveRowsWithRev(T, 'pedidos', [{ id: 'p1', data: { a: 2 } }])
    expect(out.calls).toBe(2)
    expect(out.confirmed.has('p1')).toBe(true)
    expect(server.get('pedidos:p1')?.data).toEqual({ a: 2 })
  })

  it('linha nova numa tabela já lida usa base_rev 0 (e perde a corrida => conflito tratado)', async () => {
    markRowTableLoaded(T, 'clinicas')
    server.set('clinicas:c1', { rev: 1, data: { nome: 'dela' } }) // outra estação criou o mesmo id
    const out = await saveRowsWithRev(T, 'clinicas', [{ id: 'c1', data: { nome: 'minha' } }])
    expect(out.failed.size).toBe(0)
    expect(out.calls).toBe(2)
  })

  it('linha negada pelo servidor (perfil): falha sem virar conflito e sem repetir', async () => {
    deniedIds.add('p1')
    const out = await saveRowsWithRev(T, 'pedidos', [
      { id: 'p1', data: { a: 1 } },
      { id: 'p2', data: { a: 1 } },
    ])
    expect(out.calls).toBe(1)
    expect(out.failed.get('p1')).toMatchObject({ conflict: false })
    expect(out.confirmed.has('p2')).toBe(true)
    expect(out.confirmed.has('p1')).toBe(false)
  })

  it('servidor sem a RPC: marca unsupported (chamador usa o caminho antigo)', async () => {
    missingRpc = true
    const out = await saveRowsWithRev(T, 'pedidos', [{ id: 'p1', data: {} }])
    expect(out.unsupported).toBe(true)
  })
})

describe('filterChangedRows', () => {
  it('só linhas novas ou diferentes da base conhecida', () => {
    rememberRowIfAbsent(T, 'pedidos', 'p1', 1, { a: 1 })
    rememberRowIfAbsent(T, 'pedidos', 'p2', 1, { a: 1 })
    const rows = [
      { id: 'p1', data: { a: 1 } },
      { id: 'p2', data: { a: 2 } },
      { id: 'p3', data: { a: 1 } },
    ]
    expect(filterChangedRows(T, 'pedidos', rows).map((r) => r.id)).toEqual(['p2', 'p3'])
  })
})

describe('applyMergedRowsToData', () => {
  it('substitui por id, acrescenta ausentes e atualiza o mapa planilha-envio', () => {
    const data = { pedidos: [{ id: 'a', v: 1 }], pedidoPlanilhaEnvio: { a: { x: 1 } } } as unknown as AppData
    const next = applyMergedRowsToData(data, 'pedidos', new Map<string, unknown>([['a', { id: 'a', v: 2 }], ['b', { id: 'b' }]]))
    expect(next?.pedidos).toEqual([{ id: 'a', v: 2 }, { id: 'b' }])
    const env = applyMergedRowsToData(data, 'pedido_planilha_envio', new Map<string, unknown>([['a', { x: 2 }]]))
    expect(env?.pedidoPlanilhaEnvio).toEqual({ a: { x: 2 } })
    expect(applyMergedRowsToData(data, 'anexos', new Map([['a', {}]]))).toBeNull()
  })
})
