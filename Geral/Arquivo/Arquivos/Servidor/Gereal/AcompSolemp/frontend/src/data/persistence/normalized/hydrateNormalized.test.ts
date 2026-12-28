import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppData } from '@/types'

const calls: string[] = []

function chain(table: string) {
  const result = { data: [], error: null }
  const builder: Record<string, unknown> = {}
  builder.select = () => builder
  builder.eq = () => builder
  builder.order = () => builder
  builder.range = () => builder
  builder.then = (resolve: (value: unknown) => unknown) => {
    calls.push(table)
    return Promise.resolve(result).then(resolve)
  }
  return builder
}

vi.mock('@/config/dataSource', () => ({
  isDemoDataSession: () => false,
  isCloudAppDataSync: () => true,
}))
vi.mock('@/services/tenantService', () => ({ getTenantId: () => 'tenant-1' }))
vi.mock('@/supabase/client', () => ({
  getSupabaseClient: () => ({
    from: (table: string) => chain(table),
    rpc: async (fn: string) => {
      calls.push(`rpc:${fn}`)
      return { data: [], error: null }
    },
  }),
}))

import { hydrateAppDataFromCloudSnapshot } from '@/data/persistence/normalized/hydrateNormalized'

const snapshot = {
  version: 'test',
  payload: JSON.stringify({ tenantMeta: { nome: 'remoto' } }),
  updatedAt: '2026-01-01T00:00:00.000Z',
}

beforeEach(() => {
  calls.length = 0
})

describe('hydrateAppDataFromCloudSnapshot (parcial)', () => {
  it('sem domínios alterados não consulta nenhuma tabela e mantém as listas locais', async () => {
    const local = {
      pedidos: [{ id: 'p-local' }],
      chatMensagens: [{ id: 'm-local' }],
      clinicas: [{ id: 'c-local' }],
    } as unknown as AppData

    const hydrated = await hydrateAppDataFromCloudSnapshot(snapshot, {
      onlyDomains: new Set(),
      local,
    })

    expect(calls).toEqual([])
    expect(hydrated.pedidos).toEqual([{ id: 'p-local' }])
    expect(hydrated.chatMensagens).toEqual([{ id: 'm-local' }])
    expect(hydrated.clinicas).toEqual([{ id: 'c-local' }])
  })

  it('só lê as tabelas do domínio informado', async () => {
    const local = { pedidos: [], chatMensagens: [{ id: 'm-local' }] } as unknown as AppData
    await hydrateAppDataFromCloudSnapshot(snapshot, { onlyDomains: new Set(['chat']), local })
    expect(calls.every((c) => c.includes('chat'))).toBe(true)
    expect(calls.length).toBeGreaterThan(0)
  })
})
