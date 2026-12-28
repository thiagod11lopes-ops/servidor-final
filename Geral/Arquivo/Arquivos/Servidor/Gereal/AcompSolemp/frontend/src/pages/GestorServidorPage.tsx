import { useEffect, useState } from 'react'
import { Alert, Box, Button, Chip, CircularProgress, Typography } from '@mui/material'
import { useAuth } from '@/contexts/AuthContext'
import { supabaseAuthAdapter } from '@/supabase/authAdapter'

export default function GestorServidorPage() {
  const { gestorUser, impersonationTargetEmail } = useAuth()
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    setReady(false)
    setError('')

    async function openDashboard() {
      try {
        if (
          !gestorUser ||
          (gestorUser.perfil !== 'GESTOR' && gestorUser.perfil !== 'ADMINISTRADOR') ||
          impersonationTargetEmail
        ) {
          throw new Error('Apenas o Gestor pode visualizar o painel do servidor.')
        }
        const session = await supabaseAuthAdapter.getSession()
        if (!session?.access_token) {
          throw new Error('Sessão do Gestor expirada. Entre novamente no sistema.')
        }
        const res = await fetch('/painel-servidor/api/view-session', {
          method: 'POST',
          credentials: 'same-origin',
          headers: {
            Authorization: `Bearer ${session.access_token}`,
            'Content-Type': 'application/json',
          },
          body: '{}',
        })
        const data = await res.json().catch(() => null)
        if (!res.ok || !data?.ok) {
          throw new Error(
            data?.error ||
              'Não foi possível abrir o painel do servidor. Verifique se o Dashboard está aberto no computador do servidor.',
          )
        }
        if (!cancelled) setReady(true)
      } catch (e) {
        if (!cancelled) {
          setError(e instanceof Error ? e.message : 'Não foi possível abrir o painel do servidor.')
        }
      }
    }

    void openDashboard()
    return () => {
      cancelled = true
    }
  }, [gestorUser, impersonationTargetEmail, attempt])

  useEffect(() => {
    function onMessage(event: MessageEvent) {
      if (event.origin !== window.location.origin) return
      if (event.data?.type !== 'painel-servidor-sessao-expirada') return
      setReady(false)
      setError('A sessão de visualização expirou. Clique em Recarregar para abrir o painel novamente.')
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [])

  return (
    <Box>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 1.5,
          mb: 1.5,
        }}
      >
        <Typography variant="h5" component="h1" sx={{ fontWeight: 700 }}>
          Servidor
        </Typography>
        <Chip label="Somente visualização" size="small" color="success" variant="outlined" />
        <Button sx={{ ml: 'auto' }} onClick={() => setAttempt((n) => n + 1)}>
          Recarregar
        </Button>
      </Box>
      {error ? (
        <Alert severity="warning">{error}</Alert>
      ) : ready ? (
        <Box
          key={attempt}
          component="iframe"
          title="Painel do servidor — somente visualização"
          src="/painel-servidor/index.html"
          sx={{
            display: 'block',
            width: '100%',
            height: { xs: '75dvh', md: 'calc(100dvh - 170px)' },
            minHeight: 520,
            border: 0,
            borderRadius: 2,
            bgcolor: '#0b1712',
          }}
        />
      ) : (
        <Box sx={{ display: 'flex', justifyContent: 'center', py: 8 }}>
          <CircularProgress aria-label="Carregando painel do servidor" />
        </Box>
      )}
    </Box>
  )
}
