/** Usuários HNMD cadastrados no Dashboard do servidor (porta 9787). */

import type { User, UserRole } from '@/types'
import { STORAGE_KEYS, storageGet, storageSet } from '@/storage/indexedDb'
import {
  authEmailToHnmd,
  canonicalizeHnmdCodigo,
  hnmdToAuthEmail,
  resolveLoginToHnmdCodigo,
} from '@/utils/hnmdCodigo'
import { buildUserPerfis } from '@/utils/userPerfis'

export type UsuarioHnmdFuncao =
  | 'CLINICA'
  | 'MEDICAMENTO'
  | 'AUDITORIA'
  | 'CONTABILIDADE_IMH'
  | 'CONFECCAO_SOLEMP'
  | 'FINANCEIRO'

export type UsuarioHnmdPublico = {
  id: string
  /** Nome completo do cadastro no Dashboard. */
  nome: string
  /** Nome de guerra informado no primeiro acesso (login). */
  nomeGuerra: string
  codigo: string
  setorNome: string
  isGestor: boolean
  isAdmin: boolean
  funcoes: UsuarioHnmdFuncao[]
  hasPassword: boolean
  hasAccessCode: boolean
  /** UUID Auth (só após primeiro acesso / senha). */
  userId: string
  postoGraduacao: string
  authEmail: string
}

const FUNCAO_LABELS: Record<UsuarioHnmdFuncao, string> = {
  CLINICA: 'Clínica',
  MEDICAMENTO: 'Medicamento',
  AUDITORIA: 'Auditoria',
  CONTABILIDADE_IMH: 'IMH',
  CONFECCAO_SOLEMP: 'Confecção',
  FINANCEIRO: 'Aguardando NE',
}

const FUNCAO_ORDER: UsuarioHnmdFuncao[] = [
  'CLINICA',
  'MEDICAMENTO',
  'AUDITORIA',
  'CONTABILIDADE_IMH',
  'CONFECCAO_SOLEMP',
  'FINANCEIRO',
]

type UsuariosHnmdApiResponse = {
  cadastrados?: Array<{
    id?: string
    nome?: string
    nomeGuerra?: string
    displayNome?: string
    codigo?: string
    setorNome?: string
    isGestor?: boolean
    isAdmin?: boolean
    funcoes?: string[]
    tipos?: string[]
    hasPassword?: boolean
    hasAccessCode?: boolean
    accessCode?: string
    userId?: string
    postoGraduacao?: string
    authEmail?: string
  }>
  error?: string
}

function normalizeFuncoes(raw: unknown): UsuarioHnmdFuncao[] {
  const list = Array.isArray(raw) ? raw : []
  const out: UsuarioHnmdFuncao[] = []
  for (const item of list) {
    const key = String(item || '')
      .trim()
      .toUpperCase() as UsuarioHnmdFuncao
    if (!(key in FUNCAO_LABELS) || out.includes(key)) continue
    out.push(key)
  }
  out.sort((a, b) => FUNCAO_ORDER.indexOf(a) - FUNCAO_ORDER.indexOf(b))
  return out
}

export function formatFuncoesHnmd(funcoes: UsuarioHnmdFuncao[]): string {
  return funcoes.map((f) => FUNCAO_LABELS[f]).join(', ')
}

function mapRow(raw: NonNullable<UsuariosHnmdApiResponse['cadastrados']>[number]): UsuarioHnmdPublico {
  const hasAccessCode = Boolean(raw.hasAccessCode) || Boolean(String(raw.accessCode || '').trim())
  const userId = String(raw.userId || '').trim()
  const hasPassword =
    raw.hasPassword === true || (Boolean(userId) && !hasAccessCode && raw.hasPassword !== false)
  const codigo = String(raw.codigo || '').trim().toUpperCase()
  const authEmail =
    String(raw.authEmail || '')
      .trim()
      .toLowerCase() || (codigo ? hnmdToAuthEmail(codigo) : '')
  const pessoaNome = String(raw.nome || '').trim()
  const nomeGuerraRaw = String(raw.nomeGuerra || '').trim()
  const displayNome = String(raw.displayNome || '').trim()
  // Não usar displayNome se for só o nome cadastrado (API antiga / sem guerra).
  const nomeGuerra =
    nomeGuerraRaw ||
    (displayNome && displayNome.toLowerCase() !== pessoaNome.toLowerCase() ? displayNome : '')
  return {
    id: String(raw.id || raw.codigo || ''),
    nome: pessoaNome,
    nomeGuerra,
    codigo,
    setorNome: String(raw.setorNome || '').trim(),
    isGestor: Boolean(raw.isGestor),
    isAdmin: Boolean(raw.isAdmin) && !raw.isGestor,
    funcoes: normalizeFuncoes(raw.funcoes ?? raw.tipos),
    hasPassword,
    hasAccessCode: hasAccessCode && !hasPassword,
    userId,
    postoGraduacao: String(raw.postoGraduacao || '').trim(),
    authEmail,
  }
}

/** Nome de guerra do login; cai no nome do cadastro se ainda não houver. */
function displayNomeGuerra(row: UsuarioHnmdPublico): string {
  return (row.nomeGuerra || row.nome || row.codigo || '').trim()
}

/** Converte cadastro HNMD (com Auth) para User do AppData — usado no bate-papo. */
export function mapHnmdPublicoToUser(row: UsuarioHnmdPublico): User | null {
  if (!row.userId) return null
  const nomeGuerra = displayNomeGuerra(row)
  if (row.isGestor) {
    return {
      id: row.userId,
      nome: nomeGuerra,
      posto: row.postoGraduacao,
      graduacao: '',
      login: row.codigo,
      email: row.authEmail || hnmdToAuthEmail(row.codigo),
      perfil: 'GESTOR',
      perfis: ['GESTOR'],
      clinicaId: null,
      setorNome: row.setorNome || null,
      ativo: true,
    }
  }
  if (row.isAdmin) {
    return {
      id: row.userId,
      nome: nomeGuerra,
      posto: row.postoGraduacao,
      graduacao: '',
      login: row.codigo,
      email: row.authEmail || hnmdToAuthEmail(row.codigo),
      perfil: 'ADMINISTRADOR',
      perfis: ['ADMINISTRADOR'],
      clinicaId: null,
      setorNome: row.setorNome || null,
      ativo: true,
    }
  }
  const selected = (
    row.funcoes.length > 0 ? row.funcoes : (['CLINICA'] as UsuarioHnmdFuncao[])
  ).map((p) => String(p).toUpperCase()) as UserRole[]
  const { perfil, perfis } = buildUserPerfis(selected)
  return {
    id: row.userId,
    nome: nomeGuerra,
    posto: row.postoGraduacao,
    graduacao: '',
    login: row.codigo,
    email: row.authEmail || hnmdToAuthEmail(row.codigo),
    perfil,
    perfis,
    clinicaId: null,
    setorNome: row.setorNome || null,
    ativo: true,
  }
}

/** Cadastros HNMD que já definiram senha (podem participar do bate-papo). */
export async function fetchUsuariosHnmdParaChat(): Promise<UsuarioHnmdPublico[]> {
  const rows = await fetchUsuariosHnmdRaw()
  return rows.filter((u) => u.hasPassword && Boolean(u.userId))
}

const HNMD_CACHE_TTL_MS = 30_000
let hnmdCache: { at: number; rows: UsuarioHnmdPublico[] } | null = null
let hnmdInflight: Promise<UsuarioHnmdPublico[]> | null = null

type HnmdDirectoryEnvelope = {
  format: 'acomp-hnmd-dir-v1'
  updatedAt: string
  rows: UsuarioHnmdPublico[]
}

function readDurableHnmdDirectory(): UsuarioHnmdPublico[] | null {
  try {
    const raw = storageGet(STORAGE_KEYS.HNMD_DIRECTORY_CACHE)
    if (!raw) return null
    const parsed = JSON.parse(raw) as HnmdDirectoryEnvelope
    if (parsed.format !== 'acomp-hnmd-dir-v1' || !Array.isArray(parsed.rows)) return null
    return parsed.rows.filter((u) => u && u.codigo)
  } catch {
    return null
  }
}

function writeDurableHnmdDirectory(rows: UsuarioHnmdPublico[]): void {
  try {
    const envelope: HnmdDirectoryEnvelope = {
      format: 'acomp-hnmd-dir-v1',
      updatedAt: new Date().toISOString(),
      rows,
    }
    storageSet(STORAGE_KEYS.HNMD_DIRECTORY_CACHE, JSON.stringify(envelope))
  } catch {
    // cache best-effort
  }
}

function sortHnmdRows(rows: UsuarioHnmdPublico[]): UsuarioHnmdPublico[] {
  return [...rows].sort((a, b) => {
    if (a.isGestor !== b.isGestor) return a.isGestor ? -1 : 1
    if (a.isAdmin !== b.isAdmin) return a.isAdmin ? -1 : 1
    return a.codigo.localeCompare(b.codigo, 'pt-BR', { numeric: true })
  })
}

/** Invalida cache em memória (mantém espelho IndexedDB para o bate-papo). */
export function invalidateUsuariosHnmdCache(): void {
  hnmdCache = null
  hnmdInflight = null
}

async function usuariosHnmdAuthHeaders(): Promise<Record<string, string>> {
  try {
    const { getSupabaseClient } = await import('@/supabase/client')
    const { data } = await getSupabaseClient().auth.getSession()
    const token = data.session?.access_token
    return token ? { Authorization: `Bearer ${token}` } : {}
  } catch {
    return {}
  }
}

async function fetchUsuariosHnmdRaw(force = false): Promise<UsuarioHnmdPublico[]> {
  const now = Date.now()
  if (!force && hnmdCache && now - hnmdCache.at < HNMD_CACHE_TTL_MS) {
    return hnmdCache.rows
  }
  if (!force && hnmdInflight) return hnmdInflight

  hnmdInflight = (async () => {
    try {
      const res = await fetch('/api/usuarios-hnmd', {
        cache: 'no-store',
        headers: await usuariosHnmdAuthHeaders(),
      })
      if (!res.ok) {
        throw new Error('Não foi possível carregar os cadastros do servidor.')
      }
      const data = (await res.json()) as UsuariosHnmdApiResponse
      if (data.error) {
        throw new Error(data.error)
      }
      const rows = Array.isArray(data.cadastrados) ? data.cadastrados : []
      const mapped = sortHnmdRows(
        rows.map(mapRow).filter((u) => u.codigo),
      )
      writeDurableHnmdDirectory(mapped)
      hnmdCache = { at: Date.now(), rows: mapped }
      return mapped
    } catch (error) {
      // Dashboard offline/travado: reutiliza último diretório válido (bate-papo + Cadastro).
      const durable = readDurableHnmdDirectory()
      if (durable && durable.length > 0) {
        const rows = sortHnmdRows(durable)
        hnmdCache = { at: Date.now(), rows }
        if (import.meta.env.DEV) {
          console.warn(
            '[AcompOPMS] Cadastros HNMD via espelho local (Dashboard indisponível)',
            error,
          )
        }
        return rows
      }
      throw error instanceof Error
        ? error
        : new Error('Não foi possível carregar os cadastros do servidor.')
    }
  })()

  try {
    return await hnmdInflight
  } finally {
    hnmdInflight = null
  }
}

/** Lista usuários do servidor para a aba Cadastro do login (exceto gestor e admin). */
export async function fetchUsuariosHnmdExcetoGestor(): Promise<UsuarioHnmdPublico[]> {
  const rows = await fetchUsuariosHnmdRaw()
  return rows.filter((u) => !u.isGestor && !u.isAdmin)
}

/** Lista completa (gestor + setores) para o select de login. */
export async function fetchUsuariosHnmdLoginOptions(): Promise<UsuarioHnmdPublico[]> {
  return fetchUsuariosHnmdRaw()
}

/**
 * Lista ao vivo do Dashboard — sem espelho IndexedDB.
 * Usado para autorizar login/sessão (falha se o servidor estiver inacessível).
 */
export async function fetchUsuariosHnmdLive(): Promise<UsuarioHnmdPublico[]> {
  const res = await fetch('/api/usuarios-hnmd', {
    cache: 'no-store',
    headers: await usuariosHnmdAuthHeaders(),
  })
  if (!res.ok) {
    throw new Error('Não foi possível consultar os cadastros do servidor.')
  }
  const data = (await res.json()) as UsuariosHnmdApiResponse
  if (data.error) {
    throw new Error(data.error)
  }
  const rows = Array.isArray(data.cadastrados) ? data.cadastrados : []
  const mapped = sortHnmdRows(rows.map(mapRow).filter((u) => u.codigo))
  writeDurableHnmdDirectory(mapped)
  hnmdCache = { at: Date.now(), rows: mapped }
  return mapped
}

/**
 * Garante que o código/e-mail HNMD ainda está cadastrado no Dashboard agora.
 * Lista vazia ou código ausente → login/sessão inválidos.
 */
export async function assertUsuarioHnmdRegistrado(
  codigoOrLogin: string,
): Promise<UsuarioHnmdPublico> {
  let codigo = ''
  try {
    codigo = resolveLoginToHnmdCodigo(codigoOrLogin)
  } catch {
    const fromEmail = authEmailToHnmd(String(codigoOrLogin || ''))
    codigo = fromEmail || ''
  }
  if (!codigo) {
    throw new Error('Identificação HNMD inválida.')
  }

  const rows = await fetchUsuariosHnmdLive()
  if (rows.length === 0) {
    throw new Error(
      'Não há usuários cadastrados no servidor. Cadastre o setor no Dashboard e tente novamente.',
    )
  }

  const canon = canonicalizeHnmdCodigo(codigo)
  const found = rows.find((u) => canonicalizeHnmdCodigo(u.codigo) === canon)
  if (!found) {
    throw new Error(
      'Este login não está cadastrado no servidor. Solicite o cadastro no Dashboard.',
    )
  }
  return found
}

/** Extrai código HNMD de um usuário de sessão (login ou e-mail sintético). */
export function hnmdCodigoFromAuthUser(user: {
  login?: string | null
  email?: string | null
}): string | null {
  const login = String(user.login || '').trim()
  if (login) {
    try {
      return resolveLoginToHnmdCodigo(login)
    } catch {
      // continua
    }
  }
  const email = String(user.email || '').trim()
  if (email) return authEmailToHnmd(email)
  return null
}

export type VerifyAccessResult = {
  ok: boolean
  codigo: string
  nome: string
  postoGraduacao: string
  setorNome: string
  isGestor: boolean
  isAdmin: boolean
  funcoes: UsuarioHnmdFuncao[]
  needsPassword: boolean
}

export async function verifyHnmdAccessCode(
  codigo: string,
  accessCode: string,
): Promise<VerifyAccessResult> {
  const res = await fetch('/api/usuarios-hnmd/verify-access', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      codigo: String(codigo || '').trim(),
      accessCode: String(accessCode || '').trim(),
    }),
  })
  const data = (await res.json().catch(() => ({}))) as VerifyAccessResult & { error?: string }
  if (!res.ok) {
    throw new Error(data.error || 'Token inválido.')
  }
  return {
    ok: true,
    codigo: String(data.codigo || codigo || ''),
    nome: String(data.nome || ''),
    postoGraduacao: String(data.postoGraduacao || ''),
    setorNome: String(data.setorNome || ''),
    isGestor: Boolean(data.isGestor),
    isAdmin: Boolean(data.isAdmin) && !data.isGestor,
    funcoes: normalizeFuncoes(data.funcoes),
    needsPassword: data.needsPassword !== false,
  }
}

export type ClaimPasswordResult = {
  ok: boolean
  codigo: string
  authEmail: string
  nome: string
  nomeGuerra: string
  postoGraduacao: string
  setorNome: string
  isGestor: boolean
  isAdmin: boolean
  funcoes: UsuarioHnmdFuncao[]
  userId: string
}

export async function claimHnmdPassword(
  codigo: string,
  accessCode: string,
  password: string,
  nomeGuerra: string,
): Promise<ClaimPasswordResult> {
  const res = await fetch('/api/usuarios-hnmd/claim-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ codigo, accessCode, password, nomeGuerra }),
  })
  const data = (await res.json().catch(() => ({}))) as ClaimPasswordResult & { error?: string }
  if (!res.ok) {
    throw new Error(data.error || 'Não foi possível definir a senha.')
  }
  return {
    ok: true,
    codigo: String(data.codigo || codigo),
    authEmail: String(data.authEmail || ''),
    nome: String(data.nome || data.nomeGuerra || ''),
    nomeGuerra: String(data.nomeGuerra || data.nome || ''),
    postoGraduacao: String(data.postoGraduacao || ''),
    setorNome: String(data.setorNome || ''),
    isGestor: Boolean(data.isGestor),
    isAdmin: Boolean(data.isAdmin) && !data.isGestor,
    funcoes: normalizeFuncoes(data.funcoes),
    userId: String(data.userId || ''),
  }
}
