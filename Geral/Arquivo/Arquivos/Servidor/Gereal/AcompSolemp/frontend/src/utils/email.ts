import { env } from '@/config/env'
import {
  authEmailToHnmd,
  HNMD_CODIGO_HINT,
  isHnmdCodigo,
  resolveLoginToAuthEmail,
  resolveLoginToHnmdCodigo,
} from '@/utils/hnmdCodigo'

/** @deprecated Alias de HNMD_AUTH_DOMAIN — sem política de e-mail institucional. */
export const MARINHA_EMAIL_DOMAIN = 'hnmd.local'

/** @deprecated Sem super-admin por e-mail institucional. */
export const SUPER_ADMIN_EMAIL = ''

export const MARINHA_EMAIL_HINT = HNMD_CODIGO_HINT

export function normalizeEmailKey(email: string): string {
  return email.trim().toLowerCase()
}

export function isSuperAdminEmail(email: string | null | undefined): boolean {
  if (!email) return false
  const allowed = env.allowedGestorEmail
  if (!allowed) return false
  try {
    return normalizeEmailKey(resolveLoginToAuthEmail(email)) === normalizeEmailKey(allowed)
  } catch {
    return false
  }
}

/** Aceita código HNMD ou identidade Auth sintética (*@hnmd.local). */
export function isMarinhaEmail(email: string): boolean {
  return isHnmdCodigo(email) || Boolean(authEmailToHnmd(email))
}

/**
 * Normaliza o login para a identidade Auth sintética (*@hnmd.local).
 * E-mail institucional não é utilizado.
 */
export function assertMarinhaEmail(email: string): string {
  return resolveLoginToAuthEmail(email)
}

export function assertLoginCodigo(login: string): string {
  return resolveLoginToHnmdCodigo(login)
}

/**
 * Redirect após clicar no link do e-mail de recuperação.
 * Aponta para /redefinir-senha (incluir essa URL em Redirect URLs no Supabase).
 */
export function passwordResetRedirectUrl(): string {
  const productionSite = 'https://thiagod11lopes-ops.github.io/AcompSolemp/redefinir-senha'

  if (typeof window === 'undefined') return productionSite

  if (window.location.hostname.endsWith('github.io')) {
    return productionSite
  }

  const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '')
  const origin = `${window.location.origin}${base === '/' ? '' : base}`.replace(/\/$/, '')
  return `${origin}/redefinir-senha`
}

/** Detecta se a URL atual veio do link de recuperação de senha do Supabase. */
export function looksLikePasswordRecoveryUrl(
  hash = typeof window !== 'undefined' ? window.location.hash : '',
  search = typeof window !== 'undefined' ? window.location.search : '',
  pathname = typeof window !== 'undefined' ? window.location.pathname : '',
): boolean {
  const h = hash.toLowerCase()
  const s = search.toLowerCase()
  const path = pathname.toLowerCase()
  if (
    h.includes('type=recovery') ||
    s.includes('type=recovery') ||
    h.includes('type%3drecovery') ||
    s.includes('type%3drecovery')
  ) {
    return true
  }
  return s.includes('code=') && path.includes('redefinir-senha')
}
