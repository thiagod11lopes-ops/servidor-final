/**
 * Estado "não sincronizado" das planilhas livres (falha ao gravar no servidor).
 * Store mínimo (sem React) — a UI assina via useSyncExternalStore.
 */

export interface PlanilhasSyncFailure {
  /** Id da clínica, ou "*" para falha geral de envio ao servidor. */
  key: string
  message: string
}

const failures = new Map<string, string>()
const listeners = new Set<() => void>()
let snapshot: PlanilhasSyncFailure[] = []
let retryHandler: (() => Promise<boolean>) | null = null

function emit(): void {
  snapshot = [...failures.entries()].map(([key, message]) => ({ key, message }))
  for (const listener of listeners) listener()
}

export function markPlanilhaSyncFailed(key: string, message: string): void {
  if (failures.get(key) === message) return
  failures.set(key, message)
  emit()
}

export function markPlanilhaSyncOk(key: string): void {
  if (failures.delete(key)) emit()
}

export function clearPlanilhasSyncFailures(): void {
  if (failures.size === 0) return
  failures.clear()
  emit()
}

export function getPlanilhasSyncFailures(): PlanilhasSyncFailure[] {
  return snapshot
}

export function subscribePlanilhasSync(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

/** Registrado pelo serviço de planilhas (evita dependência circular com a UI). */
export function registerPlanilhasSyncRetry(handler: (() => Promise<boolean>) | null): void {
  retryHandler = handler
}

/** Tenta reenviar tudo que ficou pendente. `true` quando o servidor confirmou. */
export async function retryPlanilhasSync(): Promise<boolean> {
  if (!retryHandler) return false
  return retryHandler()
}

export function errorMessage(error: unknown): string {
  if (error instanceof Error) return error.message
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message)
  }
  return String(error)
}
