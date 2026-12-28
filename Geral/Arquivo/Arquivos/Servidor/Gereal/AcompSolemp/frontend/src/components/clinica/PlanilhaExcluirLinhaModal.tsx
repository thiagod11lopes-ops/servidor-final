import {
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Typography,
} from '@mui/material'

interface PlanilhaExcluirLinhaModalProps {
  open: boolean
  origem: 'imh' | 'div'
  temPar: boolean
  onCancelar: () => void
  onConfirmar: () => void
}

/** Confirma a exclusão da linha e, se houver par, avisa a outra planilha. */
export function PlanilhaExcluirLinhaModal({
  open,
  origem,
  temPar,
  onCancelar,
  onConfirmar,
}: PlanilhaExcluirLinhaModalProps) {
  const avisoPar =
    origem === 'imh'
      ? 'A linha referente na Div. de Material também será excluída.'
      : 'A linha referente no IMH também será excluída.'

  return (
    <Dialog
      open={open}
      onClose={onCancelar}
      fullWidth
      maxWidth="xs"
      sx={{ zIndex: (theme) => theme.zIndex.modal + 30 }}
    >
      <DialogTitle>Excluir linha</DialogTitle>
      <DialogContent>
        <Typography variant="body2">
          {temPar ? avisoPar : 'Esta linha será excluída.'}
        </Typography>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button onClick={onCancelar} sx={{ textTransform: 'none' }}>
          Cancelar
        </Button>
        <Button
          color="error"
          variant="contained"
          onClick={onConfirmar}
          sx={{ textTransform: 'none' }}
        >
          Excluir
        </Button>
      </DialogActions>
    </Dialog>
  )
}
