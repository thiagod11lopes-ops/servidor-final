import {
  Box,
  Card,
  CardActionArea,
  CardContent,
  Typography,
  alpha,
} from '@mui/material'
import PendingActionsIcon from '@mui/icons-material/PendingActions'
import {
  DASHBOARD_LOOK_CARD_CLASS,
  dashboardCardIconOffsetSx,
  useDashboardCardShellSx,
  useDashboardCardTitleSx,
  useDashboardCardValueSx,
  useDashboardLookActive,
} from '@/components/dashboard/dashboardCardStyles'
import { premiumTokens } from '@/theme/tokens'
import { formatCurrency } from '@/utils/format'

export interface EmAndamentoPorEtapaItem {
  etapa: string
  quantidade: number
  ordem: number
  /** Soma % A INDENIZAR quando a etapa é Auditoria ou IMH */
  valor?: number
}

interface EmAndamentoCardProps {
  total: number
  porEtapa: EmAndamentoPorEtapaItem[]
  onClick?: () => void
}

export function EmAndamentoCard({ total, porEtapa, onClick }: EmAndamentoCardProps) {
  const shellSx = useDashboardCardShellSx()
  const titleSx = useDashboardCardTitleSx()
  const valueSx = useDashboardCardValueSx()
  const dashboardLook = useDashboardLookActive()
  const accent = dashboardLook ? '#FFFFFF' : premiumTokens.primaryDark

  const content = (
    <CardContent sx={{ height: '100%', display: 'flex', flexDirection: 'column', gap: 1.5 }}>
      <Box sx={{ display: 'flex', justifyContent: 'space-between', alignItems: 'flex-start' }}>
        <Box>
          <Typography sx={titleSx}>Em Andamento</Typography>
          <Typography variant="h4" sx={{ ...valueSx, mt: 0.75 }}>
            {total}
          </Typography>
          <Typography
            variant="caption"
            color={dashboardLook ? undefined : 'text.secondary'}
            sx={{ color: dashboardLook ? '#FFFFFF' : undefined }}
          >
            {total === 1 ? 'PED ativo na timeline' : 'PEDs ativos na timeline'}
          </Typography>
        </Box>
        <Box
          sx={{
            width: 40,
            height: 40,
            borderRadius: `${premiumTokens.radiusSm}px`,
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            bgcolor: dashboardLook ? 'rgba(255,255,255,0.12)' : alpha(accent, 0.12),
            color: accent,
            border: `1px solid ${dashboardLook ? 'rgba(255,255,255,0.35)' : alpha(accent, 0.2)}`,
            flexShrink: 0,
            ...dashboardCardIconOffsetSx,
          }}
        >
          <PendingActionsIcon fontSize="small" />
        </Box>
      </Box>

      <Box sx={{ flex: 1, minHeight: 0 }}>
        <Typography
          variant="subtitle2"
          sx={{ fontWeight: 700, mb: 1, color: dashboardLook ? '#FFFFFF' : undefined }}
        >
          Nos cards da timeline
        </Typography>
        {porEtapa.length === 0 ? (
          <Typography
            variant="body2"
            color={dashboardLook ? undefined : 'text.secondary'}
            sx={{ color: dashboardLook ? '#FFFFFF' : undefined }}
          >
            Nenhum PED ativo no momento.
          </Typography>
        ) : (
          <Box
            component="ul"
            sx={{
              m: 0,
              p: 0,
              listStyle: 'none',
              display: 'flex',
              flexDirection: 'column',
              gap: 0.75,
              maxHeight: { xs: 220, lg: 'none' },
              overflowY: 'auto',
              flex: 1,
              minHeight: 0,
            }}
          >
            {porEtapa.map((item) => (
              <Box
                component="li"
                key={`${item.ordem}-${item.etapa}`}
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  gap: 1,
                  px: 1.25,
                  py: 0.75,
                  borderRadius: 1.5,
                  bgcolor: dashboardLook ? 'rgba(255,255,255,0.08)' : alpha(premiumTokens.primaryDark, 0.06),
                  border: `1px solid ${dashboardLook ? 'rgba(255,255,255,0.28)' : alpha(premiumTokens.primaryDark, 0.14)}`,
                }}
              >
                <Box sx={{ minWidth: 0 }}>
                  <Typography
                    variant="body2"
                    sx={{ fontWeight: 600, color: dashboardLook ? '#FFFFFF' : undefined }}
                  >
                    {item.etapa}
                  </Typography>
                  {item.valor != null && item.valor > 0 ? (
                    <Typography
                      variant="caption"
                      sx={{
                        color: accent,
                        fontWeight: 700,
                        fontVariantNumeric: 'tabular-nums',
                      }}
                    >
                      Valor a indenizar {formatCurrency(item.valor)}
                    </Typography>
                  ) : null}
                </Box>
                <Typography
                  variant="body2"
                  sx={{
                    fontWeight: 800,
                    color: accent,
                    flexShrink: 0,
                    fontVariantNumeric: 'tabular-nums',
                  }}
                >
                  {item.quantidade} PED{item.quantidade === 1 ? '' : 's'}
                </Typography>
              </Box>
            ))}
          </Box>
        )}
      </Box>

      {onClick && (
        <Typography
          variant="caption"
          color={dashboardLook ? undefined : 'text.secondary'}
          sx={{ color: dashboardLook ? '#FFFFFF' : undefined }}
        >
          Clique para ver a lista completa
        </Typography>
      )}
    </CardContent>
  )

  return (
    <Card className={DASHBOARD_LOOK_CARD_CLASS} sx={shellSx}>
      {onClick ? (
        <CardActionArea
          onClick={onClick}
          sx={{ height: '100%', alignItems: 'stretch' }}
          aria-label="Em andamento — ver detalhes dos PEDs por card da timeline"
        >
          {content}
        </CardActionArea>
      ) : (
        content
      )}
    </Card>
  )
}
