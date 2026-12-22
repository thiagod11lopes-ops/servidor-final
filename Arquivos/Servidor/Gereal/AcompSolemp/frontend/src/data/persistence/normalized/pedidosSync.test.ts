import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppData, Pedido } from '@/types'

const rpcCalls: Array<{ fn: string; args: { p_pedidos: Pedido[]; p_planilha_envio: Record<string, unknown> } }> = []
let rpcError: { message: string } | null = null

vi.mock('@/services/tenantService', () => ({ getTenantId: () => 'tenant-1' }))
vi.mock('@/supabase/client', () => ({
  getSupabaseClient: () => ({
    rpc: async (fn: string, args: never) => {
      rpcCalls.push({ fn, args })
      return { data: null, error: rpcError }
    },
  }),
}))

import { dualWritePedidos } from '@/data/persistence/normalized/pedidosSync'
import { resetUnchangedWriteGuards } from '@/data/persistence/normalized/domainSync'

const makePedidos = (n: number): Pedido[] =>
  Array.from({ length: n }, (_, i) => ({ id: `p${i}`, valor: i }) as unknown as Pedido)

const dataWith = (pedidos: Pedido[], envio: Record<string, unknown> = {}): AppData =>
  ({ pedidos, pedidoPlanilhaEnvio: envio }) as unknown as AppData

beforeEach(() => {
  rpcCalls.length = 0
  rpcError = null
  resetUnchangedWriteGuards()
})

describe('dualWritePedidos (apenas alterados)', () => {
  it('1º envio manda tudo; depois só o pedido editado e a planilha-envio alterada', async () => {
    const pedidos = makePedidos(450)
    await dualWritePedidos(dataWith(pedidos, { p1: { v: 1 }, p2: { v: 1 } }))
    // 450 pedidos em lotes de 200
    expect(rpcCalls.map((c) => c.args.p_pedidos.length)).toEqual([200, 200, 50])
    expect(rpcCalls.flatMap((c) => Object.keys(c.args.p_planilha_envio)).sort()).toEqual(['p1', 'p2'])

    rpcCalls.length = 0
    await dualWritePedidos(dataWith(pedidos.map((p) => ({ ...p })), { p1: { v: 1 }, p2: { v: 1 } }))
    expect(rpcCalls).toHaveLength(0) // nada mudou

    const edited = pedidos.map((p) => ({ ...p }))
    edited[7].valor = 999
    await dualWritePedidos(dataWith(edited, { p1: { v: 1 }, p2: { v: 2 } }))
    expect(rpcCalls).toHaveLength(1)
    expect(rpcCalls[0].args.p_pedidos.map((p) => p.id)).toEqual(['p7'])
    expect(Object.keys(rpcCalls[0].args.p_planilha_envio)).toEqual(['p2'])
  })

  it('falha do servidor não confirma: a alteração é reenviada na próxima vez', async () => {
    const pedidos = makePedidos(3)
    await dualWritePedidos(dataWith(pedidos))
    rpcCalls.length = 0

    const edited = pedidos.map((p) => ({ ...p }))
    edited[1].valor = 42
    rpcError = { message: 'boom' }
    await dualWritePedidos(dataWith(edited))
    rpcError = null
    await dualWritePedidos(dataWith(edited))
    expect(rpcCalls).toHaveLength(2)
    expect(rpcCalls[1].args.p_pedidos.map((p) => p.id)).toEqual(['p1'])
  })
})
