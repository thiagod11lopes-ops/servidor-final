import { Alert, Box, Button, Stack, Typography } from '@mui/material'
import type { ReactNode } from 'react'
import { evaluateDataSourceGuard } from '@/config/productionGuard'
import { BrandLogo } from '@/components/common/BrandLogo'

/**
 * Bloqueia app em ambiente real sem Supabase; avisa forte em local/demo.
 */
export function NonProductionDataSourceGate({ children }: { children: ReactNode }) {
  const guard = evaluateDataSourceGuard()

  if (guard.level === 'ok') {
    return <>{children}</>
  }

  if (guard.level === 'block') {
    return (
      <Box
        sx={{
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          px: 2,
          py: 4,
          bgcolor: 'background.default',
        }}
      >
        <Box sx={{ width: '100%', maxWidth: 520 }}>
          <Box sx={{ display: 'flex', justifyContent: 'center', mb: 2 }}>
            <BrandLogo />
          </Box>
          <Alert severity="error" variant="filled" sx={{ mb: 2 }}>
            <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 0.5 }}>
              {guard.title}
            </Typography>
            <Typography variant="body2">{guard.message}</Typography>
          </Alert>
          <Stack spacing={0.5} sx={{ mb: 2 }}>
            {guard.details.map((line) => (
              <Typography key={line} variant="caption" color="text.secondary" component="div">
                {line}
              </Typography>
            ))}
          </Stack>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            No Dashboard do servidor, confira se o Supabase está no ar e se{' '}
            <code>server-config.js</code> define <code>dataSource: &quot;supabase&quot;</code> com URL e
            chave anônima.
          </Typography>
          <Button fullWidth variant="contained" onClick={() => window.location.reload()}>
            Tentar novamente
          </Button>
        </Box>
      </Box>
    )
  }

  // warn: faixa fixa + conteúdo
  const severity = guard.kind === 'demo' ? 'warning' : 'error'
  return (
    <>
      <Alert
        severity={severity}
        variant="filled"
        sx={{
          borderRadius: 0,
          py: 0.75,
          '& .MuiAlert-message': { width: '100%' },
        }}
      >
        <Typography variant="body2" sx={{ fontWeight: 700 }}>
          {guard.title}
        </Typography>
        <Typography variant="caption" component="div" sx={{ opacity: 0.95 }}>
          {guard.message}
        </Typography>
      </Alert>
      {children}
    </>
  )
}
