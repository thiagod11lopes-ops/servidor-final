import {
  Box,
  Card,
  CardContent,
  Typography,
  alpha,
  useTheme,
} from '@mui/material'
import LocalHospitalOutlinedIcon from '@mui/icons-material/LocalHospitalOutlined'
import MedicationOutlinedIcon from '@mui/icons-material/MedicationOutlined'
import {
  Bar,
  BarChart,
  CartesianGrid,
  Legend,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts'
import type { ReactNode } from 'react'
import type { IndenizadoMensalOrigem } from '@/utils/totalIndenizado'
import { formatCurrency } from '@/utils/format'
import {
  DASHBOARD_LOOK_CARD_CLASS,
  dashboardCardIconOffsetSx,
  useDashboardCardShellSx,
  useDashboardCardTitleSx,
  useDashboardCardValueSx,
  useDashboardLookActive,
} from '@/components/dashboard/dashboardCardStyles'
import { premiumTokens } from '@/theme/tokens'

function ValorOrigemCard({
  title,
  value,
  description,
  accent,
  icon,
}: {
  title: string
  value: number
  description: string
  accent: string
  icon: ReactNode
}) {
  const shellSx = useDashboardCardShellSx()
  const titleSx = useDashboardCardTitleSx()
  const valueSx = useDashboardCardValueSx()
  const dashboardLook = useDashboardLookActive()

  return (
    <Card className={DASHBOARD_LOOK_CARD_CLASS} sx={shellSx}>
      <CardContent sx={{ height: '100%', display: 'flex', flexDirection: 'column', gap: 1.5 }}>
        <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
          <Typography sx={titleSx}>{title}</Typography>
          <Box
            sx={{
              width: 40,
              height: 40,
              borderRadius: `${premiumTokens.radiusSm}px`,
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center',
              bgcolor: dashboardLook ? 'rgba(255,255,255,0.12)' : alpha(accent, 0.14),
              color: dashboardLook ? '#FFFFFF' : accent,
              border: `1px solid ${dashboardLook ? 'rgba(255,255,255,0.35)' : alpha(accent, 0.28)}`,
              boxShadow: dashboardLook ? 'none' : '0 2px 8px rgba(63, 107, 86, 0.12)',
              ...dashboardCardIconOffsetSx,
            }}
          >
            {icon}
          </Box>
        </Box>

        <Typography variant="h5" sx={{ ...valueSx, wordBreak: 'break-word' }}>
          {formatCurrency(value)}
        </Typography>

        <Typography
          variant="caption"
          color={dashboardLook ? undefined : 'text.secondary'}
          sx={{ mt: 'auto', color: dashboardLook ? '#FFFFFF' : undefined }}
        >
          {description}
        </Typography>
      </CardContent>
    </Card>
  )
}

export function OpmeValorCard({ value }: { value: number }) {
  return (
    <ValorOrigemCard
      title="OPME"
      value={value}
      description="Valores totais provenientes das clínicas"
      accent={premiumTokens.primary}
      icon={<LocalHospitalOutlinedIcon />}
    />
  )
}

export function PmeValorCard({ value }: { value: number }) {
  return (
    <ValorOrigemCard
      title="PME"
      value={value}
      description="Valores totais provenientes do Medicamento"
      accent={premiumTokens.orange}
      icon={<MedicationOutlinedIcon />}
    />
  )
}

export function IndenizadoMensalComparativoCard({
  serie,
}: {
  serie: IndenizadoMensalOrigem[]
}) {
  const theme = useTheme()
  const shellSx = useDashboardCardShellSx()
  const titleSx = useDashboardCardTitleSx()
  const dashboardLook = useDashboardLookActive()
  const opmeColor = premiumTokens.primaryDark
  const pmeColor = premiumTokens.orange
  const tickFill = dashboardLook ? '#FFFFFF' : theme.palette.text.secondary

  return (
    <Card className={DASHBOARD_LOOK_CARD_CLASS} sx={shellSx}>
      <CardContent
        sx={{
          height: '100%',
          display: 'flex',
          flexDirection: 'column',
          gap: 1,
          minHeight: 280,
        }}
      >
        <Typography sx={titleSx}>
          Indenizado mensal — OPME × PME
        </Typography>
        <Typography
          variant="caption"
          color={dashboardLook ? undefined : 'text.secondary'}
          sx={{ color: dashboardLook ? '#FFFFFF' : undefined }}
        >
          Valor total indenizado no mês: clínicas (OPME) e medicamento (PME)
        </Typography>

        <Box sx={{ flex: 1, minHeight: 220, width: '100%' }}>
          {serie.length === 0 ? (
            <Box
              sx={{
                height: '100%',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Typography
                variant="body2"
                color={dashboardLook ? undefined : 'text.secondary'}
                sx={{ color: dashboardLook ? '#FFFFFF' : undefined }}
              >
                Sem valores indenizados para comparar.
              </Typography>
            </Box>
          ) : (
            <ResponsiveContainer width="100%" height="100%">
              <BarChart data={serie} margin={{ top: 8, right: 8, left: 0, bottom: 0 }}>
                <CartesianGrid strokeDasharray="3 3" stroke={alpha(theme.palette.divider, 0.6)} />
                <XAxis
                  dataKey="mes"
                  tick={{ fontSize: 11, fill: tickFill }}
                  interval="preserveStartEnd"
                />
                <YAxis
                  tick={{ fontSize: 11, fill: theme.palette.text.secondary }}
                  tickFormatter={(v: number) =>
                    v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : String(v)
                  }
                  width={48}
                />
                <Tooltip
                  formatter={(value) => formatCurrency(Number(value ?? 0))}
                  contentStyle={{
                    borderRadius: 10,
                    border: `1px solid ${alpha(premiumTokens.primary, 0.25)}`,
                    boxShadow: '0 8px 24px rgba(63, 107, 86, 0.16)',
                  }}
                />
                <Legend wrapperStyle={{ fontSize: 12 }} />
                <Bar dataKey="opme" name="OPME (clínicas)" fill={opmeColor} radius={[4, 4, 0, 0]} />
                <Bar dataKey="pme" name="PME (medicamento)" fill={pmeColor} radius={[4, 4, 0, 0]} />
              </BarChart>
            </ResponsiveContainer>
          )}
        </Box>
      </CardContent>
    </Card>
  )
}
