import { IconButton, Tooltip } from '@mui/material'
import Brightness4Icon from '@mui/icons-material/Brightness4'
import Brightness7Icon from '@mui/icons-material/Brightness7'
import { useThemeMode } from '@/contexts/ThemeContext'

/** Alterna tema claro / escuro (preferência individual do usuário logado). */
export function ThemeToggleButton() {
  const { mode, toggleTheme, dashboardLook } = useThemeMode()

  return (
    <Tooltip title={dashboardLook ? 'Tema claro' : 'Tema escuro (fundo floresta)'}>
      <IconButton
        onClick={toggleTheme}
        color="inherit"
        aria-label="Alternar tema claro ou escuro com fundo floresta"
      >
        {mode === 'dark' ? <Brightness7Icon /> : <Brightness4Icon />}
      </IconButton>
    </Tooltip>
  )
}
