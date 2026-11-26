import {
  authEmailToHnmd,
  hnmdCodigosIguais,
  hnmdToAuthEmail,
  isHnmdCodigo,
  normalizeHnmdCodigo,
  resolveLoginToAuthEmail,
  resolveLoginToHnmdCodigo,
} from '@/utils/hnmdCodigo'

export type DataSource = 'local' | 'supabase'

/** Injetado em runtime por `public/server-config.js` (servidor portátil). */
type RuntimeServerConfig = {
  dataSource?: DataSource
  supabaseUrl?: string
  supabaseAnonKey?: string
  /** Identidade Auth sintética do gestor (ex.: 12345@hnmd.local). */
  gestorEmail?: string
  /** Código de login do gestor: HNMD-XXXX. */
  gestorCodigo?: string
  gestorNome?: string
}

function runtimeConfig(): RuntimeServerConfig {
  if (typeof window === 'undefined') return {}
  const w = window as Window & { __ACOMP_SERVER__?: RuntimeServerConfig }
  return w.__ACOMP_SERVER__ ?? {}
}

function readDataSource(): DataSource {
  const fromRuntime = runtimeConfig().dataSource
  if (fromRuntime === 'supabase' || fromRuntime === 'local') return fromRuntime
  const value = import.meta.env.VITE_DATA_SOURCE
  return value === 'supabase' ? 'supabase' : 'local'
}

/**
 * Alinha a URL do Auth à página atual.
 * - Mesmo host: usa o mesmo protocolo da página (http ou https).
 * - localhost / :5173: usa a origem da página (proxy do Vite) para o login
 *   funcionar em http://localhost sem depender de https://IP-fixo.
 */
function alignSupabaseUrlToPage(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed || typeof window === 'undefined') return trimmed
  try {
    const configured = new URL(trimmed)
    const page = new URL(window.location.href)
    const pageOrigin = page.origin.replace(/\/+$/, '')
    const localHost =
      page.hostname === 'localhost' ||
      page.hostname === '127.0.0.1' ||
      page.hostname === '[::1]'
    const viteDev = page.port === '5173'

    // Dev local ou Vite na LAN: same-origin → /auth no proxy.
    if (localHost || viteDev) {
      return pageOrigin
    }

    // http://IP/ ou https://IP/ no gateway: Auth no mesmo protocolo/host da página.
    if (configured.hostname === page.hostname && configured.protocol !== page.protocol) {
      configured.protocol = page.protocol
      configured.port = page.port
      return configured.toString().replace(/\/+$/, '')
    }
  } catch {
    // mantém o valor original
  }
  return trimmed
}

function readSupabaseUrl(): string {
  return alignSupabaseUrlToPage(
    (runtimeConfig().supabaseUrl || import.meta.env.VITE_SUPABASE_URL || '').trim(),
  )
}

function readSupabaseAnonKey(): string {
  return (runtimeConfig().supabaseAnonKey || import.meta.env.VITE_SUPABASE_ANON_KEY || '').trim()
}

function readAllowedGestorCodigo(): string {
  const fromCodigo = normalizeHnmdCodigo(runtimeConfig().gestorCodigo || '')
  if (fromCodigo) return fromCodigo
  const fromEmail = authEmailToHnmd(runtimeConfig().gestorEmail || '')
  if (fromEmail) return fromEmail
  return ''
}

function readAllowedGestorEmail(): string {
  const codigo = readAllowedGestorCodigo()
  if (codigo) return hnmdToAuthEmail(codigo)
  return (runtimeConfig().gestorEmail || '').trim().toLowerCase()
}

export const env = {
  dataSource: readDataSource(),
  isSupabase: readDataSource() === 'supabase',
  gestorGoogleEmail: '',
  allowedGestorEmail: readAllowedGestorEmail(),
  allowedGestorCodigo: readAllowedGestorCodigo(),
  gestorNome: (runtimeConfig().gestorNome || '').trim(),
  supabase: {
    url: readSupabaseUrl(),
    anonKey: readSupabaseAnonKey(),
  },
} as const

export function isSupabaseConfigured(): boolean {
  return Boolean(env.supabase.url && env.supabase.anonKey)
}

/** Bloqueia Portal do Gestor se o servidor definiu outro código HNMD autorizado. */
export function assertAllowedGestorEmail(loginOrEmail: string): void {
  const allowedCodigo = env.allowedGestorCodigo
  const allowedEmail = env.allowedGestorEmail
  if (!allowedCodigo && !allowedEmail) return

  let currentCodigo = ''
  let currentEmail = ''
  try {
    currentCodigo = resolveLoginToHnmdCodigo(loginOrEmail)
    currentEmail = resolveLoginToAuthEmail(loginOrEmail)
  } catch {
    throw new Error(
      `Apenas o gestor cadastrado no Dashboard do servidor pode usar o Portal do Gestor (${allowedCodigo || allowedEmail}).`,
    )
  }

  const codigoOk = allowedCodigo
    ? hnmdCodigosIguais(currentCodigo, allowedCodigo)
    : false
  const emailOk = allowedEmail
    ? currentEmail.trim().toLowerCase() === allowedEmail.trim().toLowerCase()
    : false

  // Auth grava 1@hnmd.local para HNMD-01; comparar código canônico OU e-mail sintético.
  if (codigoOk || emailOk) return

  throw new Error(
    `Apenas o gestor cadastrado no Dashboard do servidor pode usar o Portal do Gestor (${allowedCodigo || allowedEmail}).`,
  )
}

export function isAllowedGestorLogin(login: string): boolean {
  if (!env.allowedGestorCodigo && !env.allowedGestorEmail) return false
  if (!isHnmdCodigo(login) && !authEmailToHnmd(login)) return false
  try {
    assertAllowedGestorEmail(login)
    return true
  } catch {
    return false
  }
}
