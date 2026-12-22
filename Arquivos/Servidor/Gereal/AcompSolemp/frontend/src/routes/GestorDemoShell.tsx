import { useEffect } from 'react'
import { Navigate, Outlet, useLocation } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { startDemoHeartbeat } from '@/services/demoSessionService'
import { DemoRouteProvider } from '@/contexts/DemoRouteContext'
import { LoadingSpinner } from '@/components/common/LoadingSpinner'
import { DemoModeBanner } from '@/components/gestor/DemoModeBanner'
import { CADASTRO_PERFIS } from '@/types/cadastroPerfis'
import { getHomeRouteForPerfil } from '@/utils/perfilEtapa'
import {
  DEFAULT_APP_TITLE,
  DEMO_ENTRY_OVERVIEW_PATH,
  DEMO_ROUTE_BASE, mapPortalPath, portalPathFromDemo } from '@/utils/portalPaths'
import type { Portal } from '@/utils/portal'
import type { UserRole } from '@/types'
import { userTemCadeiaSolemp } from '@/utils/userPerfis'

const PORTAL_ROUTE_PREFIX: Record<Portal, string> = {
  gestor: '/gestor',
  clinica: '/clinica',
  ordenador: '/ordenador',
  financeiro: '/financeiro',
}

function getDemoHomeRoute(portal: Portal, perfil: UserRole): string {
  if (portal === 'gestor') {
    return mapPortalPath('/gestor/dashboard', DEMO_ROUTE_BASE)
  }
  return mapPortalPath(getHomeRouteForPerfil(perfil), DEMO_ROUTE_BASE)
}

function resolveDemoDocumentTitle(demoMode: NonNullable<ReturnType<typeof useAuth>['demoMode']>): string {
  if (demoMode.tabTitle) return demoMode.tabTitle

  const perfilLabel =
    CADASTRO_PERFIS.find((perfil) => perfil.perfil === demoMode.authUser.perfil)?.label ??
    demoMode.authUser.perfil

  return `${perfilLabel} — ${demoMode.authUser.nome} | ${DEFAULT_APP_TITLE}`
}

export function GestorDemoShell() {
  const { demoMode, isLoading } = useAuth()
  const location = useLocation()

  useEffect(() => {
    if (!demoMode) return
    const title = resolveDemoDocumentTitle(demoMode)
    document.title = title
    return () => {
      document.title = DEFAULT_APP_TITLE
    }
  }, [demoMode])

  // Enquanto esta aba demo estiver aberta, os dados da demonstração são mantidos;
  // sem nenhuma aba demo viva, são apagados na próxima abertura.
  useEffect(() => startDemoHeartbeat(), [])

  if (isLoading) return <LoadingSpinner />

  // Demonstração nunca exige login: sem sessão demo nesta aba (F5, link direto, aba nova),
  // a entrada recria o gestor convidado local e abre a demonstração.
  if (!demoMode) {
    return <Navigate to={DEMO_ENTRY_OVERVIEW_PATH} replace />
  }

  const portalPath = portalPathFromDemo(location.pathname)
  const expectedPrefix = PORTAL_ROUTE_PREFIX[demoMode.portal]
  const confeccaoCadeia =
    userTemCadeiaSolemp(demoMode.authUser) &&
    Boolean(
      portalPath?.startsWith('/ordenador') || portalPath?.startsWith('/financeiro'),
    )

  if (!portalPath?.startsWith(expectedPrefix) && !confeccaoCadeia) {
    return <Navigate to={getDemoHomeRoute(demoMode.portal, demoMode.authUser.perfil)} replace />
  }

  return (
    <DemoRouteProvider enabled>
      <DemoModeBanner />
      <Outlet />
    </DemoRouteProvider>
  )
}
