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
 * Orienta gestor e equipe a procurar o CLTI / responsável pela rede.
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
              A senha do AcompOPMS não é redefinida por e-mail automático.
            </Alert>
            <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5, lineHeight: 1.5 }}>
              Se você é <strong>gestor</strong> ou usuário <strong>cadastrado</strong> com
              código <strong>HNMD-XXXX</strong> e esqueceu a senha, dirija-se ao{' '}
              <strong>CLTI</strong> e solicite a recuperação da senha do AcompOPMS ao
              responsável pelo sistema de rede.
            </Typography>
            {emailHint.trim() ? (
              <Typography variant="body2" sx={{ fontWeight: 700, wordBreak: 'break-all' }}>
                Código informado: {emailHint.trim().toUpperCase()}
              </Typography>
            ) : null}
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ display: 'block', mt: 1.5, lineHeight: 1.45 }}
            >
              No servidor, o responsável usa o Dashboard → Cadastrados → Alterar senha
              (senha mascarada; a senha real fica só no Auth do servidor).
            </Typography>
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
