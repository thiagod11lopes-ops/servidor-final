import { useEffect, type ReactNode } from 'react'
import { Navigate, useLocation } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { usePortalPaths } from '@/contexts/DemoRouteContext'
import { canAccessGestorRoute, canAccessOrdenadorRoute, canAccessFinanceiroRoute } from '@/utils/permissions'
import { LoadingSpinner } from '@/components/common/LoadingSpinner'
import { isSupabaseDataSource } from '@/config/dataSource'
import { syncRemoteDataWhenAuthenticated } from '@/data/initDataLayer'
import { authService } from '@/services/authService'
import { DEMO_ENTRY_OVERVIEW_PATH } from '@/utils/portalPaths'
import { getHomeRouteForPerfil } from '@/utils/perfilEtapa'
import { userHasPerfil, userTemCadeiaSolemp } from '@/utils/userPerfis'

function adminSemPortal(): boolean {
  return Boolean(authService.getAdminSession())
}

export function AdminServidorRoute({ children }: { children: ReactNode }) {
  const { gestorUser, adminTeste, isLoading } = useAuth()
  const location = useLocation()
  const user = gestorUser ?? authService.getGestorUser()

  if (isLoading) return <LoadingSpinner />

  if (user?.perfil === 'ADMINISTRADOR') return <>{children}</>

  if (adminTeste || authService.getAdminSession()) {
    return <Navigate to="/admin/setores" replace />
  }
  if (user?.perfil === 'GESTOR') {
    return <Navigate to="/gestor/dashboard" replace />
  }
  return <Navigate to="/login" state={{ from: location }} replace />
}

export function GestorProtectedRoute({ children }: { children: ReactNode }) {
  const { gestorUser, isLoading } = useAuth()
  const location = useLocation()
  const isSupabase = isSupabaseDataSource()
  const user = gestorUser ?? authService.getGestorUser()

  useEffect(() => {
    if (!isSupabase || !user) return
    void syncRemoteDataWhenAuthenticated()
  }, [isSupabase, user])

  if (isLoading) return <LoadingSpinner />

  if (!user || !canAccessGestorRoute(user.perfil)) {
    if (adminSemPortal()) return <Navigate to="/admin/setores" replace />
    return <Navigate to="/login" state={{ from: location }} replace />
  }

  return <>{children}</>
}

export function ClinicaProtectedRoute({ children }: { children: ReactNode }) {
  const { clinicaUser, demoMode, isLoading, impersonationTargetEmail } = useAuth()
  const { isDemo } = usePortalPaths()
  const location = useLocation()
  const isSupabase = isSupabaseDataSource()

  const user =
    (isDemo && demoMode?.portal === 'clinica' ? demoMode.authUser : null) ??
    clinicaUser ??
    authService.getClinicaUser()

  // Garante merge de planilhas_livres (IMH/Div) após login/F5 no portal Clínica.
  useEffect(() => {
    if (!isSupabase || !user || isDemo) return
    void syncRemoteDataWhenAuthenticated()
  }, [isSupabase, user, isDemo])

  if (isLoading) return <LoadingSpinner />

  if (!user || (user.perfil !== 'CLINICA' && user.perfil !== 'MEDICAMENTO' && user.perfil !== 'EMPENHADO')) {
    if (impersonationTargetEmail || authService.getImpersonation()) {
      const fallback =
        authService.getOrdenadorUser() ??
        authService.getFinanceiroUser() ??
        authService.getGestorUser()
      if (fallback) {
        return <Navigate to={getHomeRouteForPerfil(fallback.perfil)} replace />
      }
      return <LoadingSpinner />
    }
    if (isDemo) return <Navigate to={DEMO_ENTRY_OVERVIEW_PATH} replace />
    if (adminSemPortal()) return <Navigate to="/admin/setores" replace />
    return <Navigate to="/login" state={{ from: location }} replace />
  }

  return <>{children}</>
}

export function OrdenadorProtectedRoute({ children }: { children: ReactNode }) {
  const { ordenadorUser, demoMode, isLoading, impersonationTargetEmail } = useAuth()
  const { isDemo } = usePortalPaths()
  const location = useLocation()

  const user =
    (isDemo &&
    demoMode &&
    (demoMode.portal === 'ordenador' ||
      (demoMode.portal === 'financeiro' && userTemCadeiaSolemp(demoMode.authUser)))
      ? demoMode.portal === 'financeiro'
        ? { ...demoMode.authUser, perfil: 'CONFECCAO_SOLEMP' as const }
        : demoMode.authUser
      : null) ??
    ordenadorUser ??
    authService.getOrdenadorUser()

  if (isLoading) return <LoadingSpinner />

  if (
    !user ||
    !(
      canAccessOrdenadorRoute(user.perfil) ||
      userHasPerfil(user, 'CONFECCAO_SOLEMP') ||
      userHasPerfil(user, 'AUDITORIA') ||
      userHasPerfil(user, 'CONTABILIDADE_IMH') ||
      userHasPerfil(user, 'ASSINANTE')
    )
  ) {
    if (impersonationTargetEmail || authService.getImpersonation()) {
      const fallback =
        authService.getClinicaUser() ??
        authService.getFinanceiroUser() ??
        authService.getGestorUser()
      if (fallback) {
        return <Navigate to={getHomeRouteForPerfil(fallback.perfil)} replace />
      }
      return <LoadingSpinner />
    }
    if (isDemo) return <Navigate to={DEMO_ENTRY_OVERVIEW_PATH} replace />
    if (adminSemPortal()) return <Navigate to="/admin/setores" replace />
    return <Navigate to="/login" state={{ from: location }} replace />
  }

  return <>{children}</>
}

export function FinanceiroProtectedRoute({ children }: { children: ReactNode }) {
  const { financeiroUser, ordenadorUser, demoMode, isLoading, impersonationTargetEmail } = useAuth()
  const { isDemo } = usePortalPaths()
  const location = useLocation()

  const user = isDemo
    ? demoMode &&
      (demoMode.portal === 'financeiro' ||
        (demoMode.portal === 'ordenador' && userTemCadeiaSolemp(demoMode.authUser)))
      ? demoMode.portal === 'ordenador'
        ? { ...demoMode.authUser, perfil: 'FINANCEIRO' as const }
        : demoMode.authUser
      : null
    : financeiroUser ??
      (ordenadorUser && userTemCadeiaSolemp(ordenadorUser)
        ? { ...ordenadorUser, perfil: 'FINANCEIRO' as const }
        : null) ??
      authService.getFinanceiroUser() ??
      (() => {
        const ord = authService.getOrdenadorUser()
        return ord && userTemCadeiaSolemp(ord) ? { ...ord, perfil: 'FINANCEIRO' as const } : null
      })()

  if (isLoading) return <LoadingSpinner />

  if (!user || !(canAccessFinanceiroRoute(user.perfil) || userHasPerfil(user, 'FINANCEIRO'))) {
    if (impersonationTargetEmail || authService.getImpersonation()) {
      const fallback =
        authService.getClinicaUser() ??
        authService.getOrdenadorUser() ??
        authService.getGestorUser()
      if (fallback) {
        return <Navigate to={getHomeRouteForPerfil(fallback.perfil)} replace />
      }
      return <LoadingSpinner />
    }
    if (isDemo) return <Navigate to={DEMO_ENTRY_OVERVIEW_PATH} replace />
    if (adminSemPortal()) return <Navigate to="/admin/setores" replace />
    return <Navigate to="/login" state={{ from: location }} replace />
  }

  return <>{children}</>
}

export function GuestRoute({ children }: { children: ReactNode }) {
  const { gestorUser, clinicaUser, ordenadorUser, financeiroUser, adminTeste, isLoading } = useAuth()

  if (isLoading) return <LoadingSpinner />

  // Login unificado: qualquer sessão ativa volta para o portal correspondente
  if (adminTeste && !gestorUser && !clinicaUser && !ordenadorUser && !financeiroUser) {
    return <Navigate to="/admin/setores" replace />
  }
  if (gestorUser && canAccessGestorRoute(gestorUser.perfil)) {
    return <Navigate to="/gestor/dashboard" replace />
  }
  if (
    clinicaUser &&
    (clinicaUser.perfil === 'CLINICA' ||
      clinicaUser.perfil === 'MEDICAMENTO' ||
      clinicaUser.perfil === 'EMPENHADO')
  ) {
    return <Navigate to="/clinica/timelines" replace />
  }
  if (
    ordenadorUser &&
    (canAccessOrdenadorRoute(ordenadorUser.perfil) ||
      userHasPerfil(ordenadorUser, 'CONFECCAO_SOLEMP') ||
      userHasPerfil(ordenadorUser, 'AUDITORIA') ||
      userHasPerfil(ordenadorUser, 'CONTABILIDADE_IMH'))
  ) {
    return <Navigate to="/ordenador/timelines" replace />
  }
  if (financeiroUser && (canAccessFinanceiroRoute(financeiroUser.perfil) || userHasPerfil(financeiroUser, 'FINANCEIRO'))) {
    return <Navigate to="/financeiro/timelines?etapa=DIV_MAT_FINANCAS" replace />
  }

  return <>{children}</>
}
