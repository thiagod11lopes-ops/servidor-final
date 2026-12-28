import { Suspense, useEffect, useMemo, useState, type MouseEvent } from 'react'
import { lazyWithRetry as lazy } from '@/routes/lazyWithRetry'
import {
  Alert,
  Box,
  Button,
  Card,
  CardContent,
  Chip,
  CircularProgress,
  Grid,
  Stack,
  TextField,
  ToggleButton,
  ToggleButtonGroup,
  Typography,
  alpha,
  useTheme,
} from '@mui/material'
import PictureAsPdfIcon from '@mui/icons-material/PictureAsPdf'
import AccountBalanceWalletIcon from '@mui/icons-material/AccountBalanceWallet'
import { PageHeader } from '@/components/common/PageHeader'
import { GestorBalancoChartCard } from '@/components/balanco/GestorBalancoChartCard'
import { useDashboardMetrics } from '@/hooks/usePedidos'
import { buildGestorBalanco } from '@/utils/gestorBalanco'
import { downloadGestorBalancoPdf } from '@/utils/gestorBalancoPdf'
import { formatCurrency } from '@/utils/format'
import {
  maxDataFimInput,
  presetRange,
  type PeriodoPreset,
} from '@/utils/periodoPresets'
import {
  DASHBOARD_LOOK_CARD_CLASS,
  useDashboardLookActive,
} from '@/components/dashboard/dashboardCardStyles'
import { premiumTokens } from '@/theme/tokens'

type Preset = PeriodoPreset

const GestorBalancoCharts = lazy(() =>
  import('@/components/balanco/GestorBalancoCharts').then((mod) => ({
    default: mod.GestorBalancoCharts,
  })),
)

const CHART_PLACEHOLDERS = [
  { title: 'Evolução mensal', subtitle: 'Processos abertos, concluídos e valor empenhado', height: 380, size: { xs: 12, lg: 8 } },
  { title: 'Taxa de conclusão', subtitle: '% concluídos no período', height: 380, size: { xs: 12, lg: 4 } },
  { title: 'Distribuição de status', height: 340, size: { xs: 12, md: 6 } },
  { title: 'Empenhos por mês', subtitle: 'Valor consolidado', height: 340, size: { xs: 12, md: 6 } },
  { title: 'Ranking de clínicas', subtitle: 'Por valor dos processos no período', height: 360, size: { xs: 12, md: 6 }, ranking: true },
  { title: 'Gargalos na timeline', subtitle: 'PEDs em andamento por etapa', height: 360, size: { xs: 12, md: 6 } },
  { title: 'Ranking de empresas', subtitle: 'Fornecedores por valor no período', height: 300, size: { xs: 12 } },
  { title: 'Valor por etapa', subtitle: 'Distribuição do valor nos cards da timeline', height: 360, size: { xs: 12, md: 5 } },
  { title: 'Tempo médio por etapa', subtitle: 'Dias médios em cada card da timeline', height: 360, size: { xs: 12, md: 7 } },
  { title: 'Tempo médio e atrasos por etapa', subtitle: 'Média de dias e quantidade de atrasados (visão do Dashboard)', height: 360, size: { xs: 12, md: 6 } },
  { title: 'Ranking de responsáveis', subtitle: 'Em andamento e atrasados por responsável', height: 360, size: { xs: 12, md: 6 } },
] as const

function KpiTile({
  label,
  value,
  hint,
  accent,
}: {
  label: string
  value: string
  hint?: string
  accent: string
}) {
  const dashboardLook = useDashboardLookActive()
  return (
    <Box className={DASHBOARD_LOOK_CARD_CLASS} sx={{ height: '100%' }}>
      <Box
        sx={{
          height: '100%',
          p: 2,
          borderRadius: 3,
          border: `1px solid ${dashboardLook ? 'rgba(255,255,255,0.34)' : alpha(accent, 0.25)}`,
          background: dashboardLook
            ? 'transparent'
            : `linear-gradient(145deg, ${alpha(accent, 0.12)} 0%, ${alpha('#fff', 0.9)} 55%)`,
          backgroundColor: dashboardLook ? 'transparent' : undefined,
          backgroundImage: dashboardLook ? 'none' : undefined,
          color: dashboardLook ? '#FFFFFF' : undefined,
          backdropFilter: dashboardLook ? 'none' : undefined,
          position: 'relative',
          overflow: 'hidden',
        }}
      >
        <Box
          sx={{
            position: 'absolute',
            right: -20,
            top: -20,
            width: 80,
            height: 80,
            borderRadius: '50%',
            background: dashboardLook ? 'rgba(255,255,255,0.08)' : alpha(accent, 0.15),
          }}
        />
        <Typography
          variant="caption"
          sx={{
            fontWeight: 700,
            letterSpacing: '0.08em',
            textTransform: 'uppercase',
            color: dashboardLook ? '#FFFFFF' : 'text.secondary',
          }}
        >
          {label}
        </Typography>
        <Typography
          variant="h5"
          sx={{
            fontWeight: 800,
            mt: 0.5,
            letterSpacing: '-0.02em',
            color: dashboardLook ? '#FFFFFF' : accent,
          }}
        >
          {value}
        </Typography>
        {hint && (
          <Typography
            variant="caption"
            color={dashboardLook ? undefined : 'text.secondary'}
            sx={{ color: dashboardLook ? '#FFFFFF' : undefined }}
          >
            {hint}
          </Typography>
        )}
      </Box>
    </Box>
  )
}

function ChartPlaceholders({ hideRankingClinicas }: { hideRankingClinicas: boolean }) {
  return (
    <Grid container spacing={2.5}>
      {CHART_PLACEHOLDERS.filter((item) => !('ranking' in item) || !hideRankingClinicas).map((item) => (
        <Grid key={item.title} size={item.size}>
          <GestorBalancoChartCard title={item.title} subtitle={'subtitle' in item ? item.subtitle : undefined} height={item.height}>
            <Box sx={{ height: '100%', display: 'flex', alignItems: 'center', justifyContent: 'center' }}>
              <Typography variant="body2" color="text.secondary">
                Montando gráfico…
              </Typography>
            </Box>
          </GestorBalancoChartCard>
        </Grid>
      ))}
    </Grid>
  )
}

export interface GestorBalancoPageProps {
  /** Filtra o balanço pela clínica (portal da clínica). */
  clinicaId?: string | null
  title?: string
  subtitle?: string
  /** Oculta o ranking entre clínicas (uso no portal da clínica). */
  hideRankingClinicas?: boolean
  metricsEnabled?: boolean
}

export default function GestorBalancoPage({
  clinicaId = null,
  title = 'Balanço',
  subtitle = 'Balanço geral do sistema com indicadores, evolução e exportação em PDF',
  hideRankingClinicas = false,
  metricsEnabled = true,
}: GestorBalancoPageProps = {}) {
  const theme = useTheme()
  const dashboardLook = useDashboardLookActive()
  const { data: metrics, isError } = useDashboardMetrics(clinicaId, metricsEnabled)
  const [preset, setPreset] = useState<Preset>('12m')
  const [dataInicio, setDataInicio] = useState(() => presetRange('12m').inicio)
  const [dataFim, setDataFim] = useState(() => presetRange('12m').fim)
  const [gerandoPdf, setGerandoPdf] = useState(false)
  const [pdfErro, setPdfErro] = useState<string | null>(null)
  const [chartsReady, setChartsReady] = useState(false)

  const balanco = useMemo(() => {
    if (!metrics) return null
    return buildGestorBalanco(metrics, { dataInicio, dataFim })
  }, [metrics, dataInicio, dataFim])

  useEffect(() => {
    let cancelled = false
    let idleId = 0
    let timeoutId = 0
    const frame = window.requestAnimationFrame(() => {
      const start = () => {
        if (!cancelled) setChartsReady(true)
      }
      const idleWindow = window as Window & {
        requestIdleCallback?: (callback: () => void, options?: { timeout: number }) => number
      }
      if (typeof idleWindow.requestIdleCallback === 'function') {
        idleId = idleWindow.requestIdleCallback(start, { timeout: 300 })
        return
      }
      timeoutId = window.setTimeout(start, 0)
    })
    return () => {
      cancelled = true
      window.cancelAnimationFrame(frame)
      const idleWindow = window as Window & { cancelIdleCallback?: (id: number) => void }
      if (idleId && typeof idleWindow.cancelIdleCallback === 'function') {
        idleWindow.cancelIdleCallback(idleId)
      }
      if (timeoutId) window.clearTimeout(timeoutId)
    }
  }, [])

  const handlePreset = (_: MouseEvent<HTMLElement>, value: Preset | null) => {
    if (!value) return
    setPreset(value)
    if (value === 'custom') return
    const range = presetRange(value)
    setDataInicio(range.inicio)
    setDataFim(range.fim)
  }

  const handleGerarDocumento = async () => {
    if (!balanco) return
    setPdfErro(null)
    setGerandoPdf(true)
    try {
      await downloadGestorBalancoPdf(balanco)
    } catch (err) {
      console.error(err)
      setPdfErro(err instanceof Error ? err.message : 'Falha ao gerar o PDF.')
    } finally {
      setGerandoPdf(false)
    }
  }

  if (isError || (!metricsEnabled && !metrics)) {
    return (
      <Box>
        <PageHeader title={title} subtitle={subtitle} />
        <Alert severity="error">Não foi possível carregar os indicadores do balanço.</Alert>
      </Box>
    )
  }

  const kpis = balanco?.kpis

  return (
    <Box>
      <PageHeader
        title={title}
        subtitle={subtitle}
        action={
          <Button
            variant="contained"
            startIcon={gerandoPdf ? <CircularProgress size={18} color="inherit" /> : <PictureAsPdfIcon />}
            onClick={handleGerarDocumento}
            disabled={gerandoPdf || !balanco}
            sx={{
              borderRadius: 2,
              textTransform: 'none',
              fontWeight: 700,
              px: 2.5,
              background: `linear-gradient(135deg, ${premiumTokens.primaryDark}, ${premiumTokens.primary})`,
            }}
          >
            {gerandoPdf ? 'Gerando…' : 'Gerar documento'}
          </Button>
        }
      />

      {pdfErro && (
        <Alert severity="error" sx={{ mb: 2 }} onClose={() => setPdfErro(null)}>
          {pdfErro}
        </Alert>
      )}

      <Card
        className={DASHBOARD_LOOK_CARD_CLASS}
        elevation={0}
        sx={{
          mb: 3,
          borderRadius: 3,
          border: `1px solid ${dashboardLook ? 'rgba(255,255,255,0.34)' : theme.palette.divider}`,
          background: dashboardLook
            ? 'transparent'
            : `linear-gradient(120deg, ${alpha(premiumTokens.primary, 0.06)}, transparent 50%)`,
          backgroundColor: dashboardLook ? 'transparent' : undefined,
          backgroundImage: dashboardLook ? 'none' : undefined,
          color: dashboardLook ? '#FFFFFF' : undefined,
          backdropFilter: dashboardLook ? 'none' : undefined,
        }}
      >
        <CardContent>
          <Stack
            direction={{ xs: 'column', md: 'row' }}
            spacing={2}
            sx={{
              alignItems: { xs: 'stretch', md: 'center' },
              justifyContent: 'space-between',
            }}
          >
            <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
              <AccountBalanceWalletIcon
                sx={{ color: dashboardLook ? '#FFFFFF' : premiumTokens.primary }}
              />
              <Box>
                <Typography
                  variant="subtitle2"
                  sx={{ fontWeight: 700, color: dashboardLook ? '#FFFFFF' : undefined }}
                >
                  Período do balanço
                </Typography>
                <Typography
                  variant="caption"
                  color={dashboardLook ? undefined : 'text.secondary'}
                  sx={{ color: dashboardLook ? '#FFFFFF' : undefined }}
                >
                  {balanco?.periodoLabel ?? 'Carregando indicadores…'}
                </Typography>
              </Box>
            </Box>

            <ToggleButtonGroup
              exclusive
              size="small"
              value={preset === 'custom' ? null : preset}
              onChange={handlePreset}
              sx={{ flexWrap: 'wrap' }}
            >
              <ToggleButton value="mes">Mês</ToggleButton>
              <ToggleButton value="trimestre">Trimestre</ToggleButton>
              <ToggleButton value="ano">Ano</ToggleButton>
              <ToggleButton value="12m">12 meses</ToggleButton>
            </ToggleButtonGroup>

            <Stack direction="row" spacing={1.5} sx={{ alignItems: 'center' }}>
              <TextField
                label="Início"
                type="date"
                size="small"
                value={dataInicio}
                onChange={(e) => {
                  setPreset('custom')
                  setDataInicio(e.target.value)
                }}
                slotProps={{ inputLabel: { shrink: true } }}
                sx={{ minWidth: 150 }}
              />
              <TextField
                label="Fim"
                type="date"
                size="small"
                value={dataFim}
                onChange={(e) => {
                  setPreset('custom')
                  setDataFim(e.target.value)
                }}
                slotProps={{
                  inputLabel: { shrink: true },
                  htmlInput: {
                    min: dataInicio || undefined,
                    max: maxDataFimInput(),
                  },
                }}
                sx={{ minWidth: 150 }}
              />
            </Stack>
          </Stack>
        </CardContent>
      </Card>

      <Grid container spacing={2} sx={{ mb: 3 }}>
        <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
          <KpiTile
            label="Processos"
            value={kpis ? String(kpis.totalProcessos) : '—'}
            hint={kpis ? `${kpis.emAndamento} em andamento` : 'Carregando…'}
            accent={premiumTokens.primary}
          />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
          <KpiTile
            label="Concluídos"
            value={kpis ? String(kpis.concluidos) : '—'}
            hint={
              kpis?.tempoMedioConclusaoDias != null
                ? `média ${kpis.tempoMedioConclusaoDias} dias`
                : undefined
            }
            accent={premiumTokens.green}
          />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
          <KpiTile
            label="Atrasados"
            value={kpis ? String(kpis.atrasados) : '—'}
            hint={kpis ? `${kpis.proximosVencimento} próximos` : undefined}
            accent={premiumTokens.red}
          />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
          <KpiTile
            label="Empenhado"
            value={kpis ? formatCurrency(kpis.valorEmpenhado) : '—'}
            hint={kpis ? `${kpis.quantidadeEmpenhado} empenhos` : undefined}
            accent={premiumTokens.primaryDark}
          />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
          <KpiTile
            label="Indenizado"
            value={kpis ? formatCurrency(kpis.valorIndenizado) : '—'}
            hint={kpis ? `a indenizar ${formatCurrency(kpis.valorASerIndenizado)}` : undefined}
            accent={premiumTokens.purple}
          />
        </Grid>
        <Grid size={{ xs: 12, sm: 6, md: 4, lg: 2 }}>
          <KpiTile
            label="Aguard. empenho"
            value={kpis ? formatCurrency(kpis.valorAguardandoEmpenho) : '—'}
            hint={kpis ? `${kpis.quantidadeAguardandoEmpenho} SOLEMP` : undefined}
            accent={premiumTokens.orange}
          />
        </Grid>
      </Grid>

      {balanco && (
        <Stack direction="row" spacing={1} useFlexGap sx={{ mb: 2.5, flexWrap: 'wrap' }}>
          {balanco.statusDistribuicao.map((s) => (
            <Chip
              key={s.name}
              size="small"
              label={`${s.name}: ${s.value}`}
              sx={{
                fontWeight: 600,
                borderColor: dashboardLook ? 'rgba(255,255,255,0.45)' : s.color,
                color: dashboardLook ? '#FFFFFF' : s.color,
                bgcolor: dashboardLook ? 'transparent' : alpha(s.color, 0.08),
              }}
              variant="outlined"
            />
          ))}
        </Stack>
      )}

      {balanco && metrics && chartsReady ? (
        <Suspense fallback={<ChartPlaceholders hideRankingClinicas={hideRankingClinicas} />}>
          <GestorBalancoCharts
            balanco={balanco}
            metrics={metrics}
            hideRankingClinicas={hideRankingClinicas}
          />
        </Suspense>
      ) : (
        <ChartPlaceholders hideRankingClinicas={hideRankingClinicas} />
      )}
    </Box>
  )
}
