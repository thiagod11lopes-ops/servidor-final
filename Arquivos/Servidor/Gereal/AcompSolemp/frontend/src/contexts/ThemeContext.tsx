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
import { darkTheme, dashboardTheme, lightTheme } from '@/theme/theme'
import { STORAGE_KEYS, storageGet, storageSet } from '@/storage/indexedDb'

type ThemeMode = 'light' | 'dark'

interface ThemeContextValue {
  mode: ThemeMode
  toggleTheme: () => void
  /** Aparência do Dashboard (fundo floresta) no AcompOPMS */
  dashboardLook: boolean
  setDashboardLook: (enabled: boolean) => void
}

const ThemeContext = createContext<ThemeContextValue | null>(null)

function readInitialMode(): ThemeMode {
  const stored = storageGet(STORAGE_KEYS.THEME)
  if (stored === 'dark') return 'dark'
  return 'light'
}

function readDashboardLook(): boolean {
  return storageGet(STORAGE_KEYS.DASHBOARD_LOOK) === '1'
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [mode, setMode] = useState<ThemeMode>(readInitialMode)
  const [dashboardLook, setDashboardLookState] = useState<boolean>(readDashboardLook)

  useEffect(() => {
    document.documentElement.setAttribute('data-theme', dashboardLook ? 'dark' : mode)
    document.documentElement.setAttribute(
      'data-dashboard-look',
      dashboardLook ? 'on' : 'off',
    )
    const base = import.meta.env.BASE_URL || '/'
    const forest = `${base.endsWith('/') ? base : `${base}/`}bg-forest.jpg`
    if (dashboardLook) {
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
  }, [mode, dashboardLook])

  const toggleTheme = useCallback(() => {
    if (dashboardLook) return
    setMode((prev) => {
      const next = prev === 'light' ? 'dark' : 'light'
      storageSet(STORAGE_KEYS.THEME, next)
      return next
    })
  }, [dashboardLook])

  const setDashboardLook = useCallback((enabled: boolean) => {
    storageSet(STORAGE_KEYS.DASHBOARD_LOOK, enabled ? '1' : '0')
    setDashboardLookState(enabled)
  }, [])

  const value = useMemo(
    () => ({ mode, toggleTheme, dashboardLook, setDashboardLook }),
    [mode, toggleTheme, dashboardLook, setDashboardLook],
  )

  const theme = dashboardLook
    ? dashboardTheme
    : mode === 'light'
      ? lightTheme
      : darkTheme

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
