import {
  AppBar,
  Toolbar,
  IconButton,
  Typography,
  Box,
  Avatar,
  Menu,
  MenuItem,
  Tooltip,
  Badge,
} from '@mui/material'
import MenuIcon from '@mui/icons-material/Menu'
import LogoutIcon from '@mui/icons-material/Logout'
import UndoIcon from '@mui/icons-material/Undo'
import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { useGestorAuth } from '@/contexts/AuthContext'
import { usePortalPaths } from '@/contexts/DemoRouteContext'
import { ThemeToggleButton } from '@/components/common/ThemeToggleButton'
import { NotificationPanel } from '@/components/notifications/NotificationPanel'
import { GlobalProcessSearch } from '@/components/common/GlobalProcessSearch'
import { TopBarTitle } from '@/components/common/TopBarTitle'
import { ImpersonationBanner } from '@/components/gestor/ImpersonationBanner'
import { DRAWER_WIDTH } from './Sidebar'
import { useSidebarRail } from '@/layouts/sidebarRail'
import { TIPOS_NOTIFICACAO_REVERSAO, notificacaoPertenceAosTipos } from '@/utils/notificacoes'
import { useNotifications } from '@/hooks/useCadastros'

interface TopBarProps {
  onMenuClick: () => void
}

export function TopBar({ onMenuClick }: TopBarProps) {
  const { user, logout } = useGestorAuth()
  const { demoBannerHeight, mapPath } = usePortalPaths()
  const navigate = useNavigate()
  const [anchorEl, setAnchorEl] = useState<null | HTMLElement>(null)
  const perfilNotif = user?.perfil ?? null
  const { data: notifications = [] } = useNotifications(perfilNotif, null)
  const reversoesNaoLidas = notifications.filter(
    (n) =>
      !n.lida && notificacaoPertenceAosTipos(n, TIPOS_NOTIFICACAO_REVERSAO),
  ).length

  const { width: drawerWidth } = useSidebarRail(DRAWER_WIDTH)

  const handleLogout = async () => {
    await logout()
    navigate('/login')
  }

  return (
    <AppBar
      position="fixed"
      color="inherit"
      elevation={0}
      sx={{
        width: { md: `calc(100% - ${drawerWidth}px)` },
        ml: { md: `${drawerWidth}px` },
        top: demoBannerHeight,
        borderBottom: 1,
        borderColor: 'divider',
        bgcolor: 'background.paper',
        transition: (t) =>
          t.transitions.create(['width', 'margin'], {
            easing: t.transitions.easing.sharp,
            duration: t.transitions.duration.enteringScreen,
          }),
      }}
    >
      <ImpersonationBanner />
      <Toolbar>
        <IconButton
          color="inherit"
          edge="start"
          onClick={onMenuClick}
          sx={{ mr: 2, display: { md: 'none' } }}
        >
          <MenuIcon />
        </IconButton>
        <TopBarTitle fallback="Portal do Gestor — SOLEMP" />
        <Box sx={{ flexGrow: { xs: 1, sm: 0 }, mr: 1, display: 'flex', justifyContent: 'flex-end' }}>
          <GlobalProcessSearch portal="gestor" />
        </Box>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
          <Tooltip title="Reversões">
            <IconButton
              color="inherit"
              aria-label="Reversões"
              onClick={() => navigate(mapPath('/gestor/reversoes'))}
            >
              <Badge badgeContent={reversoesNaoLidas} color="warning" max={99}>
                <UndoIcon />
              </Badge>
            </IconButton>
          </Tooltip>
          <ThemeToggleButton />
          <NotificationPanel excludeTipos={TIPOS_NOTIFICACAO_REVERSAO} />
          <IconButton onClick={(e) => setAnchorEl(e.currentTarget)}>
            <Avatar sx={{ width: 36, height: 36, bgcolor: 'primary.main', fontSize: 14 }}>
              {user?.nome.charAt(0)}
            </Avatar>
          </IconButton>
          <Menu anchorEl={anchorEl} open={Boolean(anchorEl)} onClose={() => setAnchorEl(null)}>
            <MenuItem disabled>
              <Typography variant="body2">
                {user?.posto} {user?.nome}
              </Typography>
            </MenuItem>
            <MenuItem onClick={() => void handleLogout()}>
              <LogoutIcon fontSize="small" sx={{ mr: 1 }} />
              Sair
            </MenuItem>
          </Menu>
        </Box>
      </Toolbar>
    </AppBar>
  )
}
