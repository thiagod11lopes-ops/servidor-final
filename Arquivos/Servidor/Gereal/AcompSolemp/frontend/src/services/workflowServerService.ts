import { isCloudAppDataSync } from '@/config/dataSource'
import {
  flushSupabaseAppDataSync,
  isFictionalDashboardSeedActive,
} from '@/data/persistence/supabaseSync'
import {
  confirmRowFromServer,
  getKnownRow,
  isMissingRpcError,
} from '@/data/persistence/normalized/rowRevSync'
import { markPedidoConfirmed } from '@/data/persistence/normalized/pedidosSync'
import { saveAppData } from '@/mocks/seed'
import { getTenantId } from '@/services/tenantService'
import { getSupabaseClient } from '@/supabase/client'
import type { AppData, Pedido } from '@/types'
import { jsonEqual, mergeJsonThreeWay } from '@/utils/planilhasLivresVersion'

/**
 * Transições de etapa validadas no servidor (passo 9: `advance_pedido_etapa` / `revert_pedido_etapa`).
 *
 * O cliente continua calculando a transição (roteamento, histórico, notificações) e aplica o resultado
 * de forma otimista no AppData local. Em seguida envia o pedido novo + as linhas auxiliares criadas pela
 * ação para a RPC. Se o servidor negar (perfil, etapa, encerrado) ou houver conflito de `rev` que não dá
 * para mesclar, o AppData local volta ao estado anterior e o erro com o motivo é lançado.
 */

export type WorkflowAcao = 'avancar' | 'devolver' | 'reenviar' | 'reverter'

export type WorkflowErrorKind = 'denied' | 'conflict' | 'error'

export class WorkflowServerError extends Error {
  readonly kind: WorkflowErrorKind
  constructor(kind: WorkflowErrorKind, message: string) {
    super(message)
    this.name = 'WorkflowServerError'
    this.kind = kind
  }
}

export interface WorkflowTransitionArgs {
  acao: WorkflowAcao
  pedidoId: string
  /** AppData antes da ação (cópia independente). */
  before: AppData
  /** AppData depois da ação (já salvo localmente de forma otimista). */
  after: AppData
}

type WorkflowRpcRow = {
  result_status?: string
  result_rev?: unknown
  result_data?: unknown
  result_message?: string | null
}

const STAGE_KEYS = ['etapaAtualId', 'etapasAtivasIds', 'concluido'] as const

function stageSignature(pedido: Partial<Pedido> | null | undefined): string {
  return JSON.stringify([
    pedido?.etapaAtualId ?? null,
    pedido?.etapasAtivasIds ?? [],
    Boolean(pedido?.concluido),
  ])
}

/** A ação mudou etapa/status do pedido? (só então há o que validar no servidor). */
export function hasStageChange(before: Pedido | undefined, after: Pedido | undefined): boolean {
  if (!before || !after) return false
  return stageSignature(before) !== stageSignature(after)
}

function newRows<T extends { id: string }>(
  before: T[] | undefined,
  after: T[] | undefined,
  pedidoId: string,
): T[] {
  const known = new Set((before ?? []).map((row) => row.id))
  return (after ?? []).filter(
    (row) =>
      row?.id &&
      !known.has(row.id) &&
      (row as unknown as { pedidoId?: string }).pedidoId === pedidoId,
  )
}

/** Corpo enviado à RPC: pedido novo + linhas criadas pela ação para este pedido. */
export function buildWorkflowPayload(
  args: WorkflowTransitionArgs,
  pedido: Pedido,
): Record<string, unknown> {
  const { acao, pedidoId, before, after } = args
  const payload: Record<string, unknown> = { pedido }
  if (acao !== 'reverter') payload.acao = acao

  const historico = newRows(before.historico, after.historico, pedidoId)
  const notificacoes = newRows(before.notificacoes, after.notificacoes, pedidoId)
  const auditoria = newRows(before.auditoria, after.auditoria, pedidoId)
  if (historico.length > 0) payload.historico = historico
  if (notificacoes.length > 0) payload.notificacoes = notificacoes
  if (auditoria.length > 0) payload.auditoria = auditoria

  if (acao === 'devolver' || acao === 'reverter') {
    const reversoes = newRows(before.reversoes, after.reversoes, pedidoId)
    const reversao = reversoes[reversoes.length - 1]
    if (reversao) payload.reversao = reversao
  }
  return payload
}

function stageFieldsEqual(a: unknown, b: unknown): boolean {
  const left = (a ?? {}) as Record<string, unknown>
  const right = (b ?? {}) as Record<string, unknown>
  return STAGE_KEYS.every((key) => jsonEqual(left[key] ?? null, right[key] ?? null))
}

/**
 * Garante que o pedido já exista no servidor antes de uma transição (pedido recém-criado e ainda não
 * enviado). Chamar ANTES de aplicar a mudança de etapa localmente.
 */
export async function ensurePedidoOnServer(
  pedidoId: string,
  change?: { before: AppData; after: AppData },
): Promise<void> {
  if (!isCloudAppDataSync() || isFictionalDashboardSeedActive()) return
  if (
    change &&
    !hasStageChange(
      change.before.pedidos.find((p) => p.id === pedidoId),
      change.after.pedidos.find((p) => p.id === pedidoId),
    )
  ) {
    return
  }
  const tenantId = getTenantId()
  if (!tenantId) return
  if (getKnownRow(tenantId, 'pedidos', pedidoId)) return
  try {
    await flushSupabaseAppDataSync()
  } catch {
    // a própria RPC acusa "Pedido não encontrado" se ainda não subiu
  }
}

/** Envia a transição ao servidor. Sem nuvem / sem a RPC instalada: não faz nada (modo legado). */
export async function commitWorkflowTransition(args: WorkflowTransitionArgs): Promise<void> {
  if (!isCloudAppDataSync() || isFictionalDashboardSeedActive()) return
  const tenantId = getTenantId()
  if (!tenantId) return

  const { acao, pedidoId } = args
  const pedido = args.after.pedidos.find((p) => p.id === pedidoId)
  const anterior = args.before.pedidos.find((p) => p.id === pedidoId)
  if (!hasStageChange(anterior, pedido)) return

  const fn = acao === 'reverter' ? 'revert_pedido_etapa' : 'advance_pedido_etapa'
  const client = getSupabaseClient()
  let pedidoEnviado: Pedido = pedido!
  const MAX_ATTEMPTS = 2

  for (let attempt = 1; attempt <= MAX_ATTEMPTS; attempt += 1) {
    const known = getKnownRow(tenantId, 'pedidos', pedidoId)
    const { data, error } = await client.rpc(fn, {
      p_tenant_id: tenantId,
      p_pedido_id: pedidoId,
      p_rev_esperada: known?.rev ?? null,
      p_payload: buildWorkflowPayload(args, pedidoEnviado),
    })

    if (error) {
      if (isMissingRpcError(error.message)) return
      throw new WorkflowServerError(
        'error',
        `Não foi possível confirmar a ação no servidor: ${error.message}`,
      )
    }

    const row = (Array.isArray(data) ? data[0] : data) as WorkflowRpcRow | null | undefined
    const status = row?.result_status
    if (!row || !status) {
      throw new WorkflowServerError('error', 'Resposta inválida do servidor ao validar a etapa.')
    }

    if (status === 'ok') {
      confirmRowFromServer(tenantId, 'pedidos', pedidoId, row.result_rev, pedidoEnviado)
      markPedidoConfirmed(tenantId, pedidoEnviado)
      return
    }

    if (status === 'denied') {
      throw new WorkflowServerError(
        'denied',
        row.result_message || 'O servidor não permitiu esta ação com o seu perfil.',
      )
    }

    if (status === 'conflict') {
      const serverData = row.result_data as Pedido | null | undefined
      // A mesma transição já foi gravada (ex.: sincronização direta chegou antes): conta como sucesso.
      if (serverData && jsonEqual(serverData, pedidoEnviado)) {
        confirmRowFromServer(tenantId, 'pedidos', pedidoId, row.result_rev, serverData)
        markPedidoConfirmed(tenantId, pedidoEnviado)
        return
      }
      const mensagem =
        row.result_message ||
        'O pedido foi alterado por outra pessoa. Atualize a tela e tente novamente.'
      if (!serverData) throw new WorkflowServerError('conflict', mensagem)

      // Outra estação mexeu só em campos que não são etapa/status: mescla e tenta de novo.
      const base = known?.data
      const etapaIntacta = base !== undefined && stageFieldsEqual(base, serverData)
      confirmRowFromServer(tenantId, 'pedidos', pedidoId, row.result_rev, serverData)
      if (!etapaIntacta || attempt === MAX_ATTEMPTS) {
        throw new WorkflowServerError('conflict', mensagem)
      }
      const merged = mergeJsonThreeWay(base, pedidoEnviado, serverData) as Pedido
      pedidoEnviado = {
        ...merged,
        etapaAtualId: pedido!.etapaAtualId,
        etapasAtivasIds: pedido!.etapasAtivasIds,
        concluido: pedido!.concluido,
      }
      continue
    }

    throw new WorkflowServerError('error', `Resposta inesperada do servidor (${status}).`)
  }
}

/** Confirma no servidor; se negar/falhar, desfaz o efeito otimista local e relança o erro. */
export async function confirmWorkflowOrRollback(args: WorkflowTransitionArgs): Promise<void> {
  try {
    await commitWorkflowTransition(args)
  } catch (error) {
    saveAppData(args.before)
    throw error
  }
}
