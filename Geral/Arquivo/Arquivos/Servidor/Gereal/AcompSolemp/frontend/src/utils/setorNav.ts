import type { ReactNode } from 'react'
import type { User, UserRole } from '@/types'
import { loginPerfilLabel } from '@/utils/loginPerfis'
import { PERFIL_PARA_CHAVE_ETAPA, CHAVES_CONFECCAO_CADEIA } from '@/utils/perfilEtapa'
import { userHasPerfil, userPerfis, userTemCadeiaSolemp } from '@/utils/userPerfis'

/** Auditoria, IMH, Confecção de Solemp e Aguardando NE têm aba Balanço. */
export function userPodeVerAbaBalanco(user: Pick<User, 'perfil' | 'perfis'>): boolean {
  return (
    userHasPerfil(user, 'AUDITORIA') ||
    userHasPerfil(user, 'CONTABILIDADE_IMH') ||
    userHasPerfil(user, 'CONFECCAO_SOLEMP') ||
    userHasPerfil(user, 'FINANCEIRO')
  )
}

/** Ordem de exibição das abas de setor no menu lateral. */
const ORDEM_SETORES: UserRole[] = [
  'AUDITORIA',
  'CONTABILIDADE_IMH',
  'CONFECCAO_SOLEMP',
  'FINANCEIRO',
]

export interface SetorNavItem {
  path: string
  label: string
  etapa?: string
  perfil?: UserRole
}

function usuarioUsaPortalOrdenador(user: Pick<User, 'perfil' | 'perfis'>): boolean {
  return (
    userHasPerfil(user, 'AUDITORIA') ||
    userHasPerfil(user, 'CONTABILIDADE_IMH') ||
    userHasPerfil(user, 'CONFECCAO_SOLEMP')
  )
}

/** Lista de timelines do portal em que o usuário consulta Empenhado. */
export function pathTimelinesEmpenhado(user: Pick<User, 'perfil' | 'perfis'>): string {
  return usuarioUsaPortalOrdenador(user) ? '/ordenador/timelines' : '/financeiro/timelines'
}

export function pathTimelinesDoPortal(pathname: string): string {
  return pathname.includes('/financeiro') ? '/financeiro/timelines' : '/ordenador/timelines'
}

export function pathArquivadosDoPortal(pathname: string): string {
  return pathname.includes('/financeiro') ? '/financeiro/arquivados' : '/ordenador/arquivados'
}

/**
 * Abas laterais para os setores autorizados no cadastro (perfis[]).
 * Quem tem IMH também recebe Indenizado; quem tem Aguardando NE também recebe Empenhado.
 */
export function setorNavItemsParaUsuario(
  user: Pick<User, 'perfil' | 'perfis'>,
): SetorNavItem[] {
  const perfis = userPerfis(user)
  const setores = ORDEM_SETORES.filter((p) => perfis.includes(p))
  if (setores.length === 0) return []

  const items: SetorNavItem[] = []
  const cadeia = userTemCadeiaSolemp(user)

  for (const perfil of setores) {
    if (perfil === 'FINANCEIRO' && cadeia) {
      // Rascunho já entra abaixo via chave da cadeia; evita duplicar.
      continue
    }
    if (perfil === 'CONFECCAO_SOLEMP' && cadeia) {
      items.push({
        path: '/ordenador/timelines',
        label: loginPerfilLabel('CONFECCAO_SOLEMP'),
        etapa: 'DIV_MAT_CONFECCAO_SOLEMP',
        perfil: 'CONFECCAO_SOLEMP',
      })
      items.push({
        path: '/ordenador/timelines',
        label: loginPerfilLabel('FINANCEIRO'),
        etapa: 'DIV_MAT_FINANCAS',
        perfil: 'FINANCEIRO',
      })
      continue
    }

    const etapa = PERFIL_PARA_CHAVE_ETAPA[perfil]
    if (!etapa) continue
    items.push({
      path: perfil === 'FINANCEIRO' ? '/financeiro/timelines' : '/ordenador/timelines',
      label: loginPerfilLabel(perfil),
      etapa,
      perfil,
    })
    if (perfil === 'CONTABILIDADE_IMH') {
      items.push({
        path: '/ordenador/timelines',
        label: 'Indenizado',
        etapa: 'DIV_MAT_INDENIZADO',
        perfil: 'CONTABILIDADE_IMH',
      })
    }
  }

  if (userHasPerfil(user, 'FINANCEIRO')) {
    items.push({
      path: pathTimelinesEmpenhado(user),
      label: 'Empenhado',
      etapa: 'DIV_MAT_EMPENHADO',
      perfil: 'FINANCEIRO',
    })
  }

  return items
}

/** True quando o usuário tem mais de um setor (ou cadeia) — menu lateral com abas. */
export function userTemMultiSetorNav(user: Pick<User, 'perfil' | 'perfis'>): boolean {
  const items = setorNavItemsParaUsuario(user)
  return items.length > 1 || userTemCadeiaSolemp(user)
}

/** Chaves de etapa que o filtro `?etapa=` pode aceitar para este usuário. */
/**
 * Etapa da aba lateral ativa: `?etapa=` válido ou, com vários setores e sem parâmetro,
 * a primeira aba do menu (Auditoria → IMH → Confecção → Aguardando NE).
 */
export function etapaFocoNav(
  user: Pick<User, 'perfil' | 'perfis'>,
  etapaParam: string | null | undefined,
): string | null {
  const permitidas = etapasNavPermitidas(user)
  const param = String(etapaParam ?? '').trim()
  if (param && permitidas.includes(param)) return param
  if (userTemMultiSetorNav(user)) {
    return setorNavItemsParaUsuario(user).find((item) => item.etapa)?.etapa ?? null
  }
  return null
}

export function etapasNavPermitidas(user: Pick<User, 'perfil' | 'perfis'>): string[] {
  const items = setorNavItemsParaUsuario(user)
  const fromNav = items.map((i) => i.etapa).filter((e): e is string => Boolean(e))
  if (userTemCadeiaSolemp(user)) {
    return [...new Set([...fromNav, ...CHAVES_CONFECCAO_CADEIA])]
  }
  return [...new Set(fromNav)]
}

export function setorNavSubtitle(user: Pick<User, 'perfil' | 'perfis'>): string {
  const labels = setorNavItemsParaUsuario(user).map((i) => i.label)
  if (labels.length === 0) return loginPerfilLabel(user.perfil)
  return labels.join(' · ')
}

export interface AbaArquivadosSetor {
  etapa: string
  label: string
}

/**
 * Abas internas de Arquivados, na mesma ordem do menu lateral.
 * Empenhado e Indenizado ficam separados de Aguardando NE e IMH.
 */
export function abasArquivadosParaUsuario(
  user: Pick<User, 'perfil' | 'perfis'>,
): AbaArquivadosSetor[] {
  const abas: AbaArquivadosSetor[] = []
  for (const item of setorNavItemsParaUsuario(user)) {
    const etapa =
      item.etapa ?? (item.perfil === 'FINANCEIRO' ? 'DIV_MAT_FINANCAS' : undefined)
    if (!etapa || abas.some((aba) => aba.etapa === etapa)) continue
    const label =
      etapa === 'DIV_MAT_FINANCAS'
        ? loginPerfilLabel('FINANCEIRO')
        : etapa === 'DIV_MAT_CONTABILIDADE_IMH'
          ? loginPerfilLabel('CONTABILIDADE_IMH')
          : item.label
    abas.push({ etapa, label })
  }
  return abas
}

/** Ícone opcional injetado pelo layout (evita acoplar MUI Icons neste util). */
export type SetorNavItemWithIcon = SetorNavItem & { icon: ReactNode }
