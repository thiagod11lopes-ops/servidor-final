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
import { useSupabaseDataSource } from '@/config/dataSource'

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
  const isSupabase = useSupabaseDataSource()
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
              Em caso de esquecimento de senha, abra um chamado junto ao <strong>CLTI</strong>,
              informando seus dados de identificação e descrevendo, na solicitação, o
              esquecimento da senha do sistema <strong>AcompOPMS</strong>, para receber um
              novo token de acesso.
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
