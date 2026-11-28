import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Checkbox,
  CircularProgress,
  Fade,
  FormControlLabel,
  IconButton,
  InputAdornment,
  TextField,
  Typography,
} from '@mui/material'
import ContentPasteRounded from '@mui/icons-material/ContentPasteRounded'
import KeyRounded from '@mui/icons-material/KeyRounded'
import Visibility from '@mui/icons-material/Visibility'
import VisibilityOff from '@mui/icons-material/VisibilityOff'
import { useEffect, useRef, useState } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { BrandLogo } from '@/components/common/BrandLogo'
import { ForgotPasswordButton } from '@/components/auth/ForgotPasswordLink'
import { useAuth, useGestorAuth } from '@/contexts/AuthContext'
import { authService } from '@/services/authService'
import {
  fetchUsuariosHnmdLoginOptions,
  type UsuarioHnmdPublico,
} from '@/services/usuariosHnmdService'
import { canAccessGestorRoute } from '@/utils/permissions'
import { shortClinicaDisplayName } from '@/utils/clinicaDisplayName'
import { useSupabaseDataSource } from '@/config/dataSource'
import { mapSupabaseAuthError } from '@/supabase/authErrors'
import { premiumTokens } from '@/theme/tokens'
import {
  getPasswordPolicyChecks,
  getPasswordPolicyError,
  PASSWORD_POLICY_HINT,
} from '@/utils/passwordPolicy'
import {
  applyTrustThisComputer,
  getRememberedLogin,
  isTrustedDevicePreferred,
} from '@/utils/trustedDevice'

type AuthMode = 'entrar' | 'primeiro-acesso'
type FirstAccessStep = 'token' | 'definir-senha'

/**
 * Entrar com login/senha, ou primeiro acesso com token do servidor
 * (o modal inteiro troca de modo — sem abas).
 */
export default function LoginGestorPage() {
  const { loginSemSenha, logout } = useGestorAuth()
  const { loginHnmdWithPassword, claimHnmdAccessAndLogin } = useAuth()
  const isSupabase = useSupabaseDataSource()
  const navigate = useNavigate()
  const location = useLocation()
  const redirectTo =
    (location.state as { from?: { pathname: string } } | null)?.from?.pathname ?? null

  const [authMode, setAuthMode] = useState<AuthMode>('entrar')
  const [firstAccessStep, setFirstAccessStep] = useState<FirstAccessStep>('token')
  const [login, setLogin] = useState(() => getRememberedLogin())
  const [accessCode, setAccessCode] = useState('')
  const [nomeGuerra, setNomeGuerra] = useState('')
  const [setorNome, setSetorNome] = useState('')
  const [pessoaNome, setPessoaNome] = useState('')
  const [senha, setSenha] = useState('')
  const [senhaConfirm, setSenhaConfirm] = useState('')
  const [showPassword, setShowPassword] = useState(false)
  const [trustComputer, setTrustComputer] = useState(() => isTrustedDevicePreferred())
  const [error, setError] = useState('')
  const [busy, setBusy] = useState(false)
  const [verifyingCode, setVerifyingCode] = useState(false)
  const [openAccessLoading, setOpenAccessLoading] = useState(false)
  const [pasteHint, setPasteHint] = useState(false)
  const [loginOptions, setLoginOptions] = useState<UsuarioHnmdPublico[]>([])
  const verifySeq = useRef(0)
  const nomeGuerraInputRef = useRef<HTMLInputElement>(null)
  const codeInputRef = useRef<HTMLInputElement>(null)

  useEffect(() => {
    let cancelled = false
    void fetchUsuariosHnmdLoginOptions()
      .then((rows) => {
        if (!cancelled) setLoginOptions(rows)
      })
      .catch(() => {
        if (!cancelled) setLoginOptions([])
      })
    return () => {
      cancelled = true
    }
  }, [])

  const commitTrustPreference = (loginHint: string) => {
    applyTrustThisComputer(trustComputer, loginHint)
  }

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

  const resetFirstAccessFields = () => {
    verifySeq.current += 1
    setAccessCode('')
    setNomeGuerra('')
    setSenha('')
    setSenhaConfirm('')
    setSetorNome('')
    setPessoaNome('')
    setFirstAccessStep('token')
    setError('')
    setPasteHint(false)
  }

  const goToEntrar = () => {
    resetFirstAccessFields()
    setAuthMode('entrar')
  }

  const goToPrimeiroAcesso = () => {
    resetFirstAccessFields()
    setSenha('')
    setAuthMode('primeiro-acesso')
    window.setTimeout(() => nomeGuerraInputRef.current?.focus(), 180)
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
    setFirstAccessStep('definir-senha')
    setError('')
  }

  const verificarCodigoAcesso = async (codigoLogin: string, code: string) => {
    const trimmedCode = code.trim()
    if (trimmedCode.length < 6) return
    if (!nomeGuerra.trim()) {
      setError('Informe o Nome de Guerra.')
      return
    }
    const seq = ++verifySeq.current
    setVerifyingCode(true)
    setError('')
    try {
      const verified = await authService.verifyHnmdAccessCode(codigoLogin.trim(), trimmedCode)
      if (seq !== verifySeq.current) return
      applyVerifiedAccess(verified)
    } catch (e) {
      if (seq !== verifySeq.current) return
      setFirstAccessStep('token')
      setSetorNome('')
      setPessoaNome('')
      setError(mapSupabaseAuthError(e).message)
    } finally {
      if (seq === verifySeq.current) setVerifyingCode(false)
    }
  }

  useEffect(() => {
    if (!isSupabase) return
    if (authMode !== 'primeiro-acesso') return
    if (firstAccessStep !== 'token') return
    const code = accessCode.trim()
    if (code.length < 6) return
    if (!nomeGuerra.trim()) return
    const timer = window.setTimeout(() => {
      void verificarCodigoAcesso(login, code)
    }, 350)
    return () => window.clearTimeout(timer)
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só reage ao token/nome no fluxo de primeiro acesso
  }, [accessCode, nomeGuerra, isSupabase, authMode, firstAccessStep])

  const onContinuarCodigo = async () => {
    if (!nomeGuerra.trim()) {
      setError('Informe o Nome de Guerra.')
      nomeGuerraInputRef.current?.focus()
      return
    }
    if (!accessCode.trim()) {
      setError('Informe o token disponibilizado no Dashboard do servidor.')
      return
    }
    await verificarCodigoAcesso(login, accessCode)
  }

  const onColarCodigo = async () => {
    try {
      const text = (await navigator.clipboard.readText()).trim()
      if (!text) {
        setError('Área de transferência vazia. Copie o token no Dashboard e tente de novo.')
        return
      }
      const next = text.toUpperCase().replace(/\s+/g, '')
      setAccessCode(next)
      setError('')
      setPasteHint(true)
      window.setTimeout(() => setPasteHint(false), 1600)
    } catch {
      setError('Não foi possível colar. Use Ctrl+V no campo do token.')
    }
  }

  const onDefinirSenha = async () => {
    if (!login.trim()) {
      setError('Setor não identificado. Informe o token novamente.')
      return
    }
    if (!nomeGuerra.trim()) {
      setError('Informe o Nome de Guerra.')
      setFirstAccessStep('token')
      return
    }
    const policyError = getPasswordPolicyError(senha)
    if (policyError) {
      setError(policyError)
      return
    }
    if (senha !== senhaConfirm) {
      setError('As senhas não coincidem.')
      return
    }
    setBusy(true)
    setError('')
    try {
      const result = await claimHnmdAccessAndLogin(
        login.trim(),
        accessCode.trim(),
        senha,
        nomeGuerra.trim(),
      )
      commitTrustPreference(login.trim())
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
      commitTrustPreference(login.trim())
      await finishNavigation(result)
    } catch (e) {
      setError(mapSupabaseAuthError(e).message)
    } finally {
      setBusy(false)
    }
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
      commitTrustPreference(login.trim() || authUser.email || '')
      navigate(redirectTo && redirectTo.startsWith('/gestor') ? redirectTo : '/gestor/dashboard')
    } catch (e) {
      setError(mapSupabaseAuthError(e).message)
    } finally {
      setOpenAccessLoading(false)
    }
  }

  const submitting = busy || openAccessLoading || verifyingCode
  const setorResumo = [nomeGuerra.trim() || pessoaNome, setorNome || login]
    .filter(Boolean)
    .join(' · ')
  const passwordChecks = getPasswordPolicyChecks(senha)
  const passwordToggle = (
    <InputAdornment position="end">
      <IconButton
        onClick={() => setShowPassword(!showPassword)}
        edge="end"
        aria-label={showPassword ? 'Ocultar senha' : 'Mostrar senha'}
      >
        {showPassword ? <VisibilityOff /> : <Visibility />}
      </IconButton>
    </InputAdornment>
  )
  const trustCheckbox = (
    <FormControlLabel
      sx={{ mt: 1, mb: 0.25, alignItems: 'flex-start', mr: 0 }}
      control={
        <Checkbox
          checked={trustComputer}
          onChange={(e) => setTrustComputer(e.target.checked)}
          disabled={submitting}
          size="small"
          sx={{ pt: 0.25 }}
        />
      }
      label={
        <Box>
          <Typography variant="body2" sx={{ fontWeight: 600, lineHeight: 1.35 }}>
            Confiar neste computador
          </Typography>
          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', lineHeight: 1.4 }}>
            Mantém o acesso neste aparelho sem pedir setor e senha a cada visita. Use apenas em
            computadores de uso pessoal ou controlado.
          </Typography>
        </Box>
      }
    />
  )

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

      {!isSupabase ? (
        <>
          <Alert severity="info" sx={{ mb: 2 }}>
            Modo local: use Entrar sem senha ou configure o Supabase do servidor.
          </Alert>
          <Button
            fullWidth
            variant="outlined"
            size="large"
            sx={{ mt: 0.5, py: 1.2, borderRadius: 2, fontWeight: 600 }}
            disabled={submitting}
            onClick={() => void onEntrarSemSenha()}
          >
            {openAccessLoading ? 'Entrando...' : 'Entrar sem senha'}
          </Button>
        </>
      ) : authMode === 'entrar' ? (
        <Fade in appear timeout={220} key="entrar">
          <Box>
            <Typography
              variant="h6"
              sx={{ fontWeight: 700, letterSpacing: '-0.02em', mb: 0.25, textAlign: 'center' }}
            >
              Entrar
            </Typography>
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{ mb: 1.5, textAlign: 'center', lineHeight: 1.45 }}
            >
              Use a identificação do setor e a senha já cadastrada.
            </Typography>

            <Autocomplete
              freeSolo
              fullWidth
              options={loginOptions}
              value={loginOptions.find((o) => o.codigo === login) ?? login}
              inputValue={login}
              onInputChange={(_e, value, reason) => {
                if (reason === 'reset') return
                setLogin(String(value || '').trim().toUpperCase())
                setError('')
              }}
              onChange={(_e, value) => {
                if (typeof value === 'string') {
                  setLogin(value.trim().toUpperCase())
                } else if (value && typeof value === 'object') {
                  setLogin(value.codigo)
                } else {
                  setLogin('')
                }
                setError('')
              }}
              getOptionLabel={(option) =>
                typeof option === 'string' ? option : option.codigo || ''
              }
              isOptionEqualToValue={(option, value) => {
                const a = typeof option === 'string' ? option : option.codigo
                const b = typeof value === 'string' ? value : value.codigo
                return a === b
              }}
              filterOptions={(options, state) => {
                const q = String(state.inputValue || '')
                  .trim()
                  .toUpperCase()
                if (!q) return []
                return options.filter((opt) => {
                  const codigo = opt.codigo.toUpperCase()
                  const setor = String(opt.setorNome || '').toUpperCase()
                  const nome = String(opt.nomeGuerra || opt.nome || '').toUpperCase()
                  return codigo.includes(q) || setor.includes(q) || nome.includes(q)
                })
              }}
              disabled={submitting}
              renderOption={(props, option) => {
                const { key, ...rest } = props as typeof props & { key?: string }
                const setorCurto = shortClinicaDisplayName(option.setorNome) || option.setorNome
                return (
                  <Box component="li" key={key || option.codigo} {...rest}>
                    <Box sx={{ minWidth: 0 }}>
                      <Typography
                        sx={{
                          fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                          fontWeight: 700,
                          fontSize: '0.92rem',
                        }}
                      >
                        {option.codigo}
                      </Typography>
                      <Typography variant="caption" color="text.secondary" noWrap>
                        {[setorCurto, option.nomeGuerra || option.nome].filter(Boolean).join(' · ')}
                      </Typography>
                    </Box>
                  </Box>
                )
              }}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="Login"
                  margin="normal"
                  placeholder="Digite a identificação (ex.: HNMD-12.14)"
                  spellCheck={false}
                  autoCapitalize="characters"
                  helperText={
                    loginOptions.length
                      ? 'Sugestões dos setores já cadastrados no servidor.'
                      : undefined
                  }
                />
              )}
            />
            <TextField
              fullWidth
              label="Senha"
              type={showPassword ? 'text' : 'password'}
              margin="normal"
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              disabled={submitting}
              slotProps={{
                input: { endAdornment: passwordToggle },
              }}
            />
            <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: 0.5, mb: 0.5 }}>
              <ForgotPasswordButton emailHint={login} variant="link" fullWidth={false} />
            </Box>
            {trustCheckbox}
            <Button
              fullWidth
              variant="contained"
              size="large"
              sx={{ mt: 1.5, py: 1.35, fontWeight: 700, borderRadius: 2 }}
              disabled={submitting || !login.trim() || senha.length < 6}
              onClick={() => void onEntrarComSenha()}
            >
              {busy ? 'Entrando…' : 'Entrar'}
            </Button>
            <Button
              fullWidth
              variant="text"
              size="large"
              sx={{
                mt: 1,
                py: 1.1,
                borderRadius: 2,
                fontWeight: 600,
                color: premiumTokens.primaryDark,
                textTransform: 'none',
              }}
              disabled={submitting}
              onClick={goToPrimeiroAcesso}
            >
              Primeiro acesso
            </Button>
            <Button
              fullWidth
              variant="outlined"
              size="large"
              sx={{ mt: 1, py: 1.2, borderRadius: 2, fontWeight: 600 }}
              disabled={submitting}
              onClick={() => void onEntrarSemSenha()}
            >
              {openAccessLoading ? 'Entrando...' : 'Entrar sem senha'}
            </Button>
          </Box>
        </Fade>
      ) : (
        <Fade in appear timeout={220} key="primeiro-acesso">
          <Box>
            {firstAccessStep === 'token' ? (
              <>
                <Typography
                  variant="h6"
                  sx={{
                    fontWeight: 700,
                    letterSpacing: '-0.02em',
                    mb: 0.25,
                    textAlign: 'center',
                  }}
                >
                  Primeiro acesso
                </Typography>
                <Typography
                  variant="body2"
                  color="text.secondary"
                  sx={{ mb: 2, textAlign: 'center', lineHeight: 1.5 }}
                >
                  Informe o Nome de Guerra e o token disponibilizado para identificar seu setor e
                  criar a senha.
                </Typography>

                <TextField
                  fullWidth
                  label="Nome de Guerra"
                  margin="normal"
                  inputRef={nomeGuerraInputRef}
                  value={nomeGuerra}
                  onChange={(e) => {
                    setNomeGuerra(e.target.value)
                    setError('')
                  }}
                  disabled={submitting}
                  placeholder="Como deseja aparecer no sistema"
                  autoComplete="nickname"
                  helperText="Esse nome será exibido abaixo da logo, com o posto/graduação do cadastro."
                />

                <TextField
                  fullWidth
                  label="Token"
                  margin="normal"
                  inputRef={codeInputRef}
                  value={accessCode}
                  onChange={(e) => {
                    const next = e.target.value.toUpperCase().replace(/\s+/g, '')
                    setAccessCode(next)
                    setSetorNome('')
                    setPessoaNome('')
                    setError('')
                  }}
                  disabled={submitting || !nomeGuerra.trim()}
                  placeholder="Cole ou digite o token"
                  autoCapitalize="characters"
                  spellCheck={false}
                  helperText={
                    !nomeGuerra.trim()
                      ? 'Preencha o Nome de Guerra antes do token.'
                      : pasteHint
                        ? 'Token colado. Validando…'
                        : verifyingCode
                          ? 'Validando token…'
                          : 'O token é validado automaticamente ao completar.'
                  }
                  sx={{
                    '& .MuiInputBase-input': {
                      fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                      letterSpacing: '0.14em',
                      fontWeight: 600,
                      fontSize: '1.05rem',
                    },
                  }}
                  slotProps={{
                    input: {
                      startAdornment: (
                        <InputAdornment position="start">
                          <KeyRounded sx={{ color: premiumTokens.primary, opacity: 0.9 }} />
                        </InputAdornment>
                      ),
                      endAdornment: (
                        <InputAdornment position="end">
                          {verifyingCode ? (
                            <CircularProgress size={20} thickness={5} sx={{ mr: 0.5 }} />
                          ) : (
                            <IconButton
                              edge="end"
                              aria-label="Colar token"
                              onClick={() => void onColarCodigo()}
                              disabled={submitting}
                            >
                              <ContentPasteRounded />
                            </IconButton>
                          )}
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
                  disabled={
                    submitting || !nomeGuerra.trim() || accessCode.trim().length < 6
                  }
                  onClick={() => void onContinuarCodigo()}
                >
                  {verifyingCode ? 'Validando token…' : 'Continuar'}
                </Button>
                <Button
                  fullWidth
                  variant="text"
                  sx={{ mt: 1, textTransform: 'none' }}
                  disabled={submitting}
                  onClick={goToEntrar}
                >
                  Voltar ao login
                </Button>
              </>
            ) : (
              <>
                <Typography
                  variant="h6"
                  sx={{
                    fontWeight: 700,
                    letterSpacing: '-0.02em',
                    mb: 1,
                    textAlign: 'center',
                  }}
                >
                  Criar senha
                </Typography>

                <Box
                  sx={{
                    mb: 1.5,
                    px: 1.75,
                    py: 1.5,
                    borderRadius: 2,
                    border: '1px solid',
                    borderColor: 'divider',
                    bgcolor: 'rgba(85, 139, 113, 0.06)',
                  }}
                >
                  <Typography variant="caption" color="text.secondary" sx={{ display: 'block' }}>
                    Setor identificado
                  </Typography>
                  <Typography variant="subtitle1" sx={{ fontWeight: 700, lineHeight: 1.3 }}>
                    {setorResumo || login}
                  </Typography>
                  {login ? (
                    <Typography
                      variant="body2"
                      sx={{
                        mt: 0.35,
                        fontFamily: 'ui-monospace, SFMono-Regular, Menlo, Consolas, monospace',
                        letterSpacing: '0.04em',
                        color: 'text.secondary',
                      }}
                    >
                      {login}
                    </Typography>
                  ) : null}
                </Box>

                <TextField
                  fullWidth
                  label="Nova senha"
                  type={showPassword ? 'text' : 'password'}
                  margin="normal"
                  value={senha}
                  onChange={(e) => setSenha(e.target.value)}
                  disabled={submitting}
                  autoFocus
                  helperText={PASSWORD_POLICY_HINT}
                />
                <Box
                  component="ul"
                  sx={{
                    m: 0,
                    mt: 0.75,
                    mb: 0.5,
                    pl: 0,
                    listStyle: 'none',
                    display: 'flex',
                    flexDirection: 'column',
                    gap: 0.45,
                  }}
                >
                  {(
                    [
                      ['minLength', 'Mínimo de 8 caracteres'],
                      ['upper', '1 letra maiúscula'],
                      ['lower', '1 letra minúscula'],
                      ['number', '1 número'],
                      ['symbol', '1 símbolo (ex.: !@#$%)'],
                    ] as const
                  ).map(([key, label]) => {
                    const ok = passwordChecks[key]
                    return (
                      <Box
                        component="li"
                        key={key}
                        sx={{
                          display: 'flex',
                          alignItems: 'center',
                          gap: 0.85,
                          fontSize: '0.8rem',
                          lineHeight: 1.35,
                          fontWeight: 600,
                          color: ok ? premiumTokens.primaryDark : premiumTokens.red,
                          transition: 'color 0.18s ease',
                        }}
                      >
                        <Box
                          component="span"
                          aria-hidden
                          sx={{
                            width: 18,
                            height: 18,
                            borderRadius: '50%',
                            flexShrink: 0,
                            display: 'inline-flex',
                            alignItems: 'center',
                            justifyContent: 'center',
                            fontSize: '0.72rem',
                            fontWeight: 800,
                            color: '#fff',
                            bgcolor: ok ? premiumTokens.primary : premiumTokens.red,
                            transition: 'background-color 0.18s ease',
                          }}
                        >
                          {ok ? '✓' : '✕'}
                        </Box>
                        {label}
                      </Box>
                    )
                  })}
                </Box>
                <TextField
                  fullWidth
                  label="Confirmar senha"
                  type={showPassword ? 'text' : 'password'}
                  margin="normal"
                  value={senhaConfirm}
                  onChange={(e) => setSenhaConfirm(e.target.value)}
                  disabled={submitting}
                  slotProps={{
                    input: { endAdornment: passwordToggle },
                  }}
                />
                {trustCheckbox}
                <Button
                  fullWidth
                  variant="contained"
                  size="large"
                  sx={{ mt: 2, py: 1.35, fontWeight: 700, borderRadius: 2 }}
                  disabled={
                    submitting ||
                    Boolean(getPasswordPolicyError(senha)) ||
                    senha !== senhaConfirm
                  }
                  onClick={() => void onDefinirSenha()}
                >
                  {busy ? 'Salvando…' : 'Definir senha e entrar'}
                </Button>
                <Button
                  fullWidth
                  variant="text"
                  sx={{ mt: 1, textTransform: 'none' }}
                  disabled={submitting}
                  onClick={() => {
                    verifySeq.current += 1
                      setFirstAccessStep('token')
                      setSenha('')
                      setSenhaConfirm('')
                      setSetorNome('')
                      setPessoaNome('')
                      setError('')
                    }}
                  >
                    Voltar
                  </Button>
              </>
            )}
          </Box>
        </Fade>
      )}
    </Box>
  )
}
