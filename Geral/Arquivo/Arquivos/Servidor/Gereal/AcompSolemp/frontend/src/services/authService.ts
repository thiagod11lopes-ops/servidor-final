import type { AuthUser, LoginCredentials, CredencialUsuario, User, UserRole } from '@/types'
import type { Portal } from '@/utils/portal'
import {
  assertMarinhaEmail,
  isSuperAdminEmail,
  normalizeEmailKey,
  passwordResetRedirectUrl,
} from '@/utils/email'
import { clearLegacyOpenAccessFlag, isSupabaseDataSource } from '@/config/dataSource'
import { assertAllowedGestorEmail } from '@/config/env'
import {
  applyRemoteAppData,
  clearAppDataCache,
  wipeDemoAppDataStore,
  delay,
  generateEmptyTenantData,
  loadAppData,
  MOCK_CREDENTIALS,
  reloadFreshAppData,
  saveAppData,
} from '@/mocks/seed'
import {
  canAccessGestorRoute,
  canAccessOrdenadorRoute,
  canAccessFinanceiroRoute,
  canAccessClinicaRoute,
} from '@/utils/permissions'
import { getHomeRouteForPerfil } from '@/utils/perfilEtapa'
import { ADMIN_SETORES_ROUTE, clinicaTipoDoPerfil, writeAdminSetorTeste } from '@/utils/adminTeste'
import { loginPerfilLabel } from '@/utils/loginPerfis'
import {
  buildUserPerfis,
  userHasPerfil,
  userPerfis,
  userTemCadeiaSolemp,
  normalizeUserPerfis,
} from '@/utils/userPerfis'
import { portalForPerfil } from '@/utils/portalForPerfil'
import { assertPasswordPolicy } from '@/utils/passwordPolicy'
import {
  markAuthSessionGuard,
  shouldClearEphemeralAuthOnBootstrap,
} from '@/utils/trustedDevice'
import {
  getStoredOrgCode,
  getTenantId,
  resolveGestorTenantIdFromOwnerUserId,
  setStoredOrgCode,
  setTenantId,
} from '@/services/tenantService'
import { STORAGE_KEYS, storageGet, storageRemove, storageSet } from '@/storage/indexedDb'
import { supabaseAuthAdapter } from '@/supabase/authAdapter'
import { auditCodigoFromLogin, recordAccessAudit } from '@/services/accessAudit'
import {
  canonicalizeHnmdCodigo,
  hnmdToAuthEmail,
  resolveLoginToAuthEmail,
  resolveLoginToHnmdCodigo,
} from '@/utils/hnmdCodigo'
import {
  assertUsuarioHnmdRegistrado,
  claimHnmdPassword,
  fetchUsuariosHnmdLive,
  hnmdCodigoFromAuthUser,
  type UsuarioHnmdFuncao,
  verifyHnmdAccessCode,
} from '@/services/usuariosHnmdService'
import {
  getEmailAccess,
  getLoginEmailStatus as fetchLoginEmailStatus,
  getProfileForCurrentUser,
  declineTeamEmailInvite,
  provisionGestorTenant,
} from '@/data/persistence/supabaseTenant'
import { assertAccountNotPaused, isAccountPaused, resolveImpersonation } from '@/data/persistence/supabaseAdmin'
import { hydrateLocalCacheFromSupabase } from '@/data/persistence/supabaseSync'
import { getSupabaseClient } from '@/supabase/client'
import { getAuthErrorMessage, mapSupabaseAuthError } from '@/supabase/authErrors'

const LEGACY_AUTH_KEY = STORAGE_KEYS.AUTH_LEGACY
const GESTOR_AUTH_KEY = STORAGE_KEYS.AUTH_GESTOR
const CLINICA_AUTH_KEY = STORAGE_KEYS.AUTH_CLINICA
const ORDENADOR_AUTH_KEY = STORAGE_KEYS.AUTH_ORDENADOR
const FINANCEIRO_AUTH_KEY = STORAGE_KEYS.AUTH_FINANCEIRO
const ADMIN_AUTH_KEY = STORAGE_KEYS.AUTH_ADMIN
const DEMO_MODE_KEY = STORAGE_KEYS.AUTH_DEMO_MODE

export interface DemoModeState {
  portal: Portal
  authUser: AuthUser
  tabTitle?: string
}

export interface ImpersonationState {
  targetEmail: string
  tenantId: string
  returnTenantId: string | null
  returnOrgCode: string | null
  returnGestorUser: AuthUser
}

function readImpersonation(): ImpersonationState | null {
  const stored = sessionStorage.getItem(STORAGE_KEYS.AUTH_IMPERSONATION)
  if (!stored) return null
  try {
    return JSON.parse(stored) as ImpersonationState
  } catch {
    return null
  }
}

function writeImpersonation(state: ImpersonationState | null): void {
  if (state) sessionStorage.setItem(STORAGE_KEYS.AUTH_IMPERSONATION, JSON.stringify(state))
  else sessionStorage.removeItem(STORAGE_KEYS.AUTH_IMPERSONATION)
}

function readDemoMode(): DemoModeState | null {
  const stored = sessionStorage.getItem(DEMO_MODE_KEY)
  if (!stored) return null
  try {
    return JSON.parse(stored) as DemoModeState
  } catch {
    return null
  }
}

/**
 * Gestor "convidado" da Demonstração: vale só na aba atual (sessionStorage) e só nas
 * rotas /gestor/demo/*. Não é gravado como sessão de gestor, não tem token de Supabase
 * e nunca libera o portal real nem os dados da nuvem.
 */
const DEMO_GUEST_KEY = 'acomp:auth-demo-guest'

function readDemoGuest(): AuthUser | null {
  if (typeof sessionStorage === 'undefined') return null
  const stored = sessionStorage.getItem(DEMO_GUEST_KEY)
  if (!stored) return null
  try {
    return JSON.parse(stored) as AuthUser
  } catch {
    return null
  }
}

function writeDemoMode(state: DemoModeState | null): void {
  if (state) sessionStorage.setItem(DEMO_MODE_KEY, JSON.stringify(state))
  else {
    sessionStorage.removeItem(DEMO_MODE_KEY)
    sessionStorage.removeItem(DEMO_GUEST_KEY)
  }
  storageRemove(DEMO_MODE_KEY)
}

export interface TimelineLoginResult {
  authUser: AuthUser
  portal: Portal
  route: string
}

export interface HnmdLoginResult {
  authUser: AuthUser
  portal: Portal | 'admin'
  route: string
}

function readStoredUser(key: string): AuthUser | null {
  const stored = storageGet(key)
  if (!stored) return null
  try {
    return JSON.parse(stored) as AuthUser
  } catch {
    return null
  }
}

function writeStoredUser(key: string, authUser: AuthUser | null): void {
  if (authUser) storageSet(key, JSON.stringify(authUser))
  else storageRemove(key)
}

function resolveCredential(login: string, senha: string): CredencialUsuario | null {
  const data = loadAppData()
  const dynamic = data.credenciais?.[login]
  const cred = dynamic ?? MOCK_CREDENTIALS[login]
  if (!cred || cred.senha !== senha) return null
  return cred
}

function migrateLegacyAuth(): void {
  const legacy = storageGet(LEGACY_AUTH_KEY)
  if (!legacy) return

  try {
    const user = JSON.parse(legacy) as AuthUser
    if (canAccessGestorRoute(user.perfil) && !storageGet(GESTOR_AUTH_KEY)) {
      storageSet(GESTOR_AUTH_KEY, legacy)
    }
  } catch {
    // ignora JSON inválido
  }

  storageRemove(LEGACY_AUTH_KEY)
}

function validatePortalAccess(portal: Portal, perfil: AuthUser['perfil']): boolean {
  if (portal === 'gestor') return canAccessGestorRoute(perfil)
  if (portal === 'clinica') return perfil === 'CLINICA' || perfil === 'MEDICAMENTO' || perfil === 'EMPENHADO'
  if (portal === 'ordenador') return canAccessOrdenadorRoute(perfil)
  if (portal === 'financeiro') return canAccessFinanceiroRoute(perfil)
  return false
}

function sessionKey(portal: Portal): string {
  if (portal === 'gestor') return GESTOR_AUTH_KEY
  if (portal === 'clinica') return CLINICA_AUTH_KEY
  if (portal === 'ordenador') return ORDENADOR_AUTH_KEY
  return FINANCEIRO_AUTH_KEY
}

function setSession(portal: Portal, authUser: AuthUser | null): void {
  writeStoredUser(sessionKey(portal), authUser)
}

function readAdminSession(): AuthUser | null {
  return readStoredUser(ADMIN_AUTH_KEY)
}

function writeAdminSession(authUser: AuthUser | null): void {
  writeStoredUser(ADMIN_AUTH_KEY, authUser)
}

function clearPortalSessions(): void {
  setSession('gestor', null)
  setSession('clinica', null)
  setSession('ordenador', null)
  setSession('financeiro', null)
}

async function completePortalLogin(
  portal: Portal,
  user: User,
  options?: { skipReload?: boolean; activePerfil?: UserRole },
): Promise<AuthUser> {
  const normalized = normalizeUserPerfis(user)
  const activePerfil =
    options?.activePerfil && userHasPerfil(normalized, options.activePerfil)
      ? options.activePerfil
      : normalized.perfil

  if (!validatePortalAccess(portal, activePerfil)) {
    throw new Error('Este usuário não tem acesso a este portal')
  }

  const authUser: AuthUser = {
    ...normalized,
    perfil: activePerfil,
    perfis: userPerfis(normalized),
    token: `session-${normalized.id}-${Date.now()}`,
  }

  setSession(portal, authUser)

  // Sessões paralelas para todos os portais autorizados em perfis[].
  const perfisAuth = userPerfis(authUser)
  const temClinica = perfisAuth.some((p) => canAccessClinicaRoute(p))
  const temOrdenador = perfisAuth.some((p) => canAccessOrdenadorRoute(p))
  const temFinanceiro = perfisAuth.some((p) => canAccessFinanceiroRoute(p))

  if (temClinica && portal !== 'clinica') {
    const perfilClinica =
      perfisAuth.find((p) => canAccessClinicaRoute(p)) ?? 'CLINICA'
    setSession('clinica', { ...authUser, perfil: perfilClinica })
  }
  if (temOrdenador && portal !== 'ordenador') {
    const perfilOrd =
      perfisAuth.find((p) => canAccessOrdenadorRoute(p)) ?? 'CONFECCAO_SOLEMP'
    setSession('ordenador', { ...authUser, perfil: perfilOrd })
  }
  if (temFinanceiro && portal !== 'financeiro') {
    setSession('financeiro', { ...authUser, perfil: 'FINANCEIRO' })
  }

  // Dual session da cadeia Confecção + Aguardando NE.
  if (userTemCadeiaSolemp(authUser)) {
    if (portal === 'ordenador') {
      setSession('financeiro', { ...authUser, perfil: 'FINANCEIRO' })
    }
    if (portal === 'financeiro') {
      setSession('ordenador', { ...authUser, perfil: 'CONFECCAO_SOLEMP' })
    }
  }

  if (
    !options?.skipReload &&
    !readImpersonation() &&
    (portal === 'ordenador' || portal === 'financeiro' || portal === 'clinica')
  ) {
    await reloadFreshAppData()
  }

  return authUser
}

function findLocalUserByEmail(email: string): User | null {
  const normalized = normalizeEmailKey(email)
  const data = loadAppData()
  return (
    data.usuarios.find(
      (user) =>
        user.ativo &&
        user.perfil !== 'GESTOR' &&
        user.perfil !== 'ADMINISTRADOR' &&
        user.email?.trim().toLowerCase() === normalized,
    ) ?? null
  )
}

export const authService = {
  bootstrap(): void {
    migrateLegacyAuth()
    // Modo aberto / entrar sem senha desligado de vez — limpa flag legado.
    clearLegacyOpenAccessFlag()
    writeDemoMode(null)
    if (shouldClearEphemeralAuthOnBootstrap()) {
      setSession('gestor', null)
      setSession('clinica', null)
      setSession('ordenador', null)
      setSession('financeiro', null)
      writeImpersonation(null)
      writeDemoMode(null)
      if (isSupabaseDataSource()) {
        setTenantId(null)
        setStoredOrgCode(null)
        void supabaseAuthAdapter.signOut()
      }
      return
    }
    markAuthSessionGuard()
  },

  usesSupabaseAuth(): boolean {
    return isSupabaseDataSource()
  },

  getOrgCode(): string | null {
    const data = loadAppData()
    return data.tenantMeta?.orgCode ?? getStoredOrgCode()
  },

  resolveGestorTenantId(): string | null {
    const data = loadAppData()
    if (data.tenantMeta?.ownerUid) return data.tenantMeta.ownerUid

    const gestor = this.getGestorUser()
    if (!gestor) return getTenantId()

    return resolveGestorTenantIdFromOwnerUserId(gestor.id) ?? getTenantId()
  },

  async login(credentials: LoginCredentials, portal: Portal): Promise<AuthUser> {
    clearLegacyOpenAccessFlag()

    if (isSupabaseDataSource() && portal === 'gestor') {
      return this.loginGestorSupabase(credentials)
    }

    const cred = resolveCredential(credentials.login, credentials.senha)
    if (!cred) {
      throw new Error('Login ou senha inválidos')
    }

    const data = loadAppData()
    const user = data.usuarios.find((u) => u.id === cred.userId && u.ativo)
    if (!user) {
      throw new Error('Usuário não encontrado ou inativo')
    }

    return completePortalLogin(portal, user)
  },

  /**
   * Primeiro acesso HNMD: valida código → cria senha no Auth → entra.
   * Tipo/gestor já vêm do cadastro do Dashboard.
   */
  async claimHnmdAccessAndLogin(
    codigo: string,
    accessCode: string,
    password: string,
    nomeGuerra: string,
  ): Promise<HnmdLoginResult> {
    clearLegacyOpenAccessFlag()
    assertPasswordPolicy(password)
    const guerra = String(nomeGuerra || '').trim()
    if (!guerra) {
      throw new Error('Informe o Nome de Guerra.')
    }
    const claimed = await claimHnmdPassword(codigo, accessCode, password, guerra)
    const authEmail = claimed.authEmail || hnmdToAuthEmail(claimed.codigo)
    try {
      await assertAccountNotPaused(authEmail)
    } catch (error) {
      void recordAccessAudit({
        event: 'login_fail',
        codigo: claimed.codigo || codigo,
        authEmail,
        success: false,
        detail: error instanceof Error ? error.message : 'Conta pausada',
      })
      throw error
    }
    const authSession = await supabaseAuthAdapter.signInWithPassword(authEmail, password)
    return this.completeHnmdLoginSession(authSession, {
      codigo: claimed.codigo,
      authEmail,
      nome: claimed.nomeGuerra || claimed.nome || guerra,
      posto: claimed.postoGraduacao || '',
      isGestor: claimed.isGestor,
      isAdmin: claimed.isAdmin,
      funcoes: claimed.funcoes,
    })
  },

  /** Login HNMD com senha já definida (após o primeiro acesso). */
  async loginHnmdWithPassword(
    codigo: string,
    password: string,
  ): Promise<HnmdLoginResult> {
    clearLegacyOpenAccessFlag()
    if (password.length < 6) {
      throw new Error('A senha deve ter pelo menos 6 caracteres')
    }
    const hnmd = resolveLoginToHnmdCodigo(codigo)
    let authEmail = ''
    try {
      // Fonte de verdade: cadastro atual do Dashboard (lista vazia = ninguém entra).
      const registered = await assertUsuarioHnmdRegistrado(hnmd)
      authEmail = registered.authEmail || resolveLoginToAuthEmail(hnmd)
      await assertAccountNotPaused(authEmail)
      const authSession = await supabaseAuthAdapter.signInWithPassword(authEmail, password)
      const meta = authSession.user.user_metadata || {}
      const funcoes =
        registered.funcoes.length > 0
          ? registered.funcoes
          : Array.isArray(meta.funcoes)
            ? (meta.funcoes as UsuarioHnmdFuncao[])
            : []
      return this.completeHnmdLoginSession(authSession, {
        codigo: registered.codigo || hnmd,
        authEmail,
        nome:
          registered.nomeGuerra ||
          registered.nome ||
          String(meta.nomeGuerra || meta.nome || meta.full_name || '').trim(),
        posto:
          registered.postoGraduacao ||
          String(meta.posto || meta.postoGraduacao || '').trim(),
        isGestor: registered.isGestor || Boolean(meta.isGestor),
        isAdmin: registered.isAdmin,
        funcoes,
      })
    } catch (error) {
      const detail = error instanceof Error ? error.message : 'Falha de login'
      void recordAccessAudit({
        event: 'login_fail',
        codigo: hnmd,
        authEmail,
        success: false,
        detail,
      })
      throw error
    }
  },

  /**
   * Confere sessões HNMD salvas (trusted device) contra o cadastro ao vivo do servidor.
   * Usuário removido ou lista vazia → encerra a sessão local e o Auth.
   */
  async revalidateHnmdSessionsAgainstServer(): Promise<{
    cleared: boolean
    reason?: string
  }> {
    if (!isSupabaseDataSource()) return { cleared: false }

    const portals: Portal[] = ['gestor', 'clinica', 'ordenador', 'financeiro']
    const sessions = portals
      .map((portal) => ({ portal, user: this.getCurrentUser(portal) }))
      .filter((entry): entry is { portal: Portal; user: AuthUser } => Boolean(entry.user))

    const hnmdSessions = sessions.filter((entry) => hnmdCodigoFromAuthUser(entry.user))
    const adminSession = readAdminSession()
    if (hnmdSessions.length === 0 && !adminSession) return { cleared: false }

    let rows: Awaited<ReturnType<typeof fetchUsuariosHnmdLive>>
    try {
      rows = await fetchUsuariosHnmdLive()
    } catch {
      // Dashboard offline: não derruba sessão só por falha de rede.
      return { cleared: false }
    }

    const codes = new Set(
      rows.map((row) => canonicalizeHnmdCodigo(row.codigo)).filter(Boolean),
    )
    const invalid = hnmdSessions.filter((entry) => {
      const code = hnmdCodigoFromAuthUser(entry.user)
      return !code || !codes.has(code)
    })
    const adminCode = adminSession ? hnmdCodigoFromAuthUser(adminSession) : null
    const adminInvalid = Boolean(adminSession) && (!adminCode || !codes.has(adminCode))

    const pausedPortals: Portal[] = []
    for (const entry of hnmdSessions) {
      const email = String(entry.user.email || '').trim()
      if (!email) continue
      try {
        if (await isAccountPaused(email)) pausedPortals.push(entry.portal)
      } catch {
        // Falha de rede na pausa não derruba a sessão.
      }
    }
    let adminPaused = false
    const adminEmail = String(adminSession?.email || '').trim()
    if (adminEmail) {
      try {
        adminPaused = await isAccountPaused(adminEmail)
      } catch {
        adminPaused = false
      }
    }

    if (invalid.length === 0 && !adminInvalid && pausedPortals.length === 0 && !adminPaused) {
      return { cleared: false }
    }

    for (const entry of invalid) {
      setSession(entry.portal, null)
    }
    for (const portal of pausedPortals) {
      setSession(portal, null)
    }
    if (adminInvalid || adminPaused) {
      writeAdminSession(null)
      writeAdminSetorTeste(null)
      clearPortalSessions()
    }
    writeImpersonation(null)
    writeDemoMode(null)

    const stillHasSession = portals.some((portal) => Boolean(this.getCurrentUser(portal)))
    if (!stillHasSession) {
      setTenantId(null)
      setStoredOrgCode(null)
      try {
        await supabaseAuthAdapter.signOut()
      } catch {
        // best-effort
      }
    }

    const reason =
      pausedPortals.length > 0 || adminPaused
        ? 'Esta conta está pausada pelo administrador do sistema. Entre em contato com o suporte.'
        : rows.length === 0
          ? 'Cadastro do servidor vazio — sessões HNMD encerradas.'
          : 'Login não cadastrado no servidor — sessão encerrada.'
    return { cleared: true, reason }
  },

  async completeHnmdLoginSession(
    authSession: Awaited<ReturnType<typeof supabaseAuthAdapter.signInWithPassword>>,
    meta: {
      codigo: string
      authEmail: string
      nome: string
      posto?: string
      isGestor: boolean
      isAdmin?: boolean
      funcoes: UsuarioHnmdFuncao[]
    },
  ): Promise<HnmdLoginResult> {
    try {
      await assertAccountNotPaused(meta.authEmail)
    } catch (error) {
      try {
        await supabaseAuthAdapter.signOut()
      } catch {
        // A sessão Auth não pode permanecer aberta para conta pausada.
      }
      throw error
    }
    const sessionMeta = authSession.user.user_metadata || {}
    const displayName =
      meta.nome?.trim() ||
      String(sessionMeta.nomeGuerra || '').trim() ||
      String(sessionMeta.nome || '').trim() ||
      String(sessionMeta.full_name || '').trim() ||
      meta.codigo
    const posto =
      String(meta.posto || '').trim() ||
      String(sessionMeta.posto || sessionMeta.postoGraduacao || '').trim()

    if (meta.isAdmin && !meta.isGestor) {
      return this.completeAdminHnmdSession(authSession, {
        codigo: meta.codigo,
        authEmail: meta.authEmail,
        displayName,
        posto,
      })
    }

    if (meta.isGestor) {
      try {
        assertAllowedGestorEmail(meta.codigo)
      } catch {
        assertAllowedGestorEmail(meta.authEmail)
      }
      const authUser = await this.completeGestorSupabaseSession(authSession, meta.authEmail, {
        displayName,
        posto,
      })
      void recordAccessAudit({
        event: 'login_ok',
        codigo: meta.codigo,
        authEmail: meta.authEmail,
        pessoaNome: authUser.nome,
        userId: authSession.user.id,
        success: true,
        detail: 'Login gestor HNMD',
      })
      return { authUser, portal: 'gestor', route: '/gestor/dashboard' }
    }

    const selected = (
      meta.funcoes.length > 0 ? meta.funcoes : (['CLINICA'] as UsuarioHnmdFuncao[])
    ).map((p) => String(p).toUpperCase()) as UserRole[]
    const { perfil, perfis } = buildUserPerfis(selected)

    // Sem profile no tenant, o RLS esconde app_state/pedidos/planilhas (só o gestor via).
    // Garante vínculo perfil↔organização antes de hidratar.
    try {
      const { getSupabaseClient } = await import('@/supabase/client')
      const { error: ensureErr } = await getSupabaseClient().rpc('ensure_hnmd_member_profile', {
        p_perfil: perfil,
        p_app_user_id: authSession.user.id,
      })
      if (ensureErr && !/could not find the function|does not exist|PGRST202/i.test(ensureErr.message)) {
        console.warn('[AcompOPMS] ensure_hnmd_member_profile:', ensureErr.message)
      }

      let profile = await getProfileForCurrentUser()
      if (!profile?.tenant_id) {
        for (const wait of [200, 500, 1000]) {
          await new Promise((r) => setTimeout(r, wait))
          profile = await getProfileForCurrentUser()
          if (profile?.tenant_id) break
        }
      }
      if (profile?.tenant_id) {
        setTenantId(profile.tenant_id)
        // Hidratar ANTES de qualquer saveAppData (evita cache oco apagar restore).
        await hydrateLocalCacheFromSupabase((data) => {
          applyRemoteAppData(data)
        })
      } else {
        console.warn('[AcompOPMS] Setor HNMD sem profile/tenant — dados do servidor podem não carregar.')
      }
    } catch (error) {
      console.warn('[AcompOPMS] Tenant/hidratação HNMD não resolvida no login:', error)
    }

    const setorNome = String(
      sessionMeta.setorNome || sessionMeta.setor_nome || '',
    ).trim()
    let user: User = {
      id: authSession.user.id,
      nome: displayName,
      posto,
      graduacao: '',
      login: meta.codigo,
      email: meta.authEmail,
      perfil,
      perfis,
      clinicaId: null,
      setorNome: setorNome || null,
      ativo: true,
    }
    // Clínica/Medicamento/Empenhado: vincula entidade pelo setor HNMD.
    // Demais setores (Auditoria/Confecção/IMH): ainda precisam estar no AppData
    // para a timeline do ordenador enxergar o usuário e os pedidos.
    try {
      const { ensureClinicaLinkForUser } = await import('@/services/ensureClinicaLink')
      if (
        perfil === 'CLINICA' ||
        perfil === 'MEDICAMENTO' ||
        perfil === 'EMPENHADO' ||
        perfis.some((p) => p === 'CLINICA' || p === 'MEDICAMENTO' || p === 'EMPENHADO')
      ) {
        user = ensureClinicaLinkForUser(user)
      } else {
        const data = loadAppData()
        const usuarios = Array.isArray(data.usuarios) ? data.usuarios : []
        saveAppData({
          ...data,
          usuarios: [
            ...usuarios.filter((u) => u.id !== user.id && u.login !== user.login),
            user,
          ],
        })
      }
    } catch {
      try {
        const data = loadAppData()
        const usuarios = Array.isArray(data.usuarios) ? data.usuarios : []
        saveAppData({
          ...data,
          usuarios: [...usuarios.filter((u) => u.id !== user.id && u.login !== user.login), user],
        })
      } catch {
        // Segue o login mesmo se a persistência local falhar.
      }
    }
    const portal = portalForPerfil(perfil)
    const authUser = await completePortalLogin(portal, user, { activePerfil: perfil })
    void recordAccessAudit({
      event: 'login_ok',
      codigo: meta.codigo,
      authEmail: meta.authEmail,
      pessoaNome: authUser.nome,
      userId: authSession.user.id,
      success: true,
      detail: `Login setor HNMD (${perfis.join(',')})`,
    })
    return {
      authUser,
      portal,
      route: getHomeRouteForPerfil(perfil),
    }
  },

  async completeAdminHnmdSession(
    authSession: Awaited<ReturnType<typeof supabaseAuthAdapter.signInWithPassword>>,
    meta: { codigo: string; authEmail: string; displayName: string; posto: string },
  ): Promise<HnmdLoginResult> {
    const { getSupabaseClient } = await import('@/supabase/client')
    const { error: ensureErr } = await getSupabaseClient().rpc('ensure_hnmd_admin_profile', {
      p_app_user_id: authSession.user.id,
    })
    if (ensureErr) {
      throw new Error(ensureErr.message || 'Não foi possível abrir o perfil de Admin.')
    }

    let profile = await getProfileForCurrentUser()
    if (!profile?.tenant_id) {
      for (const wait of [200, 500, 1000]) {
        await new Promise((r) => setTimeout(r, wait))
        profile = await getProfileForCurrentUser()
        if (profile?.tenant_id) break
      }
    }
    if (!profile?.tenant_id || String(profile.perfil || '').toUpperCase() !== 'ADMINISTRADOR') {
      throw new Error('Perfil de Admin não vinculado à organização.')
    }

    setTenantId(profile.tenant_id)
    await hydrateLocalCacheFromSupabase((data) => {
      applyRemoteAppData(data)
    })
    setStoredOrgCode(loadAppData().tenantMeta?.orgCode ?? null)

    const authUser: AuthUser = {
      id: authSession.user.id,
      nome: meta.displayName,
      posto: meta.posto,
      graduacao: '',
      login: meta.codigo,
      email: meta.authEmail,
      perfil: 'ADMINISTRADOR',
      perfis: ['ADMINISTRADOR'],
      clinicaId: null,
      setorNome: null,
      ativo: true,
      token: `session-${authSession.user.id}-${Date.now()}`,
    }
    clearPortalSessions()
    writeAdminSession(authUser)
    void recordAccessAudit({
      event: 'login_ok',
      codigo: meta.codigo,
      authEmail: meta.authEmail,
      pessoaNome: authUser.nome,
      userId: authSession.user.id,
      success: true,
      detail: 'Login admin HNMD',
    })
    return { authUser, portal: 'admin', route: ADMIN_SETORES_ROUTE }
  },

  getAdminSession(): AuthUser | null {
    return readAdminSession()
  },

  async adminEntrarNoSetor(
    perfil: UserRole,
    clinicaId?: string,
    etapa?: string,
    setorLabel?: string,
  ): Promise<{ authUser: AuthUser; portal: Portal; route: string }> {
    const admin = readAdminSession()
    if (!admin) throw new Error('Entre como Admin para escolher o setor.')

    clearPortalSessions()

    if (perfil === 'GESTOR' || perfil === 'ADMINISTRADOR') {
      const authUser = await completePortalLogin('gestor', {
        ...admin,
        perfil: 'ADMINISTRADOR',
        perfis: ['ADMINISTRADOR'],
      })
      writeAdminSetorTeste(setorLabel || 'Gestor')
      return { authUser, portal: 'gestor', route: '/gestor/dashboard' }
    }

    const setorNomeBase =
      perfil === 'MEDICAMENTO'
        ? 'Admin — Medicamento'
        : perfil === 'EMPENHADO'
          ? 'Admin — Empenhado'
          : 'Admin — Clínica'

    let user: User = {
      id: admin.id,
      nome: admin.nome,
      posto: admin.posto,
      graduacao: admin.graduacao,
      login: admin.login,
      email: admin.email,
      perfil,
      perfis: [perfil],
      clinicaId: null,
      setorNome: null,
      ativo: true,
    }

    if (perfil === 'CLINICA' || perfil === 'MEDICAMENTO' || perfil === 'EMPENHADO') {
      const data = loadAppData()
      const tipo = clinicaTipoDoPerfil(perfil)
      const escolhida = clinicaId
        ? data.clinicas.find((c) => c.id === clinicaId && (c.tipo ?? 'clinica') === tipo)
        : null
      user = {
        ...user,
        clinicaId: escolhida?.id ?? null,
        setorNome: escolhida?.nome ?? setorNomeBase,
      }
      const { ensureClinicaLinkForUser } = await import('@/services/ensureClinicaLink')
      user = ensureClinicaLinkForUser(user)
    }

    const portal = portalForPerfil(perfil)
    const authUser = await completePortalLogin(portal, user, { activePerfil: perfil })
    const home = getHomeRouteForPerfil(perfil)
    const route = etapa
      ? `${home}${home.includes('?') ? '&' : '?'}etapa=${encodeURIComponent(etapa)}`
      : home
    writeAdminSetorTeste(setorLabel || null)
    return { authUser, portal, route }
  },

  adminVoltarEscolha(): void {
    if (!readAdminSession()) return
    writeAdminSetorTeste(null)
    clearPortalSessions()
  },

  async logoutAdmin(): Promise<void> {
    writeAdminSession(null)
    writeAdminSetorTeste(null)
    clearPortalSessions()
    clearLegacyOpenAccessFlag()
    if (isSupabaseDataSource()) {
      setTenantId(null)
      setStoredOrgCode(null)
      try {
        await supabaseAuthAdapter.signOut()
      } catch {
        // best-effort
      }
    }
  },

  /** Valida o token de primeiro acesso antes de pedir a senha. */
  async verifyHnmdAccessCode(codigo: string, accessCode: string) {
    return verifyHnmdAccessCode(codigo, accessCode)
  },

  async loginGestorSupabase(credentials: LoginCredentials): Promise<AuthUser> {
    const codigoLogin = auditCodigoFromLogin(credentials.login)
    let marinhaEmail = ''
    const auditFail = async (detail: string, email = marinhaEmail) => {
      void recordAccessAudit({
        event: 'login_fail',
        codigo: codigoLogin,
        authEmail: email,
        success: false,
        detail,
      })
    }

    try {
      marinhaEmail = assertMarinhaEmail(credentials.login)
      assertAllowedGestorEmail(marinhaEmail)
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Login não autorizado'
      await auditFail(msg)
      throw e instanceof Error ? e : new Error(msg)
    }

    if (credentials.senha.length < 6) {
      await auditFail('A senha deve ter pelo menos 6 caracteres')
      throw new Error('A senha deve ter pelo menos 6 caracteres')
    }

    try {
      await assertAccountNotPaused(marinhaEmail)
    } catch (e) {
      const msg = e instanceof Error ? e.message : 'Conta pausada'
      await auditFail(msg)
      throw e instanceof Error ? e : new Error(msg)
    }

    const teamAccess = await getEmailAccess(marinhaEmail)
    if (teamAccess) {
      const msg =
        'Este e-mail foi cadastrado por um gestor na equipe. Use Entrar após aceitar o cadastro (não cria Portal do Gestor).'
      await auditFail(msg)
      throw new Error(msg)
    }

    try {
      const authSession = await supabaseAuthAdapter.signInWithPassword(
        marinhaEmail,
        credentials.senha,
      )
      const user = await this.completeGestorSupabaseSession(authSession, marinhaEmail)
      void recordAccessAudit({
        event: 'login_ok',
        codigo: codigoLogin,
        authEmail: marinhaEmail,
        pessoaNome: user.nome,
        userId: authSession.user.id,
        setorNome: String(authSession.user.user_metadata?.setorNome || ''),
        success: true,
        detail: 'Login gestor',
      })
      return user
    } catch (error) {
      // E-mail livre sem conta Auth: Entrar cria a conta e o banco do Gestor.
      const message = error instanceof Error ? error.message.toLowerCase() : ''
      const invalidLogin =
        message.includes('invalid login') ||
        message.includes('invalid credentials') ||
        message.includes('e-mail ou senha inválidos')
      if (!invalidLogin) {
        await auditFail(mapSupabaseAuthError(error).message)
        throw mapSupabaseAuthError(error)
      }

      try {
        const authSession = await supabaseAuthAdapter.signUpWithPassword(
          marinhaEmail,
          credentials.senha,
        )
        const user = await this.completeGestorSupabaseSession(authSession, marinhaEmail)
        void recordAccessAudit({
          event: 'login_ok',
          codigo: codigoLogin,
          authEmail: marinhaEmail,
          pessoaNome: user.nome,
          userId: authSession.user.id,
          setorNome: String(authSession.user.user_metadata?.setorNome || ''),
          success: true,
          detail: 'Primeiro acesso (conta criada)',
        })
        return user
      } catch (signUpError) {
        const already =
          signUpError instanceof Error &&
          /já possui conta|already registered|already been registered/i.test(
            signUpError.message,
          )
        if (already) {
          await auditFail('Credenciais inválidas')
          throw mapSupabaseAuthError(error)
        }
        await auditFail(mapSupabaseAuthError(signUpError).message)
        throw mapSupabaseAuthError(signUpError)
      }
    }
  },

  async registerGestorSupabase(credentials: LoginCredentials): Promise<AuthUser> {
    clearLegacyOpenAccessFlag()
    const marinhaEmail = assertMarinhaEmail(credentials.login)
    assertAllowedGestorEmail(marinhaEmail)
    assertPasswordPolicy(credentials.senha)

    await assertAccountNotPaused(marinhaEmail)

    const teamAccess = await getEmailAccess(marinhaEmail)
    if (teamAccess) {
      throw new Error(
        'Este e-mail foi cadastrado por um gestor. Aceite o cadastro e use Cadastrar senha — não cria Portal do Gestor.',
      )
    }

    try {
      const authSession = await supabaseAuthAdapter.signUpWithPassword(
        marinhaEmail,
        credentials.senha,
      )
      return await this.completeGestorSupabaseSession(authSession, marinhaEmail)
    } catch (error) {
      throw mapSupabaseAuthError(error)
    }
  },

  async completeGestorSupabaseSession(
    authSession: Awaited<ReturnType<typeof supabaseAuthAdapter.signInWithPassword>>,
    marinhaEmail: string,
    options?: { displayName?: string; posto?: string },
  ): Promise<AuthUser> {
    // Trava de segurança: e-mail liberado em Cadastros nunca provisiona tenant de gestor.
    const teamAccess = await getEmailAccess(marinhaEmail)
    if (teamAccess) {
      throw new Error(
        'Este e-mail pertence à equipe do gestor (Timeline). Não é possível usá-lo no Portal do Gestor.',
      )
    }

    const emailLocal = marinhaEmail.split('@')[0] || ''
    const metaNome = String(
      options?.displayName ||
        authSession.user.user_metadata?.nome ||
        authSession.user.user_metadata?.full_name ||
        '',
    ).trim()
    const resolvedDisplayName =
      metaNome && metaNome.toLowerCase() !== emailLocal.toLowerCase()
        ? metaNome
        : metaNome || emailLocal || 'Gestor'

    // E-mail livre: remove perfil de equipe órfão e cria banco próprio se necessário.
    const { clearOrphanTeamProfileForGestor } = await import(
      '@/data/persistence/supabaseTenant'
    )
    await clearOrphanTeamProfileForGestor()

    let profile = await getProfileForCurrentUser()

    if (!profile) {
      const { tenant, profile: created, owner } = await provisionGestorTenant({
        authUserId: authSession.user.id,
        email: marinhaEmail,
        displayName: resolvedDisplayName,
        initialAppData: generateEmptyTenantData(),
      })
      profile = created
      setTenantId(tenant.id)
      setStoredOrgCode(tenant.org_code)
      applyRemoteAppData({
        ...generateEmptyTenantData(),
        usuarios: [{ ...owner, nome: resolvedDisplayName }],
        tenantMeta: {
          orgCode: tenant.org_code,
          ownerEmail: marinhaEmail,
          ownerUid: tenant.id,
          createdAt: tenant.created_at,
        },
      })
      return completePortalLogin('gestor', {
        ...owner,
        nome: resolvedDisplayName,
        posto: options?.posto || owner.posto || '',
      })
    }

    // Perfil de equipe (não gestor) que chegou aqui por engano
    if (profile.perfil !== 'GESTOR' && profile.perfil !== 'ADMINISTRADOR') {
      throw new Error(
        'Este e-mail está vinculado à Timeline da organização. Use a tela da Timeline para entrar.',
      )
    }

    setTenantId(profile.tenant_id)
    await hydrateLocalCacheFromSupabase((data) => {
      applyRemoteAppData(data)
    })
    setStoredOrgCode(loadAppData().tenantMeta?.orgCode ?? null)

    const data = loadAppData()
    let owner =
      data.usuarios.find((u) => u.id === profile!.app_user_id && u.ativo) ??
      data.usuarios.find(
        (u) =>
          u.perfil === 'GESTOR' &&
          u.ativo &&
          normalizeEmailKey(u.email ?? '') === normalizeEmailKey(marinhaEmail),
      ) ??
      data.usuarios.find((u) => u.perfil === 'GESTOR' && u.ativo)

    // E-mail livre com perfil GESTOR: não depende de já existir em Cadastros.
    // Recria o owner se o blob/tabela estiver vazio (ex.: migração / primeiro acesso).
    if (!owner) {
      const orgCode = loadAppData().tenantMeta?.orgCode ?? getStoredOrgCode()
      owner = {
        id: profile.app_user_id || `user-owner-${profile.tenant_id}`,
        nome: resolvedDisplayName,
        posto: options?.posto || '',
        graduacao: 'Gestor Geral',
        login: 'gestor',
        email: marinhaEmail,
        perfil: 'GESTOR',
        clinicaId: null,
        ativo: true,
      }
      saveAppData({
        ...data,
        usuarios: [
          ...data.usuarios.filter((u) => u.id !== owner!.id),
          owner,
        ],
        tenantMeta: data.tenantMeta ?? {
          orgCode: orgCode || profile.tenant_id.slice(0, 8).toUpperCase(),
          ownerEmail: marinhaEmail,
          ownerUid: profile.tenant_id,
          createdAt: new Date().toISOString(),
        },
      })
    } else {
      const currentNome = String(owner.nome || '').trim()
      const looksLikeEmailLocal =
        !currentNome ||
        currentNome.toLowerCase() === emailLocal.toLowerCase() ||
        /^\d+$/.test(currentNome)
      const nextPosto = options?.posto || owner.posto || ''
      const shouldUpdateNome =
        looksLikeEmailLocal && resolvedDisplayName && resolvedDisplayName !== currentNome
      const shouldUpdatePosto = Boolean(options?.posto) && options!.posto !== owner.posto
      if (shouldUpdateNome || shouldUpdatePosto) {
        owner = {
          ...owner,
          nome: shouldUpdateNome ? resolvedDisplayName : owner.nome,
          posto: nextPosto,
        }
        saveAppData({
          ...data,
          usuarios: data.usuarios.map((u) => (u.id === owner!.id ? owner! : u)),
        })
      }
    }

    return completePortalLogin('gestor', {
      ...owner,
      nome: resolvedDisplayName || owner.nome,
      posto: options?.posto || owner.posto || '',
    })
  },

  /** Se o e-mail foi liberado em Cadastros pelo gestor, retorna o acesso da Timeline. */
  async getTeamEmailAccess(email: string) {
    if (!isSupabaseDataSource()) return null
    return getEmailAccess(assertMarinhaEmail(email))
  },

  /** Status do e-mail no login (equipe / gestor / não cadastrado). */
  async getLoginEmailStatus(email: string) {
    if (!isSupabaseDataSource()) return { status: 'gestor' as const, gestorEmail: null }
    return fetchLoginEmailStatus(assertMarinhaEmail(email))
  },

  /** Recusa o convite: remove o e-mail do Cadastros do gestor. */
  async declineTeamInvite(email: string) {
    if (!isSupabaseDataSource()) {
      throw new Error('Disponível apenas com autenticação em nuvem (Supabase).')
    }
    const marinhaEmail = assertMarinhaEmail(email)
    return declineTeamEmailInvite(marinhaEmail)
  },

  async loginWithEmailTimeline(
    email: string,
    password?: string,
    expectedPerfil?: UserRole,
  ): Promise<TimelineLoginResult> {
    const marinhaEmail = assertMarinhaEmail(email)

    if (isSupabaseDataSource()) {
      if (!password || password.length < 6) {
        throw new Error('Informe a senha (mínimo 6 caracteres)')
      }

      await assertAccountNotPaused(marinhaEmail)

      const access = await getEmailAccess(marinhaEmail)
      if (!access) {
        throw new Error(
          'E-mail não cadastrado pelo gestor. Peça para liberá-lo na aba Cadastros.',
        )
      }

      if (expectedPerfil && access.perfil !== expectedPerfil) {
        // Validação definitiva ocorre após hidratar o usuário (perfis[]).
      }

      const authSession = await supabaseAuthAdapter.signInWithPassword(marinhaEmail, password)
      return this.completeTimelineSupabaseSession(authSession, access, marinhaEmail, expectedPerfil)
    }

    const user = findLocalUserByEmail(marinhaEmail)
    if (!user) {
      throw new Error('E-mail não cadastrado pelo gestor')
    }

    if (expectedPerfil && !userHasPerfil(user, expectedPerfil)) {
      const labels = userPerfis(user).map((p) => loginPerfilLabel(p)).join(', ')
      throw new Error(
        `Este e-mail está cadastrado como: ${labels}. Não é necessário escolher o tipo — entre só com e-mail e senha.`,
      )
    }

    const activePerfil = expectedPerfil ?? user.perfil
    const portal = portalForPerfil(activePerfil)
    const authUser = await completePortalLogin(portal, user, { activePerfil })
    return {
      authUser,
      portal,
      route: getHomeRouteForPerfil(activePerfil),
    }
  },

  async registerWithEmailTimeline(
    email: string,
    password: string,
    expectedPerfil?: UserRole,
  ): Promise<TimelineLoginResult> {
    const marinhaEmail = assertMarinhaEmail(email)
    if (!isSupabaseDataSource()) {
      throw new Error('O cadastro com senha está disponível apenas com autenticação em nuvem.')
    }
    assertPasswordPolicy(password)

    await assertAccountNotPaused(marinhaEmail)

    const access = await getEmailAccess(marinhaEmail)
    if (!access) {
      throw new Error(
        'E-mail não liberado. Peça ao gestor para cadastrá-lo em Cadastros antes de criar a senha.',
      )
    }

    if (expectedPerfil && access.perfil !== expectedPerfil) {
      // Validação definitiva ocorre após hidratar o usuário (perfis[]).
    }

    // Conta Auth já existia (ex.: exclusão incompleta): entra com a senha informada.
    let authSession: Awaited<ReturnType<typeof supabaseAuthAdapter.signUpWithPassword>>
    try {
      authSession = await supabaseAuthAdapter.signUpWithPassword(marinhaEmail, password)
    } catch (error) {
      const message = error instanceof Error ? error.message.toLowerCase() : ''
      const already =
        message.includes('já possui conta') ||
        message.includes('already registered') ||
        message.includes('already been registered')
      if (!already) throw error
      authSession = await supabaseAuthAdapter.signInWithPassword(marinhaEmail, password)
    }
    return this.completeTimelineSupabaseSession(authSession, access, marinhaEmail, expectedPerfil)
  },

  async completeTimelineSupabaseSession(
    authSession: Awaited<ReturnType<typeof supabaseAuthAdapter.signInWithPassword>>,
    access: NonNullable<Awaited<ReturnType<typeof getEmailAccess>>>,
    marinhaEmail: string,
    expectedPerfil?: UserRole,
  ): Promise<TimelineLoginResult> {
    const existingProfile = await getProfileForCurrentUser()
    if (!existingProfile) {
      const { error } = await getSupabaseClient().from('profiles').insert({
        id: authSession.user.id,
        tenant_id: access.tenant_id,
        app_user_id: access.app_user_id,
        email: marinhaEmail,
        perfil: access.perfil,
      })
      // Perfil já existe (mesmo auth user): segue o login.
      if (error && !/duplicate|unique|already exists/i.test(error.message)) {
        throw error
      }
    }

    setTenantId(access.tenant_id)
    await hydrateLocalCacheFromSupabase((data) => {
      applyRemoteAppData(data)
    })

    const data = loadAppData()
    const emailKey = marinhaEmail.trim().toLowerCase()
    let user =
      data.usuarios.find((item) => item.id === access.app_user_id && item.ativo) ??
      data.usuarios.find(
        (item) => item.email?.trim().toLowerCase() === emailKey && item.ativo,
      )

    // Cadastro excluído (ativo=false) não deve voltar só porque email_access ficou órfão.
    // Nesse caso remove o vínculo residual e exige novo cadastro pelo gestor.
    if (!user) {
      const inactive =
        data.usuarios.find((item) => item.id === access.app_user_id && !item.ativo) ??
        data.usuarios.find(
          (item) => item.email?.trim().toLowerCase() === emailKey && !item.ativo,
        )
      if (inactive) {
        try {
          const { removeEmailAccess } = await import('@/data/persistence/supabaseTenant')
          await removeEmailAccess(emailKey, access.tenant_id)
        } catch {
          try {
            const { declineTeamEmailInvite } = await import('@/data/persistence/supabaseTenant')
            await declineTeamEmailInvite(emailKey)
          } catch {
            // Segue com a mensagem abaixo.
          }
        }
        throw new Error(
          'Este e-mail foi excluído dos Cadastros. Peça ao gestor para cadastrá-lo novamente.',
        )
      }
    }

    // Liberado em email_access = já cadastrado pelo gestor.
    // Recria no AppData se sumiu do blob/tabela (migração / sync enxuto).
    if (!user) {
      const selected = (
        access.perfis.length > 0 ? access.perfis : [access.perfil || 'CLINICA']
      ).map((p) => String(p).toUpperCase()) as UserRole[]
      const { perfil, perfis } = buildUserPerfis(selected, access.perfil as UserRole | undefined)
      user = {
        id: access.app_user_id,
        nome: access.nome?.trim() || marinhaEmail.split('@')[0] || 'Usuário',
        posto: '',
        graduacao: '',
        login: marinhaEmail.split('@')[0] || 'user',
        email: marinhaEmail,
        perfil,
        perfis,
        clinicaId: access.clinica_id,
        ativo: true,
      }
      saveAppData({
        ...data,
        usuarios: [...data.usuarios.filter((item) => item.id !== user!.id), user],
      })
    }

    if (expectedPerfil && !userHasPerfil(user, expectedPerfil)) {
      const labels = userPerfis(user).map((p) => loginPerfilLabel(p)).join(', ')
      throw new Error(
        `Este e-mail está cadastrado como: ${labels}. Não é necessário escolher o tipo — entre só com e-mail e senha.`,
      )
    }

    const activePerfil = expectedPerfil ?? user.perfil
    const portal = portalForPerfil(activePerfil)
    const authUser = await completePortalLogin(portal, user, { activePerfil })
    return {
      authUser,
      portal,
      route: getHomeRouteForPerfil(activePerfil),
    }
  },

  async logout(portal: Portal): Promise<void> {
    if (typeof window !== 'undefined') {
      void fetch('/painel-servidor/api/view-logout', {
        method: 'POST',
        credentials: 'same-origin',
        keepalive: true,
        body: '{}',
      }).catch(() => undefined)
    }
    await delay(null, 100)
    const current = readStoredUser(sessionKey(portal))
    if (isSupabaseDataSource() && current && portal === 'gestor') {
      const codigo =
        auditCodigoFromLogin(current.email || '') ||
        String((current as { codigo?: string }).codigo || '')
      void recordAccessAudit({
        event: 'logout',
        codigo,
        authEmail: current.email || (codigo ? hnmdToAuthEmail(codigo) : ''),
        pessoaNome: current.nome,
        userId: current.id,
        success: true,
        detail: 'Logout gestor',
      })
    }
    setSession(portal, null)
    if (readAdminSession()) {
      writeAdminSession(null)
      writeAdminSetorTeste(null)
      clearPortalSessions()
    }

    // Multi-perfil: limpa sessões irmãs do mesmo usuário.
    if (current) {
      const siblings: Portal[] = ['clinica', 'ordenador', 'financeiro']
      for (const sibling of siblings) {
        if (sibling === portal) continue
        const other = readStoredUser(sessionKey(sibling))
        if (other && other.id === current.id) {
          setSession(sibling, null)
        }
      }
    }

    if (current && userTemCadeiaSolemp(current)) {
      setSession('ordenador', null)
      setSession('financeiro', null)
    }

    const wasImpersonating = Boolean(readImpersonation())
    if (wasImpersonating) {
      writeImpersonation(null)
      this.clearClinicaOrdenadorSessions()
      setSession('gestor', null)
      clearLegacyOpenAccessFlag()
      if (isSupabaseDataSource()) {
        setTenantId(null)
        setStoredOrgCode(null)
        await supabaseAuthAdapter.signOut()
      }
      return
    }

    if (portal === 'gestor') {
      clearLegacyOpenAccessFlag()
    }

    if (!isSupabaseDataSource()) return

    if (portal === 'gestor') {
      setTenantId(null)
      setStoredOrgCode(null)
      await supabaseAuthAdapter.signOut()
      return
    }

    const hasGestor = Boolean(readStoredUser(GESTOR_AUTH_KEY))
    await supabaseAuthAdapter.signOut()
    if (!hasGestor) {
      setTenantId(null)
    }
  },

  getGestorUser(): AuthUser | null {
    return readStoredUser(GESTOR_AUTH_KEY)
  },

  getClinicaUser(): AuthUser | null {
    return readStoredUser(CLINICA_AUTH_KEY)
  },

  getOrdenadorUser(): AuthUser | null {
    return readStoredUser(ORDENADOR_AUTH_KEY)
  },

  getFinanceiroUser(): AuthUser | null {
    const financeiro = readStoredUser(FINANCEIRO_AUTH_KEY)
    if (financeiro) return financeiro
    // Sessão antiga só no ordenador: herda financeiro só com cadeia autorizada.
    const ordenador = readStoredUser(ORDENADOR_AUTH_KEY)
    if (ordenador && userTemCadeiaSolemp(ordenador)) {
      const inherited: AuthUser = { ...ordenador, perfil: 'FINANCEIRO' }
      setSession('financeiro', inherited)
      return inherited
    }
    return null
  },

  getCurrentUser(portal: Portal): AuthUser | null {
    return readStoredUser(sessionKey(portal))
  },

  getDemoMode(): DemoModeState | null {
    return readDemoMode()
  },

  /** Gestor convidado da Demonstração (somente nesta aba; não é sessão real). */
  getDemoGuestUser(): AuthUser | null {
    return readDemoGuest()
  },

  /** Cria o gestor convidado da demo quando não há login de gestor (sem senha). */
  ensureDemoGuestUser(): AuthUser {
    const existing = readDemoGuest()
    if (existing) return existing
    const guest: AuthUser = {
      id: 'demo-guest-gestor',
      nome: 'Demonstração',
      posto: '',
      graduacao: '',
      login: 'demo',
      email: null,
      perfil: 'GESTOR',
      perfis: ['GESTOR'],
      clinicaId: null,
      setorNome: null,
      ativo: true,
      token: `demo-guest-${Date.now()}`,
    }
    sessionStorage.setItem(DEMO_GUEST_KEY, JSON.stringify(guest))
    return guest
  },

  getImpersonation(): ImpersonationState | null {
    return readImpersonation()
  },

  /**
   * Super-admin entra no sistema como o e-mail alvo (gestor ou equipe).
   * Mantém a sessão Auth do super-admin; troca tenant/AppData e sessão de portal.
   */
  async startImpersonation(email: string): Promise<{
    authUser: AuthUser
    portal: Portal
    route: string
  }> {
    const existing = readImpersonation()
    const actor = existing?.returnGestorUser ?? this.getGestorUser()
    if (!actor || !isSuperAdminEmail(actor.email)) {
      throw new Error('Faça login como super administrador para personificar contas')
    }

    const resolved = await resolveImpersonation(email)
    const returnTenantId = existing?.returnTenantId ?? getTenantId()
    const returnOrgCode = existing?.returnOrgCode ?? getStoredOrgCode()

    // Limpa sessões de equipe antes de montar a personificação
    this.clearClinicaOrdenadorSessions()
    writeDemoMode(null)

    const payload = {
      ...generateEmptyTenantData(),
      ...resolved.app_payload,
      tenantMeta: {
        orgCode: resolved.org_code,
        ownerEmail: resolved.owner_email,
        ownerUid: resolved.tenant_id,
        createdAt: resolved.app_payload.tenantMeta?.createdAt ?? new Date().toISOString(),
      },
    }

    setTenantId(resolved.tenant_id)
    setStoredOrgCode(resolved.org_code)
    applyRemoteAppData(payload)

    const data = loadAppData()
    let user =
      data.usuarios.find((u) => u.id === resolved.app_user_id && u.ativo) ??
      data.usuarios.find(
        (u) => u.email?.trim().toLowerCase() === resolved.target_email && u.ativo,
      ) ??
      null

    const resolvedPerfil = (resolved.perfil || user?.perfil || 'CLINICA').toUpperCase() as UserRole

    if (!user && resolved.is_gestor) {
      user =
        data.usuarios.find((u) => u.perfil === 'GESTOR' && u.ativo) ??
        ({
          id: resolved.app_user_id || `user-owner-${resolved.tenant_id}`,
          nome: resolved.nome || resolved.target_email.split('@')[0] || 'Gestor',
          posto: '',
          graduacao: 'Gestor Geral',
          login: 'gestor',
          email: resolved.target_email,
          perfil: 'GESTOR' as UserRole,
          clinicaId: null,
          ativo: true,
        } satisfies User)
    }

    if (!user) {
      user = {
        id: resolved.app_user_id || `user-impersonate-${Date.now()}`,
        nome: resolved.nome || resolved.target_email.split('@')[0] || 'Usuário',
        posto: '',
        graduacao: resolvedPerfil,
        login: resolved.target_email.split('@')[0] || 'user',
        email: resolved.target_email,
        perfil: resolvedPerfil,
        clinicaId: null,
        ativo: true,
      }
    } else if (!resolved.is_gestor && user.perfil !== resolvedPerfil && resolvedPerfil) {
      user = { ...user, perfil: resolvedPerfil, email: resolved.target_email }
    }

    writeImpersonation({
      targetEmail: resolved.target_email,
      tenantId: resolved.tenant_id,
      returnTenantId,
      returnOrgCode,
      returnGestorUser: actor,
    })

    if (resolved.is_gestor || canAccessGestorRoute(user.perfil)) {
      const authUser = await completePortalLogin('gestor', user, { skipReload: true })
      return { authUser, portal: 'gestor', route: '/gestor/dashboard' }
    }

    const portal = portalForPerfil(user.perfil)
    const authUser = await completePortalLogin(portal, user, { skipReload: true })
    // Personificação de equipe: não manter sessão de gestor na UI
    setSession('gestor', null)

    const homeRoute = getHomeRouteForPerfil(user.perfil)
    if (homeRoute === '/login') {
      throw new Error(
        `Perfil "${user.perfil}" do e-mail ${resolved.target_email} não tem portal de acesso definido`,
      )
    }

    return {
      authUser,
      portal,
      route: homeRoute,
    }
  },

  async endImpersonation(): Promise<{ route: string }> {
    const state = readImpersonation()
    if (!state) {
      throw new Error('Nenhuma personificação ativa')
    }

    this.clearClinicaOrdenadorSessions()
    writeImpersonation(null)

    setTenantId(state.returnTenantId)
    setStoredOrgCode(state.returnOrgCode)
    clearAppDataCache()

    if (state.returnTenantId) {
      await hydrateLocalCacheFromSupabase((data) => {
        applyRemoteAppData(data)
      })
    }

    await completePortalLogin('gestor', state.returnGestorUser)
    return { route: '/gestor/dashboard' }
  },

  async startDemoMode(
    _userId: string,
    _tabTitle?: string,
  ): Promise<{ authUser: AuthUser; portal: Portal; route: string; tabTitle?: string }> {
    throw new Error('A demonstração da timeline foi removida do sistema.')
  },

  async startDemoGestorOverview(
    _tabTitle?: string,
  ): Promise<{ authUser: AuthUser; portal: Portal; route: string; tabTitle?: string }> {
    throw new Error('A demonstração da timeline foi removida do sistema.')
  },

  async endDemoMode(): Promise<void> {
    // Apaga o armazenamento local da demonstração (aba Timeline → Demonstração).
    await wipeDemoAppDataStore()
    // Evita que o cache em memória continue com dados da sessão demo.
    clearAppDataCache()
    writeDemoMode(null)
  },

  clearClinicaOrdenadorSessions(): void {
    storageRemove(CLINICA_AUTH_KEY)
    storageRemove(ORDENADOR_AUTH_KEY)
    storageRemove(FINANCEIRO_AUTH_KEY)
  },

  async prepareTimelineEntry(): Promise<void> {
    // Não destruir sessão de personificação do super-admin
    if (readImpersonation()) return

    this.clearClinicaOrdenadorSessions()
    if (isSupabaseDataSource()) {
      await supabaseAuthAdapter.signOut()
    }
  },

  async requestPasswordReset(email: string): Promise<void> {
    const marinhaEmail = assertMarinhaEmail(email)
    if (!isSupabaseDataSource()) {
      throw new Error(
        'A recuperação de senha está disponível apenas com autenticação em nuvem (Supabase).',
      )
    }
    try {
      await supabaseAuthAdapter.resetPasswordForEmail(
        marinhaEmail,
        passwordResetRedirectUrl(),
      )
    } catch (error) {
      // Já vem mapeado pelo adapter; não remapeia de novo.
      const raw = getAuthErrorMessage(error)
      if (raw) throw new Error(raw)
      throw mapSupabaseAuthError(error)
    }
  },

  async completePasswordReset(newPassword: string): Promise<void> {
    if (!isSupabaseDataSource()) {
      throw new Error(
        'A recuperação de senha está disponível apenas com autenticação em nuvem (Supabase).',
      )
    }
    assertPasswordPolicy(newPassword)
    await supabaseAuthAdapter.updatePassword(newPassword)
    await supabaseAuthAdapter.signOut()
  },

  async waitForPasswordRecoverySession() {
    return supabaseAuthAdapter.waitForPasswordRecoverySession()
  },
}
