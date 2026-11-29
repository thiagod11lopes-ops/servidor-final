import type { SxProps, Theme } from '@mui/material'

const selectedLook = {
  bgcolor: (theme: Theme) =>
    theme.palette.mode === 'dark'
      ? 'rgba(85, 139, 113, 0.28)'
      : 'rgba(85, 139, 113, 0.16)',
  color: (theme: Theme) =>
    theme.palette.mode === 'dark' ? '#A8D0BC' : '#3F6B56',
  borderRightColor: '#558B71',
  fontWeight: 800,
  '& .MuiListItemIcon-root': {
    color: (theme: Theme) =>
      theme.palette.mode === 'dark' ? '#A8D0BC' : '#3F6B56',
  },
  '& .MuiTypography-root': { fontWeight: 800 },
} as const

const selectedHover = {
  bgcolor: (theme: Theme) =>
    theme.palette.mode === 'dark'
      ? 'rgba(85, 139, 113, 0.36)'
      : 'rgba(85, 139, 113, 0.24)',
} as const

/** Destaque da aba/menu ativo — verde institucional, bem marcado. */
export const sidebarNavSelectedSx: SxProps<Theme> = {
  borderRight: '4px solid transparent',
  transition: 'background-color 0.15s ease, border-color 0.15s ease',
  '&.active, &.Mui-selected': selectedLook,
  '&.active:hover, &.Mui-selected:hover': selectedHover,
}

/**
 * Em sidebars multi-setor (várias abas no mesmo path + ?etapa=),
 * o NavLink marca .active em todas — só Mui-selected deve destacar.
 */
export const sidebarNavMultiEtapaSx: SxProps<Theme> = {
  ...sidebarNavSelectedSx,
  '&.active:not(.Mui-selected)': {
    bgcolor: 'transparent',
    color: 'inherit',
    borderRightColor: 'transparent',
    fontWeight: 'inherit',
    '& .MuiListItemIcon-root': { color: 'inherit' },
    '& .MuiTypography-root': { fontWeight: 600 },
  },
  '&.Mui-selected, &.Mui-selected.active': selectedLook,
  '&.Mui-selected:hover, &.Mui-selected.active:hover': selectedHover,
}
