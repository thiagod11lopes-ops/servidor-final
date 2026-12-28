import LockOutlinedIcon from '@mui/icons-material/LockOutlined'
import { Box, Typography } from '@mui/material'
import { EnvioFluxoDialog } from '@/components/common/EnvioFluxoDialog'

interface GestorDefinirSenhaModalProps {
  open: boolean
  email: string
  serverUrl: string
  onConfirm: () => void
  onCancel: () => void
}

/** Avisa que o e-mail digitado é o gestor gravado no servidor e pede a senha. */
export function GestorDefinirSenhaModal({
  open,
  email,
  serverUrl,
  onConfirm,
  onCancel,
}: GestorDefinirSenhaModalProps) {
  return (
    <EnvioFluxoDialog
      open={open}
      title="E-mail do gestor"
      onClose={onCancel}
      onCancel={onCancel}
      onSubmit={onConfirm}
      cancelLabel="Cancelar"
      submitLabel="OK"
      hideSubmitIcon
      submitStartIcon={<LockOutlinedIcon />}
      chips={[{ label: 'Gestor do servidor', color: 'success' }]}
    >
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
        Este e-mail é o gestor gravado no servidor. Para entrar com segurança,
        é preciso definir uma senha. Ao clicar em <strong>OK</strong>, informe a
        senha e a confirmação.
      </Typography>

      <Box
        sx={{
          px: 1.25,
          py: 1,
          mb: 1.25,
          borderRadius: '10px',
          bgcolor: 'background.paper',
          border: '1px solid',
          borderColor: 'divider',
        }}
      >
        <Typography
          variant="caption"
          sx={{
            display: 'block',
            fontWeight: 700,
            letterSpacing: 0.5,
            textTransform: 'uppercase',
            color: 'text.secondary',
            mb: 0.25,
          }}
        >
          E-mail do gestor
        </Typography>
        <Typography variant="body2" sx={{ fontWeight: 700, wordBreak: 'break-all' }}>
          {email || '—'}
        </Typography>
      </Box>

      <Typography variant="caption" color="text.secondary">
        A senha será gravada no servidor {serverUrl || 'configurado'}. Outros
        e-mails não cadastrados por este gestor não criam conta.
      </Typography>
    </EnvioFluxoDialog>
  )
}
