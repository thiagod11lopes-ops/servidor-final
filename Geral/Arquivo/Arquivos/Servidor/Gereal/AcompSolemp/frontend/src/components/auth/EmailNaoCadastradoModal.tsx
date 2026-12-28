import { Box, Typography } from '@mui/material'
import { EnvioFluxoDialog } from '@/components/common/EnvioFluxoDialog'

interface EmailNaoCadastradoModalProps {
  open: boolean
  email: string
  onClose: () => void
}

/** E-mail que o gestor ainda não cadastrou: não cria senha sozinho. */
export function EmailNaoCadastradoModal({
  open,
  email,
  onClose,
}: EmailNaoCadastradoModalProps) {
  return (
    <EnvioFluxoDialog
      open={open}
      title="E-mail não cadastrado pelo gestor"
      onClose={onClose}
      onCancel={onClose}
      onSubmit={onClose}
      cancelLabel="Fechar"
      submitLabel="OK"
      hideSubmitIcon
      chips={[{ label: 'Sem cadastro', color: 'warning' }]}
    >
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
        Cadastrar senha só vale para um e-mail que o gestor já incluiu no
        sistema. Este e-mail ainda não foi cadastrado.
      </Typography>

      <Box
        sx={{
          px: 1.25,
          py: 1,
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
          E-mail informado
        </Typography>
        <Typography variant="body2" sx={{ fontWeight: 700, wordBreak: 'break-all' }}>
          {email || '—'}
        </Typography>
      </Box>
    </EnvioFluxoDialog>
  )
}
