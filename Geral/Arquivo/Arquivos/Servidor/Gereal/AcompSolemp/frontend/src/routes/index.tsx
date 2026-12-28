import { Suspense } from 'react'
import { lazyWithRetry as lazy } from '@/routes/lazyWithRetry'
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom'
import { AuthLayout } from '@/layouts/AuthLayout'
import { GestorProtectedRoute, AdminServidorRoute, ClinicaProtectedRoute, OrdenadorProtectedRoute, FinanceiroProtectedRoute, GuestRoute } from '@/routes/PortalRoutes'
import { LoadingSpinner } from '@/components/common/LoadingSpinner'
import { RouteErrorBoundary } from '@/components/common/RouteErrorBoundary'
import { PasswordRecoveryGate } from '@/components/auth/PasswordRecoveryGate'
import { useAuth } from '@/contexts/AuthContext'
import { AdminTesteBanner } from '@/components/common/AdminTesteBanner'
import { looksLikePasswordRecoveryUrl } from '@/utils/email'

function HomeRedirect() {
  const { gestorUser, clinicaUser, ordenadorUser, financeiroUser, adminTeste } = useAuth()
  // Encaminha o link do e-mail de recuperação preservando token (hash/query).
  if (looksLikePasswordRecoveryUrl()) {
    return (
      <Navigate
        to={{
          pathname: '/redefinir-senha',
          search: typeof window !== 'undefined' ? window.location.search : '',
          hash: typeof window !== 'undefined' ? window.location.hash : '',
        }}
        replace
      />
    )
  }
  if (gestorUser) return <Navigate to="/gestor/dashboard" replace />
  if (financeiroUser) return <Navigate to="/financeiro/timelines?etapa=DIV_MAT_FINANCAS" replace />
  if (ordenadorUser) return <Navigate to="/ordenador/timelines" replace />
  if (clinicaUser) return <Navigate to="/clinica/timelines" replace />
  if (adminTeste) return <Navigate to="/admin/setores" replace />
  return <Navigate to="/login" replace />
}

const LoginGestorPage = lazy(() => import('@/pages/LoginGestorPage'))
const AdminSetoresPage = lazy(() => import('@/pages/AdminSetoresPage'))
const AdminTecnologiaPage = lazy(() => import('@/pages/AdminTecnologiaPage'))
const ResetPasswordPage = lazy(() => import('@/pages/ResetPasswordPage'))
const MainLayout = lazy(() =>
  import('@/layouts/MainLayout').then((mod) => ({ default: mod.MainLayout })),
)
const ClinicaLayout = lazy(() =>
  import('@/layouts/ClinicaLayout').then((mod) => ({ default: mod.ClinicaLayout })),
)
const OrdenadorLayout = lazy(() =>
  import('@/layouts/OrdenadorLayout').then((mod) => ({ default: mod.OrdenadorLayout })),
)
const FinanceiroLayout = lazy(() =>
  import('@/layouts/FinanceiroLayout').then((mod) => ({ default: mod.FinanceiroLayout })),
)
const DashboardPage = lazy(() => import('@/pages/DashboardPage'))
const ProcessosPage = lazy(() => import('@/pages/ProcessosPage'))
const ProcessoDetailPage = lazy(() => import('@/pages/ProcessoDetailPage'))
const CadastrosPage = lazy(() => import('@/pages/CadastrosPage'))
const ConfiguracaoPage = lazy(() => import('@/pages/ConfiguracaoPage'))
const GestorServidorPage = lazy(() => import('@/pages/GestorServidorPage'))
const RelatoriosPage = lazy(() => import('@/pages/RelatoriosPage'))
const GestorReversoesPage = lazy(() => import('@/pages/GestorReversoesPage'))
const GestorTimelinesPage = lazy(() => import('@/pages/GestorTimelinesPage'))
const GestorArquivadosPage = lazy(() => import('@/pages/GestorArquivadosPage'))
const ConfigurarPrazosPage = lazy(() => import('@/pages/ConfigurarPrazosPage'))
const GestorBalancoPage = lazy(() => import('@/pages/GestorBalancoPage'))
const ClinicaDashboardPage = lazy(() => import('@/pages/clinica/ClinicaDashboardPage'))
const ClinicaPedidosPage = lazy(() => import('@/pages/clinica/ClinicaPedidosPage'))
const ClinicaNovoPedidoPage = lazy(() => import('@/pages/clinica/ClinicaNovoPedidoPage'))
const ClinicaBalancoGeralPage = lazy(() => import('@/pages/clinica/ClinicaBalancoGeralPage'))
const ClinicaTimelinePage = lazy(() => import('@/pages/clinica/ClinicaTimelinePage'))
const ClinicaTimelineDetailPage = lazy(() => import('@/pages/clinica/ClinicaTimelineDetailPage'))
const ClinicaPedidoDetailPage = lazy(() => import('@/pages/clinica/ClinicaPedidoDetailPage'))
const OrdenadorTimelinesPage = lazy(() => import('@/pages/ordenador/OrdenadorTimelinesPage'))
const OrdenadorTimelineDetailPage = lazy(() => import('@/pages/ordenador/OrdenadorTimelineDetailPage'))
const GestorTimelineDetailPage = lazy(() => import('@/pages/GestorTimelineDetailPage'))
const OrdenadorArquivadosPage = lazy(() => import('@/pages/ordenador/OrdenadorArquivadosPage'))
const FinanceiroArquivadosPage = lazy(() => import('@/pages/financeiro/FinanceiroArquivadosPage'))
const FinanceiroAguardandoEmpenhoPage = lazy(
  () => import('@/pages/financeiro/FinanceiroAguardandoEmpenhoPage'),
)
const FinanceiroPagamentosPage = lazy(() => import('@/pages/financeiro/FinanceiroPagamentosPage'))
const FinanceiroPagamentoDetailPage = lazy(() => import('@/pages/financeiro/FinanceiroPagamentoDetailPage'))
const ChatPage = lazy(() => import('@/pages/ChatPage'))

function LazyPage({ children }: { children: React.ReactNode }) {
  return (
    <RouteErrorBoundary>
      <Suspense fallback={<LoadingSpinner />}>{children}</Suspense>
    </RouteErrorBoundary>
  )
}

/** Rotas de cada portal: a mesma definição serve o portal real e o demo (`/gestor/demo/<portal>`). */
function gestorPortalRoutes(base: string) {
  return (
    <>
      <Route path={base} element={<Navigate to={`${base}/dashboard`} replace />} />
      <Route path={`${base}/dashboard`} element={<LazyPage><DashboardPage /></LazyPage>} />
      <Route path={`${base}/processos`} element={<LazyPage><ProcessosPage /></LazyPage>} />
      <Route path={`${base}/processos/:id`} element={<LazyPage><ProcessoDetailPage /></LazyPage>} />
      <Route path={`${base}/cadastros`} element={<LazyPage><CadastrosPage /></LazyPage>} />
      <Route path={`${base}/workflow`} element={<Navigate to={`${base}/dashboard`} replace />} />
      <Route path={`${base}/relatorios`} element={<LazyPage><RelatoriosPage /></LazyPage>} />
      <Route path={`${base}/configuracao`} element={<LazyPage><ConfiguracaoPage /></LazyPage>} />
      <Route path={`${base}/reversoes`} element={<LazyPage><GestorReversoesPage /></LazyPage>} />
      <Route path={`${base}/timeline`} element={<LazyPage><GestorTimelinesPage /></LazyPage>} />
      <Route path={`${base}/timeline/:id`} element={<LazyPage><GestorTimelineDetailPage /></LazyPage>} />
      <Route path={`${base}/arquivados`} element={<LazyPage><GestorArquivadosPage /></LazyPage>} />
      <Route path={`${base}/prazos`} element={<LazyPage><ConfigurarPrazosPage /></LazyPage>} />
      <Route path={`${base}/balanco`} element={<LazyPage><GestorBalancoPage /></LazyPage>} />
      <Route path={`${base}/bate-papo`} element={<LazyPage><ChatPage /></LazyPage>} />
    </>
  )
}

function clinicaPortalRoutes(base: string, indexRedirect: boolean) {
  return (
    <>
      {indexRedirect ? (
        <Route path={base} element={<Navigate to={`${base}/dashboard`} replace />} />
      ) : null}
      <Route path={`${base}/dashboard`} element={<LazyPage><ClinicaDashboardPage /></LazyPage>} />
      <Route path={`${base}/planilhas`} element={<LazyPage><ClinicaNovoPedidoPage /></LazyPage>} />
      <Route path={`${base}/timelines`} element={<LazyPage><ClinicaTimelinePage /></LazyPage>} />
      <Route path={`${base}/pedidos`} element={<LazyPage><ClinicaPedidosPage /></LazyPage>} />
      <Route path={`${base}/pedidos/novo`} element={<LazyPage><ClinicaNovoPedidoPage /></LazyPage>} />
      <Route path={`${base}/balanco`} element={<LazyPage><ClinicaBalancoGeralPage /></LazyPage>} />
      <Route path={`${base}/timeline/:id`} element={<LazyPage><ClinicaTimelineDetailPage /></LazyPage>} />
      <Route path={`${base}/pedidos/:id`} element={<LazyPage><ClinicaPedidoDetailPage /></LazyPage>} />
      <Route path={`${base}/bate-papo`} element={<LazyPage><ChatPage /></LazyPage>} />
    </>
  )
}

function ordenadorPortalRoutes(base: string, indexRedirect: boolean) {
  return (
    <>
      {indexRedirect ? (
        <Route path={base} element={<Navigate to={`${base}/timelines`} replace />} />
      ) : null}
      <Route path={`${base}/dashboard`} element={<LazyPage><DashboardPage /></LazyPage>} />
      <Route path={`${base}/timelines`} element={<LazyPage><OrdenadorTimelinesPage /></LazyPage>} />
      <Route path={`${base}/timelines/:id`} element={<LazyPage><OrdenadorTimelineDetailPage /></LazyPage>} />
      <Route path={`${base}/balanco`} element={<LazyPage><GestorBalancoPage /></LazyPage>} />
      <Route path={`${base}/arquivados`} element={<LazyPage><OrdenadorArquivadosPage /></LazyPage>} />
      <Route path={`${base}/bate-papo`} element={<LazyPage><ChatPage /></LazyPage>} />
    </>
  )
}

function financeiroPortalRoutes(base: string, indexRedirect: boolean) {
  return (
    <>
      {indexRedirect ? (
        <Route path={base} element={<Navigate to={`${base}/timelines?etapa=DIV_MAT_FINANCAS`} replace />} />
      ) : null}
      <Route path={`${base}/dashboard`} element={<LazyPage><DashboardPage /></LazyPage>} />
      <Route path={`${base}/pagamentos`} element={<LazyPage><FinanceiroPagamentosPage /></LazyPage>} />
      <Route path={`${base}/pagamentos/:id`} element={<LazyPage><FinanceiroPagamentoDetailPage /></LazyPage>} />
      <Route path={`${base}/timelines`} element={<LazyPage><OrdenadorTimelinesPage /></LazyPage>} />
      <Route path={`${base}/timelines/:id`} element={<LazyPage><OrdenadorTimelineDetailPage /></LazyPage>} />
      <Route path={`${base}/aguardando-empenho`} element={<LazyPage><FinanceiroAguardandoEmpenhoPage /></LazyPage>} />
      <Route path={`${base}/balanco`} element={<LazyPage><GestorBalancoPage /></LazyPage>} />
      <Route path={`${base}/arquivados`} element={<LazyPage><FinanceiroArquivadosPage /></LazyPage>} />
      <Route path={`${base}/bate-papo`} element={<LazyPage><ChatPage /></LazyPage>} />
    </>
  )
}

export function AppRoutes() {
  const basename = import.meta.env.BASE_URL.replace(/\/$/, '') || undefined

  return (
    <BrowserRouter basename={basename}>
      <PasswordRecoveryGate />
      <Routes>
        <Route path="/" element={<HomeRedirect />} />

        <Route element={<AuthLayout />}>
          <Route
            path="/login"
            element={
              <GuestRoute>
                <LazyPage>
                  <LoginGestorPage />
                </LazyPage>
              </GuestRoute>
            }
          />
          <Route
            path="/admin/setores"
            element={
              <LazyPage>
                <AdminSetoresPage />
              </LazyPage>
            }
          />
          <Route
            path="/redefinir-senha"
            element={
              <LazyPage>
                <ResetPasswordPage />
              </LazyPage>
            }
          />
          <Route
            path="/clinica/login"
            element={<Navigate to="/login" replace />}
          />
          <Route
            path="/ordenador/login"
            element={<Navigate to="/login" replace />}
          />
          <Route
            path="/financeiro/login"
            element={<Navigate to="/login" replace />}
          />
        </Route>

        <Route
          path="/admin/tecnologia"
          element={
            <LazyPage>
              <AdminTecnologiaPage />
            </LazyPage>
          }
        />

        {/* Compatível: porta antiga da Timeline redireciona ao login unificado */}
        <Route path="/clinica/timeline" element={<Navigate to="/login" replace />} />
        <Route path="/clinica/timeline/" element={<Navigate to="/login" replace />} />

        <Route
          path="/gestor/servidor"
          element={
            <AdminServidorRoute>
              <LazyPage>
                <GestorServidorPage />
              </LazyPage>
            </AdminServidorRoute>
          }
        />

        {/* Portal do Gestor — acesso total */}
        <Route
          element={
            <GestorProtectedRoute>
              <LazyPage>
                <MainLayout />
              </LazyPage>
            </GestorProtectedRoute>
          }
        >
          {gestorPortalRoutes('/gestor')}
          <Route
            path="/gestor/emails-cadastrados"
            element={<Navigate to="/gestor/dashboard" replace />}
          />
        </Route>

        <Route path="/gestor/demo" element={<Navigate to="/" replace />} />
        <Route path="/gestor/demo/*" element={<Navigate to="/" replace />} />

        {/* Portal da Clínica — somente pedidos próprios */}
        <Route
          element={
            <ClinicaProtectedRoute>
              <LazyPage>
                <ClinicaLayout />
              </LazyPage>
            </ClinicaProtectedRoute>
          }
        >
          {clinicaPortalRoutes('/clinica', true)}
        </Route>

        {/* Portal do Ordenador de Despesa */}
        <Route
          element={
            <OrdenadorProtectedRoute>
              <LazyPage>
                <OrdenadorLayout />
              </LazyPage>
            </OrdenadorProtectedRoute>
          }
        >
          {ordenadorPortalRoutes('/ordenador', true)}
        </Route>

        {/* Portal do Financeiro */}
        <Route
          element={
            <FinanceiroProtectedRoute>
              <LazyPage>
                <FinanceiroLayout />
              </LazyPage>
            </FinanceiroProtectedRoute>
          }
        >
          {financeiroPortalRoutes('/financeiro', true)}
        </Route>

        {/* Rotas legadas */}
        <Route path="/dashboard" element={<Navigate to="/gestor/dashboard" replace />} />
        <Route path="/processos" element={<Navigate to="/gestor/processos" replace />} />
        <Route path="/processos/:id" element={<Navigate to="/gestor/processos" replace />} />
        <Route path="/cadastros" element={<Navigate to="/gestor/cadastros" replace />} />
        <Route path="/workflow" element={<Navigate to="/gestor/dashboard" replace />} />
        <Route path="/configuracao" element={<Navigate to="/gestor/dashboard" replace />} />

        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <AdminTesteBanner />
    </BrowserRouter>
  )
}