import { useEffect } from 'react'
import { Box, CssBaseline, Paper, ThemeProvider } from '@mui/material'
import { Outlet, useLocation } from 'react-router-dom'
import { applyDocumentTheme, useThemeMode } from '@/contexts/ThemeContext'
import { lightTheme } from '@/theme/theme'
import { premiumTokens } from '@/theme/tokens'

/**
 * Entrada do sistema: sempre clara, sem opção de modo escuro.
 * A preferência escura do usuário volta a valer depois do login.
 */
export function AuthLayout() {
  const { pathname } = useLocation()
  const { dashboardLook } = useThemeMode()
  const wideLogin =
    pathname === '/login' || pathname.endsWith('/login') || pathname === '/admin/setores'

  useEffect(() => {
    applyDocumentTheme(false)
    // O ThemeProvider pai reaplica a preferência salva depois deste efeito.
    queueMicrotask(() => applyDocumentTheme(false))
    return () => applyDocumentTheme(dashboardLook)
  }, [dashboardLook])

  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        overflow: 'hidden',
        color: '#1D1D1F',
        background: `
          radial-gradient(ellipse 90% 60% at 15% -5%, rgba(85, 139, 113, 0.16), transparent 55%),
          radial-gradient(ellipse 70% 50% at 100% 100%, rgba(255, 159, 10, 0.08), transparent 50%),
          #F5F5F7
        `,
        p: { xs: 2, sm: 3 },
        '&::before': {
          content: '""',
          position: 'absolute',
          inset: 0,
          backgroundImage: 'radial-gradient(rgba(0,0,0,0.04) 1px, transparent 1px)',
          backgroundSize: '22px 22px',
          maskImage: 'radial-gradient(ellipse 70% 60% at 50% 40%, black, transparent)',
          pointerEvents: 'none',
        },
      }}
    >
      <ThemeProvider theme={lightTheme}>
        <CssBaseline />
        <Paper
          elevation={0}
          sx={{
            position: 'relative',
            width: '100%',
            maxWidth: wideLogin ? 640 : 440,
            p: { xs: 3, sm: 4 },
            borderRadius: '18px',
            overflow: 'hidden',
            color: '#1D1D1F',
            bgcolor: '#FFFFFF',
            border: '1px solid rgba(0,0,0,0.08)',
            boxShadow:
              '0 1px 2px rgba(0,0,0,0.04), 0 24px 48px rgba(0,0,0,0.08), 0 0 0 1px rgba(0,0,0,0.03)',
            '& .MuiTypography-root': {
              color: 'inherit',
            },
            '&::before': {
              content: '""',
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              height: 3,
              background: `linear-gradient(90deg, ${premiumTokens.primary}, ${premiumTokens.orange})`,
            },
          }}
        >
          <Outlet />
        </Paper>
      </ThemeProvider>
    </Box>
  )
}
