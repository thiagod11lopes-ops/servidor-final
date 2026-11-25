import {
  Box,
  TextField,
  Button,
  Alert,
  InputAdornment,
  IconButton,
  Stack,
} from '@mui/material'
import Visibility from '@mui/icons-material/Visibility'
import VisibilityOff from '@mui/icons-material/VisibilityOff'
import { useForm } from 'react-hook-form'
import { zodResolver } from '@hookform/resolvers/zod'
import { z } from 'zod'
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { BrandLogo } from '@/components/common/BrandLogo'
import { useAuth, useGestorAuth } from '@/contexts/AuthContext'
import { authService } from '@/services/authService'
import { canAccessGestorRoute } from '@/utils/permissions'
import { useSupabaseDataSource } from '@/config/dataSource'
import { env } from '@/config/env'
import { isMarinhaEmail, MARINHA_EMAIL_HINT, normalizeEmailKey } from '@/utils/email'
import { mapSupabaseAuthError } from '@/supabase/authErrors'
import { ForgotPasswordButton } from '@/components/auth/ForgotPasswordLink'
import { SignUpButton } from '@/components/auth/SignUpButton'
import { TeamEmailRecognizedModal } from '@/components/auth/TeamEmailRecognizedModal'
import { EmailNaoCadastradoModal } from '@/components/auth/EmailNaoCadastradoModal'
import { GestorDefinirSenhaModal } from '@/components/auth/GestorDefinirSenhaModal'
import { useTeamEmailInvite } from '@/hooks/useTeamEmailInvite'

const localLoginSchema = z.object({
  login: z.string().min(1, 'Informe o e-mail ou login'),
  senha: z.string().min(1, 'Informe a senha'),
})

const supabaseLoginSchema = z.object({
  login: z
    .string()
    .min(1, 'Informe o e-mail')
    .refine(isMarinhaEmail, MARINHA_EMAIL_HINT),
  senha: z.string().min(6, 'A senha deve ter pelo menos 6 caracteres'),
})

const gestorEmailOnlySchema = z.object({
  login: z
    .string()
    .min(1, 'Informe o e-mail')
    .refine(isMarinhaEmail, MARINHA_EMAIL_HINT),
  senha: z.string(),
})

type LoginForm = z.infer<typeof localLoginSchema>
type GestorSenhaModo = null | 'aviso' | 'campos' | 'login'

/**
 * Entrada unificada: só e-mail + senha.
 * - E-mail liberado pelo gestor → modal de aceite (1º acesso) e entra nos setores cadastrados.
 * - E-mail já gestor → entra no Portal do Gestor.
 * - E-mail do gestor gravado no servidor → aviso e definição de senha.
 * - E-mail cadastrado pelo gestor → botão Cadastrar senha.
 * - Qualquer outro e-mail não cria senha.
 */
export default function LoginGestorPage() {
  const { login, loginSemSenha, register, logout } = useGestorAuth()
  const { loginWithEmailTimeline, registerWithEmailTimeline } = useAuth()
  const isSupabase = useSupabaseDataSource()
  const navigate = useNavigate()
  const location = useLocation()
  const redirectTo =
    (location.state as { from?: { pathname: string } } | null)?.from?.pathname ?? null
  const [showPassword, setShowPassword] = useState(false)
  const [showConfirm, setShowConfirm] = useState(false)
  const [confirmSenha, setConfirmSenha] = useState('')
  const [error, setError] = useState('')
  const [openAccessLoading, setOpenAccessLoading] = useState(false)
  const [gestorModo, setGestorModo] = useState<GestorSenhaModo>(null)
  const [gestorModalOpen, setGestorModalOpen] = useState(false)
  const gestorModoRef = useRef<GestorSenhaModo>(null)
  gestorModoRef.current = gestorModo

  const {
    register: registerField,
    handleSubmit,
    watch,
    formState: { errors, isSubmitting },
  } = useForm<LoginForm>({
    resolver: async (values, context, options) => {
      const modo = gestorModoRef.current
      const schema = !isSupabase
        ? localLoginSchema
        : modo === 'aviso'
          ? gestorEmailOnlySchema
          : supabaseLoginSchema
      return zodResolver(schema)(values, context, options)
    },
    defaultValues: isSupabase
      ? { login: '', senha: '' }
      : { login: 'gestor', senha: 'gestor123' },
  })

  const emailHint = watch('login')
  const {
    teamModalOpen,
    unregisteredModalOpen,
    recognizedEmail,
    gestorEmail,
    recognizedPerfilLabels,
    pendingTeamInvite,
    isTeamEmail,
    info,
    setInfo,
    signUpOpenSignal,
    ensureTeamInviteAccepted,
    ensureRegisteredOrSignup,
    handleAcceptTeamInvite,
    handleDeclineTeamInvite,
    handleCancelarUnregistered,
  } = useTeamEmailInvite(emailHint)

  const normalizedEmail = normalizeEmailKey(emailHint || '')
  const emailEhGestor =
    isSupabase &&
    Boolean(env.allowedGestorEmail) &&
    isMarinhaEmail(normalizedEmail) &&
    normalizedEmail === env.allowedGestorEmail

  useEffect(() => {
    if (!emailEhGestor) {
      setGestorModo(null)
      setGestorModalOpen(false)
      setConfirmSenha('')
      return
    }
    if (gestorModoRef.current === 'campos') return

    setGestorModo('aviso')
    setGestorModalOpen(true)
    let cancel = false
    const timer = window.setTimeout(() => {
      void (async () => {
        try {
          const status = await authService.getLoginEmailStatus(normalizedEmail)
          if (cancel || gestorModoRef.current === 'campos') return
          if (status.status === 'team') {
            setGestorModo(null)
            setGestorModalOpen(false)
            return
          }
          if (status.status === 'gestor') {
            setGestorModo('login')
            setGestorModalOpen(false)
          }
        } catch {
          // O aviso permanece: a senha do gestor é gravada em https://10.6.168.230.
        }
      })()
    }, 400)

    return () => {
      cancel = true
      window.clearTimeout(timer)
    }
  }, [emailEhGestor, normalizedEmail])

  const finishGestorLogin = async () => {
    const authUser = authService.getGestorUser()
    if (!authUser || !canAccessGestorRoute(authUser.perfil)) {
      await logout()
      setError(
        'Este e-mail não tem acesso de Gestor. Se foi cadastrado por um gestor, use o e-mail liberado em Cadastros.',
      )
      return
    }
    navigate(redirectTo && redirectTo.startsWith('/gestor') ? redirectTo : '/gestor/dashboard')
  }

  const finishTimelineLogin = (route: string) => {
    navigate(redirectTo && !redirectTo.includes('/login') ? redirectTo : route, {
      replace: true,
    })
  }

  const onSubmit = async (data: LoginForm) => {
    try {
      setError('')

      if (isSupabase && emailEhGestor && gestorModo === 'aviso') {
        setGestorModalOpen(true)
        return
      }

      if (isSupabase && emailEhGestor && gestorModo === 'campos') {
        if (data.senha.length < 6) {
          setError('A senha deve ter pelo menos 6 caracteres')
          return
        }
        if (data.senha !== confirmSenha) {
          setError('As senhas não coincidem')
          return
        }
        await register({ login: data.login, senha: data.senha })
        await finishGestorLogin()
        return
      }

      if (isSupabase) {
        const allowed = await ensureRegisteredOrSignup(data.login)
        if (!allowed) return

        const teamAccess = await authService.getTeamEmailAccess(data.login)
        if (teamAccess) {
          const ok = await ensureTeamInviteAccepted(data.login)
          if (!ok) {
            setError('Aceite o cadastro feito pelo gestor para continuar o primeiro acesso.')
            return
          }
          const result = await loginWithEmailTimeline(data.login, data.senha)
          finishTimelineLogin(result.route)
          return
        }
        await login(data)
        await finishGestorLogin()
        return
      }

      try {
        const result = await loginWithEmailTimeline(
          data.login,
          data.senha || undefined,
        )
        finishTimelineLogin(result.route)
        return
      } catch {
        await login(data)
        await finishGestorLogin()
      }
    } catch (e) {
      setError(mapSupabaseAuthError(e).message)
    }
  }

  const onEntrarSemSenha = async () => {
    try {
      setError('')
      setOpenAccessLoading(true)
      if (isSupabase && emailHint?.trim() && isMarinhaEmail(emailHint)) {
        const allowed = await ensureRegisteredOrSignup(emailHint)
        if (!allowed) return
        const teamAccess = await authService.getTeamEmailAccess(emailHint)
        if (teamAccess) {
          setError(
            '“Entrar sem senha” é só para Gestor com dados locais. Este e-mail está na equipe de um gestor — use senha após aceitar o cadastro.',
          )
          return
        }
      }
      await loginSemSenha()
      await finishGestorLogin()
    } catch (e) {
      setError(mapSupabaseAuthError(e).message)
    } finally {
      setOpenAccessLoading(false)
    }
  }

  const handleSignUp = async (values: { email: string; senha: string }) => {
    setError('')

    if (isSupabase) {
      const teamAccess = await authService.getTeamEmailAccess(values.email)
      if (!teamAccess) {
        throw new Error(
          'Cadastrar senha só é permitido para um e-mail cadastrado pelo gestor.',
        )
      }
      const ok = await ensureTeamInviteAccepted(values.email)
      if (!ok) {
        setError('Aceite o cadastro feito pelo gestor para continuar o primeiro acesso.')
        return
      }
      const result = await registerWithEmailTimeline(values.email, values.senha)
      finishTimelineLogin(result.route)
      return
    }

    await register({ login: values.email, senha: values.senha })
    await finishGestorLogin()
  }

  const busy = isSubmitting || openAccessLoading
  const blockUntilInviteAccepted = pendingTeamInvite

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'center', mb: 3.5 }}>
        <BrandLogo />
      </Box>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {info && (
        <Alert severity="success" sx={{ mb: 2 }} onClose={() => setInfo('')}>
          {info}
        </Alert>
      )}

      <form onSubmit={handleSubmit(onSubmit)}>
        <TextField
          fullWidth
          label={isSupabase ? 'E-mail institucional' : 'E-mail ou login'}
          type={isSupabase ? 'email' : 'text'}
          margin="normal"
          helperText={errors.login?.message}
          {...registerField('login')}
          error={Boolean(errors.login)}
        />
        {gestorModo !== 'aviso' && (
        <TextField
          fullWidth
          label="Senha"
          type={showPassword ? 'text' : 'password'}
          margin="normal"
          {...registerField('senha')}
          error={Boolean(errors.senha)}
          helperText={errors.senha?.message}
          slotProps={{
            input: {
              endAdornment: (
                <InputAdornment position="end">
                  <IconButton
                    onClick={() => setShowPassword(!showPassword)}
                    edge="end"
                    aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
                  >
                    {showPassword ? <VisibilityOff /> : <Visibility />}
                  </IconButton>
                </InputAdornment>
              ),
            },
          }}
        />
        )}
        {gestorModo === 'campos' && (
          <TextField
            fullWidth
            label="Confirmar senha"
            type={showConfirm ? 'text' : 'password'}
            margin="normal"
            value={confirmSenha}
            onChange={(event) => setConfirmSenha(event.target.value)}
            helperText="Repita a senha. Ela fica gravada no servidor do gestor."
            slotProps={{
              input: {
                endAdornment: (
                  <InputAdornment position="end">
                    <IconButton
                      onClick={() => setShowConfirm(!showConfirm)}
                      edge="end"
                      aria-label={showConfirm ? 'Ocultar confirmação' : 'Mostrar confirmação'}
                    >
                      {showConfirm ? <VisibilityOff /> : <Visibility />}
                    </IconButton>
                  </InputAdornment>
                ),
              },
            }}
          />
        )}
        {isSupabase && gestorModo !== 'aviso' && (
          <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: 0.5, mb: 1 }}>
            <ForgotPasswordButton emailHint={emailHint} variant="link" fullWidth={false} />
          </Box>
        )}
        <Button
          fullWidth
          type="submit"
          variant="contained"
          size="large"
          sx={{
            mt: isSupabase ? 1 : 3,
            py: 1.35,
            fontWeight: 700,
            borderRadius: 2,
          }}
          disabled={busy || blockUntilInviteAccepted || gestorModo === 'aviso'}
        >
          {isSubmitting
            ? gestorModo === 'campos'
              ? 'Salvando...'
              : 'Entrando...'
            : gestorModo === 'campos'
              ? 'Definir senha'
              : 'Entrar'}
        </Button>
      </form>

      <Button
        fullWidth
        variant="outlined"
        size="large"
        sx={{ mt: 1.5, py: 1.2, borderRadius: 2, fontWeight: 600 }}
        disabled={busy || blockUntilInviteAccepted}
        onClick={() => void onEntrarSemSenha()}
      >
        {openAccessLoading ? 'Entrando...' : 'Entrar sem senha'}
      </Button>

      {isSupabase && isTeamEmail && (
        <Stack spacing={1.5} sx={{ mt: 1.5 }}>
          <SignUpButton
            emailHint={recognizedEmail || emailHint}
            openSignal={signUpOpenSignal}
            disabled={blockUntilInviteAccepted}
            buttonLabel="Cadastrar senha"
            helperText={
              blockUntilInviteAccepted
                ? 'Responda ao convite do gestor (Sim ou Não) para liberar Cadastrar senha.'
                : 'Este e-mail foi cadastrado pelo gestor. Defina a senha para entrar no setor.'
            }
            onSubmit={handleSignUp}
          />
        </Stack>
      )}

      <TeamEmailRecognizedModal
        open={teamModalOpen}
        email={recognizedEmail}
        gestorEmail={gestorEmail}
        perfilLabels={recognizedPerfilLabels}
        onAccept={handleAcceptTeamInvite}
        onDecline={handleDeclineTeamInvite}
      />

      <EmailNaoCadastradoModal
        open={unregisteredModalOpen}
        email={recognizedEmail || emailHint}
        onClose={handleCancelarUnregistered}
      />

      <GestorDefinirSenhaModal
        open={gestorModalOpen}
        email={normalizedEmail}
        serverUrl={env.supabase.url || 'https://10.6.168.230'}
        onConfirm={() => {
          setGestorModalOpen(false)
          setGestorModo('campos')
          setConfirmSenha('')
        }}
        onCancel={() => {
          setGestorModalOpen(false)
          setGestorModo('login')
        }}
      />
    </Box>
  )
}
