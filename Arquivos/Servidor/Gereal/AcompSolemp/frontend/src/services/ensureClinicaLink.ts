/**
 * Garante Clinica + clinicaId para usuários de portal clínica (incl. HNMD).
 * Cadastro HNMD só traz setorNome — sem isso o envio de planilha falha.
 */
import type { AuthUser, Clinica, User, UserRole } from '@/types'
import type { ClinicaEntidadeTipo } from '@/types/cadastroPerfis'
import { loadAppData, saveAppData } from '@/mocks/seed'
import { userHasPerfil, userPerfis } from '@/utils/userPerfis'
import { STORAGE_KEYS, storageSet } from '@/storage/indexedDb'

const ENTIDADE_PERFIS: UserRole[] = ['CLINICA', 'MEDICAMENTO', 'EMPENHADO']

function resolveTipoFromUser(user: Pick<User, 'perfil' | 'perfis'>): ClinicaEntidadeTipo {
  const perfis = userPerfis(user)
  if (perfis.includes('MEDICAMENTO') || user.perfil === 'MEDICAMENTO') return 'medicamento'
  if (perfis.includes('EMPENHADO') || user.perfil === 'EMPENHADO') return 'empenhado'
  return 'clinica'
}

function needsClinicaLink(user: Pick<User, 'perfil' | 'perfis'>): boolean {
  return ENTIDADE_PERFIS.some((p) => userHasPerfil(user, p))
}

function findOrCreateClinicaBySetor(
  data: ReturnType<typeof loadAppData>,
  nomeEntidade: string,
  tipo: ClinicaEntidadeTipo,
  responsavel: string,
): Clinica {
  const nome = nomeEntidade.trim()
  const responsavelTrim = responsavel.trim()
  const existente = data.clinicas.find(
    (c) =>
      (c.tipo ?? 'clinica') === tipo &&
      c.nome.localeCompare(nome, 'pt-BR', { sensitivity: 'accent' }) === 0,
  )
  if (existente) {
    if (responsavelTrim && existente.responsavel !== responsavelTrim) {
      existente.responsavel = responsavelTrim
    }
    return existente
  }
  const prefix =
    tipo === 'medicamento' ? 'medicamento' : tipo === 'empenhado' ? 'empenhado' : 'clinica'
  // ID estável por nome+tipo — evita nova clínica a cada login (Date.now).
  const slug = nome
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  const entidade: Clinica = {
    id: `${prefix}-hnmd-${slug || 'setor'}`,
    nome,
    responsavel: responsavelTrim || nome,
    telefone: '',
    tipo,
  }
  data.clinicas.push(entidade)
  return entidade
}

function writeClinicaSession(user: AuthUser): void {
  storageSet(
    STORAGE_KEYS.AUTH_CLINICA,
    JSON.stringify({
      ...user,
      token: user.token || `session-${user.id}-${Date.now()}`,
    }),
  )
}

/**
 * Associa (ou cria) a clínica do setor e devolve o usuário com clinicaId.
 * Idempotente se clinicaId já existir e a clínica estiver no AppData.
 */
export function ensureClinicaLinkForUser<T extends User>(user: T): T {
  if (!needsClinicaLink(user)) return user

  const data = loadAppData()
  let changed = false
  let next: T = user

  if (user.clinicaId) {
    const exists = data.clinicas.some((c) => c.id === user.clinicaId)
    if (exists) return user
    // clinicaId órfão — recria a partir do setor/nome
  }

  const setorNome = String(user.setorNome || '').trim()
  const nomeFallback = String(user.nome || user.login || '').trim()
  const nomeEntidade = setorNome || nomeFallback
  if (!nomeEntidade) return user

  const tipo = resolveTipoFromUser(user)
  const clinica = findOrCreateClinicaBySetor(data, nomeEntidade, tipo, user.nome || nomeEntidade)
  if (user.clinicaId !== clinica.id || user.setorNome !== clinica.nome) {
    next = {
      ...user,
      clinicaId: clinica.id,
      setorNome: user.setorNome || clinica.nome,
    }
    changed = true
  }

  const idx = data.usuarios.findIndex(
    (u) => u.id === next.id || (next.login && u.login === next.login),
  )
  if (idx >= 0) {
    const prev = data.usuarios[idx]
    if (prev.clinicaId !== next.clinicaId || prev.setorNome !== next.setorNome) {
      data.usuarios[idx] = {
        ...prev,
        clinicaId: next.clinicaId,
        setorNome: next.setorNome || prev.setorNome || null,
        ativo: true,
      }
      changed = true
    }
  } else {
    data.usuarios.push({ ...next, ativo: true })
    changed = true
  }

  if (changed) saveAppData(data)
  return next
}

export const CLINICA_SESSION_UPDATED_EVENT = 'acomp-clinica-session-updated'

/** Atualiza sessão clínica em storage quando o vínculo for criado após o login. */
export function ensureClinicaLinkForAuthUser(authUser: AuthUser): AuthUser {
  const linked = ensureClinicaLinkForUser(authUser)
  if (linked.clinicaId && linked.clinicaId !== authUser.clinicaId) {
    writeClinicaSession(linked)
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent(CLINICA_SESSION_UPDATED_EVENT, { detail: linked }),
      )
    }
  } else if (linked.clinicaId) {
    // Garante storage mesmo se o objeto já tinha id em memória inconsistente.
    writeClinicaSession(linked)
  }
  return linked
}

export type ResolvedClinicaSendContext = {
  clinicaId: string
  clinicaNome: string
  user: AuthUser
}

/**
 * Resolve clínica no ato do envio (HNMD sem clinicaId / setor só no Dashboard).
 */
export async function resolveClinicaForSend(
  authUser: AuthUser,
): Promise<ResolvedClinicaSendContext | null> {
  let working: AuthUser = { ...authUser }

  if (!String(working.setorNome || '').trim()) {
    try {
      const { fetchUsuariosHnmdLoginOptions } = await import('@/services/usuariosHnmdService')
      const { canonicalizeHnmdCodigo } = await import('@/utils/hnmdCodigo')
      const rows = await fetchUsuariosHnmdLoginOptions()
      const loginCanon = canonicalizeHnmdCodigo(working.login || '')
      const hit = rows.find((row) => {
        if (row.userId && row.userId === working.id) return true
        if (loginCanon && canonicalizeHnmdCodigo(row.codigo) === loginCanon) return true
        if (
          working.email &&
          row.authEmail &&
          row.authEmail.toLowerCase() === working.email.toLowerCase()
        ) {
          return true
        }
        return false
      })
      if (hit?.setorNome) {
        working = {
          ...working,
          setorNome: hit.setorNome,
          posto: working.posto || hit.postoGraduacao || '',
          nome: working.nome || hit.nomeGuerra || hit.nome || working.login,
        }
      }
    } catch {
      // segue com o que houver na sessão
    }
  }

  working = ensureClinicaLinkForAuthUser(working)

  // Último recurso: força vínculo com nome disponível (evita bloquear envio HNMD).
  if (!working.clinicaId) {
    const forceNome =
      String(working.setorNome || working.nome || working.login || 'Clínica').trim() ||
      'Clínica'
    working = ensureClinicaLinkForAuthUser({
      ...working,
      setorNome: forceNome,
      perfil: working.perfil || 'CLINICA',
      perfis: working.perfis?.length ? working.perfis : ['CLINICA'],
    })
  }

  if (!working.clinicaId) return null

  const data = loadAppData()
  const clinica = data.clinicas.find((c) => c.id === working.clinicaId)
  const clinicaNome = String(clinica?.nome || working.setorNome || working.nome || '').trim()
  if (!clinicaNome) return null

  return {
    clinicaId: working.clinicaId,
    clinicaNome,
    user: working,
  }
}
