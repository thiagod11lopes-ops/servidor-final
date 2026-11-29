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
  Switch,
  TextField,
  Typography,
} from '@mui/material'
import ContentPasteRounded from '@mui/icons-material/ContentPasteRounded'
import KeyRounded from '@mui/icons-material/KeyRounded'
import Visibility from '@mui/icons-material/Visibility'
import VisibilityOff from '@mui/icons-material/VisibilityOff'
import { useEffect, useRef, useState, type FocusEvent } from 'react'
import { useLocation, useNavigate } from 'react-router-dom'
import { BrandLogo } from '@/components/common/BrandLogo'
import { ForgotPasswordButton } from '@/components/auth/ForgotPasswordLink'
import { useAuth, useGestorAuth } from '@/contexts/AuthContext'
import { useThemeMode } from '@/contexts/ThemeContext'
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
import { isHnmdCodigo } from '@/utils/hnmdCodigo'

type AuthMode = 'entrar' | 'primeiro-acesso'
type FirstAccessStep = 'token' | 'definir-senha'

/** Aceita digitação parcial de HNMD-…; rejeita lixo de autofill (ex.: CLINICA-CUSTOM-…). */
function isPlausibleHnmdLoginInput(raw: string): boolean {
  const t = raw.trim().toUpperCase()
  if (!t) return true
  if (isHnmdCodigo(t)) return true
  if (t.startsWith('HNMD')) return true
  if (/^\d/.test(t)) return true
  if ('HNMD'.startsWith(t)) return true
  return false
}

/**
 * Entrar com login/senha, ou primeiro acesso com token do servidor
 * (o modal inteiro troca de modo — sem abas).
 */
export default function LoginGestorPage() {
  const { logout } = useGestorAuth()
  const { loginHnmdWithPassword, claimHnmdAccessAndLogin } = useAuth()
  const { dashboardLook, setDashboardLook } = useThemeMode()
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
  const [pasteHint, setPasteHint] = useState(false)
  const [loginOptions, setLoginOptions] = useState<UsuarioHnmdPublico[]>([])
  /** readonly até o foco: impede autofill do Chrome preencher CLINICA-CUSTOM. */
  const [loginEditable, setLoginEditable] = useState(false)
  const verifySeq = useRef(0)
  const nomeGuerraInputRef = useRef<HTMLInputElement>(null)
  const codeInputRef = useRef<HTMLInputElement>(null)
  const loginInputRef = useRef<HTMLInputElement | null>(null)
  const senhaInputRef = useRef<HTMLInputElement | null>(null)
  /** Só aceita senha digitada/colada pelo usuário — ignora autofill “exemplo”. */
  const senhaTypedByUser = useRef(false)

  const clearSenhaField = () => {
    senhaTypedByUser.current = false
    setSenha('')
    setSenhaConfirm('')
    if (senhaInputRef.current) senhaInputRef.current.value = ''
  }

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

  // Chrome/Edge preenchem senha no DOM sem passar pelo React; mantém vazio até digitar.
  useEffect(() => {
    if (authMode !== 'entrar') return

    const clearSenhaDom = () => {
      if (senhaTypedByUser.current) return
      setSenha((prev) => (prev ? '' : prev))
      const el = senhaInputRef.current
      if (el && el.value) el.value = ''
    }
    const scrubLogin = () => {
      setLogin((prev) => (isPlausibleHnmdLoginInput(prev) ? prev : ''))
      if (loginInputRef.current && !isPlausibleHnmdLoginInput(loginInputRef.current.value)) {
        loginInputRef.current.value = ''
      }
    }
    const scrub = () => {
      scrubLogin()
      clearSenhaDom()
    }
    scrub()

    const onAutoFillAnim = (e: AnimationEvent) => {
      const name = e.animationName || ''
      if (name.includes('auto-fill') || name.includes('AutoFill') || name.includes('onAutoFill')) {
        clearSenhaDom()
      }
    }
    const onInputCapture = (e: Event) => {
      if (senhaTypedByUser.current) return
      const t = e.target
      if (!(t instanceof HTMLInputElement)) return
      if (t.name !== 'hnmd-senha-acesso') return
      const native = e as InputEvent
      const typed =
        native.inputType?.startsWith('insert') === true ||
        native.inputType === 'deleteContentBackward' ||
        native.inputType === 'deleteContentForward' ||
        native.inputType === 'deleteByCut'
      if (typed) {
        senhaTypedByUser.current = true
        return
      }
      // Autofill / preenchimento sem inputType de digitação
      e.stopPropagation()
      clearSenhaDom()
    }

    document.addEventListener('animationstart', onAutoFillAnim, true)
    document.addEventListener('input', onInputCapture, true)
    const poll = window.setInterval(clearSenhaDom, 300)

    return () => {
      document.removeEventListener('animationstart', onAutoFillAnim, true)
      document.removeEventListener('input', onInputCapture, true)
      window.clearInterval(poll)
    }
  }, [authMode])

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
    clearSenhaField()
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
    clearSenhaField()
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
    clearSenhaField()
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

  const submitting = busy || verifyingCode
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

  const dashboardLookSwitch = (
    <Box
      sx={{
        mt: 1.5,
        mb: 0.75,
        width: '100%',
        borderRadius: 2,
        border: '1px solid',
        borderColor: dashboardLook ? 'primary.main' : 'divider',
        bgcolor: dashboardLook ? 'rgba(85, 139, 113, 0.12)' : 'rgba(85, 139, 113, 0.05)',
        boxShadow: dashboardLook ? '0 0 0 1px rgba(85, 139, 113, 0.18)' : 'none',
      }}
    >
      <FormControlLabel
        sx={{
          m: 0,
          py: 1.25,
          px: 1.5,
          width: '100%',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 1,
          ml: 0,
          mr: 0,
        }}
        labelPlacement="start"
        control={
          <Switch
            checked={dashboardLook}
            onChange={(e) => setDashboardLook(e.target.checked)}
            disabled={submitting}
            color="primary"
            inputProps={{ 'aria-label': 'Modo escuro — aparência do Dashboard' }}
          />
        }
        label={
          <Box sx={{ minWidth: 0, flex: 1, textAlign: 'left' }}>
            <Typography
              variant="body2"
              sx={{
                fontWeight: 700,
                lineHeight: 1.35,
                letterSpacing: '-0.01em',
                color: 'text.primary',
              }}
            >
              Modo escuro — aparência do Dashboard
            </Typography>
            <Typography
              variant="caption"
              sx={{
                display: 'block',
                lineHeight: 1.45,
                mt: 0.25,
                color: 'text.secondary',
                fontWeight: 500,
              }}
            >
              Substitui o tema escuro pelo fundo e o visual do painel do servidor, com texto
              branco e cards transparentes.
            </Typography>
          </Box>
        }
      />
    </Box>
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
        <Alert severity="error" sx={{ mb: 2 }}>
          <strong>Modo local — não produtivo.</strong> Sem Supabase não há login real nem dados
          seguros na rede. Configure o servidor com <code>dataSource: supabase</code> (URL e chave)
          e reinicie. Em ambiente real o sistema bloqueia este modo.
        </Alert>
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
                const next = String(value || '').trim().toUpperCase()
                if (!isPlausibleHnmdLoginInput(next)) {
                  setLogin('')
                  clearSenhaField()
                  setError('')
                  return
                }
                setLogin(next)
                setError('')
              }}
              onChange={(_e, value) => {
                if (typeof value === 'string') {
                  const next = value.trim().toUpperCase()
                  setLogin(isPlausibleHnmdLoginInput(next) ? next : '')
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
              renderInput={(params) => {
                const prevHtml = (params.slotProps?.htmlInput ?? params.inputProps ?? {}) as Record<
                  string,
                  unknown
                >
                return (
                  <TextField
                    {...params}
                    label="Login"
                    margin="normal"
                    placeholder="HNMD-01"
                    spellCheck={false}
                    autoCapitalize="characters"
                    autoComplete="off"
                    helperText={
                      loginOptions.length
                        ? 'Sugestões dos setores já cadastrados no servidor.'
                        : undefined
                    }
                    slotProps={{
                      ...params.slotProps,
                      htmlInput: {
                        ...prevHtml,
                        name: 'hnmd-identificacao',
                        autoComplete: 'off',
                        readOnly: !loginEditable,
                        onFocus: (e: FocusEvent<HTMLInputElement>) => {
                          loginInputRef.current = e.currentTarget
                          setLoginEditable(true)
                          const prev = prevHtml.onFocus as
                            | ((ev: FocusEvent<HTMLInputElement>) => void)
                            | undefined
                          prev?.(e)
                        },
                      },
                    }}
                  />
                )
              }}
            />
            <TextField
              fullWidth
              label="Senha"
              type={showPassword ? 'text' : 'password'}
              margin="normal"
              value={senha}
              onChange={(e) => {
                const next = e.target.value
                const native = e.nativeEvent as InputEvent
                const fromUser =
                  senhaTypedByUser.current ||
                  native.inputType?.startsWith('insert') === true ||
                  native.inputType === 'deleteContentBackward' ||
                  native.inputType === 'deleteContentForward' ||
                  native.inputType === 'deleteByCut'
                if (!fromUser) {
                  setSenha('')
                  if (senhaInputRef.current) senhaInputRef.current.value = ''
                  return
                }
                senhaTypedByUser.current = true
                setSenha(next)
              }}
              disabled={submitting}
              autoComplete="off"
              inputRef={senhaInputRef}
              onFocus={() => {
                if (!senhaTypedByUser.current) {
                  setSenha('')
                  window.requestAnimationFrame(() => {
                    if (!senhaTypedByUser.current && senhaInputRef.current) {
                      senhaInputRef.current.value = ''
                    }
                  })
                }
              }}
              slotProps={{
                input: { endAdornment: passwordToggle },
                htmlInput: {
                  name: 'hnmd-senha-acesso',
                  autoComplete: 'off',
                  autoCorrect: 'off',
                  autoCapitalize: 'off',
                  spellCheck: false,
                  'data-lpignore': 'true',
                  'data-1p-ignore': 'true',
                  'data-form-type': 'other',
                  onKeyDown: () => {
                    senhaTypedByUser.current = true
                  },
                },
              }}
            />
            <Box sx={{ display: 'flex', justifyContent: 'flex-end', mt: 0.5, mb: 0.5 }}>
              <ForgotPasswordButton emailHint={login} variant="link" fullWidth={false} />
            </Box>
            {trustCheckbox}
            {dashboardLookSwitch}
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
                {dashboardLookSwitch}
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
                    clearSenhaField()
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
