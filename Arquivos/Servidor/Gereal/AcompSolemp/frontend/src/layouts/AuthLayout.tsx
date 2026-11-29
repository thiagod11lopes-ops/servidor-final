import { Box, Paper, ThemeProvider } from '@mui/material'
import { Outlet, useLocation } from 'react-router-dom'
import { useThemeMode } from '@/contexts/ThemeContext'
import { dashboardTheme, lightTheme } from '@/theme/theme'
import { dashboardLookTokens, getDashboardGradientBg, premiumTokens } from '@/theme/tokens'

/**
 * Autenticação: visual padrão Raycast, ou aparência do Dashboard quando habilitada.
 */
export function AuthLayout() {
  const { pathname } = useLocation()
  const { dashboardLook } = useThemeMode()
  const wideLogin = pathname === '/login' || pathname.endsWith('/login')
  const activeTheme = dashboardLook ? dashboardTheme : lightTheme

  return (
    <Box
      sx={{
        minHeight: '100vh',
        display: 'flex',
        alignItems: 'center',
        justifyContent: 'center',
        position: 'relative',
        overflow: 'hidden',
        color: dashboardLook ? dashboardLookTokens.text : '#1D1D1F',
        background: dashboardLook
          ? undefined
          : `
          radial-gradient(ellipse 90% 60% at 15% -5%, rgba(85, 139, 113, 0.16), transparent 55%),
          radial-gradient(ellipse 70% 50% at 100% 100%, rgba(255, 159, 10, 0.08), transparent 50%),
          #F5F5F7
        `,
        backgroundColor: dashboardLook ? dashboardLookTokens.bgSolid : undefined,
        backgroundImage: dashboardLook
          ? getDashboardGradientBg(import.meta.env.BASE_URL || '/')
          : undefined,
        backgroundSize: dashboardLook ? 'cover' : undefined,
        backgroundPosition: dashboardLook ? 'center' : undefined,
        backgroundRepeat: dashboardLook ? 'no-repeat' : undefined,
        backgroundAttachment: 'fixed',
        p: { xs: 2, sm: 3 },
        '&::before': dashboardLook
          ? undefined
          : {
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
      <ThemeProvider theme={activeTheme}>
        <Paper
          elevation={0}
          sx={{
            position: 'relative',
            width: '100%',
            maxWidth: wideLogin ? 640 : 440,
            p: { xs: 3, sm: 4 },
            borderRadius: '18px',
            overflow: 'hidden',
            color: dashboardLook ? dashboardLookTokens.text : '#1D1D1F',
            bgcolor: dashboardLook ? dashboardLookTokens.authCard : '#FFFFFF',
            border: dashboardLook
              ? `1px solid ${dashboardLookTokens.border}`
              : '1px solid rgba(0,0,0,0.08)',
            boxShadow: dashboardLook
              ? dashboardLookTokens.shadow
              : '0 1px 2px rgba(0,0,0,0.04), 0 24px 48px rgba(0,0,0,0.08), 0 0 0 1px rgba(0,0,0,0.03)',
            backdropFilter: dashboardLook ? 'blur(16px) saturate(140%)' : undefined,
            '& .MuiTypography-root': {
              color: 'inherit',
            },
            '& .MuiTypography-colorTextSecondary, & .MuiFormHelperText-root': {
              color: dashboardLook
                ? `${dashboardLookTokens.textSecondary} !important`
                : undefined,
            },
            '& .MuiInputBase-input': {
              color: dashboardLook ? dashboardLookTokens.text : undefined,
              WebkitTextFillColor: dashboardLook ? dashboardLookTokens.text : undefined,
            },
            '& .MuiInputLabel-root': {
              color: dashboardLook ? dashboardLookTokens.textSecondary : undefined,
            },
            '& .MuiCheckbox-root, & .MuiSwitch-root .MuiSwitch-switchBase': {
              color: dashboardLook ? dashboardLookTokens.primaryLight : undefined,
            },
            '&::before': {
              content: '""',
              position: 'absolute',
              top: 0,
              left: 0,
              right: 0,
              height: 3,
              background: dashboardLook
                ? `linear-gradient(90deg, ${dashboardLookTokens.primary}, ${dashboardLookTokens.primaryLight})`
                : `linear-gradient(90deg, ${premiumTokens.primary}, ${premiumTokens.orange})`,
            },
          }}
        >
          <Outlet />
        </Paper>
      </ThemeProvider>
    </Box>
  )
}
