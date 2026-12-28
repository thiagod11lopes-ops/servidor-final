import { mergeJsonThreeWay } from '@/utils/planilhasLivresVersion'
import { clearSyncConflict, markSyncConflict } from '@/utils/syncConflictStatus'

/**
 * Versão (rev) do app_state: o cliente guarda a rev lida e a envia como `p_expected_rev`.
 * Conflito (outra estação gravou antes) => usa o payload atual devolvido pelo servidor, mescla
 * (3 vias: o que EU alterei prevalece; o resto vem do servidor) e tenta de novo, no máximo
 * `APP_STATE_MAX_ATTEMPTS` vezes. Persistindo, lança `AppStateConflictError` (o rascunho local fica).
 */

export const APP_STATE_MAX_ATTEMPTS = 3

export class AppStateConflictError extends Error {
  constructor() {
    super('Conflito de versão persistente: outra estação alterou o estado da organização')
    this.name = 'AppStateConflictError'
  }
}

let knownRev: number | null = null
/** Última versão do servidor conhecida (base do merge de 3 vias). */
let baseState: unknown
/** Servidor antigo (sem `p_expected_rev`): grava sem condição. */
let legacyServer = false

function toRev(value: unknown): number | null {
  const n = typeof value === 'string' ? Number(value) : value
  return typeof n === 'number' && Number.isFinite(n) ? n : null
}

/** Registra a versão lida do servidor (load, hidratação, evento realtime aplicado). */
export function noteAppStateRev(rev: unknown, payload?: unknown): void {
  const n = toRev(rev)
  if (n === null) return
  knownRev = n
  if (payload !== undefined) baseState = payload
}

export function getKnownAppStateRev(): number | null {
  return knownRev
}

/** Esquece a versão conhecida (troca de tenant / wipe). */
export function resetAppStateRev(): void {
  knownRev = null
  baseState = undefined
  legacyServer = false
}

function isMissingRpcError(message: string): boolean {
  return /could not find the function|does not exist|PGRST202/i.test(message)
}

type RpcFn = (
  args: Record<string, unknown>,
) => PromiseLike<{ data: unknown; error: { message: string } | null }>

interface SaveRow {
  result_status?: string
  result_rev?: unknown
  result_payload?: unknown
}

export interface SaveAppStateArgs {
  rpc: RpcFn
  tenantId: string
  version: string
  payload: unknown
}

export interface SaveAppStateOutcome {
  /** Payload efetivamente gravado (pode ser o mesclado com a versão do servidor). */
  payload: unknown
  /** Chamadas feitas ao RPC (testes/diagnóstico). */
  calls: number
}

export async function saveAppStateWithRev(args: SaveAppStateArgs): Promise<SaveAppStateOutcome> {
  let current = args.payload
  let calls = 0

  for (let attempt = 1; attempt <= APP_STATE_MAX_ATTEMPTS; attempt += 1) {
    const params: Record<string, unknown> = {
      p_tenant_id: args.tenantId,
      p_version: args.version,
      p_payload: current,
    }
    const sendRev = !legacyServer && knownRev !== null
    if (sendRev) params.p_expected_rev = knownRev

    calls += 1
    const { data, error } = await args.rpc(params)
    if (error) {
      if (sendRev && isMissingRpcError(error.message)) {
        // Servidor sem a migration de rev: volta ao comportamento antigo.
        legacyServer = true
        attempt -= 1
        continue
      }
      throw new Error(error.message)
    }

    const row = (Array.isArray(data) ? data[0] : data) as SaveRow | null | undefined
    if (!row?.result_status || row.result_status === 'ok') {
      // Servidor antigo (retorno void) ou gravação confirmada.
      const rev = toRev(row?.result_rev)
      if (rev !== null) knownRev = rev
      baseState = current
      clearSyncConflict('app_state')
      return { payload: current, calls }
    }

    // Conflito: outra estação gravou depois da versão que conheço.
    const theirs = row.result_payload ?? null
    const theirsRev = toRev(row.result_rev) ?? 0
    if (theirs === null || theirsRev === 0) {
      // Estado inexistente no servidor: minha versão é a primeira (rev esperada 0).
      knownRev = 0
      continue
    }
    current = mergeJsonThreeWay(baseState, current, theirs)
    baseState = theirs
    knownRev = theirsRev
  }

  const error = new AppStateConflictError()
  markSyncConflict('app_state', error.message)
  throw error
}
