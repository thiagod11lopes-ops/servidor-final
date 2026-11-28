import { useEffect, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  TextField,
  Typography,
} from '@mui/material'
import { MARINHA_EMAIL_HINT } from '@/utils/email'
import { getPasswordPolicyError, PASSWORD_POLICY_HINT } from '@/utils/passwordPolicy'

export interface SignUpFormValues {
  email: string
  senha: string
}

interface SignUpButtonProps {
  emailHint?: string
  fullWidth?: boolean
  disabled?: boolean
  helperText?: string
  /** Incrementar para abrir o modal de cadastro automaticamente. */
  openSignal?: number
  buttonLabel?: string
  onSubmit: (values: SignUpFormValues) => Promise<void>
}

export function SignUpButton({
  emailHint = '',
  fullWidth = true,
  disabled = false,
  helperText = 'Use o e-mail institucional @marinha.mil.br. O link de recuperação de senha será enviado para este mesmo e-mail.',
  openSignal = 0,
  buttonLabel = 'Cadastrar senha',
  onSubmit,
}: SignUpButtonProps) {
  const [open, setOpen] = useState(false)
  const [email, setEmail] = useState(emailHint)
  const [senha, setSenha] = useState('')
  const [confirm, setConfirm] = useState('')
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')

  useEffect(() => {
    if (open) setEmail(emailHint)
  }, [open, emailHint])

  const openDialog = () => {
    setEmail(emailHint)
    setSenha('')
    setConfirm('')
    setError('')
    setOpen(true)
  }

  useEffect(() => {
    if (openSignal > 0) openDialog()
    // eslint-disable-next-line react-hooks/exhaustive-deps -- só reage ao sinal externo
  }, [openSignal])

  const handleRegister = async () => {
    setError('')
    const policyError = getPasswordPolicyError(senha)
    if (policyError) {
      setError(policyError)
      return
    }
    if (senha !== confirm) {
      setError('As senhas não coincidem')
      return
    }
    setLoading(true)
    try {
      await onSubmit({ email, senha })
      setOpen(false)
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Não foi possível cadastrar')
    } finally {
      setLoading(false)
    }
  }

  return (
    <>
      <Button
        fullWidth={fullWidth}
        variant="outlined"
        color="primary"
        onClick={openDialog}
        disabled={disabled}
      >
        {buttonLabel}
      </Button>

      <Dialog open={open} onClose={() => !loading && setOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>Cadastrar senha</DialogTitle>
        <DialogContent>
          <Box sx={{ pt: 1 }}>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              {helperText}
            </Typography>
            <TextField
              fullWidth
              type="email"
              label="E-mail institucional"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              helperText={MARINHA_EMAIL_HINT}
              margin="dense"
              autoFocus
            />
            <TextField
              fullWidth
              type="password"
              label="Senha"
              value={senha}
              onChange={(e) => setSenha(e.target.value)}
              margin="dense"
              helperText={PASSWORD_POLICY_HINT}
            />
            <TextField
              fullWidth
              type="password"
              label="Confirmar senha"
              value={confirm}
              onChange={(e) => setConfirm(e.target.value)}
              margin="dense"
            />
            {error && (
              <Alert severity="error" sx={{ mt: 2 }}>
                {error}
              </Alert>
            )}
          </Box>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={() => setOpen(false)} disabled={loading}>
            Cancelar
          </Button>
          <Button
            variant="contained"
            onClick={() => void handleRegister()}
            disabled={loading || !email.trim() || !senha}
          >
            {loading ? 'Cadastrando...' : 'Criar conta'}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  )
}
