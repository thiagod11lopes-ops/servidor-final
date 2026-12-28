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
import ArchiveIcon from '@mui/icons-material/Archive'
import ChatBubbleOutlineRoundedIcon from '@mui/icons-material/ChatBubbleOutlineRounded'
import DashboardIcon from '@mui/icons-material/Dashboard'
import PeopleIcon from '@mui/icons-material/People'
import AssessmentIcon from '@mui/icons-material/Assessment'
import TimelineIcon from '@mui/icons-material/Timeline'
import ScheduleIcon from '@mui/icons-material/Schedule'
import AccountBalanceWalletIcon from '@mui/icons-material/AccountBalanceWallet'
import SettingsIcon from '@mui/icons-material/Settings'
import DnsIcon from '@mui/icons-material/Dns'
import { NavLink } from 'react-router-dom'
import { BrandLogo } from '@/components/common/BrandLogo'
import { ChatDeliverySync } from '@/components/chat/ChatDeliverySync'
import { useGestorAuth } from '@/contexts/AuthContext'
import { usePortalPaths } from '@/contexts/DemoRouteContext'
import { env } from '@/config/env'
import { useChatUnreadCount } from '@/hooks/useChat'
import { useDesdeCadastroLabel } from '@/hooks/useDesdeCadastroLabel'
import { useMemo, type ReactNode } from 'react'
import { SidebarRailToggle } from '@/layouts/SidebarRailToggle'
import { sidebarNavSelectedSx } from '@/layouts/sidebarNavSelectedSx'
import {
  SIDEBAR_EXPANDED_WIDTH_GESTOR,
  useSidebarRail,
} from '@/layouts/sidebarRail'

const DRAWER_WIDTH = SIDEBAR_EXPANDED_WIDTH_GESTOR

const menuItems: { path: string; label: string; icon: ReactNode; chat?: boolean }[] = [
  { path: '/gestor/dashboard', label: 'Dashboard', icon: <DashboardIcon /> },
  { path: '/gestor/timeline', label: 'Timeline', icon: <TimelineIcon /> },
  { path: '/gestor/cadastros', label: 'Cadastro', icon: <PeopleIcon /> },
  { path: '/gestor/prazos', label: 'Prazos', icon: <ScheduleIcon /> },
  {
    path: '/gestor/bate-papo',
    label: 'Bate-papo',
    icon: <ChatBubbleOutlineRoundedIcon />,
    chat: true,
  },
  { path: '/gestor/balanco', label: 'Balanço', icon: <AccountBalanceWalletIcon /> },
  { path: '/gestor/relatorios', label: 'Relatório', icon: <AssessmentIcon /> },
  { path: '/gestor/arquivados', label: 'Arquivados', icon: <ArchiveIcon /> },
  { path: '/gestor/servidor', label: 'Servidor', icon: <DnsIcon /> },
  { path: '/gestor/configuracao', label: 'Configurações', icon: <SettingsIcon /> },
]

interface SidebarProps {
  mobileOpen: boolean
  onClose: () => void
}

export function Sidebar({ mobileOpen, onClose }: SidebarProps) {
  const { user } = useGestorAuth()
  const { mapPath, demoBannerHeight } = usePortalPaths()
  const theme = useTheme()
  const isMobile = useMediaQuery(theme.breakpoints.down('md'))
  const { collapsed, toggle, width } = useSidebarRail(DRAWER_WIDTH)
  const visibleMenuItems = menuItems
  const railCollapsed = collapsed && !isMobile
  const { data: chatUnread = 0 } = useChatUnreadCount()

  const displayNameBase = useMemo(() => {
    if (!user) return ''
    const rawNome = String(user.nome || '').trim()
    const emailLocal = String(user.email || '')
      .split('@')[0]
      .trim()
    const looksLikeCodigo =
      !rawNome ||
      rawNome.toLowerCase() === emailLocal.toLowerCase() ||
      /^\d+$/.test(rawNome) ||
      /^HNMD-/i.test(rawNome)
    return (
      (!looksLikeCodigo ? rawNome : '') ||
      env.gestorNome ||
      rawNome ||
      emailLocal ||
      ''
    )
  }, [user])

  const loggedUserLabel = useMemo(() => {
    if (!user) return ''
    const preferred = displayNameBase || 'Gestor'
    return user.posto ? `${user.posto} ${preferred}` : preferred
  }, [user, displayNameBase])

  const isGestorRole = user?.perfil === 'GESTOR'
  const { desdeLabel } = useDesdeCadastroLabel({
    enabled: Boolean(user),
    isGestorRole: Boolean(isGestorRole),
    displayName: displayNameBase || loggedUserLabel,
  })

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
            Usuário logado: {loggedUserLabel}
          </Typography>
          {desdeLabel && (
            <Typography
              variant="caption"
              sx={{ display: 'block', mt: 0.5, color: 'text.secondary', letterSpacing: '-0.01em' }}
            >
              {desdeLabel}
            </Typography>
          )}
        </Box>
      ) : null}
      {user && !railCollapsed ? <Divider /> : null}
      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto', display: 'flex', flexDirection: 'column' }}>
        <List sx={{ px: railCollapsed ? 0.75 : 0.5, py: 1, flexShrink: 0 }}>
          {visibleMenuItems.map((item) => {
            const button = (
              <ListItemButton
                component={NavLink}
                to={mapPath(item.path)}
                onClick={isMobile ? onClose : undefined}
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
                  {item.chat ? (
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
                    primary={item.label}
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
              <Tooltip key={item.path} title={item.label} placement="right">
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

export { DRAWER_WIDTH }
