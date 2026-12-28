import { beforeEach, describe, expect, it } from 'vitest'
import {
  APP_STATE_MAX_ATTEMPTS,
  AppStateConflictError,
  noteAppStateRev,
  resetAppStateRev,
  saveAppStateWithRev,
} from '@/data/persistence/appStateRev'
import { clearAllSyncConflicts, getSyncConflicts } from '@/utils/syncConflictStatus'

interface Server {
  rev: number
  payload: Record<string, unknown>
}

/** Servidor falso com a semântica de save_app_state_for_tenant(..., p_expected_rev). */
function makeRpc(server: Server, hook?: () => void) {
  const calls: Array<Record<string, unknown>> = []
  const rpc = async (args: Record<string, unknown>) => {
    calls.push(args)
    hook?.()
    const expected = args.p_expected_rev as number | undefined
    if (expected !== undefined && expected !== server.rev) {
      return {
        data: [{ result_status: 'conflict', result_rev: server.rev, result_payload: server.payload }],
        error: null,
      }
    }
    server.rev += 1
    server.payload = args.p_payload as Record<string, unknown>
    return { data: [{ result_status: 'ok', result_rev: server.rev, result_payload: null }], error: null }
  }
  return { rpc, calls }
}

beforeEach(() => {
  resetAppStateRev()
  clearAllSyncConflicts()
})

describe('saveAppStateWithRev', () => {
  it('sem conflito: uma chamada, envia a rev esperada e guarda a nova', async () => {
    const server: Server = { rev: 3, payload: { a: 1 } }
    noteAppStateRev(3, { a: 1 })
    const { rpc, calls } = makeRpc(server)
    const out = await saveAppStateWithRev({ rpc, tenantId: 't', version: 'v1', payload: { a: 2 } })
    expect(out.calls).toBe(1)
    expect(calls[0].p_expected_rev).toBe(3)
    expect(server.rev).toBe(4)

    // A próxima gravação já usa a rev devolvida (4).
    await saveAppStateWithRev({ rpc, tenantId: 't', version: 'v1', payload: { a: 3 } })
    expect(calls[1].p_expected_rev).toBe(4)
  })

  it('sem rev conhecida: grava sem condição (comportamento antigo)', async () => {
    const server: Server = { rev: 9, payload: { a: 1 } }
    const { rpc, calls } = makeRpc(server)
    await saveAppStateWithRev({ rpc, tenantId: 't', version: 'v1', payload: { a: 2 } })
    expect('p_expected_rev' in calls[0]).toBe(false)
  })

  it('conflito resolvido na 2ª tentativa com merge das duas estações', async () => {
    const server: Server = { rev: 1, payload: { a: 1, b: 1 } }
    noteAppStateRev(1, { a: 1, b: 1 })
    // Outra estação mudou "b" antes da minha gravação.
    server.rev = 2
    server.payload = { a: 1, b: 50 }
    const { rpc, calls } = makeRpc(server)

    const out = await saveAppStateWithRev({ rpc, tenantId: 't', version: 'v1', payload: { a: 9, b: 1 } })
    expect(out.calls).toBe(2)
    expect(calls[1].p_expected_rev).toBe(2)
    expect(server.payload).toEqual({ a: 9, b: 50 })
    expect(getSyncConflicts()).toHaveLength(0)
  })

  it('conflito persistente: lança AppStateConflictError e mostra o aviso (rascunho não é perdido)', async () => {
    const server: Server = { rev: 1, payload: { a: 1 } }
    noteAppStateRev(1, { a: 1 })
    // Outra estação grava de novo a cada tentativa.
    const { rpc, calls } = makeRpc(server, () => {
      server.rev += 1
      server.payload = { ...server.payload, tic: server.rev }
    })
    await expect(
      saveAppStateWithRev({ rpc, tenantId: 't', version: 'v1', payload: { a: 2 } }),
    ).rejects.toBeInstanceOf(AppStateConflictError)
    expect(calls).toHaveLength(APP_STATE_MAX_ATTEMPTS)
    expect(getSyncConflicts().map((c) => c.key)).toEqual(['app_state'])
  })

  it('servidor sem p_expected_rev: repete sem o parâmetro e segue gravando', async () => {
    noteAppStateRev(1, {})
    const calls: Array<Record<string, unknown>> = []
    const rpc = async (args: Record<string, unknown>) => {
      calls.push(args)
      if ('p_expected_rev' in args) {
        return { data: null, error: { message: 'Could not find the function public.save_app_state_for_tenant (PGRST202)' } }
      }
      return { data: null, error: null } // retorno void
    }
    await saveAppStateWithRev({ rpc, tenantId: 't', version: 'v1', payload: { a: 1 } })
    expect(calls).toHaveLength(2)
    expect('p_expected_rev' in calls[1]).toBe(false)
    await saveAppStateWithRev({ rpc, tenantId: 't', version: 'v1', payload: { a: 2 } })
    expect(calls).toHaveLength(3) // não tenta de novo com o parâmetro
  })

  it('erro comum de RPC é propagado sem mascarar como conflito', async () => {
    const rpc = async () => ({ data: null, error: { message: 'Sem permissão' } })
    await expect(
      saveAppStateWithRev({ rpc, tenantId: 't', version: 'v1', payload: {} }),
    ).rejects.toThrow('Sem permissão')
    expect(getSyncConflicts()).toHaveLength(0)
  })
})
