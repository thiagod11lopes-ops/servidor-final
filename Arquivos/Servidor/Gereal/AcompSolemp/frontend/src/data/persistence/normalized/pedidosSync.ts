import type { AppData, Pedido, PedidoPlanilhaEnvioState } from '@/types'
import {
  isNormalizedDualWriteEnabled,
  isNormalizedReadEnabled,
} from '@/config/normalizedDataFlags'
import { getSupabaseClient } from '@/supabase/client'
import { getTenantId } from '@/services/tenantService'
import { fetchAllRows, markDomainWritten, registerGuardResetHook } from '@/data/persistence/normalized/domainSync'
import { jsonSignature } from '@/utils/fastHash'

/**
 * Assinaturas (por pedido / por planilha-envio) da última versão CONFIRMADA no servidor.
 * Só o que mudou é enviado — não todos os pedidos nem todo o mapa de planilha-envio.
 */
const confirmedRowSigs = new Map<string, string>()
let lastFullPedidosSyncAt = 0
/** Reenvio completo de segurança (o RPC é upsert idempotente). */
const FULL_RESYNC_MS = 30 * 60_000
/** Tamanho máximo de cada chamada ao RPC. */
const PEDIDOS_BATCH = 200

/** Esquece o que foi confirmado (troca de tenant / wipe) — força reenvio completo. */
export function resetPedidosSyncSignatures(): void {
  confirmedRowSigs.clear()
  lastFullPedidosSyncAt = 0
}

registerGuardResetHook(resetPedidosSyncSignatures)

/** Dual-write: espelha pedidos + planilha envio nas tabelas normalizadas (apenas os alterados). */
export async function dualWritePedidos(data: AppData): Promise<void> {
  if (!isNormalizedDualWriteEnabled('pedidos')) return
  const tenantId = getTenantId()
  if (!tenantId) return

  const fullResync = Date.now() - lastFullPedidosSyncAt > FULL_RESYNC_MS
  const changedPedidos: Array<{ key: string; sig: string; row: Pedido }> = []
  for (const pedido of data.pedidos ?? []) {
    if (!pedido?.id) continue
    const key = `${tenantId}:p:${pedido.id}`
    const sig = jsonSignature(pedido)
    if (fullResync || confirmedRowSigs.get(key) !== sig) {
      changedPedidos.push({ key, sig, row: pedido })
    }
  }
  const changedEnvio: Array<{ key: string; sig: string; id: string; row: PedidoPlanilhaEnvioState }> =
    []
  for (const [pedidoId, state] of Object.entries(data.pedidoPlanilhaEnvio ?? {})) {
    if (!state) continue
    const key = `${tenantId}:e:${pedidoId}`
    const sig = jsonSignature(state)
    if (fullResync || confirmedRowSigs.get(key) !== sig) {
      changedEnvio.push({ key, sig, id: pedidoId, row: state })
    }
  }
  if (changedPedidos.length === 0 && changedEnvio.length === 0) {
    if (fullResync) lastFullPedidosSyncAt = Date.now()
    return
  }

  try {
    const client = getSupabaseClient()
    const batches = Math.max(
      Math.ceil(changedPedidos.length / PEDIDOS_BATCH),
      Math.ceil(changedEnvio.length / PEDIDOS_BATCH),
    )
    for (let i = 0; i < batches; i += 1) {
      const pedidos = changedPedidos.slice(i * PEDIDOS_BATCH, (i + 1) * PEDIDOS_BATCH)
      const envio = changedEnvio.slice(i * PEDIDOS_BATCH, (i + 1) * PEDIDOS_BATCH)
      const { error } = await client.rpc('sync_pedidos_from_appdata', {
        p_tenant_id: tenantId,
        p_pedidos: pedidos.map((item) => item.row),
        p_planilha_envio: Object.fromEntries(envio.map((item) => [item.id, item.row])),
      })
      if (error) {
        console.warn('[AcompOPMS] dual-write pedidos:', error.message)
        return
      }
      for (const item of [...pedidos, ...envio]) confirmedRowSigs.set(item.key, item.sig)
    }
    if (fullResync) lastFullPedidosSyncAt = Date.now()
    markDomainWritten('pedidos')
  } catch (error) {
    console.warn('[AcompOPMS] dual-write pedidos indisponível:', error)
  }
}

/** Leitura normalizada com fallback — mescla no AppData se a flag de read estiver on. */
export async function mergePedidosFromNormalized(data: AppData): Promise<AppData> {
  if (!isNormalizedReadEnabled('pedidos')) return data
  const tenantId = getTenantId()
  if (!tenantId) return data

  try {
    const client = getSupabaseClient()
    // Paginado: o servidor limita a resposta a `max_rows` (padrão 1000) e truncaria em silêncio.
    const [pedidosRes, planilhaRes] = await Promise.all([
      fetchAllRows<{ id: string; data: unknown }>((from, to, withCount) =>
        client
          .from('pedidos')
          .select('id, data', withCount ? { count: 'exact' } : undefined)
          .eq('tenant_id', tenantId)
          .order('id')
          .range(from, to),
      ),
      fetchAllRows<{ pedido_id: string; data: unknown }>((from, to, withCount) =>
        client
          .from('pedido_planilha_envio')
          .select('pedido_id, data', withCount ? { count: 'exact' } : undefined)
          .eq('tenant_id', tenantId)
          .order('pedido_id')
          .range(from, to),
      ),
    ])

    if (pedidosRes.error) {
      console.warn('[AcompOPMS] read pedidos:', pedidosRes.error)
      return data
    }
    const pedidos = pedidosRes.rows
      .map((row) => row.data as Pedido)
      .filter((p) => p && typeof p.id === 'string')

    // Se tabela vazia, mantém blob (migração ainda não rodou / tenant novo).
    if (pedidos.length === 0 && (data.pedidos?.length ?? 0) > 0) {
      return data
    }

    const pedidoPlanilhaEnvio: Record<string, PedidoPlanilhaEnvioState> = {
      ...(data.pedidoPlanilhaEnvio ?? {}),
    }
    if (!planilhaRes.error) {
      for (const row of planilhaRes.rows) {
        const pedidoId = String(row.pedido_id)
        pedidoPlanilhaEnvio[pedidoId] = row.data as PedidoPlanilhaEnvioState
      }
    }

    return {
      ...data,
      pedidos: pedidos.length > 0 ? pedidos : data.pedidos,
      pedidoPlanilhaEnvio,
    }
  } catch (error) {
    console.warn('[AcompOPMS] read pedidos indisponível:', error)
    return data
  }
}
