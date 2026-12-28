import { lazy, type ComponentType, type LazyExoticComponent } from 'react'

// As páginas têm props próprias; o lazy do React aceita qualquer componente de rota.
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type RouteComponent = ComponentType<any>

const RELOAD_KEY = 'acomp_opms_chunk_reload'

export function isChunkLoadError(error: unknown): boolean {
  const message = error instanceof Error ? error.message : String(error ?? '')
  return /Failed to fetch dynamically imported module|error loading dynamically imported module|Importing a module script failed|Loading chunk [\w-]+ failed|Unable to preload CSS/i.test(
    message,
  )
}

function reloadOnceForStaleChunk(): boolean {
  if (typeof window === 'undefined') return false
  try {
    if (sessionStorage.getItem(RELOAD_KEY) === '1') return false
    sessionStorage.setItem(RELOAD_KEY, '1')
  } catch {
    return false
  }
  window.location.reload()
  return true
}

function clearChunkReloadFlag(): void {
  if (typeof window === 'undefined') return
  try {
    sessionStorage.removeItem(RELOAD_KEY)
  } catch {
    // Sem sessionStorage o recarregamento automático fica desligado.
  }
}

async function importWithRetry<T>(factory: () => Promise<T>): Promise<T> {
  try {
    const loaded = await factory()
    clearChunkReloadFlag()
    return loaded
  } catch (firstError) {
    await new Promise((resolve) => window.setTimeout(resolve, 400))
    try {
      const loaded = await factory()
      clearChunkReloadFlag()
      return loaded
    } catch (secondError) {
      if (isChunkLoadError(secondError) && reloadOnceForStaleChunk()) {
        return new Promise<T>(() => undefined)
      }
      throw secondError ?? firstError
    }
  }
}

export function lazyWithRetry<T extends RouteComponent>(
  factory: () => Promise<{ default: T }>,
): LazyExoticComponent<T> {
  return lazy(() => importWithRetry(factory))
}

/** Recarrega uma vez quando a falha de arquivo chegou à tela de erro. */
export function reloadIfChunkLoadError(error: unknown): boolean {
  return isChunkLoadError(error) && reloadOnceForStaleChunk()
}
