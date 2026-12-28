import { Box, Grid, Stack, Typography, alpha, useTheme } from '@mui/material'
import {
  Area,
  AreaChart,
  Bar,
  BarChart,
  CartesianGrid,
  Cell,
  ComposedChart,
  Legend,
  Line,
  Pie,
  PieChart,
  PolarAngleAxis,
  RadialBar,
  RadialBarChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import { GestorBalancoChartCard } from '@/components/balanco/GestorBalancoChartCard'
import { useDashboardLookActive } from '@/components/dashboard/dashboardCardStyles'
import type { DashboardMetrics } from '@/types'
import { formatCurrency } from '@/utils/format'
import type { GestorBalancoResult } from '@/utils/gestorBalanco'
import { premiumTokens } from '@/theme/tokens'

const CHART_COLORS = [
  premiumTokens.primary,
  premiumTokens.green,
  premiumTokens.yellow,
  premiumTokens.red,
  premiumTokens.purple,
  premiumTokens.orange,
  premiumTokens.primaryLight,
]

export function GestorBalancoCharts({
  balanco,
  metrics,
  hideRankingClinicas,
}: {
  balanco: GestorBalancoResult
  metrics: DashboardMetrics
  hideRankingClinicas: boolean
}) {
  const theme = useTheme()
  const dashboardLook = useDashboardLookActive()
  const chartTick = {
    fontSize: 11,
    fill: dashboardLook ? '#FFFFFF' : theme.palette.text.secondary,
  }
  const total = Math.max(balanco.kpis.totalProcessos, 1)
  const taxa = Math.round((balanco.kpis.concluidos / total) * 100)
  const radialData = [{ name: 'Conclusão', value: taxa, fill: premiumTokens.green }]
  const { kpis } = balanco

  return (
    <Grid container spacing={2.5}>
      <Grid size={{ xs: 12, lg: 8 }}>
        <GestorBalancoChartCard
          title="Evolução mensal"
          subtitle="Processos abertos, concluídos e valor empenhado"
          height={380}
        >
          <ResponsiveContainer width="100%" height="100%">
            <ComposedChart data={balanco.serieMensal}>
              <defs>
                <linearGradient id="balancoAreaProc" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={premiumTokens.primary} stopOpacity={0.35} />
                  <stop offset="100%" stopColor={premiumTokens.primary} stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={alpha(theme.palette.divider, 0.8)} />
              <XAxis dataKey="mesLabel" tick={chartTick} />
              <YAxis yAxisId="left" tick={chartTick} />
              <YAxis
                yAxisId="right"
                orientation="right"
                tick={chartTick}
                tickFormatter={(v) =>
                  Number(v) >= 1_000_000
                    ? `${(Number(v) / 1_000_000).toFixed(1)}M`
                    : Number(v) >= 1000
                      ? `${(Number(v) / 1000).toFixed(0)}k`
                      : String(v)
                }
              />
              <Tooltip
                formatter={(value, name) => {
                  const n = Number(value)
                  if (String(name).toLowerCase().includes('empenhado')) return formatCurrency(n)
                  return n
                }}
              />
              <Legend />
              <Area
                yAxisId="left"
                type="monotone"
                dataKey="processos"
                name="Processos"
                stroke={premiumTokens.primary}
                fill="url(#balancoAreaProc)"
                strokeWidth={2}
              />
              <Line
                yAxisId="left"
                type="monotone"
                dataKey="concluidos"
                name="Concluídos"
                stroke={premiumTokens.green}
                strokeWidth={2.5}
                dot={{ r: 3 }}
              />
              <Bar
                yAxisId="right"
                dataKey="valorEmpenhado"
                name="Empenhado (R$)"
                fill={alpha(premiumTokens.purple, 0.55)}
                radius={[6, 6, 0, 0]}
                maxBarSize={28}
              />
            </ComposedChart>
          </ResponsiveContainer>
        </GestorBalancoChartCard>
      </Grid>

      <Grid size={{ xs: 12, lg: 4 }}>
        <GestorBalancoChartCard title="Taxa de conclusão" subtitle="% concluídos no período" height={380}>
          <Box sx={{ height: '70%', position: 'relative' }}>
            <ResponsiveContainer width="100%" height="100%">
              <RadialBarChart
                innerRadius="55%"
                outerRadius="100%"
                data={radialData}
                startAngle={90}
                endAngle={-270}
              >
                <PolarAngleAxis type="number" domain={[0, 100]} tick={false} />
                <RadialBar background dataKey="value" cornerRadius={12} />
              </RadialBarChart>
            </ResponsiveContainer>
            <Box
              sx={{
                position: 'absolute',
                inset: 0,
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                flexDirection: 'column',
                pointerEvents: 'none',
              }}
            >
              <Typography variant="h3" sx={{ fontWeight: 800, letterSpacing: '-0.03em' }}>
                {radialData[0]?.value ?? 0}%
              </Typography>
              <Typography variant="caption" color="text.secondary">
                concluídos
              </Typography>
            </Box>
          </Box>
          <Stack spacing={0.5} sx={{ mt: 1 }}>
            <Typography variant="body2" color="text.secondary">
              {kpis.concluidos} de {kpis.totalProcessos} processos
            </Typography>
          </Stack>
        </GestorBalancoChartCard>
      </Grid>

      <Grid size={{ xs: 12, md: 6 }}>
        <GestorBalancoChartCard title="Distribuição de status" height={340}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={balanco.statusDistribuicao}
                dataKey="value"
                nameKey="name"
                cx="50%"
                cy="50%"
                innerRadius={58}
                outerRadius={95}
                paddingAngle={3}
                label={({ name, percent }) =>
                  `${String(name).slice(0, 10)} ${((percent ?? 0) * 100).toFixed(0)}%`
                }
              >
                {balanco.statusDistribuicao.map((entry, i) => (
                  <Cell key={entry.name} fill={entry.color || CHART_COLORS[i % CHART_COLORS.length]} />
                ))}
              </Pie>
              <Tooltip />
              <Legend />
            </PieChart>
          </ResponsiveContainer>
        </GestorBalancoChartCard>
      </Grid>

      <Grid size={{ xs: 12, md: 6 }}>
        <GestorBalancoChartCard title="Empenhos por mês" subtitle="Valor consolidado" height={340}>
          <ResponsiveContainer width="100%" height="100%">
            <AreaChart data={balanco.empenhoPorMes}>
              <defs>
                <linearGradient id="balancoEmpenhoFill" x1="0" y1="0" x2="0" y2="1">
                  <stop offset="0%" stopColor={premiumTokens.primaryLight} stopOpacity={0.5} />
                  <stop offset="100%" stopColor={premiumTokens.primaryLight} stopOpacity={0.02} />
                </linearGradient>
              </defs>
              <CartesianGrid strokeDasharray="3 3" stroke={alpha(theme.palette.divider, 0.8)} />
              <XAxis dataKey="mesLabel" tick={chartTick} />
              <YAxis
                tick={chartTick}
                tickFormatter={(v) =>
                  Number(v) >= 1000 ? `${(Number(v) / 1000).toFixed(0)}k` : String(v)
                }
              />
              <Tooltip formatter={(v) => formatCurrency(Number(v))} />
              <Area
                type="monotone"
                dataKey="valor"
                name="Valor"
                stroke={premiumTokens.primary}
                fill="url(#balancoEmpenhoFill)"
                strokeWidth={2.5}
              />
            </AreaChart>
          </ResponsiveContainer>
        </GestorBalancoChartCard>
      </Grid>

      {!hideRankingClinicas ? (
        <Grid size={{ xs: 12, md: 6 }}>
          <GestorBalancoChartCard title="Ranking de clínicas" subtitle="Por valor dos processos no período" height={360}>
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={balanco.rankingClinicas} layout="vertical" margin={{ left: 8, right: 12 }}>
                <CartesianGrid strokeDasharray="3 3" horizontal={false} />
                <XAxis
                  type="number"
                  tick={chartTick}
                  tickFormatter={(v) =>
                    Number(v) >= 1000 ? `${(Number(v) / 1000).toFixed(0)}k` : String(v)
                  }
                />
                <YAxis
                  type="category"
                  dataKey="nome"
                  width={110}
                  tick={chartTick}
                  tickFormatter={(v) => String(v).slice(0, 16)}
                />
                <Tooltip
                  formatter={(v, name) =>
                    String(name) === 'valor' ? formatCurrency(Number(v)) : Number(v)
                  }
                />
                <Bar dataKey="valor" name="valor" radius={[0, 8, 8, 0]} maxBarSize={18}>
                  {balanco.rankingClinicas.map((_, i) => (
                    <Cell key={i} fill={CHART_COLORS[i % CHART_COLORS.length]} />
                  ))}
                </Bar>
              </BarChart>
            </ResponsiveContainer>
          </GestorBalancoChartCard>
        </Grid>
      ) : null}

      <Grid size={{ xs: 12, md: hideRankingClinicas ? 12 : 6 }}>
        <GestorBalancoChartCard title="Gargalos na timeline" subtitle="PEDs em andamento por etapa" height={360}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={balanco.gargalos} margin={{ bottom: 40 }}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis
                dataKey="etapa"
                tick={{ ...chartTick, fontSize: 10 }}
                interval={0}
                angle={-28}
                textAnchor="end"
                height={60}
                tickFormatter={(v) => String(v).slice(0, 14)}
              />
              <YAxis allowDecimals={false} tick={chartTick} />
              <Tooltip
                formatter={(v, name) =>
                  String(name) === 'valor' ? formatCurrency(Number(v)) : Number(v)
                }
              />
              <Legend />
              <Bar dataKey="quantidade" name="Qtd." fill={premiumTokens.yellow} radius={[8, 8, 0, 0]} maxBarSize={36} />
              <Bar dataKey="valor" name="Valor" fill={alpha(premiumTokens.orange, 0.7)} radius={[8, 8, 0, 0]} maxBarSize={36} />
            </BarChart>
          </ResponsiveContainer>
        </GestorBalancoChartCard>
      </Grid>

      <Grid size={{ xs: 12 }}>
        <GestorBalancoChartCard title="Ranking de empresas" subtitle="Fornecedores por valor no período" height={300}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={balanco.rankingEmpresas}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis
                dataKey="nome"
                tick={chartTick}
                tickFormatter={(v) => String(v).slice(0, 18)}
              />
              <YAxis
                tick={chartTick}
                tickFormatter={(v) =>
                  Number(v) >= 1000 ? `${(Number(v) / 1000).toFixed(0)}k` : String(v)
                }
              />
              <Tooltip
                formatter={(v, name) =>
                  String(name) === 'Valor' ? formatCurrency(Number(v)) : Number(v)
                }
              />
              <Bar dataKey="valor" name="Valor" fill={premiumTokens.primary} radius={[8, 8, 0, 0]} maxBarSize={40} />
              <Bar dataKey="total" name="Processos" fill={alpha(premiumTokens.green, 0.65)} radius={[8, 8, 0, 0]} maxBarSize={40} />
            </BarChart>
          </ResponsiveContainer>
        </GestorBalancoChartCard>
      </Grid>

      <Grid size={{ xs: 12, md: 5 }}>
        <GestorBalancoChartCard title="Valor por etapa" subtitle="Distribuição do valor nos cards da timeline" height={360}>
          <ResponsiveContainer width="100%" height="100%">
            <PieChart>
              <Pie
                data={metrics.valorPorEtapa}
                dataKey="valor"
                nameKey="etapa"
                cx="50%"
                cy="50%"
                outerRadius={100}
                label={({ name }) => String(name).slice(0, 12)}
              >
                {metrics.valorPorEtapa.map((_, index) => (
                  <Cell key={index} fill={CHART_COLORS[index % CHART_COLORS.length]} />
                ))}
              </Pie>
              <Tooltip formatter={(v) => formatCurrency(Number(v))} />
            </PieChart>
          </ResponsiveContainer>
        </GestorBalancoChartCard>
      </Grid>

      <Grid size={{ xs: 12, md: 7 }}>
        <GestorBalancoChartCard title="Tempo médio por etapa" subtitle="Dias médios em cada card da timeline" height={360}>
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={metrics.tempoMedioPorEtapa} layout="vertical" margin={{ left: 8, right: 12 }}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis type="number" tick={chartTick} />
              <YAxis
                type="category"
                dataKey="etapa"
                width={140}
                tick={chartTick}
                tickFormatter={(v) => String(v).slice(0, 18)}
              />
              <Tooltip />
              <Bar dataKey="dias" name="Dias" fill={premiumTokens.primary} radius={[0, 8, 8, 0]} maxBarSize={18} />
            </BarChart>
          </ResponsiveContainer>
        </GestorBalancoChartCard>
      </Grid>

      <Grid size={{ xs: 12, md: 6 }}>
        <GestorBalancoChartCard
          title="Tempo médio e atrasos por etapa"
          subtitle="Média de dias e quantidade de atrasados (visão do Dashboard)"
          height={360}
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={metrics.rankingGargalos} margin={{ bottom: 40 }}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis
                dataKey="etapa"
                tick={{ ...chartTick, fontSize: 10 }}
                interval={0}
                angle={-28}
                textAnchor="end"
                height={60}
                tickFormatter={(v) => String(v).slice(0, 14)}
              />
              <YAxis tick={chartTick} />
              <Tooltip />
              <Legend />
              <Bar dataKey="mediaDias" name="Média dias" fill={premiumTokens.orange} radius={[8, 8, 0, 0]} maxBarSize={36} />
              <Bar dataKey="atrasados" name="Atrasados" fill={premiumTokens.red} radius={[8, 8, 0, 0]} maxBarSize={36} />
            </BarChart>
          </ResponsiveContainer>
        </GestorBalancoChartCard>
      </Grid>

      <Grid size={{ xs: 12, md: 6 }}>
        <GestorBalancoChartCard
          title="Ranking de responsáveis"
          subtitle="Em andamento e atrasados por responsável"
          height={360}
        >
          <ResponsiveContainer width="100%" height="100%">
            <BarChart data={metrics.rankingResponsaveis} layout="vertical" margin={{ left: 8, right: 12 }}>
              <CartesianGrid strokeDasharray="3 3" />
              <XAxis type="number" allowDecimals={false} tick={chartTick} />
              <YAxis
                type="category"
                dataKey="nome"
                width={120}
                tick={chartTick}
                tickFormatter={(v) => String(v).slice(0, 16)}
              />
              <Tooltip />
              <Legend />
              <Bar dataKey="total" name="Em andamento" fill={premiumTokens.primary} radius={[0, 8, 8, 0]} maxBarSize={16} />
              <Bar dataKey="atrasados" name="Atrasados" fill={premiumTokens.red} radius={[0, 8, 8, 0]} maxBarSize={16} />
            </BarChart>
          </ResponsiveContainer>
        </GestorBalancoChartCard>
      </Grid>
    </Grid>
  )
}
