import { STORAGE_KEYS, storageGet, storageRemove, storageSet } from '@/storage/indexedDb'

const SESSION_GUARD_KEY = 'acomp_opms_session_guard'

/** Preferência já marcada neste PC (padrão: desmarcado). */
export function isTrustedDevicePreferred(): boolean {
  return storageGet(STORAGE_KEYS.AUTH_TRUSTED_DEVICE) === '1'
}

export function getRememberedLogin(): string {
  return (storageGet(STORAGE_KEYS.AUTH_REMEMBER_LOGIN) || '').trim()
}

/**
 * Aplica a escolha do login.
 * - Confiar: sessão sobrevive ao fechar o navegador; lembra o login (não a senha).
 * - Não confiar: sessão só vale enquanto a aba/navegador estiver aberto.
 */
export function applyTrustThisComputer(trust: boolean, loginHint = ''): void {
  storageSet(STORAGE_KEYS.AUTH_TRUSTED_DEVICE, trust ? '1' : '0')
  const hint = loginHint.trim().toUpperCase()
  if (trust && hint) {
    storageSet(STORAGE_KEYS.AUTH_REMEMBER_LOGIN, hint)
  } else if (!trust) {
    storageRemove(STORAGE_KEYS.AUTH_REMEMBER_LOGIN)
  }
  try {
    sessionStorage.setItem(SESSION_GUARD_KEY, '1')
  } catch {
    // sessionStorage indisponível
  }
}

export function markAuthSessionGuard(): void {
  try {
    sessionStorage.setItem(SESSION_GUARD_KEY, '1')
  } catch {
    // ignore
  }
}

/**
 * Sem "confiar" e sem guard da aba atual → sessão efêmera expirou (navegador reaberto).
 * Sem preferência gravada (legado): mantém o comportamento anterior (persiste).
 */
export function shouldClearEphemeralAuthOnBootstrap(): boolean {
  const trusted = storageGet(STORAGE_KEYS.AUTH_TRUSTED_DEVICE)
  if (trusted !== '0') return false
  try {
    return sessionStorage.getItem(SESSION_GUARD_KEY) !== '1'
  } catch {
    return true
  }
}
