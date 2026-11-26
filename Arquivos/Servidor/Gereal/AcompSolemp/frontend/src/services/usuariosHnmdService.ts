/** Usuários HNMD cadastrados no Dashboard do servidor (porta 9787). */

export type UsuarioHnmdFuncao =
  | 'CLINICA'
  | 'MEDICAMENTO'
  | 'AUDITORIA'
  | 'CONTABILIDADE_IMH'
  | 'CONFECCAO_SOLEMP'
  | 'FINANCEIRO'

export type UsuarioHnmdPublico = {
  id: string
  nome: string
  codigo: string
  setorNome: string
  isGestor: boolean
  funcoes: UsuarioHnmdFuncao[]
  hasPassword: boolean
  hasAccessCode: boolean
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
    codigo?: string
    setorNome?: string
    isGestor?: boolean
    funcoes?: string[]
    tipos?: string[]
    hasPassword?: boolean
    hasAccessCode?: boolean
    accessCode?: string
    userId?: string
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
  const hasPassword =
    raw.hasPassword === true || (Boolean(raw.userId) && !hasAccessCode && raw.hasPassword !== false)
  return {
    id: String(raw.id || raw.codigo || ''),
    nome: String(raw.nome || '').trim(),
    codigo: String(raw.codigo || '').trim().toUpperCase(),
    setorNome: String(raw.setorNome || '').trim(),
    isGestor: Boolean(raw.isGestor),
    funcoes: normalizeFuncoes(raw.funcoes ?? raw.tipos),
    hasPassword,
    hasAccessCode: hasAccessCode && !hasPassword,
  }
}

async function fetchUsuariosHnmdRaw(): Promise<UsuarioHnmdPublico[]> {
  const res = await fetch('/api/usuarios-hnmd', { cache: 'no-store' })
  if (!res.ok) {
    throw new Error('Não foi possível carregar os cadastros do servidor.')
  }
  const data = (await res.json()) as UsuariosHnmdApiResponse
  if (data.error) {
    throw new Error(data.error)
  }
  const rows = Array.isArray(data.cadastrados) ? data.cadastrados : []
  return rows
    .map(mapRow)
    .filter((u) => u.codigo)
    .sort((a, b) => {
      if (a.isGestor !== b.isGestor) return a.isGestor ? -1 : 1
      return a.codigo.localeCompare(b.codigo, 'pt-BR', { numeric: true })
    })
}

/** Lista usuários do servidor para a aba Cadastro do login (exceto gestor). */
export async function fetchUsuariosHnmdExcetoGestor(): Promise<UsuarioHnmdPublico[]> {
  const rows = await fetchUsuariosHnmdRaw()
  return rows.filter((u) => !u.isGestor)
}

/** Lista completa (gestor + setores) para o select de login. */
export async function fetchUsuariosHnmdLoginOptions(): Promise<UsuarioHnmdPublico[]> {
  return fetchUsuariosHnmdRaw()
}

export type VerifyAccessResult = {
  ok: boolean
  codigo: string
  nome: string
  setorNome: string
  isGestor: boolean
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
    throw new Error(data.error || 'Código de acesso inválido.')
  }
  return {
    ok: true,
    codigo: String(data.codigo || codigo || ''),
    nome: String(data.nome || ''),
    setorNome: String(data.setorNome || ''),
    isGestor: Boolean(data.isGestor),
    funcoes: normalizeFuncoes(data.funcoes),
    needsPassword: data.needsPassword !== false,
  }
}

export type ClaimPasswordResult = {
  ok: boolean
  codigo: string
  authEmail: string
  nome: string
  setorNome: string
  isGestor: boolean
  funcoes: UsuarioHnmdFuncao[]
  userId: string
}

export async function claimHnmdPassword(
  codigo: string,
  accessCode: string,
  password: string,
): Promise<ClaimPasswordResult> {
  const res = await fetch('/api/usuarios-hnmd/claim-password', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ codigo, accessCode, password }),
  })
  const data = (await res.json().catch(() => ({}))) as ClaimPasswordResult & { error?: string }
  if (!res.ok) {
    throw new Error(data.error || 'Não foi possível definir a senha.')
  }
  return {
    ok: true,
    codigo: String(data.codigo || codigo),
    authEmail: String(data.authEmail || ''),
    nome: String(data.nome || ''),
    setorNome: String(data.setorNome || ''),
    isGestor: Boolean(data.isGestor),
    funcoes: normalizeFuncoes(data.funcoes),
    userId: String(data.userId || ''),
  }
}
