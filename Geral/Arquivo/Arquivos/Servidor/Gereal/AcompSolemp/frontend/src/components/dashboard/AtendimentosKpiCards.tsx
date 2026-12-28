import { Box, Card, CardContent, Typography, alpha } from '@mui/material'
import GroupsOutlinedIcon from '@mui/icons-material/GroupsOutlined'
import MedicalServicesOutlinedIcon from '@mui/icons-material/MedicalServicesOutlined'
import type { ReactNode } from 'react'
import {
  DASHBOARD_LOOK_CARD_CLASS,
  dashboardCardIconOffsetSx,
  useDashboardCardShellSx,
  useDashboardCardTitleSx,
  useDashboardCardValueSx,
  useDashboardLookActive,
} from '@/components/dashboard/dashboardCardStyles'
import { premiumTokens } from '@/theme/tokens'

interface ContagemKpiCardProps {
  title: string
  value: number
  description: string
  accent: string
  icon: ReactNode
}

function ContagemKpiCard({ title, value, description, accent, icon }: ContagemKpiCardProps) {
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

        <Typography variant="h4" sx={valueSx}>
          {value}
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

export function PessoasAtendidasCard({ value }: { value: number }) {
  return (
    <ContagemKpiCard
      title="Pessoas Atendidas"
      value={value}
      description="NIPs únicos por planilha IMH (mesmo NIP em outra planilha conta de novo)"
      accent={premiumTokens.primary}
      icon={<GroupsOutlinedIcon />}
    />
  )
}

export function ProcedimentosCard({ value }: { value: number }) {
  return (
    <ContagemKpiCard
      title="Procedimentos"
      value={value}
      description="Todas as linhas das planilhas Div. Material"
      accent={premiumTokens.green}
      icon={<MedicalServicesOutlinedIcon />}
    />
  )
}
