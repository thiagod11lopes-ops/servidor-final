import { useEffect, useState } from 'react'
import { Alert, Box, Button, CircularProgress } from '@mui/material'
import { useNavigate } from 'react-router-dom'
import { useAuth } from '@/contexts/AuthContext'
import { supabaseAuthAdapter } from '@/supabase/authAdapter'
import { ADMIN_TECNOLOGIA_ROUTE } from '@/utils/adminTeste'

export default function GestorServidorPage() {
  const { gestorUser, impersonationTargetEmail } = useAuth()
  const navigate = useNavigate()
  const [ready, setReady] = useState(false)
  const [error, setError] = useState('')
  const [attempt, setAttempt] = useState(0)

  useEffect(() => {
    let cancelled = false
    setReady(false)
    setError('')

    async function openDashboard() {
      try {
        if (!gestorUser || gestorUser.perfil !== 'ADMINISTRADOR' || impersonationTargetEmail) {
          throw new Error('Apenas o Admin pode abrir o painel do servidor.')
        }
        const session = await supabaseAuthAdapter.getSession()
        if (!session?.access_token) {
          throw new Error('Sessão expirada. Entre novamente no sistema.')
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
      if (event.data?.type === 'painel-servidor-abrir-tecnologia') {
        navigate(ADMIN_TECNOLOGIA_ROUTE)
        return
      }
      if (event.data?.type !== 'painel-servidor-sessao-expirada') return
      setReady(false)
      setError('A sessão do painel expirou. Clique em Recarregar para abrir o painel novamente.')
    }
    window.addEventListener('message', onMessage)
    return () => window.removeEventListener('message', onMessage)
  }, [navigate])

  if (error) {
    return (
      <Box sx={{ minHeight: '100dvh', display: 'grid', placeItems: 'center', p: 3 }}>
        <Box sx={{ maxWidth: 480, width: '100%' }}>
          <Alert
            severity="warning"
            action={
              <Button color="inherit" size="small" onClick={() => setAttempt((n) => n + 1)}>
                Recarregar
              </Button>
            }
          >
            {error}
          </Alert>
        </Box>
      </Box>
    )
  }

  if (!ready) {
    return (
      <Box sx={{ minHeight: '100dvh', display: 'grid', placeItems: 'center' }}>
        <CircularProgress aria-label="Carregando painel do servidor" />
      </Box>
    )
  }

  return (
    <Box
      key={attempt}
      component="iframe"
      title="Painel do servidor"
      src="/painel-servidor/index.html"
      sx={{
        display: 'block',
        width: '100%',
        height: '100dvh',
        border: 0,
        bgcolor: '#0b1712',
      }}
    />
  )
}
