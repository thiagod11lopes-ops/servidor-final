import { useEffect } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { userTemCadeiaSolemp } from '@/utils/userPerfis'
import { prefetchPortalPages, type PortalPrefetch } from '@/routes/prefetchPortalPages'

function portalDaSessao(
  pathname: string,
  users: {
    gestor: boolean
    clinica: boolean
    ordenador: boolean
    financeiro: boolean
  },
): PortalPrefetch | null {
  if (pathname.startsWith('/clinica') && users.clinica) return 'clinica'
  if (pathname.startsWith('/ordenador') && users.ordenador) return 'ordenador'
  if (pathname.startsWith('/financeiro') && users.financeiro) return 'financeiro'
  if (pathname.startsWith('/gestor') && users.gestor) return 'gestor'
  if (users.gestor) return 'gestor'
  if (users.financeiro) return 'financeiro'
  if (users.ordenador) return 'ordenador'
  if (users.clinica) return 'clinica'
  return null
}

/** Depois do login, espera a tela atual ficar livre e então pré-carrega as abas. */
export function PortalPagePrefetch() {
  const { gestorUser, clinicaUser, ordenadorUser, financeiroUser, isLoading } = useAuth()

  useEffect(() => {
    if (isLoading) return
    const portal = portalDaSessao(window.location.pathname, {
      gestor: Boolean(gestorUser),
      clinica: Boolean(clinicaUser),
      ordenador: Boolean(ordenadorUser),
      financeiro: Boolean(financeiroUser),
    })
    if (!portal) return
    prefetchPortalPages(portal)
    if (portal === 'ordenador' && ordenadorUser && userTemCadeiaSolemp(ordenadorUser)) {
      prefetchPortalPages('financeiro')
    }
  }, [clinicaUser, financeiroUser, gestorUser, isLoading, ordenadorUser])

  return null
}
