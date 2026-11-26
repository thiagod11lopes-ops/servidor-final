/** Empresa padrão do identificador de login. */
export const HNMD_EMPRESA = 'HNMD'

/** Domínio sintético usado só no Auth local (não é e-mail institucional). */
export const HNMD_AUTH_DOMAIN = 'hnmd.local'

export const HNMD_CODIGO_HINT =
  'Use a identificação do setor no formato do Regimento (ex.: HNMD-01 ou HNMD-12.14)'

/**
 * Normaliza para HNMD-… (aceita pontos e sufixos do organograma).
 * Aceita legado HNMD(XXXX) e HNMDXXXX.
 */
export function normalizeHnmdCodigo(raw: string): string {
  let compact = raw.trim().toUpperCase().replace(/\s+/g, '')
  const withParens = compact.match(/^HNMD\((.+)\)$/)
  if (withParens) compact = `HNMD-${withParens[1]}`
  const glued = compact.match(/^HNMD(\d[\d.\-A-Z]*)$/)
  if (glued) compact = `HNMD-${glued[1]}`
  const onlyPath = compact.match(/^(\d+(?:\.\d+)*)$/)
  if (onlyPath) compact = `HNMD-${onlyPath[1]}`
  const ok = compact.match(/^HNMD-([A-Z0-9]+(?:[.\-][A-Z0-9]+)*)$/)
  if (!ok) return ''
  return `HNMD-${ok[1]}`
}

export function isHnmdCodigo(raw: string): boolean {
  return Boolean(normalizeHnmdCodigo(raw))
}

export function assertHnmdCodigo(raw: string): string {
  const normalized = normalizeHnmdCodigo(raw)
  if (!normalized) throw new Error(HNMD_CODIGO_HINT)
  return normalized
}

/** Parte local do e-mail Auth (sem zeros à esquerda em segmentos numéricos). */
export function hnmdAuthLocalPart(codigo: string): string {
  const normalized = assertHnmdCodigo(codigo)
  const rest = normalized.slice('HNMD-'.length)
  if (/^\d+$/.test(rest)) return String(Number(rest))
  return rest
    .split(/([.\-])/)
    .map((part) => (/^\d+$/.test(part) ? String(Number(part)) : part.toLowerCase()))
    .join('')
}

/**
 * Forma canônica para comparar códigos (HNMD-01 === HNMD-1; HNMD-01.8.3 === HNMD-1.8.3).
 */
export function canonicalizeHnmdCodigo(raw: string): string {
  const normalized = normalizeHnmdCodigo(raw)
  if (!normalized) return ''
  const rest = normalized.slice('HNMD-'.length)
  const canon = rest
    .split(/([.\-])/)
    .map((part) => (/^\d+$/.test(part) ? String(Number(part)) : part.toUpperCase()))
    .join('')
  return `HNMD-${canon}`
}

export function hnmdSetorNumero(codigo: string): number {
  const normalized = normalizeHnmdCodigo(codigo)
  const match = normalized.match(/^HNMD-(\d+)/)
  return match ? Number(match[1]) : 0
}

/** Identidade Auth interna a partir do código HNMD. */
export function hnmdToAuthEmail(codigo: string): string {
  return `${hnmdAuthLocalPart(codigo)}@${HNMD_AUTH_DOMAIN}`
}

export function authEmailToHnmd(email: string): string | null {
  const key = email.trim().toLowerCase()
  const match = key.match(/^(.+)@hnmd\.local$/)
  if (!match) return null
  return canonicalizeHnmdCodigo(`HNMD-${match[1]}`)
}

/** Aceita HNMD-… ou o e-mail sintético do Auth. */
export function resolveLoginToAuthEmail(login: string): string {
  const trimmed = login.trim()
  if (isHnmdCodigo(trimmed)) return hnmdToAuthEmail(trimmed)
  const fromAuth = authEmailToHnmd(trimmed)
  if (fromAuth) return hnmdToAuthEmail(fromAuth)
  throw new Error(HNMD_CODIGO_HINT)
}

export function resolveLoginToHnmdCodigo(login: string): string {
  const trimmed = login.trim()
  if (isHnmdCodigo(trimmed)) return canonicalizeHnmdCodigo(trimmed)
  const fromAuth = authEmailToHnmd(trimmed)
  if (fromAuth) return fromAuth
  throw new Error(HNMD_CODIGO_HINT)
}

export function hnmdCodigosIguais(a: string, b: string): boolean {
  const left = canonicalizeHnmdCodigo(a)
  const right = canonicalizeHnmdCodigo(b)
  return Boolean(left) && left === right
}
