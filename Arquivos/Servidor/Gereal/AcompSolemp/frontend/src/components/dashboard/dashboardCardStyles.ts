import { useThemeMode } from '@/contexts/ThemeContext'
import { premiumTokens } from '@/theme/tokens'

/** Classe CSS — força transparência e tipografia branca com aparência do Dashboard. */
export const DASHBOARD_LOOK_CARD_CLASS = 'dash-look-card'

const shellBase = {
  height: '100%',
  borderRadius: 3,
  transition: 'transform 0.2s ease, box-shadow 0.2s ease, background 0.2s ease, border-color 0.2s ease',
  overflow: 'hidden',
} as const

/** Fundo em degradê branco → verde institucional (card Processos Concluídos). */
export const dashboardCardShellSx = {
  ...shellBase,
  border: `1px solid ${premiumTokens.primary}33`,
  background: `linear-gradient(165deg, #FFFFFF 0%, #F3F8F5 38%, ${premiumTokens.primaryLight}55 72%, ${premiumTokens.primary} 100%)`,
  boxShadow: '0 10px 28px rgba(63, 107, 86, 0.14)',
  '&:hover': {
    transform: 'translateY(-4px)',
    boxShadow: '0 16px 36px rgba(63, 107, 86, 0.22)',
  },
} as const

/** Shell transparente — aparência do Dashboard ligada. */
export const dashboardLookCardShellSx = {
  ...shellBase,
  border: '1px solid rgba(255, 255, 255, 0.34)',
  background: 'transparent !important',
  backgroundColor: 'transparent !important',
  backgroundImage: 'none !important',
  boxShadow: 'none',
  color: '#FFFFFF',
  backdropFilter: 'none',
  WebkitBackdropFilter: 'none',
  bgcolor: 'transparent',
  '&:hover': {
    transform: 'translateY(-4px)',
    boxShadow: 'none',
    borderColor: 'rgba(255, 255, 255, 0.48)',
    background: 'rgba(255, 255, 255, 0.06) !important',
    backgroundColor: 'rgba(255, 255, 255, 0.06) !important',
  },
} as const

/** Título no canto superior — mesmo padrão tipográfico do card Processos Concluídos. */
export const dashboardCardTitleSx = {
  fontWeight: 800,
  fontSize: '0.95rem',
  letterSpacing: '-0.03em',
  lineHeight: 1.2,
  color: premiumTokens.primaryDark,
  textShadow: '0 1px 2px rgba(0,0,0,0.08)',
} as const

export const dashboardLookCardTitleSx = {
  fontWeight: 800,
  fontSize: '0.95rem',
  letterSpacing: '-0.03em',
  lineHeight: 1.2,
  color: '#FFFFFF',
  textShadow: '0 1px 2px rgba(0,0,0,0.35)',
} as const

/** Valor principal (números) no card. */
export const dashboardCardValueSx = {
  fontWeight: 800,
  letterSpacing: '-0.03em',
  color: premiumTokens.primaryDark,
} as const

export const dashboardLookCardValueSx = {
  fontWeight: 800,
  letterSpacing: '-0.03em',
  color: '#FFFFFF',
} as const

/** Ícone do card — deslocado 25% para cima (10% + 15%). */
export const dashboardCardIconOffsetSx = {
  transform: 'translateY(-25%)',
} as const

export function useDashboardCardShellSx() {
  const { dashboardLook } = useThemeMode()
  return dashboardLook ? dashboardLookCardShellSx : dashboardCardShellSx
}

export function useDashboardCardTitleSx() {
  const { dashboardLook } = useThemeMode()
  return dashboardLook ? dashboardLookCardTitleSx : dashboardCardTitleSx
}

export function useDashboardCardValueSx() {
  const { dashboardLook } = useThemeMode()
  return dashboardLook ? dashboardLookCardValueSx : dashboardCardValueSx
}

export function useDashboardLookActive() {
  return useThemeMode().dashboardLook
}
