import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppData, Pedido } from '@/types'

const TENANT = 'tenant-1'
let cloud = true
type RpcResult = { data: unknown; error: { message: string } | null }
let rpcQueue: RpcResult[] = []
const rpcCalls: Array<{ fn: string; args: Record<string, unknown> }> = []
const saved: AppData[] = []
const confirmed: Pedido[] = []

vi.mock('@/config/dataSource', () => ({ isCloudAppDataSync: () => cloud }))
vi.mock('@/services/tenantService', () => ({ getTenantId: () => TENANT }))
vi.mock('@/data/persistence/supabaseSync', () => ({
  flushSupabaseAppDataSync: vi.fn(async () => {}),
  isFictionalDashboardSeedActive: () => false,
}))
vi.mock('@/data/persistence/normalized/pedidosSync', () => ({
  markPedidoConfirmed: (_tenant: string, pedido: Pedido) => {
    confirmed.push(pedido)
  },
}))
vi.mock('@/mocks/seed', () => ({
  saveAppData: (data: AppData) => {
    saved.push(data)
  },
}))
vi.mock('@/supabase/client', () => ({
  getSupabaseClient: () => ({
    rpc: async (fn: string, args: Record<string, unknown>) => {
      rpcCalls.push({ fn, args })
      return rpcQueue.shift() ?? { data: null, error: { message: 'fila vazia' } }
    },
  }),
}))

import {
  confirmRowFromServer,
  getKnownRow,
  resetRowRevRegistry,
} from '@/data/persistence/normalized/rowRevSync'
import {
  WorkflowServerError,
  buildWorkflowPayload,
  commitWorkflowTransition,
  confirmWorkflowOrRollback,
  hasStageChange,
} from '@/services/workflowServerService'

function pedido(over: Partial<Pedido> = {}): Pedido {
  return {
    id: 'p1',
    numero: 'PED-1',
    clinicaId: 'c1',
    etapaAtualId: 'etapa-div_mat_auditoria',
    etapasAtivasIds: ['etapa-div_mat_auditoria'],
    etapasHistorico: [],
    concluido: false,
    ...over,
  } as unknown as Pedido
}

function appData(p: Pedido, extra: Partial<AppData> = {}): AppData {
  return {
    pedidos: [p],
    historico: [],
    notificacoes: [],
    reversoes: [],
    auditoria: [],
    ...extra,
  } as unknown as AppData
}

const avancado = () =>
  pedido({
    etapaAtualId: 'etapa-div_mat_contabilidade_imh',
    etapasAtivasIds: ['etapa-div_mat_contabilidade_imh'],
  })

function args(acao: 'avancar' | 'devolver' | 'reenviar' | 'reverter' = 'avancar') {
  const before = appData(pedido())
  const after = appData(avancado(), {
    historico: [
      { id: 'h1', pedidoId: 'p1' },
      { id: 'h-outro', pedidoId: 'p2' },
    ] as unknown as AppData['historico'],
    notificacoes: [{ id: 'n1', pedidoId: 'p1' }] as unknown as AppData['notificacoes'],
    reversoes: [{ id: 'rv1', pedidoId: 'p1', status: 'PENDENTE' }] as unknown as AppData['reversoes'],
  })
  return { acao, pedidoId: 'p1', before, after }
}

beforeEach(() => {
  cloud = true
  rpcQueue = []
  rpcCalls.length = 0
  saved.length = 0
  confirmed.length = 0
  resetRowRevRegistry()
})

describe('buildWorkflowPayload', () => {
  it('envia só linhas novas do próprio pedido; reversão apenas em devolver/reverter', () => {
    const a = args('devolver')
    const payload = buildWorkflowPayload(a, a.after.pedidos[0])
    expect(payload.acao).toBe('devolver')
    expect(payload.historico).toEqual([{ id: 'h1', pedidoId: 'p1' }])
    expect(payload.notificacoes).toHaveLength(1)
    expect(payload.reversao).toMatchObject({ id: 'rv1' })

    const avancar = buildWorkflowPayload(args('avancar'), a.after.pedidos[0])
    expect(avancar.reversao).toBeUndefined()

    const rev = buildWorkflowPayload(args('reverter'), a.after.pedidos[0])
    expect(rev.acao).toBeUndefined()
    expect(rev.reversao).toMatchObject({ id: 'rv1' })
  })

  it('detecta mudança de etapa/status', () => {
    expect(hasStageChange(pedido(), avancado())).toBe(true)
    expect(hasStageChange(pedido(), pedido({ concluido: true }))).toBe(true)
    expect(hasStageChange(pedido(), pedido())).toBe(false)
  })
})

describe('commitWorkflowTransition', () => {
  it('sucesso: chama advance_pedido_etapa com a rev conhecida e registra a nova rev', async () => {
    confirmRowFromServer(TENANT, 'pedidos', 'p1', 4, pedido())
    rpcQueue.push({
      data: [{ result_status: 'ok', result_rev: 5, result_data: null, result_message: null }],
      error: null,
    })
    await commitWorkflowTransition(args('avancar'))
    expect(rpcCalls).toHaveLength(1)
    expect(rpcCalls[0].fn).toBe('advance_pedido_etapa')
    expect(rpcCalls[0].args).toMatchObject({ p_tenant_id: TENANT, p_pedido_id: 'p1', p_rev_esperada: 4 })
    expect(getKnownRow(TENANT, 'pedidos', 'p1')?.rev).toBe(5)
    expect(confirmed).toHaveLength(1)
  })

  it('reverter usa revert_pedido_etapa', async () => {
    rpcQueue.push({ data: [{ result_status: 'ok', result_rev: 2 }], error: null })
    await commitWorkflowTransition(args('reverter'))
    expect(rpcCalls[0].fn).toBe('revert_pedido_etapa')
  })

  it('sem mudança de etapa, sem nuvem ou RPC ausente: não bloqueia', async () => {
    const semMudanca = { ...args(), after: appData(pedido()) }
    await commitWorkflowTransition(semMudanca)
    expect(rpcCalls).toHaveLength(0)

    cloud = false
    await commitWorkflowTransition(args())
    expect(rpcCalls).toHaveLength(0)

    cloud = true
    rpcQueue.push({ data: null, error: { message: 'Could not find the function (PGRST202)' } })
    await expect(commitWorkflowTransition(args())).resolves.toBeUndefined()
  })

  it('negação (perfil/etapa): lança o motivo do servidor', async () => {
    rpcQueue.push({
      data: [{ result_status: 'denied', result_rev: 1, result_message: 'Seu perfil não é o responsável pela etapa X.' }],
      error: null,
    })
    const err = await commitWorkflowTransition(args()).catch((e) => e)
    expect(err).toBeInstanceOf(WorkflowServerError)
    expect(err.kind).toBe('denied')
    expect(err.message).toContain('Seu perfil não é o responsável')
    expect(confirmed).toHaveLength(0)
  })

  it('conflito de rev com etapa alterada por outra pessoa: lança conflito', async () => {
    confirmRowFromServer(TENANT, 'pedidos', 'p1', 1, pedido())
    const outro = pedido({ etapaAtualId: 'etapa-div_mat_financas', etapasAtivasIds: ['etapa-div_mat_financas'] })
    rpcQueue.push({
      data: [{ result_status: 'conflict', result_rev: 3, result_data: outro, result_message: 'alterado' }],
      error: null,
    })
    const err = await commitWorkflowTransition(args()).catch((e) => e)
    expect(err.kind).toBe('conflict')
    expect(rpcCalls).toHaveLength(1)
  })

  it('conflito só em outros campos: mescla e reenvia com a rev nova', async () => {
    confirmRowFromServer(TENANT, 'pedidos', 'p1', 1, pedido())
    const servidor = { ...pedido(), observacoes: 'nota de outra estação' } as Pedido
    rpcQueue.push({
      data: [{ result_status: 'conflict', result_rev: 2, result_data: servidor, result_message: 'alterado' }],
      error: null,
    })
    rpcQueue.push({ data: [{ result_status: 'ok', result_rev: 3 }], error: null })
    await commitWorkflowTransition(args())
    expect(rpcCalls).toHaveLength(2)
    expect(rpcCalls[1].args.p_rev_esperada).toBe(2)
    const enviado = (rpcCalls[1].args.p_payload as { pedido: Pedido }).pedido
    expect(enviado.etapaAtualId).toBe('etapa-div_mat_contabilidade_imh')
    expect((enviado as unknown as { observacoes?: string }).observacoes).toBe('nota de outra estação')
    expect(getKnownRow(TENANT, 'pedidos', 'p1')?.rev).toBe(3)
  })

  it('conflito com o mesmo conteúdo já gravado conta como sucesso', async () => {
    rpcQueue.push({
      data: [{ result_status: 'conflict', result_rev: 2, result_data: avancado() }],
      error: null,
    })
    await commitWorkflowTransition(args())
    expect(confirmed).toHaveLength(1)
  })

  it('erro de rede: lança erro com o motivo', async () => {
    rpcQueue.push({ data: null, error: { message: 'Failed to fetch' } })
    const err = await commitWorkflowTransition(args()).catch((e) => e)
    expect(err.kind).toBe('error')
    expect(err.message).toContain('Failed to fetch')
  })
})

describe('confirmWorkflowOrRollback', () => {
  it('negação desfaz o otimista (restaura o AppData anterior) e relança', async () => {
    const a = args()
    rpcQueue.push({ data: [{ result_status: 'denied', result_message: 'Processo já encerrado.' }], error: null })
    await expect(confirmWorkflowOrRollback(a)).rejects.toThrow('Processo já encerrado.')
    expect(saved).toEqual([a.before])
  })

  it('sucesso não restaura nada', async () => {
    rpcQueue.push({ data: [{ result_status: 'ok', result_rev: 2 }], error: null })
    await confirmWorkflowOrRollback(args())
    expect(saved).toHaveLength(0)
  })
})
