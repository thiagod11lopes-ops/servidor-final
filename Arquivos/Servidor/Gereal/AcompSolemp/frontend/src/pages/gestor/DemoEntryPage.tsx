import { useEffect, useState } from 'react'
import { Navigate, useNavigate, useSearchParams } from 'react-router-dom'
import { Alert, Box } from '@mui/material'
import { useAuth } from '@/contexts/AuthContext'
import { authService } from '@/services/authService'
import {
  DEMO_GESTOR_OVERVIEW_USER_ID,
  ensureDemoExampleCadastros,
  initDemoAppData,
} from '@/services/demoCadastrosService'
import { LoadingSpinner } from '@/components/common/LoadingSpinner'

export default function DemoEntryPage() {
  const [params] = useSearchParams()
  const navigate = useNavigate()
  const { startDemo, startDemoGestorOverview, isLoading } = useAuth()
  const [erro, setErro] = useState('')

  // Sem userId, abre a demonstração do gestor (nunca redireciona ao login).
  const userId = params.get('userId') || DEMO_GESTOR_OVERVIEW_USER_ID
  const titulo = params.get('titulo')

  useEffect(() => {
    if (isLoading || !userId) return

    void (async () => {
      try {
        // Demonstração não exige login: sem sessão de gestor, usa o convidado local da aba.
        if (!authService.getGestorUser()) authService.ensureDemoGuestUser()

        // Demo nova nesta aba: os dados são temporários — começa zerada se não houver outra demo aberta.
        if (!authService.getDemoMode()) {
          const { resetDemoDataIfNoLiveSession } = await import('@/services/demoSessionService')
          await resetDemoDataIfNoLiveSession()
        }

        if (userId === DEMO_GESTOR_OVERVIEW_USER_ID) {
          const { route } = await startDemoGestorOverview(titulo ?? undefined)
          if (titulo) document.title = titulo
          navigate(route, { replace: true })
          return
        }

        await initDemoAppData()
        await ensureDemoExampleCadastros()
        const { route } = await startDemo(userId, titulo ?? undefined)
        if (titulo) document.title = titulo
        navigate(route, { replace: true })
      } catch (error) {
        setErro(
          error instanceof Error ? error.message : 'Não foi possível iniciar a demonstração',
        )
      }
    })()
  }, [isLoading, navigate, startDemo, startDemoGestorOverview, titulo, userId])

  if (isLoading) return <LoadingSpinner />
  if (!userId) return <Navigate to="/gestor/dashboard" replace />

  if (erro) {
    return (
      <Box sx={{ p: 3, maxWidth: 480, mx: 'auto', mt: 8 }}>
        <Alert severity="error">{erro}</Alert>
      </Box>
    )
  }

  return <LoadingSpinner />
}
