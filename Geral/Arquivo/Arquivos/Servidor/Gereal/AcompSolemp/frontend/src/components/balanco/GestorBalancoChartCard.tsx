import type { ReactNode } from 'react'
import { Box, Card, CardContent, Typography, alpha, useTheme } from '@mui/material'
import {
  DASHBOARD_LOOK_CARD_CLASS,
  useDashboardLookActive,
} from '@/components/dashboard/dashboardCardStyles'
import { premiumTokens } from '@/theme/tokens'

export function GestorBalancoChartCard({
  title,
  subtitle,
  height = 320,
  children,
}: {
  title: string
  subtitle?: string
  height?: number
  children: ReactNode
}) {
  const theme = useTheme()
  const dashboardLook = useDashboardLookActive()
  return (
    <Card
      className={DASHBOARD_LOOK_CARD_CLASS}
      elevation={0}
      sx={{
        height,
        borderRadius: 3,
        border: `1px solid ${dashboardLook ? 'rgba(255,255,255,0.34)' : alpha(theme.palette.divider, 0.7)}`,
        background: dashboardLook
          ? 'transparent'
          : `linear-gradient(165deg, ${alpha(premiumTokens.primary, 0.04)} 0%, ${theme.palette.background.paper} 42%)`,
        backgroundColor: dashboardLook ? 'transparent' : undefined,
        backgroundImage: dashboardLook ? 'none' : undefined,
        boxShadow: 'none',
        color: dashboardLook ? '#FFFFFF' : undefined,
        backdropFilter: dashboardLook ? 'none' : undefined,
        overflow: 'hidden',
      }}
    >
      <CardContent sx={{ height: '100%', display: 'flex', flexDirection: 'column', pb: '16px !important' }}>
        <Typography
          variant="subtitle1"
          sx={{
            fontWeight: 700,
            letterSpacing: '-0.01em',
            color: dashboardLook ? '#FFFFFF' : undefined,
          }}
        >
          {title}
        </Typography>
        {subtitle && (
          <Typography
            variant="caption"
            color={dashboardLook ? undefined : 'text.secondary'}
            sx={{ mb: 1, color: dashboardLook ? '#FFFFFF' : undefined }}
          >
            {subtitle}
          </Typography>
        )}
        <Box sx={{ flex: 1, minHeight: 0 }}>{children}</Box>
      </CardContent>
    </Card>
  )
}
