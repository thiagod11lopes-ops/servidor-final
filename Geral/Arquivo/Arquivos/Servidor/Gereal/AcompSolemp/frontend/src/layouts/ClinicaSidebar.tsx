import {
  Badge,
  Drawer,
  List,
  ListItemButton,
  ListItemIcon,
  ListItemText,
  Toolbar,
  Box,
  Typography,
  Divider,
  Tooltip,
  useMediaQuery,
  useTheme,
} from '@mui/material'
import DashboardIcon from '@mui/icons-material/Dashboard'
import ListAltIcon from '@mui/icons-material/ListAlt'
import AddIcon from '@mui/icons-material/Add'
import ChatBubbleOutlineRoundedIcon from '@mui/icons-material/ChatBubbleOutlineRounded'
import TableChartIcon from '@mui/icons-material/TableChart'
import TimelineIcon from '@mui/icons-material/Timeline'
import AccountBalanceIcon from '@mui/icons-material/AccountBalance'
import { useMemo } from 'react'
import { NavLink, useLocation } from 'react-router-dom'
import { BrandLogo } from '@/components/common/BrandLogo'
import { ChatDeliverySync } from '@/components/chat/ChatDeliverySync'
import { useClinicaAuth } from '@/contexts/AuthContext'
import { usePortalPaths } from '@/contexts/DemoRouteContext'
import { useClinicas } from '@/hooks/useCadastros'
import { useChatUnreadCount } from '@/hooks/useChat'
import { useDesdeCadastroLabel } from '@/hooks/useDesdeCadastroLabel'
import { shortClinicaDisplayName } from '@/utils/clinicaDisplayName'
import { stripDemoRouteBase } from '@/utils/portalPaths'
import { SidebarRailToggle } from '@/layouts/SidebarRailToggle'
import { sidebarNavSelectedSx } from '@/layouts/sidebarNavSelectedSx'
import {
  SIDEBAR_EXPANDED_WIDTH_CLINICA,
  useSidebarRail,
} from '@/layouts/sidebarRail'

const DRAWER_WIDTH = SIDEBAR_EXPANDED_WIDTH_CLINICA

const MENU_ITEMS = [
  { path: '/clinica/dashboard', label: 'Dashboard', icon: <DashboardIcon />, end: true },
  { path: '/clinica/pedidos/novo', label: 'Enviar', icon: <AddIcon />, end: false },
  {
    path: '/clinica/planilhas',
    label: 'Planilhas',
    icon: <TableChartIcon />,
    end: true,
    medicamentoOnly: true,
  },
  { path: '/clinica/pedidos', label: 'Enviados', icon: <ListAltIcon />, end: true },
  { path: '/clinica/timelines', label: 'Timeline', icon: <TimelineIcon />, end: true },
  {
    path: '/clinica/balanco',
    label: 'Balanço',
    icon: <AccountBalanceIcon />,
    end: true,
  },
  {
    path: '/clinica/bate-papo',
    label: 'Bate-papo',
    icon: <ChatBubbleOutlineRoundedIcon />,
    end: true,
    chat: true,
  },
] as const

function isMenuPathActive(pathname: string, itemPath: string): boolean {
  const path = stripDemoRouteBase(pathname)
  if (itemPath === '/clinica/dashboard') {
    return path === '/clinica/dashboard' || path.startsWith('/clinica/dashboard/')
  }
  if (itemPath === '/clinica/planilhas') {
    return path === '/clinica/planilhas' || path.startsWith('/clinica/planilhas/')
  }
  if (itemPath === '/clinica/pedidos/novo') {
    return path.startsWith('/clinica/pedidos/novo')
  }
  if (itemPath === '/clinica/pedidos') {
    return (
      path === '/clinica/pedidos' ||
      (path.startsWith('/clinica/pedidos/') && !path.startsWith('/clinica/pedidos/novo'))
    )
  }
  if (itemPath === '/clinica/timelines') {
    return path.startsWith('/clinica/timeline')
  }
  if (itemPath === '/clinica/bate-papo') {
    return path === '/clinica/bate-papo' || path.startsWith('/clinica/bate-papo/')
  }
  return path === itemPath || path.startsWith(`${itemPath}/`)
}

interface ClinicaSidebarProps {
  mobileOpen: boolean
  onClose: () => void
}

export function ClinicaSidebar({ mobileOpen, onClose }: ClinicaSidebarProps) {
  const { user } = useClinicaAuth()
  const { data: clinicas = [] } = useClinicas()
  const { mapPath, demoBannerHeight } = usePortalPaths()
  const location = useLocation()
  const theme = useTheme()
  const isMobile = useMediaQuery(theme.breakpoints.down('md'))
  const { collapsed, toggle, width } = useSidebarRail(DRAWER_WIDTH)
  const railCollapsed = collapsed && !isMobile
  const { data: chatUnread = 0 } = useChatUnreadCount()
  const loggedLabel = user
    ? user.posto
      ? `${user.posto} ${user.nome}`
      : user.nome
    : ''
  const { desdeLabel, setorNome } = useDesdeCadastroLabel({
    enabled: Boolean(user),
    isGestorRole: false,
    displayName: loggedLabel,
  })

  const clinica = clinicas.find((c) => c.id === user?.clinicaId)
  const isMedicamento =
    user?.perfil === 'MEDICAMENTO' || clinica?.tipo === 'medicamento'
  const setorExibido = shortClinicaDisplayName(clinica?.nome || setorNome || '')

  const menuItems = useMemo(
    () =>
      MENU_ITEMS.filter((item) =>
        'medicamentoOnly' in item && item.medicamentoOnly ? isMedicamento : true,
      ),
    [isMedicamento],
  )

  const drawerPaperSx = {
    width: isMobile ? DRAWER_WIDTH : width,
    boxSizing: 'border-box' as const,
    display: 'flex',
    flexDirection: 'column' as const,
    overflowX: 'hidden' as const,
    transition: theme.transitions.create('width', {
      easing: theme.transitions.easing.sharp,
      duration: theme.transitions.duration.enteringScreen,
    }),
    height: demoBannerHeight > 0 ? `calc(100% - ${demoBannerHeight}px)` : '100%',
    ...(demoBannerHeight > 0 && {
      top: demoBannerHeight,
    }),
  }

  const drawer = (
    <Box sx={{ display: 'flex', flexDirection: 'column', height: '100%' }}>
      <Toolbar
        sx={{
          px: railCollapsed ? 0.75 : 2.25,
          py: railCollapsed ? 1.25 : 0,
          minHeight: railCollapsed ? 96 : 72,
          flexShrink: 0,
          display: 'flex',
          flexDirection: railCollapsed ? 'column' : 'row',
          alignItems: 'center',
          justifyContent: railCollapsed ? 'center' : 'space-between',
          gap: 1,
        }}
      >
        <BrandLogo iconOnly={railCollapsed} />
        {!isMobile ? <SidebarRailToggle collapsed={collapsed} onToggle={toggle} /> : null}
      </Toolbar>
      <Divider />
      {user && !railCollapsed ? (
        <Box sx={{ px: 2.25, py: 1.75, flexShrink: 0 }}>
          <Typography variant="body2" sx={{ fontWeight: 600, letterSpacing: '-0.015em' }}>
            Usuário logado: {loggedLabel}
          </Typography>
          {setorExibido ? (
            <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 0.35 }}>
              {setorExibido}
              {isMedicamento ? ' · Medicamento' : ''}
            </Typography>
          ) : null}
          {desdeLabel ? (
            <Typography
              variant="caption"
              sx={{ display: 'block', mt: 0.35, color: 'text.secondary', letterSpacing: '-0.01em' }}
            >
              {desdeLabel}
            </Typography>
          ) : null}
        </Box>
      ) : null}
      {user && !railCollapsed ? <Divider /> : null}
      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', flexDirection: 'column' }}>
        <List sx={{ px: railCollapsed ? 0.75 : 0.5, py: 1, flexShrink: 0 }}>
          {menuItems.map((item) => {
            const selected = isMenuPathActive(location.pathname, item.path)
            const label =
              isMedicamento && item.path === '/clinica/pedidos/novo'
                ? 'Lançamento'
                : item.label
            const button = (
              <ListItemButton
                component={NavLink}
                to={mapPath(item.path)}
                end={item.end}
                onClick={isMobile ? onClose : undefined}
                selected={selected}
                sx={{
                  justifyContent: railCollapsed ? 'center' : 'flex-start',
                  px: railCollapsed ? 1 : 2,
                  minHeight: 44,
                  ...sidebarNavSelectedSx,
                }}
              >
                <ListItemIcon
                  sx={{
                    minWidth: railCollapsed ? 0 : 38,
                    color: 'text.secondary',
                    justifyContent: 'center',
                  }}
                >
                  {'chat' in item && item.chat ? (
                    <Badge
                      color="error"
                      badgeContent={chatUnread}
                      invisible={chatUnread < 1}
                      max={99}
                      overlap="circular"
                    >
                      {item.icon}
                    </Badge>
                  ) : (
                    item.icon
                  )}
                </ListItemIcon>
                {!railCollapsed ? (
                  <ListItemText
                    primary={label}
                    slotProps={{
                      primary: {
                        sx: { fontWeight: 600, fontSize: '0.925rem', letterSpacing: '-0.015em' },
                      },
                    }}
                  />
                ) : null}
              </ListItemButton>
            )
            return railCollapsed ? (
              <Tooltip key={item.path} title={label} placement="right">
                <Box>{button}</Box>
              </Tooltip>
            ) : (
              <Box key={item.path}>{button}</Box>
            )
          })}
        </List>
        <ChatDeliverySync />
      </Box>
    </Box>
  )

  return (
    <Box
      component="nav"
      sx={{
        width: { md: width },
        flexShrink: { md: 0 },
        transition: theme.transitions.create('width', {
          easing: theme.transitions.easing.sharp,
          duration: theme.transitions.duration.enteringScreen,
        }),
      }}
    >
      <Drawer
        variant="temporary"
        open={mobileOpen}
        onClose={onClose}
        ModalProps={{ keepMounted: true }}
        sx={{
          display: { xs: 'block', md: 'none' },
          '& .MuiDrawer-paper': { ...drawerPaperSx, width: DRAWER_WIDTH },
        }}
      >
        {drawer}
      </Drawer>
      <Drawer
        variant="permanent"
        sx={{
          display: { xs: 'none', md: 'block' },
          '& .MuiDrawer-paper': drawerPaperSx,
        }}
        open
      >
        {drawer}
      </Drawer>
    </Box>
  )
}

export { DRAWER_WIDTH as CLINICA_DRAWER_WIDTH }
