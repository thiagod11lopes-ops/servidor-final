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

interface ThemeContextValue {
  mode: ThemeMode
  toggleTheme: () => void
  /**
   * True quando o modo escuro está ativo.
   * O modo escuro é a aparência do Dashboard escolhida no login.
   */
  dashboardLook: boolean
  setDashboardLook: (enabled: boolean) => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

/**
 * Modo escuro = aparência do Dashboard (floresta / cards transparentes).
 * Migra a chave legada DASHBOARD_LOOK para THEME.
 */
function readInitialMode(): ThemeMode {
  const lookFlag = storageGet(STORAGE_KEYS.DASHBOARD_LOOK)
  if (lookFlag === '1') {
    storageSet(STORAGE_KEYS.THEME, 'dark')
    return 'dark'
  }
  if (lookFlag === '0') {
    storageSet(STORAGE_KEYS.THEME, 'light')
    return 'light'
  }
  const stored = storageGet(STORAGE_KEYS.THEME)
  if (stored === 'dark') return 'dark'
  return 'light'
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
  const [mode, setMode] = useState<ThemeMode>(readInitialMode)
  const dashboardLook = mode === 'dark'

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', mode)
    document.documentElement.setAttribute(
      'data-dashboard-look',
      dashboardLook ? 'on' : 'off',
    )
    applyForestBackground(dashboardLook)
  }, [mode, dashboardLook])

  const persistMode = useCallback((next: ThemeMode) => {
    storageSet(STORAGE_KEYS.THEME, next)
    storageSet(STORAGE_KEYS.DASHBOARD_LOOK, next === 'dark' ? '1' : '0')
    setMode(next)
  }, [])

  const toggleTheme = useCallback(() => {
    persistMode(mode === 'light' ? 'dark' : 'light')
  }, [mode, persistMode])

  const setDashboardLook = useCallback(
    (enabled: boolean) => {
      persistMode(enabled ? 'dark' : 'light')
    },
    [persistMode],
  )

  const value = useMemo(
    () => ({ mode, toggleTheme, dashboardLook, setDashboardLook }),
    [mode, toggleTheme, dashboardLook, setDashboardLook],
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
