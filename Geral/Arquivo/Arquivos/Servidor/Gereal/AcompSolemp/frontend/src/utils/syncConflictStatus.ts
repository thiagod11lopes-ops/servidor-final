/**
 * Conflitos de versão persistentes ("outra estação alterou"): a gravação foi recusada após as
 * novas tentativas. A cópia local (rascunho) permanece; a UI avisa e oferece reenviar.
 * Store mínimo (sem React) — a UI assina via useSyncExternalStore.
 */

export interface SyncConflict {
  /** `app_state` ou o nome da tabela normalizada (pedidos, clinicas…). */
  key: string
  message: string
}

const conflicts = new Map<string, string>()
const listeners = new Set<() => void>()
let snapshot: SyncConflict[] = []

function emit(): void {
  snapshot = [...conflicts.entries()].map(([key, message]) => ({ key, message }))
  for (const listener of listeners) listener()
}

export function markSyncConflict(key: string, message: string): void {
  if (conflicts.get(key) === message) return
  conflicts.set(key, message)
  emit()
}

export function clearSyncConflict(key: string): void {
  if (conflicts.delete(key)) emit()
}

export function clearAllSyncConflicts(): void {
  if (conflicts.size === 0) return
  conflicts.clear()
  emit()
}

export function getSyncConflicts(): SyncConflict[] {
  return snapshot
}

export function subscribeSyncConflicts(listener: () => void): () => void {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}
