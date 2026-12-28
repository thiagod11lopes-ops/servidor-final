import { env } from '@/config/env'

/** URLs que devem existir em Authentication → URL Configuration. */
function passwordResetUrlHints(): string {
  const site = 'https://thiagod11lopes-ops.github.io/AcompSolemp'
  const reset = `${site}/redefinir-senha`
  try {
    if (typeof window !== 'undefined' && !window.location.hostname.endsWith('github.io')) {
      const base = (import.meta.env.BASE_URL || '/').replace(/\/+$/, '')
      const localSite = `${window.location.origin}${base === '/' ? '' : base}`.replace(/\/$/, '')
      return `${localSite} e ${localSite}/redefinir-senha`
    }
  } catch {
    // fallback abaixo
  }
  return `${site} (Site URL) e ${reset} (Redirect URLs)`
}

/** Valida a URL do Supabase antes de chamar a API (evita "Failed to fetch" opaco). */
export function assertSupabaseUrlConfig(): void {
  const raw = env.supabase.url?.trim()
  if (!raw) {
    throw new Error('VITE_SUPABASE_URL não configurada.')
  }

  let parsed: URL
  try {
    parsed = new URL(raw)
  } catch {
    throw new Error('VITE_SUPABASE_URL inválida. Use o formato https://xxxx.supabase.co')
  }

  if (typeof window === 'undefined') return

  const pageHttps = window.location.protocol === 'https:'
  const loopback =
    parsed.hostname === 'localhost' ||
    parsed.hostname === '127.0.0.1' ||
    parsed.hostname === '[::1]'

  if (pageHttps && (parsed.protocol === 'http:' || loopback)) {
    throw new Error(
      'O site está em HTTPS, mas o Supabase aponta para um endereço local/HTTP. ' +
        'Nos Secrets do GitHub Actions, use a URL pública do projeto (https://xxxx.supabase.co).',
    )
  }
}

function readErrorField(error: unknown, key: string): string {
  if (!error || typeof error !== 'object') return ''
  const value = (error as Record<string, unknown>)[key]
  return typeof value === 'string' ? value.trim() : ''
}

/** Extrai mensagem legível de AuthError / objetos do Supabase (evita "{}"). */
export function getAuthErrorMessage(error: unknown): string {
  if (error == null) return ''

  if (typeof error === 'string') return error.trim()

  if (error instanceof Error) {
    const fromError = error.message.trim()
    if (fromError && fromError !== '{}' && fromError !== '[object Object]') {
      return fromError
    }
  }

  const message = readErrorField(error, 'message')
  const msg = readErrorField(error, 'msg')
  const errorDescription = readErrorField(error, 'error_description')
  const errorCode = readErrorField(error, 'error')
  const code = readErrorField(error, 'code')

  const parts = [message, msg, errorDescription, errorCode, code].filter(Boolean)
  if (parts.length > 0) return parts[0]

  try {
    const json = JSON.stringify(error)
    if (json && json !== '{}' && json !== 'null') return json
  } catch {
    // ignore
  }

  return ''
}

export function mapSupabaseAuthError(error: unknown): Error {
  const message = getAuthErrorMessage(error)
  const lower = message.toLowerCase()

  if (!message || message === '{}') {
    return new Error(
      'Não foi possível concluir a operação de autenticação. ' +
        'Verifique SMTP (Authentication → Emails → SMTP), ' +
        'Redirect URLs (Authentication → URL Configuration) e tente novamente.',
    )
  }

  if (
    lower === 'failed to fetch' ||
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('load failed') ||
    lower.includes('network request failed')
  ) {
    let authUrl = ''
    try {
      if (typeof window !== 'undefined') {
        const runtime = (window as Window & { __ACOMP_SERVER__?: { supabaseUrl?: string } })
          .__ACOMP_SERVER__
        authUrl = (runtime?.supabaseUrl || '').trim()
      }
    } catch {
      // ignore
    }
    const target = authUrl || 'o endereço do servidor (supabaseUrl)'
    return new Error(
      'Não foi possível conectar ao servidor de autenticação (Failed to fetch). ' +
        `O AcompOPMS tentou falar com ${target}. ` +
        'Confira se esta máquina está na rede com esse IP, se o HTTPS do gateway está no ar ' +
        'e se o navegador aceitou o certificado do servidor.',
    )
  }

  if (
    lower.includes('user already registered') ||
    lower.includes('already been registered') ||
    lower.includes('user already exists') ||
    lower.includes('email_exists')
  ) {
    // Identidade HNMD usa e-mail sintético (@hnmd.local) — não confundir com e-mail institucional.
    if (
      lower.includes('hnmd') ||
      lower.includes('@hnmd.local') ||
      lower.includes('falha ao criar usuario no auth') ||
      lower.includes('criar usuario no auth')
    ) {
      return new Error(
        'Este setor já teve senha definida antes. Use Entrar com a senha, ou peça um novo token no Dashboard.',
      )
    }
    return new Error('Este e-mail já possui conta. Use Entrar ou Esqueci a senha.')
  }

  if (lower.includes('invalid login') || lower.includes('invalid credentials')) {
    return new Error('E-mail ou senha inválidos.')
  }

  if (lower.includes('email rate limit') || lower.includes('over_email_send_rate_limit')) {
    return new Error('Muitas tentativas. Aguarde alguns minutos e tente novamente.')
  }

  if (
    lower.includes('redirect url') ||
    lower.includes('redirect_uri') ||
    lower.includes('invalid redirect') ||
    (lower.includes('redirect') && (lower.includes('not allowed') || lower.includes('não autoriz')))
  ) {
    const attempted =
      error && typeof error === 'object' && 'redirectTo' in error
        ? String((error as { redirectTo?: unknown }).redirectTo ?? '')
        : ''
    return new Error(
      'URL de redirecionamento não autorizada no Supabase. ' +
        (attempted ? `Enviada: ${attempted}. ` : '') +
        'Em Authentication → URL Configuration, Site URL = URL do Pages; Redirect URLs deve incluir: ' +
        passwordResetUrlHints() +
        '. Erro original: ' +
        message,
    )
  }

  if (lower.includes('invalid path') || lower.includes('pgrst125')) {
    return new Error(
      'As tabelas do AcompOPMS não foram encontradas no Supabase. ' +
        'Abra o SQL Editor e execute o arquivo supabase/schema.sql do repositório. ' +
        'Também confira se VITE_SUPABASE_URL é só https://xxxx.supabase.co (sem /rest/v1).',
    )
  }

  // Não usar includes('mail'): isso pega qualquer "email" e mascara o erro real.
  if (
    lower.includes('error sending') ||
    lower.includes('smtp') ||
    lower.includes('sending confirmation email') ||
    lower.includes('error sending confirmation') ||
    (lower.includes('confirmation email') && lower.includes('send'))
  ) {
    return new Error(
      'Falha no envio de e-mail pelo Supabase (SMTP). ' +
        'Este sistema não usa e-mail institucional; a recuperação deve ser feita pelo Dashboard. ' +
        'Erro original: ' +
        message,
    )
  }

  return new Error(message)
}

export async function withSupabaseAuthError<T>(operation: () => Promise<T>): Promise<T> {
  assertSupabaseUrlConfig()
  try {
    return await operation()
  } catch (error) {
    throw mapSupabaseAuthError(error)
  }
}
