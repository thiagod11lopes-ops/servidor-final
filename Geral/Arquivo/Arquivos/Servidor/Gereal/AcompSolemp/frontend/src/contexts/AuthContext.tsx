import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { flushSync } from 'react-dom'
import type { AuthUser, LoginCredentials, UserRole } from '@/types'
import type { Portal } from '@/utils/portal'
import { authService, type DemoModeState, type HnmdLoginResult, type TimelineLoginResult } from '@/services/authService'
import { usePortalPaths } from '@/contexts/DemoRouteContext'
import { userHasPerfil, userTemCadeiaSolemp } from '@/utils/userPerfis'

interface AuthContextValue {
  gestorUser: AuthUser | null
  clinicaUser: AuthUser | null
  ordenadorUser: AuthUser | null
  financeiroUser: AuthUser | null
  adminTeste: AuthUser | null
  demoMode: DemoModeState | null
  isLoading: boolean
  login: (credentials: LoginCredentials, portal: Portal) => Promise<AuthUser>
  registerGestor: (credentials: LoginCredentials) => Promise<AuthUser>
  loginWithEmailTimeline: (
    email: string,
    password?: string,
    expectedPerfil?: UserRole,
  ) => Promise<TimelineLoginResult>
  registerWithEmailTimeline: (
    email: string,
    password: string,
    expectedPerfil?: UserRole,
  ) => Promise<TimelineLoginResult>
  loginHnmdWithPassword: (
    codigo: string,
    password: string,
  ) => Promise<HnmdLoginResult>
  claimHnmdAccessAndLogin: (
    codigo: string,
    accessCode: string,
    password: string,
    nomeGuerra: string,
  ) => Promise<HnmdLoginResult>
  adminEntrarNoSetor: (
    perfil: UserRole,
    clinicaId?: string,
    etapa?: string,
    setorLabel?: string,
  ) => Promise<string>
  adminVoltarEscolha: () => void
  logoutAdmin: () => Promise<void>
  logout: (portal: Portal) => Promise<void>
  startDemo: (userId: string, tabTitle?: string) => Promise<{ route: string }>
  startDemoGestorOverview: (tabTitle?: string) => Promise<{ route: string }>
  endDemo: () => Promise<void>
  startImpersonation: (email: string) => Promise<{ route: string }>
  endImpersonation: () => Promise<{ route: string }>
  impersonationTargetEmail: string | null
}

const AuthContext = createContext<AuthContextValue | null>(null)

function applyTimelineLogin(
  setters: {
    setClinicaUser: (user: AuthUser | null) => void
    setOrdenadorUser: (user: AuthUser | null) => void
    setFinanceiroUser: (user: AuthUser | null) => void
  },
  result: TimelineLoginResult,
): void {
  // Sessões já gravadas em completePortalLogin (multi-perfil / cadeia).
  setters.setClinicaUser(authService.getClinicaUser())
  setters.setOrdenadorUser(authService.getOrdenadorUser())
  setters.setFinanceiroUser(authService.getFinanceiroUser())

  // Fallback se storage ainda não refletiu o resultado desta chamada.
  if (!authService.getClinicaUser() && result.portal === 'clinica') {
    setters.setClinicaUser(result.authUser)
  }
  if (!authService.getOrdenadorUser() && result.portal === 'ordenador') {
    setters.setOrdenadorUser(result.authUser)
  }
  if (!authService.getFinanceiroUser() && result.portal === 'financeiro') {
    setters.setFinanceiroUser(result.authUser)
  }

  if (userTemCadeiaSolemp(result.authUser)) {
    if (!authService.getOrdenadorUser()) {
      setters.setOrdenadorUser({ ...result.authUser, perfil: 'CONFECCAO_SOLEMP' })
    }
    if (!authService.getFinanceiroUser()) {
      setters.setFinanceiroUser({ ...result.authUser, perfil: 'FINANCEIRO' })
    }
  }
}

function syncPortalUsersFromService(
  setters: {
    setClinicaUser: (user: AuthUser | null) => void
    setOrdenadorUser: (user: AuthUser | null) => void
    setFinanceiroUser: (user: AuthUser | null) => void
  },
): void {
  setters.setClinicaUser(authService.getClinicaUser())
  setters.setOrdenadorUser(authService.getOrdenadorUser())
  setters.setFinanceiroUser(authService.getFinanceiroUser())
}

export function AuthProvider({ children }: { children: ReactNode }) {
  const [gestorUser, setGestorUser] = useState<AuthUser | null>(null)
  const [clinicaUser, setClinicaUser] = useState<AuthUser | null>(null)
  const [ordenadorUser, setOrdenadorUser] = useState<AuthUser | null>(null)
  const [financeiroUser, setFinanceiroUser] = useState<AuthUser | null>(null)
  const [adminTeste, setAdminTeste] = useState<AuthUser | null>(null)
  const [demoMode, setDemoMode] = useState<DemoModeState | null>(null)
  const [impersonationTargetEmail, setImpersonationTargetEmail] = useState<string | null>(null)
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    let cancelled = false

    const hydrate = async () => {
      // Sessões HNMD só valem se o código ainda existir no Dashboard agora.
      try {
        await authService.revalidateHnmdSessionsAgainstServer()
      } catch {
        // best-effort
      }
      if (cancelled) return

      setGestorUser(authService.getGestorUser())
      setAdminTeste(authService.getAdminSession())
      syncPortalUsersFromService({ setClinicaUser, setOrdenadorUser, setFinanceiroUser })
      // Sessão clínica HNMD antiga pode estar sem clinicaId — vincula pelo setorNome.
      try {
        const raw = authService.getClinicaUser()
        if (raw && !raw.clinicaId) {
          void import('@/services/ensureClinicaLink').then(({ ensureClinicaLinkForAuthUser }) => {
            if (cancelled) return
            const linked = ensureClinicaLinkForAuthUser(raw)
            if (linked.clinicaId) setClinicaUser(linked)
          })
        }
      } catch {
        // best-effort
      }
      setDemoMode(authService.getDemoMode())
      setImpersonationTargetEmail(authService.getImpersonation()?.targetEmail ?? null)
      setIsLoading(false)
    }

    void hydrate()
    return () => {
      cancelled = true
    }
  }, [])

  useEffect(() => {
    const onClinicaSessionUpdated = (event: Event) => {
      const detail = (event as CustomEvent).detail
      if (detail && typeof detail === 'object' && 'id' in detail) {
        setClinicaUser(detail as AuthUser)
        return
      }
      const fromStore = authService.getClinicaUser()
      if (fromStore) setClinicaUser(fromStore)
    }
    window.addEventListener('acomp-clinica-session-updated', onClinicaSessionUpdated)
    return () => {
      window.removeEventListener('acomp-clinica-session-updated', onClinicaSessionUpdated)
    }
  }, [])

  const login = useCallback(async (credentials: LoginCredentials, portal: Portal) => {
    const authUser = await authService.login(credentials, portal)
    if (portal === 'gestor') setGestorUser(authUser)
    else if (portal === 'clinica') setClinicaUser(authUser)
    else if (portal === 'ordenador' || portal === 'financeiro') {
      if (userTemCadeiaSolemp(authUser)) {
        setOrdenadorUser({ ...authUser, perfil: 'CONFECCAO_SOLEMP' })
        setFinanceiroUser({ ...authUser, perfil: 'FINANCEIRO' })
      } else if (portal === 'ordenador') {
        setOrdenadorUser(authUser)
      } else {
        setFinanceiroUser(authUser)
      }
    }
    return authUser
  }, [])

  const registerGestor = useCallback(async (credentials: LoginCredentials) => {
    if (!authService.usesSupabaseAuth()) {
      throw new Error('O cadastro está disponível apenas com autenticação em nuvem (Supabase).')
    }
    const authUser = await authService.registerGestorSupabase(credentials)
    setGestorUser(authUser)
    return authUser
  }, [])

  const loginWithEmailTimeline = useCallback(
    async (email: string, password?: string, expectedPerfil?: UserRole) => {
      const result = await authService.loginWithEmailTimeline(email, password, expectedPerfil)
      applyTimelineLogin({ setClinicaUser, setOrdenadorUser, setFinanceiroUser }, result)
      return result
    },
    [],
  )

  const registerWithEmailTimeline = useCallback(
    async (email: string, password: string, expectedPerfil?: UserRole) => {
      const result = await authService.registerWithEmailTimeline(email, password, expectedPerfil)
      applyTimelineLogin({ setClinicaUser, setOrdenadorUser, setFinanceiroUser }, result)
      return result
    },
    [],
  )

  const applyHnmdLoginResult = useCallback(
    (result: HnmdLoginResult) => {
      setAdminTeste(authService.getAdminSession())
      if (result.portal === 'admin') {
        setGestorUser(null)
        setClinicaUser(null)
        setOrdenadorUser(null)
        setFinanceiroUser(null)
        return result
      }
      if (result.portal === 'gestor') {
        setGestorUser(result.authUser)
        return result
      }
      setGestorUser(null)
      applyTimelineLogin(
        { setClinicaUser, setOrdenadorUser, setFinanceiroUser },
        result as TimelineLoginResult,
      )
      return result
    },
    [],
  )

  const loginHnmdWithPassword = useCallback(
    async (codigo: string, password: string) => {
      const result = await authService.loginHnmdWithPassword(codigo, password)
      return applyHnmdLoginResult(result)
    },
    [applyHnmdLoginResult],
  )

  const claimHnmdAccessAndLogin = useCallback(
    async (codigo: string, accessCode: string, password: string, nomeGuerra: string) => {
      const result = await authService.claimHnmdAccessAndLogin(
        codigo,
        accessCode,
        password,
        nomeGuerra,
      )
      return applyHnmdLoginResult(result)
    },
    [applyHnmdLoginResult],
  )

  const adminEntrarNoSetor = useCallback(async (
    perfil: UserRole,
    clinicaId?: string,
    etapa?: string,
    setorLabel?: string,
  ) => {
    const result = await authService.adminEntrarNoSetor(perfil, clinicaId, etapa, setorLabel)
    flushSync(() => {
      setGestorUser(null)
      setClinicaUser(null)
      setOrdenadorUser(null)
      setFinanceiroUser(null)
      if (result.portal === 'gestor') setGestorUser(result.authUser)
      else applyTimelineLogin({ setClinicaUser, setOrdenadorUser, setFinanceiroUser }, result)
    })
    return result.route
  }, [])

  const adminVoltarEscolha = useCallback(() => {
    authService.adminVoltarEscolha()
    setGestorUser(null)
    setClinicaUser(null)
    setOrdenadorUser(null)
    setFinanceiroUser(null)
  }, [])

  const logoutAdmin = useCallback(async () => {
    await authService.logoutAdmin()
    setAdminTeste(null)
    setGestorUser(null)
    setClinicaUser(null)
    setOrdenadorUser(null)
    setFinanceiroUser(null)
  }, [])

  const logout = useCallback(async (portal: Portal) => {
    const wasImpersonating = Boolean(impersonationTargetEmail)
    const wasAdmin = Boolean(authService.getAdminSession())
    await authService.logout(portal)
    if (wasAdmin) setAdminTeste(null)
    if (wasImpersonating) {
      setImpersonationTargetEmail(null)
      setGestorUser(null)
      setClinicaUser(null)
      setOrdenadorUser(null)
      setFinanceiroUser(null)
      setDemoMode(null)
      return
    }
    if (wasAdmin || portal === 'gestor') setGestorUser(null)
    if (wasAdmin || portal !== 'gestor') {
      setClinicaUser(null)
      setOrdenadorUser(null)
      setFinanceiroUser(null)
    }
  }, [impersonationTargetEmail])

  const startDemo = useCallback(async (userId: string, tabTitle?: string) => {
    const result = await authService.startDemoMode(userId, tabTitle)
    setDemoMode({ portal: result.portal, authUser: result.authUser, tabTitle: result.tabTitle })
    return { route: result.route }
  }, [])

  const startDemoGestorOverview = useCallback(async (tabTitle?: string) => {
    const result = await authService.startDemoGestorOverview(tabTitle)
    setDemoMode({ portal: result.portal, authUser: result.authUser, tabTitle: result.tabTitle })
    return { route: result.route }
  }, [])

  const endDemo = useCallback(async () => {
    await authService.endDemoMode()
    setDemoMode(null)
  }, [])

  const startImpersonation = useCallback(async (email: string) => {
    const result = await authService.startImpersonation(email)
    flushSync(() => {
      setImpersonationTargetEmail(result.authUser.email?.trim().toLowerCase() ?? email)
      setDemoMode(null)
      if (result.portal === 'gestor') {
        setGestorUser(result.authUser)
        setClinicaUser(null)
        setOrdenadorUser(null)
        setFinanceiroUser(null)
      } else {
        setGestorUser(null)
        applyTimelineLogin({ setClinicaUser, setOrdenadorUser, setFinanceiroUser }, result)
      }
    })
    return { route: result.route }
  }, [])

  const endImpersonation = useCallback(async () => {
    const result = await authService.endImpersonation()
    setImpersonationTargetEmail(null)
    setClinicaUser(null)
    setOrdenadorUser(null)
    setFinanceiroUser(null)
    setGestorUser(authService.getGestorUser())
    return result
  }, [])

  const value = useMemo(
    () => ({
      gestorUser,
      clinicaUser,
      ordenadorUser,
      financeiroUser,
      adminTeste,
      demoMode,
      isLoading,
      login,
      registerGestor,
      loginWithEmailTimeline,
      registerWithEmailTimeline,
      loginHnmdWithPassword,
      claimHnmdAccessAndLogin,
      adminEntrarNoSetor,
      adminVoltarEscolha,
      logoutAdmin,
      logout,
      startDemo,
      startDemoGestorOverview,
      endDemo,
      startImpersonation,
      endImpersonation,
      impersonationTargetEmail,
    }),
    [
      gestorUser,
      clinicaUser,
      ordenadorUser,
      financeiroUser,
      adminTeste,
      demoMode,
      isLoading,
      login,
      registerGestor,
      loginWithEmailTimeline,
      registerWithEmailTimeline,
      loginHnmdWithPassword,
      claimHnmdAccessAndLogin,
      adminEntrarNoSetor,
      adminVoltarEscolha,
      logoutAdmin,
      logout,
      startDemo,
      startDemoGestorOverview,
      endDemo,
      startImpersonation,
      endImpersonation,
      impersonationTargetEmail,
    ],
  )

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>
}

export function useAuth() {
  const context = useContext(AuthContext)
  if (!context) throw new Error('useAuth must be used within AuthProvider')
  return context
}

export function useUsuarioRegistroEstoque() {
  const context = useContext(AuthContext)
  if (!context) return null
  return (
    context.clinicaUser ??
    context.gestorUser ??
    context.ordenadorUser ??
    context.financeiroUser ??
    null
  )
}

export function useGestorAuth() {
  const { gestorUser, demoMode, isLoading, login, registerGestor, logout } = useAuth()
  const { isDemo } = usePortalPaths()
  // Demonstração sem login: o gestor convidado vem do modo demo (nunca fora de /gestor/demo/*).
  const demoGestor = isDemo && demoMode?.portal === 'gestor' ? demoMode.authUser : null
  return {
    user: gestorUser ?? demoGestor,
    isLoading,
    login: (credentials: LoginCredentials) => login(credentials, 'gestor'),
    register: (credentials: LoginCredentials) => registerGestor(credentials),
    logout: () => logout('gestor'),
  }
}

export function useClinicaAuth() {
  const { clinicaUser, demoMode, isLoading, logout, endDemo } = useAuth()
  const { isDemo } = usePortalPaths()
  const user = isDemo && demoMode?.portal === 'clinica' ? demoMode.authUser : clinicaUser
  return {
    user,
    isLoading,
    isDemo,
    logout: isDemo
      ? async () => {
          await endDemo()
        }
      : () => logout('clinica'),
  }
}

export function useOrdenadorAuth() {
  const { ordenadorUser, financeiroUser, demoMode, isLoading, logout, endDemo } = useAuth()
  const { isDemo } = usePortalPaths()
  const demoFinanceiro =
    isDemo &&
    demoMode?.portal === 'financeiro' &&
    (userTemCadeiaSolemp(demoMode.authUser) || userHasPerfil(demoMode.authUser, 'FINANCEIRO'))
      ? userTemCadeiaSolemp(demoMode.authUser)
        ? { ...demoMode.authUser, perfil: 'CONFECCAO_SOLEMP' as const }
        : demoMode.authUser
      : null
  const user =
    isDemo && demoMode?.portal === 'ordenador'
      ? demoMode.authUser
      : (demoFinanceiro ??
        ordenadorUser ??
        (financeiroUser && userHasPerfil(financeiroUser, 'FINANCEIRO') ? financeiroUser : null))
  return {
    user,
    isLoading,
    isDemo,
    logout: isDemo
      ? async () => {
          await endDemo()
        }
      : () => logout(ordenadorUser ? 'ordenador' : 'financeiro'),
  }
}

export function useFinanceiroAuth() {
  const { financeiroUser, demoMode, isLoading, logout, endDemo } = useAuth()
  const { isDemo } = usePortalPaths()
  const user =
    isDemo &&
    demoMode &&
    (demoMode.portal === 'financeiro' ||
      (demoMode.portal === 'ordenador' && userTemCadeiaSolemp(demoMode.authUser)))
      ? demoMode.portal === 'ordenador'
        ? { ...demoMode.authUser, perfil: 'FINANCEIRO' as const }
        : demoMode.authUser
      : financeiroUser
  return {
    user,
    isLoading,
    isDemo,
    logout: isDemo
      ? async () => {
          await endDemo()
        }
      : () => logout('financeiro'),
  }
}
