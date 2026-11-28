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
const RelatoriosPage = lazy(() => import('@/pages/RelatoriosPage'))
const GestorReversoesPage = lazy(() => import('@/pages/GestorReversoesPage'))
const GestorTimelinesPage = lazy(() => import('@/pages/GestorTimelinesPage'))
const GestorArquivadosPage = lazy(() => import('@/pages/GestorArquivadosPage'))
const ConfigurarPrazosPage = lazy(() => import('@/pages/ConfigurarPrazosPage'))
const GestorBalancoPage = lazy(() => import('@/pages/GestorBalancoPage'))
const DemoEntryPage = lazy(() => import('@/pages/gestor/DemoEntryPage'))
const ConfiguracaoPage = lazy(() => import('@/pages/ConfiguracaoPage'))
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
          <Route path="/gestor" element={<Navigate to="/gestor/dashboard" replace />} />
          <Route path="/gestor/dashboard" element={<LazyPage><DashboardPage /></LazyPage>} />
          <Route path="/gestor/processos" element={<LazyPage><ProcessosPage /></LazyPage>} />
          <Route path="/gestor/processos/:id" element={<LazyPage><ProcessoDetailPage /></LazyPage>} />
          <Route path="/gestor/cadastros" element={<LazyPage><CadastrosPage /></LazyPage>} />
          <Route path="/gestor/workflow" element={<Navigate to="/gestor/dashboard" replace />} />
          <Route path="/gestor/relatorios" element={<LazyPage><RelatoriosPage /></LazyPage>} />
          <Route path="/gestor/configuracao" element={<LazyPage><ConfiguracaoPage /></LazyPage>} />
          <Route path="/gestor/reversoes" element={<LazyPage><GestorReversoesPage /></LazyPage>} />
          <Route path="/gestor/timeline" element={<LazyPage><GestorTimelinesPage /></LazyPage>} />
          <Route path="/gestor/timeline/:id" element={<LazyPage><GestorTimelineDetailPage /></LazyPage>} />
          <Route path="/gestor/arquivados" element={<LazyPage><GestorArquivadosPage /></LazyPage>} />
          <Route
            path="/gestor/emails-cadastrados"
            element={<Navigate to="/gestor/dashboard" replace />}
          />
          <Route path="/gestor/prazos" element={<LazyPage><ConfigurarPrazosPage /></LazyPage>} />
          <Route path="/gestor/balanco" element={<LazyPage><GestorBalancoPage /></LazyPage>} />
          <Route path="/gestor/bate-papo" element={<LazyPage><ChatPage /></LazyPage>} />
        </Route>

        {/* Demonstração da Timeline — abre em nova aba */}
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
            <Route path="/gestor/demo/clinica/dashboard" element={<LazyPage><ClinicaDashboardPage /></LazyPage>} />
            <Route path="/gestor/demo/clinica/planilhas" element={<LazyPage><ClinicaNovoPedidoPage /></LazyPage>} />
            <Route path="/gestor/demo/clinica/timelines" element={<LazyPage><ClinicaTimelinePage /></LazyPage>} />
            <Route path="/gestor/demo/clinica/pedidos" element={<LazyPage><ClinicaPedidosPage /></LazyPage>} />
            <Route path="/gestor/demo/clinica/pedidos/novo" element={<LazyPage><ClinicaNovoPedidoPage /></LazyPage>} />
            <Route path="/gestor/demo/clinica/balanco" element={<LazyPage><ClinicaBalancoGeralPage /></LazyPage>} />
            <Route path="/gestor/demo/clinica/timeline/:id" element={<LazyPage><ClinicaTimelineDetailPage /></LazyPage>} />
            <Route path="/gestor/demo/clinica/pedidos/:id" element={<LazyPage><ClinicaPedidoDetailPage /></LazyPage>} />
            <Route path="/gestor/demo/clinica/bate-papo" element={<LazyPage><ChatPage /></LazyPage>} />
          </Route>

          <Route
            element={
              <OrdenadorProtectedRoute>
                <OrdenadorLayout />
              </OrdenadorProtectedRoute>
            }
          >
            <Route path="/gestor/demo/ordenador/dashboard" element={<LazyPage><DashboardPage /></LazyPage>} />
            <Route path="/gestor/demo/ordenador/timelines" element={<LazyPage><OrdenadorTimelinesPage /></LazyPage>} />
            <Route path="/gestor/demo/ordenador/timelines/:id" element={<LazyPage><OrdenadorTimelineDetailPage /></LazyPage>} />
            <Route path="/gestor/demo/ordenador/balanco" element={<LazyPage><GestorBalancoPage /></LazyPage>} />
            <Route path="/gestor/demo/ordenador/arquivados" element={<LazyPage><OrdenadorArquivadosPage /></LazyPage>} />
            <Route path="/gestor/demo/ordenador/bate-papo" element={<LazyPage><ChatPage /></LazyPage>} />
          </Route>

          <Route
            element={
              <FinanceiroProtectedRoute>
                <FinanceiroLayout />
              </FinanceiroProtectedRoute>
            }
          >
            <Route path="/gestor/demo/financeiro/dashboard" element={<LazyPage><DashboardPage /></LazyPage>} />
            <Route path="/gestor/demo/financeiro/pagamentos" element={<LazyPage><FinanceiroPagamentosPage /></LazyPage>} />
            <Route path="/gestor/demo/financeiro/pagamentos/:id" element={<LazyPage><FinanceiroPagamentoDetailPage /></LazyPage>} />
            <Route path="/gestor/demo/financeiro/aguardando-empenho" element={<LazyPage><FinanceiroAguardandoEmpenhoPage /></LazyPage>} />
            <Route path="/gestor/demo/financeiro/balanco" element={<LazyPage><GestorBalancoPage /></LazyPage>} />
            <Route path="/gestor/demo/financeiro/arquivados" element={<LazyPage><FinanceiroArquivadosPage /></LazyPage>} />
            <Route path="/gestor/demo/financeiro/bate-papo" element={<LazyPage><ChatPage /></LazyPage>} />
          </Route>

          <Route element={<MainLayout />}>
            <Route path="/gestor/demo/gestor" element={<Navigate to="/gestor/demo/gestor/dashboard" replace />} />
            <Route path="/gestor/demo/gestor/dashboard" element={<LazyPage><DashboardPage /></LazyPage>} />
            <Route path="/gestor/demo/gestor/processos" element={<LazyPage><ProcessosPage /></LazyPage>} />
            <Route path="/gestor/demo/gestor/processos/:id" element={<LazyPage><ProcessoDetailPage /></LazyPage>} />
            <Route path="/gestor/demo/gestor/cadastros" element={<LazyPage><CadastrosPage /></LazyPage>} />
            <Route path="/gestor/demo/gestor/workflow" element={<Navigate to="/gestor/demo/gestor/dashboard" replace />} />
            <Route path="/gestor/demo/gestor/relatorios" element={<LazyPage><RelatoriosPage /></LazyPage>} />
            <Route path="/gestor/demo/gestor/configuracao" element={<Navigate to="/gestor/demo/gestor/dashboard" replace />} />
            <Route path="/gestor/demo/gestor/reversoes" element={<LazyPage><GestorReversoesPage /></LazyPage>} />
            <Route path="/gestor/demo/gestor/timeline" element={<LazyPage><GestorTimelinesPage /></LazyPage>} />
            <Route path="/gestor/demo/gestor/timeline/:id" element={<LazyPage><GestorTimelineDetailPage /></LazyPage>} />
            <Route path="/gestor/demo/gestor/arquivados" element={<LazyPage><GestorArquivadosPage /></LazyPage>} />
            <Route path="/gestor/demo/gestor/prazos" element={<LazyPage><ConfigurarPrazosPage /></LazyPage>} />
            <Route path="/gestor/demo/gestor/balanco" element={<LazyPage><GestorBalancoPage /></LazyPage>} />
            <Route path="/gestor/demo/gestor/bate-papo" element={<LazyPage><ChatPage /></LazyPage>} />
          </Route>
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
          <Route path="/clinica" element={<Navigate to="/clinica/dashboard" replace />} />
          <Route path="/clinica/dashboard" element={<LazyPage><ClinicaDashboardPage /></LazyPage>} />
          <Route path="/clinica/planilhas" element={<LazyPage><ClinicaNovoPedidoPage /></LazyPage>} />
          <Route path="/clinica/timelines" element={<LazyPage><ClinicaTimelinePage /></LazyPage>} />
          <Route path="/clinica/pedidos" element={<LazyPage><ClinicaPedidosPage /></LazyPage>} />
          <Route path="/clinica/pedidos/novo" element={<LazyPage><ClinicaNovoPedidoPage /></LazyPage>} />
          <Route path="/clinica/balanco" element={<LazyPage><ClinicaBalancoGeralPage /></LazyPage>} />
          <Route path="/clinica/timeline/:id" element={<LazyPage><ClinicaTimelineDetailPage /></LazyPage>} />
          <Route path="/clinica/pedidos/:id" element={<LazyPage><ClinicaPedidoDetailPage /></LazyPage>} />
          <Route path="/clinica/bate-papo" element={<LazyPage><ChatPage /></LazyPage>} />
        </Route>

        {/* Portal do Ordenador de Despesa */}
        <Route
          element={
            <OrdenadorProtectedRoute>
              <OrdenadorLayout />
            </OrdenadorProtectedRoute>
          }
        >
          <Route path="/ordenador" element={<Navigate to="/ordenador/timelines" replace />} />
          <Route path="/ordenador/dashboard" element={<LazyPage><DashboardPage /></LazyPage>} />
          <Route path="/ordenador/timelines" element={<LazyPage><OrdenadorTimelinesPage /></LazyPage>} />
          <Route path="/ordenador/timelines/:id" element={<LazyPage><OrdenadorTimelineDetailPage /></LazyPage>} />
          <Route path="/ordenador/balanco" element={<LazyPage><GestorBalancoPage /></LazyPage>} />
          <Route path="/ordenador/arquivados" element={<LazyPage><OrdenadorArquivadosPage /></LazyPage>} />
          <Route path="/ordenador/bate-papo" element={<LazyPage><ChatPage /></LazyPage>} />
        </Route>

        {/* Portal do Financeiro */}
        <Route
          element={
            <FinanceiroProtectedRoute>
              <FinanceiroLayout />
            </FinanceiroProtectedRoute>
          }
        >
          <Route path="/financeiro" element={<Navigate to="/financeiro/pagamentos" replace />} />
          <Route path="/financeiro/dashboard" element={<LazyPage><DashboardPage /></LazyPage>} />
          <Route path="/financeiro/pagamentos" element={<LazyPage><FinanceiroPagamentosPage /></LazyPage>} />
          <Route path="/financeiro/pagamentos/:id" element={<LazyPage><FinanceiroPagamentoDetailPage /></LazyPage>} />
          <Route path="/financeiro/aguardando-empenho" element={<LazyPage><FinanceiroAguardandoEmpenhoPage /></LazyPage>} />
          <Route path="/financeiro/balanco" element={<LazyPage><GestorBalancoPage /></LazyPage>} />
          <Route path="/financeiro/arquivados" element={<LazyPage><FinanceiroArquivadosPage /></LazyPage>} />
          <Route path="/financeiro/bate-papo" element={<LazyPage><ChatPage /></LazyPage>} />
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
