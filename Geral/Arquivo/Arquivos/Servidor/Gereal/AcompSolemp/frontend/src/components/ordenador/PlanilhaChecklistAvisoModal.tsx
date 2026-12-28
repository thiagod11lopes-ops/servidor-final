import { Alert, Button, Dialog, DialogActions, DialogContent, DialogTitle, Typography } from '@mui/material'
import WarningAmberIcon from '@mui/icons-material/WarningAmber'
import { PLANILHA_CHECKLIST_INFO, type PlanilhaChecklistTipo } from '@/utils/planilhaChecklist'

interface PlanilhaChecklistAvisoModalProps {
  open: boolean
  tipo: PlanilhaChecklistTipo
  pedidoNumero: string
  pendentes: number
  total: number
  onCancelar: () => void
  /** Volta à planilha para marcar as linhas que faltam. */
  onConferir: () => void
  onEnviarMesmoAssim: () => void
}

export function PlanilhaChecklistAvisoModal({
  open,
  tipo,
  pedidoNumero,
  pendentes,
  total,
  onCancelar,
  onConferir,
  onEnviarMesmoAssim,
}: PlanilhaChecklistAvisoModalProps) {
  const info = PLANILHA_CHECKLIST_INFO[tipo]
  const marcadas = total - pendentes

  return (
    <Dialog open={open} onClose={onCancelar} maxWidth="sm" fullWidth>
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1, fontWeight: 800 }}>
        <WarningAmberIcon color="warning" />
        Linhas sem conferência
      </DialogTitle>
      <DialogContent>
        <Alert severity="warning" sx={{ mb: 1.5 }}>
          {pendentes === 1
            ? `Existe 1 linha da planilha do PED ${pedidoNumero} que não foi marcada como ${info.participio}.`
            : `Existem ${pendentes} linhas da planilha do PED ${pedidoNumero} que não foram marcadas como ${info.participio}s.`}
        </Alert>
        <Typography variant="body2" color="text.secondary">
          {marcadas} de {total} linha(s) conferida(s) na {info.titulo.toLowerCase()}. Você pode voltar
          à planilha e marcar as que faltam, ou enviar mesmo assim.
        </Typography>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2, gap: 1 }}>
        <Button onClick={onCancelar}>Cancelar</Button>
        <Button onClick={onConferir} variant="outlined">
          Conferir linhas
        </Button>
        <Button onClick={onEnviarMesmoAssim} variant="contained" color="warning">
          Enviar mesmo assim
        </Button>
      </DialogActions>
    </Dialog>
  )
}
