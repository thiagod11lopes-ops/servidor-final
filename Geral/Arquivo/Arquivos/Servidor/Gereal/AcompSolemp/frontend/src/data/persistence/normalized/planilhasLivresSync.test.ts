import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppData, ClinicaPlanilhasLivresState } from '@/types'

type Row = { clinica_id: string; data: ClinicaPlanilhasLivresState; rev: number }

// "Servidor" em memória com a mesma semântica da RPC save_planilha_livre_for_clinica.
const server = new Map<string, Row>()
const rpcCalls: Array<{ fn: string; clinica?: string; baseRev?: number }> = []
let failNetwork = false
let missingSaveRpc = false

vi.mock('@/config/dataSource', () => ({
  isDemoDataSession: () => false,
  isCloudAppDataSync: () => true,
}))
vi.mock('@/services/tenantService', () => ({ getTenantId: () => 'tenant-1' }))
vi.mock('@/supabase/client', () => ({
  getSupabaseClient: () => ({
    auth: { getSession: async () => ({ data: { session: null } }) },
    from: () => {
      const failing: Record<string, unknown> = {}
      failing.select = () => failing
      failing.eq = () => failing
      failing.order = () => failing
      failing.range = async () => ({ data: null, error: { message: 'Failed to fetch' } })
      return failing
    },
    rpc: async (fn: string, args: Record<string, unknown>) => {
      if (failNetwork) return { data: null, error: { message: 'Failed to fetch' } }
      if (fn === 'fetch_planilhas_livres_for_tenant') {
        return { data: [...server.values()], error: null }
      }
      if (fn === 'fetch_planilha_livre_for_clinica') {
        const row = server.get(String(args.p_clinica_id))
        return { data: row ? [row] : [], error: null }
      }
      if (fn === 'delete_planilha_livre_for_clinica') {
        rpcCalls.push({ fn, clinica: String(args.p_clinica_id) })
        server.delete(String(args.p_clinica_id))
        return { data: null, error: null }
      }
      if (fn === 'save_planilha_livre_for_clinica' && missingSaveRpc) {
        return { data: null, error: { message: 'Could not find the function public.save_planilha_livre_for_clinica (PGRST202)' } }
      }
      if (fn === 'save_planilha_livre_for_clinica') {
        const clinica = String(args.p_clinica_id)
        const baseRev = Number(args.p_base_rev ?? 0)
        rpcCalls.push({ fn, clinica, baseRev })
        const current = server.get(clinica)
        if (!current) {
          if (baseRev > 0) {
            return { data: [{ result_status: 'conflict', result_rev: 0, result_data: null }], error: null }
          }
          server.set(clinica, { clinica_id: clinica, data: args.p_data as never, rev: 1 })
          return { data: [{ result_status: 'ok', result_rev: 1, result_data: args.p_data }], error: null }
        }
        if (current.rev !== baseRev) {
          return {
            data: [{ result_status: 'conflict', result_rev: current.rev, result_data: current.data }],
            error: null,
          }
        }
        const rev = current.rev + 1
        server.set(clinica, { clinica_id: clinica, data: args.p_data as never, rev })
        return { data: [{ result_status: 'ok', result_rev: rev, result_data: args.p_data }], error: null }
      }
      return { data: null, error: { message: 'unexpected rpc' } }
    },
  }),
}))

import {
  deletePlanilhaLivresForClinica,
  dualWritePlanilhasLivres,
  mergePlanilhasLivresFromNormalized,
  resetPlanilhasLivresServerSnapshots,
} from '@/data/persistence/normalized/planilhasLivresSync'
import { resetUnchangedWriteGuards } from '@/data/persistence/normalized/domainSync'
import {
  clearPlanilhasSyncFailures,
  getPlanilhasSyncFailures,
} from '@/utils/planilhasSyncStatus'

function planilha(
  ids: Array<[string, number]>,
  editedAt: string,
): ClinicaPlanilhasLivresState {
  return {
    abas: [],
    abaAtivaId: null,
    consumoMaterialConsignado: ids.map(([id, v]) => ({ id, v })) as never,
    editedAt,
  }
}

const dataWith = (map: Record<string, ClinicaPlanilhasLivresState>): AppData =>
  ({ planilhasLivres: map }) as unknown as AppData

beforeEach(() => {
  server.clear()
  rpcCalls.length = 0
  failNetwork = false
  missingSaveRpc = false
  resetPlanilhasLivresServerSnapshots()
  resetUnchangedWriteGuards()
  clearPlanilhasSyncFailures()
})

describe('escrita só por RPC (sem gravação direta na tabela)', () => {
  it('RPC de gravação ausente: falha com mensagem, sem tentar upsert direto', async () => {
    missingSaveRpc = true
    const a = planilha([['1', 1]], '2026-01-01T10:00:00.000Z')
    // O mock de from() não tem upsert/delete: qualquer gravação direta lançaria TypeError.
    const result = await dualWritePlanilhasLivres(dataWith({ A: a }))
    expect(result.ok).toBe(false)
    expect(result.failed.A).toMatch(/migration_planilhas_livres_rev/)
    expect(server.size).toBe(0)
  })

  it('exclusão da clínica usa a RPC delete_planilha_livre_for_clinica', async () => {
    const a = planilha([['1', 1]], '2026-01-01T10:00:00.000Z')
    server.set('A', { clinica_id: 'A', data: a, rev: 1 })
    expect(await deletePlanilhaLivresForClinica('A')).toBe(true)
    expect(rpcCalls).toContainEqual({ fn: 'delete_planilha_livre_for_clinica', clinica: 'A' })
    expect(server.has('A')).toBe(false)
  })
})

describe('dualWritePlanilhasLivres', () => {
  it('grava só clínicas alteradas (guard por hash)', async () => {
    const a = planilha([['1', 1]], '2026-01-01T10:00:00.000Z')
    const b = planilha([['2', 1]], '2026-01-01T10:00:00.000Z')
    await dualWritePlanilhasLivres(dataWith({ A: a, B: b }))
    expect(rpcCalls.map((c) => c.clinica).sort()).toEqual(['A', 'B'])

    rpcCalls.length = 0
    const b2 = planilha([['2', 2]], '2026-01-01T11:00:00.000Z')
    await dualWritePlanilhasLivres(dataWith({ A: a, B: b2 }))
    expect(rpcCalls.map((c) => c.clinica)).toEqual(['B'])
  })

  it('duas estações em clínicas diferentes não se sobrescrevem', async () => {
    const base = planilha([['1', 1]], '2026-01-01T10:00:00.000Z')
    server.set('A', { clinica_id: 'A', data: base, rev: 1 })
    server.set('B', { clinica_id: 'B', data: base, rev: 1 })
    await mergePlanilhasLivresFromNormalized(dataWith({ A: base, B: base }))

    // Estação 1 edita A; estação 2 (cópia local velha de A) só edita B.
    const editA = planilha([['1', 9]], '2026-01-01T11:00:00.000Z')
    await dualWritePlanilhasLivres(dataWith({ A: editA, B: base }))
    expect(server.get('A')?.data).toEqual(editA)

    resetPlanilhasLivresServerSnapshots()
    resetUnchangedWriteGuards()
    // Estação 2: leu o servidor antes (A=editA) mas edita B.
    const editB = planilha([['1', 5]], '2026-01-01T12:00:00.000Z')
    await dualWritePlanilhasLivres(dataWith({ A: base, B: editB }))
    expect(server.get('A')?.data).toEqual(editA) // cópia velha de A NÃO sobrescreveu
    expect(server.get('B')?.data).toEqual(editB)
  })

  it('mesma clínica com base velha: conflito detectado, mesclado e regravado', async () => {
    const base = planilha([['a', 1], ['b', 1]], '2026-01-01T10:00:00.000Z')
    server.set('A', { clinica_id: 'A', data: base, rev: 1 })
    // Estação 2 lê a versão base.
    await mergePlanilhasLivresFromNormalized(dataWith({ A: base }))

    // Estação 1 grava antes (rev 1 -> 2): edita a linha 'a'.
    const st1 = planilha([['a', 7], ['b', 1]], '2026-01-01T11:00:00.000Z')
    server.set('A', { clinica_id: 'A', data: st1, rev: 2 })

    // Estação 2 (base rev 1) edita a linha 'b'.
    const st2 = planilha([['a', 1], ['b', 8]], '2026-01-01T11:30:00.000Z')
    const result = await dualWritePlanilhasLivres(dataWith({ A: st2 }))

    expect(result.ok).toBe(true)
    expect(rpcCalls.map((c) => c.baseRev)).toEqual([1, 2]) // 1ª rejeitada, 2ª com a rev nova
    const merged = server.get('A')
    expect(merged?.rev).toBe(3)
    expect(merged?.data.consumoMaterialConsignado).toEqual([
      { id: 'a', v: 7 },
      { id: 'b', v: 8 },
    ])
    expect(result.merged.A).toEqual(merged?.data)
  })

  it('exclusão de linhas persiste: versão mais nova (menor) não é revertida pela mais rica', async () => {
    const rich = planilha([['a', 1], ['b', 1], ['c', 1]], '2026-01-01T10:00:00.000Z')
    server.set('A', { clinica_id: 'A', data: rich, rev: 1 })
    await mergePlanilhasLivresFromNormalized(dataWith({ A: rich }))

    const afterDelete = planilha([['a', 1]], '2026-01-01T11:00:00.000Z')
    await dualWritePlanilhasLivres(dataWith({ A: afterDelete }))
    expect(server.get('A')?.data).toEqual(afterDelete)

    // "F5": local com cópia antiga e rica; servidor com a versão após a exclusão.
    const reloaded = await mergePlanilhasLivresFromNormalized(dataWith({ A: rich }))
    expect(reloaded.planilhasLivres?.A).toEqual(afterDelete)
  })

  it('falha de rede: não confirma, sinaliza "não sincronizado" e permite nova tentativa', async () => {
    const base = planilha([['a', 1]], '2026-01-01T10:00:00.000Z')
    failNetwork = true
    const result = await dualWritePlanilhasLivres(dataWith({ A: base }))
    expect(result.ok).toBe(false)
    expect(result.failed.A).toMatch(/Failed to fetch/)
    expect(getPlanilhasSyncFailures().map((f) => f.key)).toEqual(['A'])

    // Rede volta: o guard não foi confirmado, então reenvia e limpa o aviso.
    failNetwork = false
    const retry = await dualWritePlanilhasLivres(dataWith({ A: base }))
    expect(retry.ok).toBe(true)
    expect(server.get('A')?.data).toEqual(base)
    expect(getPlanilhasSyncFailures()).toEqual([])
  })
})
