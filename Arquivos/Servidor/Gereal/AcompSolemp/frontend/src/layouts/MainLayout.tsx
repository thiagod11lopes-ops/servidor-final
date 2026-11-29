import { Box, Toolbar } from '@mui/material'
import { useState } from 'react'
import { Outlet } from 'react-router-dom'
import { Sidebar, DRAWER_WIDTH } from './Sidebar'
import { TopBar } from './TopBar'
import { useSidebarRail } from '@/layouts/sidebarRail'
import { useThemeMode } from '@/contexts/ThemeContext'
import { GestorBackupRequiredModal } from '@/components/gestor/GestorBackupRequiredModal'

export function MainLayout() {
  const [mobileOpen, setMobileOpen] = useState(false)
  const { width } = useSidebarRail(DRAWER_WIDTH)
  const { dashboardLook } = useThemeMode()

  return (
    <Box
      sx={{
        display: 'flex',
        minHeight: '100vh',
        bgcolor: dashboardLook ? 'transparent' : undefined,
      }}
    >
      <TopBar onMenuClick={() => setMobileOpen(true)} />
      <Sidebar mobileOpen={mobileOpen} onClose={() => setMobileOpen(false)} />
      <Box
        component="main"
        sx={{
          flexGrow: 1,
          width: { md: `calc(100% - ${width}px)` },
          bgcolor: dashboardLook ? 'transparent' : 'background.default',
          color: 'text.primary',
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
      <GestorBackupRequiredModal />
    </Box>
  )
}
