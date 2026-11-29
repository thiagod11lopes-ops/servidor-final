import { Box, Dialog, DialogContent, LinearProgress, Typography } from '@mui/material'

interface EnvioProgressModalProps {
  open: boolean
  percent: number
  title?: string
  subtitle?: string
  statusLoading?: string
  statusDone?: string
}

/** Modal de carregamento 0–100% (envio de planilha, bate-papo, etc.). */
export function EnvioProgressModal({
  open,
  percent,
  title = 'Enviando planilha',
  subtitle = 'Aguarde enquanto a planilha é encaminhada para a próxima etapa.',
  statusLoading = 'Processando envio…',
  statusDone = 'Concluído.',
}: EnvioProgressModalProps) {
  const value = Math.max(0, Math.min(100, Math.round(percent)))

  return (
    <Dialog
      open={open}
      disableEscapeKeyDown
      onClose={() => undefined}
      maxWidth="xs"
      fullWidth
      slotProps={{
        paper: {
          sx: {
            borderRadius: 3,
            px: 1,
            py: 0.5,
          },
        },
      }}
    >
      <DialogContent sx={{ pt: 3, pb: 3 }}>
        <Typography variant="h6" sx={{ fontWeight: 800, mb: 0.5 }}>
          {title}
        </Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2.5 }}>
          {subtitle}
        </Typography>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, mb: 1 }}>
          <LinearProgress
            variant="determinate"
            value={value}
            sx={{ flex: 1, height: 10, borderRadius: 999 }}
          />
          <Typography
            variant="body2"
            sx={{ fontWeight: 800, minWidth: 44, textAlign: 'right', color: 'primary.main' }}
          >
            {value}%
          </Typography>
        </Box>
        <Typography variant="caption" color="text.secondary">
          {value >= 100 ? statusDone : statusLoading}
        </Typography>
      </DialogContent>
    </Dialog>
  )
}
