import { useSupabaseDataSource } from '@/config/dataSource'
import { STORAGE_KEYS, storageGet } from '@/storage/indexedDb'
import { clearPlanilhasLivresBackup } from '@/utils/planilhasLivresBackup'
import { clearAllPlanilhaDrafts } from '@/utils/planilhaDraftStorage'
import {
  DEMO_CLINICA_EXEMPLO_ID,
  DEMO_EMPENHADO_EXEMPLO_ID,
  DEMO_MEDICAMENTO_EXEMPLO_ID,
} from '@/services/demoCadastrosService'

/**
 * Dados da Demonstração são TEMPORÁRIOS: existem no IndexedDB só enquanto alguma aba da
 * demonstração estiver aberta. Cada aba demo grava um "sinal de vida" no localStorage e o
 * remove ao fechar. Sem nenhuma aba demo viva, os dados da demo são apagados — ao reabrir,
 * a demonstração começa zerada.
 */

const ALIVE_PREFIX = 'acomp:demo-alive:'
const BEAT_MS = 5_000
/** Tolerância para aba em segundo plano (navegador reduz a frequência dos timers). */
const ALIVE_TTL_MS = 150_000

const TAB_ID = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`
const OWN_KEY = `${ALIVE_PREFIX}${TAB_ID}`

function otherDemoTabAlive(): boolean {
  if (typeof localStorage === 'undefined') return false
  const now = Date.now()
  const stale: string[] = []
  let alive = false
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key || !key.startsWith(ALIVE_PREFIX) || key === OWN_KEY) continue
      const ts = Number(localStorage.getItem(key))
      if (!ts || now - ts > ALIVE_TTL_MS) stale.push(key)
      else alive = true
    }
    for (const key of stale) localStorage.removeItem(key)
  } catch {
    return false
  }
  return alive
}

/** Marca esta aba como demo ativa enquanto estiver aberta. Retorna a função de parar. */
export function startDemoHeartbeat(): () => void {
  if (typeof window === 'undefined') return () => undefined

  const beat = () => {
    try {
      localStorage.setItem(OWN_KEY, String(Date.now()))
    } catch {
      // ignore
    }
  }
  const release = () => {
    try {
      localStorage.removeItem(OWN_KEY)
    } catch {
      // ignore
    }
  }

  beat()
  const timer = window.setInterval(beat, BEAT_MS)
  const onVisible = () => {
    if (document.visibilityState === 'visible') beat()
  }
  window.addEventListener('pagehide', release)
  document.addEventListener('visibilitychange', onVisible)

  return () => {
    window.clearInterval(timer)
    window.removeEventListener('pagehide', release)
    document.removeEventListener('visibilitychange', onVisible)
    release()
  }
}

/**
 * Apaga os dados da demonstração se nenhuma outra aba demo estiver aberta.
 * Não age quando o interruptor de dados fictícios está ligado (ele espelha dados na demo de propósito).
 */
export async function resetDemoDataIfNoLiveSession(): Promise<boolean> {
  if (typeof window === 'undefined') return false
  if (storageGet(STORAGE_KEYS.FICTIONAL_ACTIVE) === '1') return false
  if (otherDemoTabAlive()) return false

  const { wipeDemoAppDataStore } = await import('@/mocks/seed')
  await wipeDemoAppDataStore()

  // Backups/rascunhos locais das entidades de exemplo não podem ressuscitar a planilha.
  for (const id of [
    DEMO_CLINICA_EXEMPLO_ID,
    DEMO_MEDICAMENTO_EXEMPLO_ID,
    DEMO_EMPENHADO_EXEMPLO_ID,
  ]) {
    clearPlanilhasLivresBackup(id)
  }
  // Com servidor na rede, rascunhos locais só existem da demo (o real nunca os grava).
  if (useSupabaseDataSource()) clearAllPlanilhaDrafts()
  return true
}
