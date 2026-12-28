import type { UserRole } from '@/types'
import { LOGIN_PERFIL_OPCOES, loginPerfilLabel } from '@/utils/loginPerfis'

export const ADMIN_SETORES_ROUTE = '/admin/setores'
export const ADMIN_TECNOLOGIA_ROUTE = '/admin/tecnologia'

export type AdminSetorEscolha = {
  id: string
  label: string
  perfil: UserRole
  precisaClinica: boolean
  /** Aba da timeline aberta ao entrar, quando o setor é uma consulta. */
  etapa?: string
  /** Destino depois de abrir a sessão do Admin. */
  rota?: string
}

const ADMIN_SETOR_TESTE_KEY = 'acompsollemp.admin.setor-teste'

const ADMIN_DASHBOARD_SERVIDOR: AdminSetorEscolha = {
  id: 'servidor',
  label: 'Dashboard do servidor',
  perfil: 'ADMINISTRADOR',
  precisaClinica: false,
  rota: '/gestor/servidor',
}

/** Setores que o Admin pode abrir para teste, inclusive Gestor. */
export const ADMIN_SETORES_TESTE: AdminSetorEscolha[] = [
  ADMIN_DASHBOARD_SERVIDOR,
  ...LOGIN_PERFIL_OPCOES.flatMap((opcao): AdminSetorEscolha[] => {
    const item: AdminSetorEscolha = {
      id: opcao.id,
      label: opcao.label,
      perfil: opcao.perfil,
      precisaClinica:
        opcao.perfil === 'CLINICA' || opcao.perfil === 'MEDICAMENTO' || opcao.perfil === 'EMPENHADO',
    }
    if (opcao.perfil !== 'CONTABILIDADE_IMH') return [item]
    return [
      item,
      {
        id: 'indenizado',
        label: 'Indenizado',
        perfil: 'CONTABILIDADE_IMH',
        precisaClinica: false,
        etapa: 'DIV_MAT_INDENIZADO',
      },
    ]
  }),
]

export function writeAdminSetorTeste(label: string | null): void {
  if (typeof sessionStorage === 'undefined') return
  if (!label) {
    sessionStorage.removeItem(ADMIN_SETOR_TESTE_KEY)
    return
  }
  sessionStorage.setItem(ADMIN_SETOR_TESTE_KEY, label)
}

export function readAdminSetorTeste(): string | null {
  if (typeof sessionStorage === 'undefined') return null
  const label = sessionStorage.getItem(ADMIN_SETOR_TESTE_KEY)?.trim()
  return label || null
}

export function adminSetorLabel(perfil: UserRole): string {
  if (perfil === 'GESTOR' || perfil === 'ADMINISTRADOR') return 'Gestor'
  return loginPerfilLabel(perfil)
}

export function clinicaTipoDoPerfil(
  perfil: UserRole,
): 'clinica' | 'medicamento' | 'empenhado' {
  if (perfil === 'MEDICAMENTO') return 'medicamento'
  if (perfil === 'EMPENHADO') return 'empenhado'
  return 'clinica'
}
