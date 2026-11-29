import { useCallback, useState } from 'react'
import {
  Alert,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Typography,
} from '@mui/material'
import CloudDownloadIcon from '@mui/icons-material/CloudDownload'
import {
  downloadTenantBackup,
  isGestorBackupDoneForToday,
} from '@/services/tenantBackupService'
import { usePortalPaths } from '@/contexts/DemoRouteContext'

/** Modal bloqueante: gestor precisa baixar o backup ZIP uma vez por dia. */
export function GestorBackupRequiredModal() {
  const { isDemo } = usePortalPaths()
  const [done, setDone] = useState(() => isGestorBackupDoneForToday())
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)

  const open = !isDemo && !done

  const handleDownload = useCallback(async () => {
    setBusy(true)
    setError(null)
    try {
      await downloadTenantBackup()
      setDone(true)
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Falha ao gerar o backup.'
      setError(msg)
    } finally {
      setBusy(false)
    }
  }, [])

  return (
    <Dialog
      open={open}
      disableEscapeKeyDown
      fullWidth
      maxWidth="sm"
      slotProps={{
        backdrop: { sx: { pointerEvents: 'auto' } },
      }}
      onClose={(_event, reason) => {
        if (reason === 'backdropClick' || reason === 'escapeKeyDown') return
      }}
    >
      <DialogTitle sx={{ fontWeight: 800 }}>Backup obrigatório</DialogTitle>
      <DialogContent dividers>
        <Typography variant="body1" sx={{ mb: 2 }}>
          Antes de continuar, baixe o backup completo dos dados do servidor. Guarde o arquivo na
          pasta Downloads — ele permite recarregar o sistema em caso de perda de dados.
        </Typography>
        {error ? (
          <Alert severity="error" sx={{ mb: 1 }}>
            {error}
          </Alert>
        ) : null}
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2 }}>
        <Button
          variant="contained"
          size="large"
          fullWidth
          disabled={busy}
          startIcon={busy ? <CircularProgress size={18} color="inherit" /> : <CloudDownloadIcon />}
          onClick={() => void handleDownload()}
        >
          {busy ? 'Gerando backup…' : 'Baixar backup agora'}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
