export type PortalPrefetch = 'gestor' | 'clinica' | 'ordenador' | 'financeiro'

type PageLoader = () => Promise<unknown>

const started = new Set<PortalPrefetch>()

/** Abas leves: podem ser baixadas depois que a tela atual ficar livre. */
const PORTAL_PAGES: Record<PortalPrefetch, PageLoader[]> = {
  gestor: [
    () => import('@/layouts/MainLayout'),
    () => import('@/pages/CadastrosPage'),
    () => import('@/pages/ConfiguracaoPage'),
    () => import('@/pages/GestorTimelinesPage'),
    () => import('@/pages/GestorTimelineDetailPage'),
    () => import('@/pages/ConfigurarPrazosPage'),
    () => import('@/pages/ChatPage'),
    () => import('@/pages/GestorArquivadosPage'),
    () => import('@/pages/GestorReversoesPage'),
    () => import('@/pages/ProcessosPage'),
    () => import('@/pages/ProcessoDetailPage'),
  ],
  clinica: [
    () => import('@/layouts/ClinicaLayout'),
    () => import('@/pages/clinica/ClinicaNovoPedidoPage'),
    () => import('@/pages/clinica/ClinicaPedidosPage'),
    () => import('@/pages/clinica/ClinicaPedidoDetailPage'),
    () => import('@/pages/clinica/ClinicaTimelinePage'),
    () => import('@/pages/clinica/ClinicaTimelineDetailPage'),
    () => import('@/pages/ChatPage'),
  ],
  ordenador: [
    () => import('@/layouts/OrdenadorLayout'),
    () => import('@/pages/ordenador/OrdenadorTimelinesPage'),
    () => import('@/pages/ordenador/OrdenadorTimelineDetailPage'),
    () => import('@/pages/ordenador/OrdenadorArquivadosPage'),
    () => import('@/pages/ChatPage'),
  ],
  financeiro: [
    () => import('@/layouts/FinanceiroLayout'),
    () => import('@/pages/financeiro/FinanceiroPagamentosPage'),
    () => import('@/pages/financeiro/FinanceiroPagamentoDetailPage'),
    () => import('@/pages/ordenador/OrdenadorTimelinesPage'),
    () => import('@/pages/ordenador/OrdenadorTimelineDetailPage'),
    () => import('@/pages/financeiro/FinanceiroAguardandoEmpenhoPage'),
    () => import('@/pages/financeiro/FinanceiroArquivadosPage'),
    () => import('@/pages/ChatPage'),
  ],
}

/** Balanço e telas com gráfico: só quando a aba abre ou o navegador fica ocioso. */
const PORTAL_HEAVY_PAGES: Record<PortalPrefetch, PageLoader[]> = {
  gestor: [
    () => import('@/pages/DashboardPage'),
    () => import('@/pages/RelatoriosPage'),
    () => import('@/pages/GestorBalancoPage'),
    () => import('@/components/balanco/GestorBalancoCharts'),
  ],
  clinica: [
    () => import('@/pages/clinica/ClinicaDashboardPage'),
    () => import('@/pages/clinica/ClinicaBalancoGeralPage'),
    () => import('@/components/balanco/GestorBalancoCharts'),
  ],
  ordenador: [
    () => import('@/pages/DashboardPage'),
    () => import('@/pages/GestorBalancoPage'),
    () => import('@/components/balanco/GestorBalancoCharts'),
  ],
  financeiro: [
    () => import('@/pages/DashboardPage'),
    () => import('@/pages/GestorBalancoPage'),
    () => import('@/components/balanco/GestorBalancoCharts'),
  ],
}

function screenStillBusy(): boolean {
  return Boolean(document.querySelector('[role="progressbar"]'))
}

function afterPaint(run: () => void): void {
  window.requestAnimationFrame(() => {
    window.requestAnimationFrame(run)
  })
}

function whenIdle(run: () => void, timeoutMs: number): void {
  const idleWindow = window as Window & {
    requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number
  }
  if (typeof idleWindow.requestIdleCallback === 'function') {
    idleWindow.requestIdleCallback(run, { timeout: timeoutMs })
    return
  }
  window.setTimeout(run, Math.min(timeoutMs, 800))
}

/** Espera a tela atual terminar de carregar e o navegador ficar livre. */
function whenCurrentScreenFree(run: () => void): void {
  const attempt = () => {
    if (screenStillBusy()) {
      window.setTimeout(attempt, 250)
      return
    }
    whenIdle(run, 6000)
  }

  if (document.readyState === 'complete') {
    afterPaint(attempt)
    return
  }
  window.addEventListener('load', () => afterPaint(attempt), { once: true })
}

function waitUntilIdle(): Promise<void> {
  return new Promise((resolve) => {
    whenCurrentScreenFree(resolve)
  })
}

async function loadQueue(loaders: PageLoader[]): Promise<void> {
  for (const load of loaders) {
    await waitUntilIdle()
    try {
      await load()
    } catch {
      // O clique na aba tenta de novo e mostra o erro se o arquivo continuar indisponível.
    }
  }
}

async function loadPortalPages(portal: PortalPrefetch): Promise<void> {
  await loadQueue(PORTAL_PAGES[portal])
  await loadQueue(PORTAL_HEAVY_PAGES[portal])
}

/** Pré-carrega as abas depois que a tela atual já pode ser usada. */
export function prefetchPortalPages(portal: PortalPrefetch): void {
  if (typeof window === 'undefined' || started.has(portal)) return
  started.add(portal)
  whenCurrentScreenFree(() => {
    void loadPortalPages(portal)
  })
}
