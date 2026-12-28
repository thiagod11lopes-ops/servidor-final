import { useEffect, useState, type CSSProperties, type ReactNode } from 'react'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import { AuthProvider } from '@/contexts/AuthContext'
import { PageTitleProvider } from '@/contexts/PageTitleContext'
import { ThemeProvider } from '@/contexts/ThemeContext'
import { ThemeUserSync } from '@/components/common/ThemeUserSync'
import { AppRoutes } from '@/routes'
import { PortalPagePrefetch } from '@/routes/PortalPagePrefetch'
import { initDataLayer } from '@/data/initDataLayer'
import { authService } from '@/services/authService'
import { initStorage } from '@/storage/indexedDb'
import { useLiveAppDataSync } from '@/hooks/useLiveAppDataSync'
import { usePlanilhaFontZoom } from '@/hooks/usePlanilhaFontZoom'
import { useServerReachable } from '@/hooks/useServerReachable'
import { SistemaForaDoArModal } from '@/components/common/SistemaForaDoArModal'
import { PlanilhasSyncAlert } from '@/components/common/PlanilhasSyncAlert'
import { SyncConflictAlert } from '@/components/common/SyncConflictAlert'
import { NonProductionDataSourceGate } from '@/components/common/NonProductionDataSourceGate'
import { evaluateDataSourceGuard } from '@/config/productionGuard'

const queryClient = new QueryClient({
  defaultOptions: {
    queries: {
      staleTime: 30_000,
      refetchOnWindowFocus: false,
      refetchOnMount: false,
      retry: 1,
    },
  },
})

const bootstrapStyle: CSSProperties = {
  minHeight: '100vh',
  display: 'flex',
  flexDirection: 'column',
  alignItems: 'center',
  justifyContent: 'center',
  gap: 12,
  fontFamily: 'system-ui, sans-serif',
  color: '#555',
}

function LiveAppDataBridge() {
  useLiveAppDataSync()
  return null
}

function PlanilhaFontZoomBridge() {
  usePlanilhaFontZoom()
  return null
}

function NetworkGate({ children }: { children: ReactNode }) {
  const { reachable, checking, recheck } = useServerReachable()
  return (
    <>
      {children}
      <PlanilhasSyncAlert />
      <SyncConflictAlert />
      <SistemaForaDoArModal
        open={!reachable}
        checking={checking && !reachable}
        onRetry={recheck}
      />
    </>
  )
}

function App() {
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false

    async function bootstrap() {
      try {
        await initStorage()
        await initDataLayer()
        authService.bootstrap()
        const guard = evaluateDataSourceGuard()
        if (guard.level === 'block') {
          console.error('[AcompOPMS] DataSource bloqueado:', guard.title, guard.details)
        } else if (guard.level === 'warn') {
          console.warn('[AcompOPMS] DataSource não produtivo:', guard.title, guard.message)
        }
        if (!cancelled) setReady(true)
      } catch (e) {
        if (!cancelled) {
          const message =
            e instanceof Error
              ? e.message
              : typeof e === 'object' && e && 'message' in e
                ? String((e as { message: unknown }).message)
                : 'Falha ao iniciar o armazenamento'
          console.error('[AcompOPMS] Bootstrap falhou:', e)
          setError(message)
        }
      }
    }

    void bootstrap()
    return () => {
      cancelled = true
    }
  }, [])

  if (error) {
    return (
      <div style={{ ...bootstrapStyle, color: '#c62828' }}>
        {error}
      </div>
    )
  }

  if (!ready) {
    return <div style={bootstrapStyle}>Carregando dados...</div>
  }

  return (
    <QueryClientProvider client={queryClient}>
      <ThemeProvider>
        <AuthProvider>
          <ThemeUserSync />
          <PageTitleProvider>
            <NonProductionDataSourceGate>
              <NetworkGate>
                <LiveAppDataBridge />
                <PlanilhaFontZoomBridge />
                <PortalPagePrefetch />
                <AppRoutes />
              </NetworkGate>
            </NonProductionDataSourceGate>
          </PageTitleProvider>
        </AuthProvider>
      </ThemeProvider>
    </QueryClientProvider>
  )
}

export default App
