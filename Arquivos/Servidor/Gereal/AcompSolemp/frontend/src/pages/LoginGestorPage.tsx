import {
  Box,
  TextField,
  Button,
  Alert,
  InputAdornment,
  IconButton,
  Typography,
} from '@mui/material'
import Visibility from '@mui/icons-material/Visibility'
import VisibilityOff from '@mui/icons-material/VisibilityOff'
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { BrandLogo } from '@/components/common/BrandLogo'
import { useAuth, useGestorAuth } from '@/contexts/AuthContext'
import { authService } from '@/services/authService'
import { canAccessGestorRoute } from '@/utils/permissions'
import { useSupabaseDataSource } from '@/config/dataSource'
import { mapSupabaseAuthError } from '@/supabase/authErrors'
import { ForgotPasswordButton } from '@/components/auth/ForgotPasswordLink'

/**
 * Entrar: login + senha, ou código de acesso do servidor
 * (resolve o setor e abre senha / confirmar senha).
 */
export default function LoginGestorPage() {
  const { loginSemSenha, logout } = useGestorAuth()
  const { loginHnmdWithPassword, claimHnmdAccessAndLogin } = useAuth()
  const isSupabase = useSupabaseDataSource()
  const navigate = useNavigate()
  const location = useLocation()
  const redirectTo =
    (location.state as { from?: { pathname: string } } | null)?.from?.pathname ?? null

  const [login, setLogin] = useState('')
  const [accessCode, setAccessCode] = useState('')
  const [setorNome, setSetorNome] = useState('')
  const [pessoaNome, setPessoaNome] = useState('')
  const [senha, setSenha] = useState('')
  const [senhaConfirm, setSenhaConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [loginStep, setLoginStep] = useState<'credenciais' | 'definir-senha'>('credenciais')
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [verifyingCode, setVerifyingCode] = useState(false)
  const [openAccessLoading, setOpenAccessLoading] = useState(false)
  const verifySeq = useRef(0)

  const finishNavigation = async (result: { portal: string; route: string }) => {
    if (result.portal === 'gestor') {
      const authUser = authService.getGestorUser()
      if (!authUser || !canAccessGestorRoute(authUser.perfil)) {
        await logout()
        setError('Este login não tem acesso de Gestor. Cadastre o gestor no Dashboard.')
        return
      }
      navigate(redirectTo && redirectTo.startsWith('/gestor') ? redirectTo : result.route)
      return
    }
    navigate(result.route)
  }

  const applyVerifiedAccess = (verified: {
    codigo: string
    nome: string
    setorNome: string
  }) => {
    if (verified.codigo) setLogin(verified.codigo)
    setPessoaNome(verified.nome || '')
    setSetorNome(verified.setorNome || '')
    setSenha('')
    setSenhaConfirm('')
    setLoginStep('definir-senha')
    setError('')
  }

  const verificarCodigoAcesso = async (codigoLogin: string, code: string) => {
    const trimmedCode = code.trim()
    if (trimmedCode.length < 6) return
    const seq = ++verifySeq.current
    setVerifyingCode(true)
    setError('')
    try {
      const verified = await authService.verifyHnmdAccessCode(codigoLogin.trim(), trimmedCode)
      if (seq !== verifySeq.current) return
      applyVerifiedAccess(verified)
    } catch (e) {
      if (seq !== verifySeq.current) return
      setLoginStep('credenciais')
      setSetorNome('')
      setPessoaNome('')
      setError(mapSupabaseAuthError(e).message)
    } finally {
      if (seq === verifySeq.current) setVerifyingCode(false)
    }
  }

  // Ao digitar/colar o código (≥6), resolve o setor e abre senha + confirmar.
  useEffect(() => {
    if (!isSupabase) return
    if (loginStep === 'definir-senha') return
    const code = accessCode.trim()
    if (code.length < 6) return
    const timer = window.setTimeout(() => {
      void verificarCodigoAcesso(login, code)
    }, 350)
    return () => window.clearTimeout(timer)
    // login omitido de propósito: o código sozinho resolve o setor.
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só reage ao código
  }, [accessCode, isSupabase, loginStep])

  const onContinuarCodigo = async () => {
    if (!accessCode.trim()) {
      setError('Informe o código de acesso gerado no servidor.')
      return
    }
    await verificarCodigoAcesso(login, accessCode)
  }

  const onDefinirSenha = async () => {
    if (!login.trim()) {
      setError('Setor não identificado. Informe o código de acesso novamente.')
      return
    }
    if (senha.length < 6) {
      setError('A senha deve ter pelo menos 6 caracteres.')
      return
    }
    if (senha !== senhaConfirm) {
      setError('As senhas não coincidem.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const result = await claimHnmdAccessAndLogin(login.trim(), accessCode.trim(), senha)
      await finishNavigation(result)
    } catch (e) {
      setError(mapSupabaseAuthError(e).message)
    } finally {
      setBusy(false)
    }
  }

  const onEntrarComSenha = async () => {
    if (!login.trim()) {
      setError('Informe o login (identificação do setor, ex.: HNMD-12.14).')
      return
    }
    if (senha.length < 6) {
      setError('Informe a senha (mínimo 6 caracteres).')
      return
    }
    setBusy(true)
    setError('')
    try {
      const result = await loginHnmdWithPassword(login.trim(), senha)
      await finishNavigation(result)
    } catch (e) {
      setError(mapSupabaseAuthError(e).message)
    } finally {
      setBusy(false)
    }
  }

  const onEntrar = async () => {
    if (accessCode.trim()) {
      await onContinuarCodigo()
      return
    }
    await onEntrarComSenha()
  }

  const onEntrarSemSenha = async () => {
    try {
      setError('')
      setOpenAccessLoading(true)
      await loginSemSenha()
      const authUser = authService.getGestorUser()
      if (!authUser || !canAccessGestorRoute(authUser.perfil)) {
        await logout()
        setError('Não foi possível iniciar o acesso sem senha.')
        return
      }
      navigate(redirectTo && redirectTo.startsWith('/gestor') ? redirectTo : '/gestor/dashboard')
    } catch (e) {
      setError(mapSupabaseAuthError(e).message)
    } finally {
      setOpenAccessLoading(false)
    }
  }

  const submitting = busy || openAccessLoading || verifyingCode
  const setorResumo = [pessoaNome, setorNome || login].filter(Boolean).join(' · ')

  return (
    <Box>
      <Box sx={{ display: 'flex', justifyContent: 'center', mb: 2 }}>
        <BrandLogo />
      </Box>

      {error && (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error}
        </Alert>
      )}

      {isSupabase ? (
        loginStep === 'credenciais' ? (
          <>
            <TextField
              fullWidth
              label="Login"
              margin="normal"
              value={login}
              onChange={(e) => {
                setLogin(e.target.value.trim().toUpperCase())
                setError('')
              }}
              disabled={submitting}
              placeholder="HNMD-12.14"
              spellCheck={false}
              autoCapitalize="characters"
              helperText="Identificação do setor (opcional no primeiro acesso com código)"
            />
            <TextField
              fullWidth
              label="Senha"
              type={showPassword ? 'text' : 'password'}
              margin="normal"
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              disabled={submitting || Boolean(accessCode.trim())}
              helperText={
                accessCode.trim()
                  ? 'Com código de acesso, a senha será definida a seguir'
                  : 'Use a senha já cadastrada'
              }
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
            <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: 0.5, mb: 0.5 }}>
              <ForgotPasswordButton emailHint={login} variant="link" fullWidth={false} />
            </Box>
            <TextField
              fullWidth
              label="Código de acesso"
              margin="normal"
              value={accessCode}
              onChange={(e) => {
                const next = e.target.value.toUpperCase().replace(/\s+/g, '')
                setAccessCode(next)
                setSenha('')
                setSenhaConfirm('')
                setSetorNome('')
                setPessoaNome('')
                setError('')
                if (loginStep !== 'credenciais') setLoginStep('credenciais')
              }}
              disabled={submitting}
              placeholder="Cole o código do Dashboard"
              autoCapitalize="characters"
              spellCheck={false}
              helperText="Primeiro acesso: ao colar o código, o setor é preenchido e abrem senha / confirmar"
            />
            <Button
              fullWidth
              variant="contained"
              size="large"
              sx={{ mt: 2, py: 1.35, fontWeight: 700, borderRadius: 2 }}
              disabled={submitting || (!login.trim() && !accessCode.trim())}
              onClick={() => void onEntrar()}
            >
              {verifyingCode
                ? 'Validando código…'
                : busy
                  ? accessCode.trim()
                    ? 'Validando…'
                    : 'Entrando…'
                  : 'Entrar'}
            </Button>
          </>
        ) : (
          <>
            <Alert severity="success" sx={{ mt: 1, mb: 1 }}>
              Setor identificado: {setorResumo || login}
            </Alert>
            <TextField
              fullWidth
              label="Login / identificação"
              margin="normal"
              value={login}
              disabled
            />
            {setorNome ? (
              <Typography variant="body2" color="text.secondary" sx={{ mb: 0.5 }}>
                {setorNome}
                {pessoaNome ? ` · ${pessoaNome}` : ''}
              </Typography>
            ) : null}
            <TextField
              fullWidth
              label="Nova senha"
              type={showPassword ? 'text' : 'password'}
              margin="normal"
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              disabled={submitting}
              autoFocus
              helperText="Mínimo 6 caracteres"
            />
            <TextField
              fullWidth
              label="Confirmar senha"
              type={showPassword ? 'text' : 'password'}
              margin="normal"
              value={senhaConfirm}
              onChange={(e) => setSenhaConfirm(e.target.value)}
              disabled={submitting}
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
            <Button
              fullWidth
              variant="contained"
              size="large"
              sx={{ mt: 2, py: 1.35, fontWeight: 700, borderRadius: 2 }}
              disabled={submitting}
              onClick={() => void onDefinirSenha()}
            >
              {busy ? 'Salvando…' : 'Definir senha e entrar'}
            </Button>
            <Button
              fullWidth
              variant="text"
              sx={{ mt: 1 }}
              disabled={submitting}
              onClick={() => {
                verifySeq.current += 1
                setLoginStep('credenciais')
                setSenha('')
                setSenhaConfirm('')
                setSetorNome('')
                setPessoaNome('')
              }}
            >
              Voltar
            </Button>
          </>
        )
      ) : (
        <Alert severity="info" sx={{ mb: 2 }}>
          Modo local: use Entrar sem senha ou configure o Supabase do servidor.
        </Alert>
      )}

      <Button
        fullWidth
        variant="outlined"
        size="large"
        sx={{ mt: 1.5, py: 1.2, borderRadius: 2, fontWeight: 600 }}
        disabled={submitting}
        onClick={() => void onEntrarSemSenha()}
      >
        {openAccessLoading ? 'Entrando...' : 'Entrar sem senha'}
      </Button>
    </Box>
  )
}
