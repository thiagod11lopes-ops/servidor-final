import { lazy, Suspense } from 'react'
import { BrowserRouter, Navigate, Outlet, Route, Routes } from 'react-router-dom'
import { MainLayout } from '@/layouts/MainLayout'
import { ClinicaLayout } from '@/layouts/ClinicaLayout'
import { AuthLayout } from '@/layouts/AuthLayout'
import { GestorProtectedRoute, ClinicaProtectedRoute, OrdenadorProtectedRoute, FinanceiroProtectedRoute, GuestRoute } from '@/routes/PortalRoutes'
import { GestorDemoShell } from '@/routes/GestorDemoShell'
import { OrdenadorLayout } from '@/layouts/OrdenadorLayout'
import { FinanceiroLayout } from '@/layouts/FinanceiroLayout'
import { LoadingSpinner } from '@/components/common/LoadingSpinner'
import { RouteErrorBoundary } from '@/components/common/RouteErrorBoundary'
import { PasswordRecoveryGate } from '@/components/auth/PasswordRecoveryGate'
import { useAuth } from '@/contexts/AuthContext'
import { looksLikePasswordRecoveryUrl } from '@/utils/email'

function HomeRedirect() {
  const { gestorUser, clinicaUser, ordenadorUser, financeiroUser } = useAuth()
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
  if (financeiroUser) return <Navigate to="/financeiro/pagamentos" replace />
  if (ordenadorUser) return <Navigate to="/ordenador/timelines" replace />
  if (clinicaUser) return <Navigate to="/clinica/timelines" replace />
  return <Navigate to="/login" replace />
}

const LoginGestorPage = lazy(() => import('@/pages/LoginGestorPage'))
const ResetPasswordPage = lazy(() => import('@/pages/ResetPasswordPage'))
const DashboardPage = lazy(() => import('@/pages/DashboardPage'))
const ProcessosPage = lazy(() => import('@/pages/ProcessosPage'))
const ProcessoDetailPage = lazy(() => import('@/pages/ProcessoDetailPage'))
const CadastrosPage = lazy(() => import('@/pages/CadastrosPage'))
const ConfiguracaoPage = lazy(() => import('@/pages/ConfiguracaoPage'))
const RelatoriosPage = lazy(() => import('@/pages/RelatoriosPage'))
const GestorReversoesPage = lazy(() => import('@/pages/GestorReversoesPage'))
const GestorTimelinesPage = lazy(() => import('@/pages/GestorTimelinesPage'))
const GestorArquivadosPage = lazy(() => import('@/pages/GestorArquivadosPage'))
const ConfigurarPrazosPage = lazy(() => import('@/pages/ConfigurarPrazosPage'))
const GestorBalancoPage = lazy(() => import('@/pages/GestorBalancoPage'))
const DemoEntryPage = lazy(() => import('@/pages/gestor/DemoEntryPage'))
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
        <Route path={base} element={<Navigate to={`${base}/pagamentos`} replace />} />
      ) : null}
      <Route path={`${base}/dashboard`} element={<LazyPage><DashboardPage /></LazyPage>} />
      <Route path={`${base}/pagamentos`} element={<LazyPage><FinanceiroPagamentosPage /></LazyPage>} />
      <Route path={`${base}/pagamentos/:id`} element={<LazyPage><FinanceiroPagamentoDetailPage /></LazyPage>} />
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

        {/* Compatível: porta antiga da Timeline redireciona ao login unificado */}
        <Route path="/clinica/timeline" element={<Navigate to="/login" replace />} />
        <Route path="/clinica/timeline/" element={<Navigate to="/login" replace />} />

        {/* Portal do Gestor — acesso total */}
        <Route
          element={
            <GestorProtectedRoute>
              <MainLayout />
            </GestorProtectedRoute>
          }
        >
          {gestorPortalRoutes('/gestor')}
          <Route
            path="/gestor/emails-cadastrados"
            element={<Navigate to="/gestor/dashboard" replace />}
          />
        </Route>

        {/* Demonstração da Timeline — abre em nova aba (mesmas rotas dos portais, sob /gestor/demo) */}
        <Route
          element={
            <GestorProtectedRoute>
              <Outlet />
            </GestorProtectedRoute>
          }
        >
          <Route
            path="/gestor/demo/entrar"
            element={
              <LazyPage>
                <DemoEntryPage />
              </LazyPage>
            }
          />
          <Route element={<GestorDemoShell />}>
            <Route
              element={
                <ClinicaProtectedRoute>
                  <ClinicaLayout />
                </ClinicaProtectedRoute>
              }
            >
              {clinicaPortalRoutes('/gestor/demo/clinica', false)}
            </Route>

            <Route
              element={
                <OrdenadorProtectedRoute>
                  <OrdenadorLayout />
                </OrdenadorProtectedRoute>
              }
            >
              {ordenadorPortalRoutes('/gestor/demo/ordenador', false)}
            </Route>

            <Route
              element={
                <FinanceiroProtectedRoute>
                  <FinanceiroLayout />
                </FinanceiroProtectedRoute>
              }
            >
              {financeiroPortalRoutes('/gestor/demo/financeiro', false)}
            </Route>

            <Route element={<MainLayout />}>{gestorPortalRoutes('/gestor/demo/gestor')}</Route>
          </Route>
        </Route>

        {/* Portal da Clínica — somente pedidos próprios */}
        <Route
          element={
            <ClinicaProtectedRoute>
              <ClinicaLayout />
            </ClinicaProtectedRoute>
          }
        >
          {clinicaPortalRoutes('/clinica', true)}
        </Route>

        {/* Portal do Ordenador de Despesa */}
        <Route
          element={
            <OrdenadorProtectedRoute>
              <OrdenadorLayout />
            </OrdenadorProtectedRoute>
          }
        >
          {ordenadorPortalRoutes('/ordenador', true)}
        </Route>

        {/* Portal do Financeiro */}
        <Route
          element={
            <FinanceiroProtectedRoute>
              <FinanceiroLayout />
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
    </BrowserRouter>
  )
}