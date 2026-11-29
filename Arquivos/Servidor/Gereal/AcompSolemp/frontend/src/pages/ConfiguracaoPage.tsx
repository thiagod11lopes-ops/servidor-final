import { useCallback, useRef, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Paper,
  Stack,
  Typography,
} from '@mui/material'
import CloudDownloadIcon from '@mui/icons-material/CloudDownload'
import UploadFileIcon from '@mui/icons-material/UploadFile'
import { PageHeader } from '@/components/common/PageHeader'
import type { AppData } from '@/types'
import type { TenantBackupManifest } from '@/services/tenantBackupService'

export default function ConfiguracaoPage() {
  const fileInputRef = useRef<HTMLInputElement>(null)
  const [downloadBusy, setDownloadBusy] = useState(false)
  const [restoreBusy, setRestoreBusy] = useState(false)
  const [message, setMessage] = useState<{ severity: 'success' | 'error' | 'info'; text: string } | null>(
    null,
  )
  const [pendingRestore, setPendingRestore] = useState<{
    fileName: string
    manifest: TenantBackupManifest
    data: AppData
  } | null>(null)

  const handleDownload = useCallback(async () => {
    setDownloadBusy(true)
    setMessage(null)
    try {
      const { downloadTenantBackup } = await import('@/services/tenantBackupService')
      const manifest = await downloadTenantBackup()
      setMessage({
        severity: 'success',
        text: `Backup baixado (${new Date(manifest.exportedAt).toLocaleString('pt-BR')}). Verifique a pasta Downloads.`,
      })
    } catch (err) {
      setMessage({
        severity: 'error',
        text: err instanceof Error ? err.message : 'Falha ao gerar o backup.',
      })
    } finally {
      setDownloadBusy(false)
    }
  }, [])

  const handlePickFile = useCallback(() => {
    setMessage(null)
    fileInputRef.current?.click()
  }, [])

  const handleFileChange = useCallback(async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setRestoreBusy(true)
    setMessage(null)
    try {
      const { parseTenantBackupFile } = await import('@/services/tenantBackupService')
      const parsed = await parseTenantBackupFile(file)
      setPendingRestore({
        fileName: file.name,
        manifest: parsed.manifest,
        data: parsed.data,
      })
    } catch (err) {
      setMessage({
        severity: 'error',
        text: err instanceof Error ? err.message : 'Arquivo de backup inválido.',
      })
    } finally {
      setRestoreBusy(false)
    }
  }, [])

  const handleConfirmRestore = useCallback(async () => {
    if (!pendingRestore) return
    setRestoreBusy(true)
    setMessage(null)
    try {
      const { restoreTenantBackup } = await import('@/services/tenantBackupService')
      await restoreTenantBackup(pendingRestore.data)
      setPendingRestore(null)
      setMessage({
        severity: 'success',
        text: 'Dados restaurados no servidor. A página será recarregada.',
      })
      window.setTimeout(() => {
        window.location.reload()
      }, 900)
    } catch (err) {
      setMessage({
        severity: 'error',
        text: err instanceof Error ? err.message : 'Falha ao restaurar o backup.',
      })
      setRestoreBusy(false)
    }
  }, [pendingRestore])

  return (
    <Box>
      <PageHeader
        title="Configurações"
        subtitle="Backup e restauração dos dados do servidor"
      />

      {message ? (
        <Alert severity={message.severity} sx={{ mb: 2 }} onClose={() => setMessage(null)}>
          {message.text}
        </Alert>
      ) : null}

      <Stack spacing={2} sx={{ maxWidth: 720 }}>
        <Paper variant="outlined" sx={{ p: 2.5 }}>
          <Typography variant="h6" sx={{ fontWeight: 700, mb: 1 }}>
            Baixar backup
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Gera um arquivo <strong>.zip</strong> com o snapshot completo do tenant e salva na pasta
            Downloads deste computador.
          </Typography>
          <Button
            variant="contained"
            disabled={downloadBusy || restoreBusy}
            startIcon={
              downloadBusy ? <CircularProgress size={18} color="inherit" /> : <CloudDownloadIcon />
            }
            onClick={() => void handleDownload()}
          >
            {downloadBusy ? 'Gerando…' : 'Baixar backup agora'}
          </Button>
        </Paper>

        <Paper variant="outlined" sx={{ p: 2.5 }}>
          <Typography variant="h6" sx={{ fontWeight: 700, mb: 1 }}>
            Carregar backup
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Substitui <strong>todos</strong> os dados atuais do servidor pelo conteúdo de um ZIP
            gerado pelo AcompOPMS. Use apenas em caso de perda ou recuperação.
          </Typography>
          <input
            ref={fileInputRef}
            type="file"
            accept=".zip,application/zip"
            hidden
            onChange={(e) => void handleFileChange(e)}
          />
          <Button
            variant="outlined"
            color="warning"
            disabled={downloadBusy || restoreBusy}
            startIcon={
              restoreBusy && !pendingRestore ? (
                <CircularProgress size={18} color="inherit" />
              ) : (
                <UploadFileIcon />
              )
            }
            onClick={handlePickFile}
          >
            Selecionar arquivo .zip
          </Button>
        </Paper>
      </Stack>

      <Dialog
        open={Boolean(pendingRestore)}
        onClose={() => {
          if (!restoreBusy) setPendingRestore(null)
        }}
        fullWidth
        maxWidth="sm"
      >
        <DialogTitle sx={{ fontWeight: 800 }}>Confirmar restauração</DialogTitle>
        <DialogContent dividers>
          <Alert severity="warning" sx={{ mb: 2 }}>
            Esta ação substitui todos os dados do servidor pelos do arquivo. Não pode ser desfeita
            sem outro backup.
          </Alert>
          {pendingRestore ? (
            <Stack spacing={0.75}>
              <Typography variant="body2">
                Arquivo: <strong>{pendingRestore.fileName}</strong>
              </Typography>
              <Typography variant="body2">
                Exportado em:{' '}
                <strong>
                  {new Date(pendingRestore.manifest.exportedAt).toLocaleString('pt-BR')}
                </strong>
              </Typography>
              {pendingRestore.manifest.orgCode ? (
                <Typography variant="body2">
                  Organização: <strong>{pendingRestore.manifest.orgCode}</strong>
                </Typography>
              ) : null}
              <Typography variant="body2" color="text.secondary">
                Pedidos no arquivo: {pendingRestore.data.pedidos?.length ?? 0}
              </Typography>
            </Stack>
          ) : null}
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button disabled={restoreBusy} onClick={() => setPendingRestore(null)}>
            Cancelar
          </Button>
          <Button
            variant="contained"
            color="warning"
            disabled={restoreBusy}
            startIcon={restoreBusy ? <CircularProgress size={18} color="inherit" /> : undefined}
            onClick={() => void handleConfirmRestore()}
          >
            {restoreBusy ? 'Restaurando…' : 'Restaurar dados'}
          </Button>
        </DialogActions>
      </Dialog>
    </Box>
  )
}
