import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
  type ReactNode,
} from 'react'
import { ThemeProvider as MuiThemeProvider, CssBaseline } from '@mui/material'
import { dashboardTheme, lightTheme } from '@/theme/theme'
import { STORAGE_KEYS, storageGet, storageSet } from '@/storage/indexedDb'

type ThemeMode = 'light' | 'dark'

const GUEST_THEME_KEY = '__guest__'

interface ThemeContextValue {
  mode: ThemeMode
  toggleTheme: () => void
  /**
   * True quando o modo escuro está ativo.
   * O modo escuro é a aparência do Dashboard.
   */
  dashboardLook: boolean
  setDashboardLook: (enabled: boolean) => void
  /** Associa a preferência de tema ao usuário atual (ou convidado no login). */
  bindThemeUser: (userKey: string | null) => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

function readLegacyMode(): ThemeMode {
  const lookFlag = storageGet(STORAGE_KEYS.DASHBOARD_LOOK)
  if (lookFlag === '1') return 'dark'
  if (lookFlag === '0') return 'light'
  const stored = storageGet(STORAGE_KEYS.THEME)
  if (stored === 'dark') return 'dark'
  return 'light'
}

function readThemeMap(): Record<string, ThemeMode> {
  try {
    const raw = storageGet(STORAGE_KEYS.THEME_BY_USER)
    if (raw) {
      const parsed = JSON.parse(raw) as Record<string, unknown>
      if (parsed && typeof parsed === 'object') {
        const out: Record<string, ThemeMode> = {}
        for (const [key, value] of Object.entries(parsed)) {
          if (value === 'dark' || value === 'light') out[key] = value
        }
        if (Object.keys(out).length > 0) return out
      }
    }
  } catch {
    // ignora mapa inválido
  }
  return { [GUEST_THEME_KEY]: readLegacyMode() }
}

function writeThemeMap(map: Record<string, ThemeMode>) {
  storageSet(STORAGE_KEYS.THEME_BY_USER, JSON.stringify(map))
}

function normalizeUserKey(raw: string | null | undefined): string {
  const key = String(raw || '').trim().toLowerCase()
  return key || GUEST_THEME_KEY
}

function applyForestBackground(enabled: boolean) {
  const base = import.meta.env.BASE_URL || '/'
  const forest = `${base.endsWith('/') ? base : `${base}/`}bg-forest.jpg`
  if (enabled) {
    document.body.style.backgroundImage = `linear-gradient(180deg, rgba(4, 12, 9, 0.72), rgba(4, 12, 9, 0.82)), url(${forest})`
    document.body.style.backgroundSize = 'cover'
    document.body.style.backgroundPosition = 'center'
    document.body.style.backgroundRepeat = 'no-repeat'
    document.body.style.backgroundAttachment = 'fixed'
  } else {
    document.body.style.backgroundImage = ''
    document.body.style.backgroundSize = ''
    document.body.style.backgroundPosition = ''
    document.body.style.backgroundRepeat = ''
    document.body.style.backgroundAttachment = ''
  }
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [themeMap, setThemeMap] = useState<Record<string, ThemeMode>>(readThemeMap)
  const [userKey, setUserKey] = useState<string>(GUEST_THEME_KEY)
  const mode: ThemeMode = themeMap[userKey] ?? themeMap[GUEST_THEME_KEY] ?? 'light'
  const dashboardLook = mode === 'dark'

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', mode)
    document.documentElement.setAttribute(
      'data-dashboard-look',
      dashboardLook ? 'on' : 'off',
    )
    applyForestBackground(dashboardLook)
  }, [mode, dashboardLook])

  const persistModeForUser = useCallback((key: string, next: ThemeMode) => {
    setThemeMap((prev) => {
      const updated = { ...prev, [key]: next }
      writeThemeMap(updated)
      // Mantém chaves legadas alinhadas ao usuário ativo (compatibilidade).
      storageSet(STORAGE_KEYS.THEME, next)
      storageSet(STORAGE_KEYS.DASHBOARD_LOOK, next === 'dark' ? '1' : '0')
      return updated
    })
  }, [])

  const bindThemeUser = useCallback((nextUserKey: string | null) => {
    setUserKey(normalizeUserKey(nextUserKey))
  }, [])

  const toggleTheme = useCallback(() => {
    const next: ThemeMode = mode === 'light' ? 'dark' : 'light'
    persistModeForUser(userKey, next)
  }, [mode, persistModeForUser, userKey])

  const setDashboardLook = useCallback(
    (enabled: boolean) => {
      persistModeForUser(userKey, enabled ? 'dark' : 'light')
    },
    [persistModeForUser, userKey],
  )

  const value = useMemo(
    () => ({ mode, toggleTheme, dashboardLook, setDashboardLook, bindThemeUser }),
    [mode, toggleTheme, dashboardLook, setDashboardLook, bindThemeUser],
  )

  const theme = dashboardLook ? dashboardTheme : lightTheme

  return (
    <ThemeContext.Provider value={value}>
      <MuiThemeProvider theme={theme}>
        <CssBaseline />
        {children}
      </MuiThemeProvider>
    </ThemeContext.Provider>
  )
}

export function useThemeMode() {
  const context = useContext(ThemeContext)
  if (!context) throw new Error('useThemeMode must be within ThemeProvider')
  return context
}

/** Chave estável para preferência de tema por usuário. */
export function themePreferenceKey(user: {
  id?: string | null
  login?: string | null
  email?: string | null
} | null): string | null {
  if (!user) return null
  const login = String(user.login || '').trim()
  if (login) return login.toLowerCase()
  const email = String(user.email || '').trim()
  if (email) return email.toLowerCase()
  const id = String(user.id || '').trim()
  return id || null
}
