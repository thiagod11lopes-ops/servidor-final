import { useState } from 'react'
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Typography,
} from '@mui/material'
import { isSupabaseDataSource } from '@/config/dataSource'

interface ForgotPasswordButtonProps {
  emailHint?: string
  /** Botão destacado (padrão) ou link de texto */
  variant?: 'button' | 'link'
  fullWidth?: boolean
}

/**
 * Recuperação de senha offline: não envia e-mail.
 * Orienta o usuário a abrir chamado no CLTI.
 */
export function ForgotPasswordButton({
  emailHint = '',
  variant = 'button',
  fullWidth = true,
}: ForgotPasswordButtonProps) {
  const isSupabase = isSupabaseDataSource()
  const [open, setOpen] = useState(false)

  const openDialog = () => setOpen(true)

  return (
    <>
      {variant === 'link' ? (
        <Typography variant="body2" sx={{ textAlign: 'right', mt: 0.5 }}>
          <Button variant="text" size="small" onClick={openDialog} sx={{ textTransform: 'none' }}>
            Esqueci a senha
          </Button>
        </Typography>
      ) : (
        <Button
          fullWidth={fullWidth}
          variant="outlined"
          color="inherit"
          onClick={openDialog}
          disabled={!isSupabase}
        >
          Esqueci a senha
        </Button>
      )}

      <Dialog open={open} onClose={() => setOpen(false)} fullWidth maxWidth="xs">
        <DialogTitle>Recuperar senha</DialogTitle>
        <DialogContent>
          <Box sx={{ pt: 1 }}>
            <Alert severity="info" sx={{ mb: 1.5 }}>
              A senha do AcompOPMS não é redefinida automaticamente por e-mail.
            </Alert>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5, lineHeight: 1.6 }}>
              A recuperação da senha do <strong>AcompOPMS</strong> é feita pelo <strong>CLTI</strong>,
              nesta ordem:
            </Typography>
            <Typography variant="body2" color="text.secondary" component="ol" sx={{ pl: 2.5, mb: 1.5, lineHeight: 1.6 }}>
              <li>Abra um chamado no CLTI com a identificação do setor, por exemplo HNMD-11.1.</li>
              <li>Informe que a senha do AcompOPMS foi esquecida e peça um novo token de primeiro acesso.</li>
              <li>O administrador redefine o acesso no painel do servidor e entrega o token novo.</li>
              <li>Na tela de login, use <strong>Primeiro acesso</strong> com esse token e crie a senha nova.</li>
              <li>Depois, entre com a identificação do setor e a senha nova.</li>
            </Typography>
            {emailHint.trim() ? (
              <Typography variant="body2" sx={{ fontWeight: 700, wordBreak: 'break-all' }}>
                Identificação informada: {emailHint.trim().toUpperCase()}
              </Typography>
            ) : null}
          </Box>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button variant="contained" onClick={() => setOpen(false)}>
            Entendi
          </Button>
        </DialogActions>
      </Dialog>
    </>
  )
}

/** @deprecated use ForgotPasswordButton */
export const ForgotPasswordLink = ForgotPasswordButton
