import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppData, Pedido } from '@/types'

type RowsArgs = { p_table: string; p_rows: Array<{ id: string; base_rev: number | null }> }
const rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = []
let rpcError: { message: string } | null = null
let missingRevRpc = false

vi.mock('@/services/tenantService', () => ({ getTenantId: () => 'tenant-1' }))
vi.mock('@/supabase/client', () => ({
  getSupabaseClient: () => ({
    auth: { getSession: async () => ({ data: { session: null } }) },
    rpc: async (fn: string, args: Record<string, unknown>) => {
      rpcCalls.push({ fn, args })
      if (fn === 'save_rows_with_rev' && missingRevRpc) {
        return { data: null, error: { message: 'Could not find the function public.save_rows_with_rev (PGRST202)' } }
      }
      if (rpcError) return { data: null, error: rpcError }
      if (fn === 'save_rows_with_rev') {
        const rows = (args as unknown as RowsArgs).p_rows
        return {
          data: rows.map((r) => ({ row_id: r.id, status: 'ok', rev: (r.base_rev ?? 0) + 1, data: null })),
          error: null,
        }
      }
      return { data: null, error: null }
    },
  }),
}))

const aplicados = vi.hoisted(() => vi.fn(async (_table: string, _rows: Map<string, unknown>) => {}))
vi.mock('@/data/persistence/normalized/mergedRowsApply', () => ({ applyMergedRows: aplicados }))

import { dualWritePedidos } from '@/data/persistence/normalized/pedidosSync'
import { resetUnchangedWriteGuards } from '@/data/persistence/normalized/domainSync'
import { rememberRowIfAbsent } from '@/data/persistence/normalized/rowRevSync'

const makePedidos = (n: number): Pedido[] =>
  Array.from({ length: n }, (_, i) => ({ id: `p${i}`, valor: i }) as unknown as Pedido)

const dataWith = (pedidos: Pedido[], envio: Record<string, unknown> = {}): AppData =>
  ({ pedidos, pedidoPlanilhaEnvio: envio }) as unknown as AppData

const rowCalls = (table: string) =>
  rpcCalls
    .filter((c) => c.fn === 'save_rows_with_rev' && (c.args as unknown as RowsArgs).p_table === table)
    .map((c) => (c.args as unknown as RowsArgs).p_rows)

beforeEach(() => {
  rpcCalls.length = 0
  rpcError = null
  missingRevRpc = false
  resetUnchangedWriteGuards()
})

describe('dualWritePedidos (apenas alterados, com rev)', () => {
  it('1º envio manda tudo; depois só o pedido editado e a planilha-envio alterada', async () => {
    const pedidos = makePedidos(450)
    await dualWritePedidos(dataWith(pedidos, { p1: { v: 1 }, p2: { v: 1 } }))
    // 450 pedidos em lotes de 200
    expect(rowCalls('pedidos').map((rows) => rows.length)).toEqual([200, 200, 50])
    expect(rowCalls('pedido_planilha_envio').flat().map((r) => r.id).sort()).toEqual(['p1', 'p2'])

    rpcCalls.length = 0
    await dualWritePedidos(dataWith(pedidos.map((p) => ({ ...p })), { p1: { v: 1 }, p2: { v: 1 } }))
    expect(rpcCalls).toHaveLength(0) // nada mudou (gravação sem conflito não faz chamada extra)

    const edited = pedidos.map((p) => ({ ...p }))
    edited[7].valor = 999
    await dualWritePedidos(dataWith(edited, { p1: { v: 1 }, p2: { v: 2 } }))
    expect(rowCalls('pedidos').flat().map((r) => r.id)).toEqual(['p7'])
    expect(rowCalls('pedido_planilha_envio').flat().map((r) => r.id)).toEqual(['p2'])
    // a rev conhecida (1) segue como base da regravação
    expect(rowCalls('pedidos').flat()[0].base_rev).toBe(1)
  })

  it('falha do servidor não confirma: a alteração é reenviada na próxima vez', async () => {
    const pedidos = makePedidos(3)
    await dualWritePedidos(dataWith(pedidos))
    rpcCalls.length = 0

    const edited = pedidos.map((p) => ({ ...p }))
    edited[1].valor = 42
    rpcError = { message: 'boom' }
    await expect(dualWritePedidos(dataWith(edited))).rejects.toThrow('boom')
    rpcError = null
    await dualWritePedidos(dataWith(edited))
    expect(rowCalls('pedidos')).toHaveLength(2)
    expect(rowCalls('pedidos')[1].map((r) => r.id)).toEqual(['p1'])
  })

  it('reenvia pedido concluído sem reativar a etapa salva no cache local', async () => {
    const servidor = {
      id: 'concluido',
      concluido: true,
      etapaAtualId: 'final',
      etapasAtivasIds: [],
      observacoes: '',
    } as unknown as Pedido
    rememberRowIfAbsent('tenant-1', 'pedidos', servidor.id, 5, servidor)
    const local = { ...servidor, etapasAtivasIds: ['final'], observacoes: 'Alteração local' }

    await dualWritePedidos(dataWith([local]))

    const enviado = rowCalls('pedidos')[0][0] as unknown as { data: Pedido; base_rev: number }
    expect(enviado.base_rev).toBe(5)
    expect(enviado.data.etapasAtivasIds).toEqual([])
    expect(enviado.data.concluido).toBe(true)
    expect(enviado.data.observacoes).toBe('Alteração local')
    expect(aplicados).toHaveBeenCalledWith(
      'pedidos',
      new Map([[servidor.id, { ...local, etapasAtivasIds: [] }]]),
    )
  })

  it('servidor sem save_rows_with_rev: usa a RPC antiga (sync_pedidos_from_appdata)', async () => {
    missingRevRpc = true
    await dualWritePedidos(dataWith(makePedidos(3), { p1: { v: 1 } }))
    const legacy = rpcCalls.filter((c) => c.fn === 'sync_pedidos_from_appdata')
    expect(legacy).toHaveLength(1)
    expect((legacy[0].args.p_pedidos as Pedido[]).map((p) => p.id)).toEqual(['p0', 'p1', 'p2'])
  })
})
