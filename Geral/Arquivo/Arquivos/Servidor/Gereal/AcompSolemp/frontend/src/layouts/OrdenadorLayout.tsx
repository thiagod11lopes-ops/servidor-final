import { Box, Toolbar } from '@mui/material'
import { useState } from 'react'
import { Outlet } from 'react-router-dom'
import { OrdenadorSidebar, ORDENADOR_DRAWER_WIDTH } from './OrdenadorSidebar'
import { OrdenadorTopBar } from './OrdenadorTopBar'
import { usePortalPaths } from '@/contexts/DemoRouteContext'
import { useThemeMode } from '@/contexts/ThemeContext'
import { useSidebarRail } from '@/layouts/sidebarRail'

export function OrdenadorLayout() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const { demoBannerHeight } = usePortalPaths()
  const { width } = useSidebarRail(ORDENADOR_DRAWER_WIDTH)
  const { dashboardLook } = useThemeMode()

  return (
    <Box
      sx={{
        display: 'flex',
        minHeight: '100vh',
        bgcolor: dashboardLook ? 'transparent' : undefined,
      }}
    >
      <OrdenadorTopBar onMenuClick={() => setMobileOpen(true)} />
      <OrdenadorSidebar mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
      <Box
        component="main"
        sx={{
          flexGrow: 1,
          width: { md: `calc(100% - ${width}px)` },
          bgcolor: dashboardLook ? 'transparent' : 'background.default',
          color: 'text.primary',
          pt: `${demoBannerHeight}px`,
          transition: (theme) =>
            theme.transitions.create('width', {
              easing: theme.transitions.easing.sharp,
              duration: theme.transitions.duration.enteringScreen,
            }),
        }}
      >
        <Toolbar />
        <Box sx={{ p: { xs: 2, md: 3 } }}>
          <Outlet />
        </Box>
      </Box>
    </Box>
  )
}
