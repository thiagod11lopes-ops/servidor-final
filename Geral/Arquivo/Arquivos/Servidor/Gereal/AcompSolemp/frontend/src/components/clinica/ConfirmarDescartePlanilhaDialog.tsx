import { Button, Dialog, DialogActions, DialogContent, DialogContentText, DialogTitle } from '@mui/material'

export function ConfirmarDescartePlanilhaDialog({
  open,
  onContinuar,
  onDescartar,
}: {
  open: boolean
  onContinuar: () => void
  onDescartar: () => void
}) {
  return (
    <Dialog
      open={open}
      onClose={onContinuar}
      aria-labelledby="confirmar-descarte-planilha-titulo"
      aria-describedby="confirmar-descarte-planilha-texto"
      maxWidth="xs"
      fullWidth
      sx={{ zIndex: (t) => t.zIndex.modal + 30 }}
    >
      <DialogTitle id="confirmar-descarte-planilha-titulo">
        Descartar alterações não salvas?
      </DialogTitle>
      <DialogContent>
        <DialogContentText id="confirmar-descarte-planilha-texto">
          Existem alterações que ainda não foram salvas. Se fechar agora, essas alterações serão perdidas.
        </DialogContentText>
      </DialogContent>
      <DialogActions sx={{ px: 3, pb: 2 }}>
        <Button autoFocus variant="contained" onClick={onContinuar} sx={{ textTransform: 'none' }}>
          Continuar editando
        </Button>
        <Button color="error" onClick={onDescartar} sx={{ textTransform: 'none' }}>
          Descartar e fechar
        </Button>
      </DialogActions>
    </Dialog>
  )
}
