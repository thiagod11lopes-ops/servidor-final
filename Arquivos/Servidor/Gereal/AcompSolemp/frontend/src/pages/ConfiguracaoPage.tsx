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
  TextField,
  Typography,
} from '@mui/material'
import CloudDownloadIcon from '@mui/icons-material/CloudDownload'
import DeleteForeverIcon from '@mui/icons-material/DeleteForever'
import WarningAmberIcon from '@mui/icons-material/WarningAmber'
import UploadFileIcon from '@mui/icons-material/UploadFile'
import { usePortalPaths } from '@/contexts/DemoRouteContext'
import { SYSTEM_WIPE_CONFIRM_PHRASE, wipeAllSystemData } from '@/services/systemWipeService'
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
  const { isDemo } = usePortalPaths()
  const [wipeStep, setWipeStep] = useState<0 | 1 | 2>(0)
  const [wipeText, setWipeText] = useState('')
  const [wipeBusy, setWipeBusy] = useState(false)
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

  const closeWipe = useCallback(() => {
    if (wipeBusy) return
    setWipeStep(0)
    setWipeText('')
  }, [wipeBusy])

  const handleConfirmWipe = useCallback(async () => {
    if (wipeText.trim().toUpperCase() !== SYSTEM_WIPE_CONFIRM_PHRASE) return
    setWipeBusy(true)
    setMessage(null)
    try {
      await wipeAllSystemData()
      setWipeStep(0)
      setWipeText('')
      setMessage({
        severity: 'success',
        text: isDemo
          ? 'Dados da demonstração excluídos deste navegador. A página será recarregada.'
          : 'Todos os dados do sistema foram excluídos. A página será recarregada.',
      })
      window.setTimeout(() => {
        window.location.reload()
      }, 1200)
    } catch (err) {
      setWipeStep(0)
      setWipeText('')
      setWipeBusy(false)
      setMessage({
        severity: 'error',
        text: err instanceof Error ? err.message : 'Falha ao excluir os dados do sistema.',
      })
    }
  }, [wipeText, isDemo])

  const redDialogPaper = {
    sx: { border: '2px solid', borderColor: 'error.main', borderRadius: 2 },
  }
  const redTitleSx = {
    fontWeight: 800,
    bgcolor: 'error.main',
    color: 'error.contrastText',
    display: 'flex',
    alignItems: 'center',
    gap: 1,
  }

  return (
    <Box>
      <PageHeader
        title="Configurações"
        subtitle={
          isDemo
            ? 'Demonstração — dados salvos apenas neste navegador'
            : 'Backup, restauração e exclusão dos dados do servidor'
        }
      />

      {message ? (
        <Alert severity={message.severity} sx={{ mb: 2 }} onClose={() => setMessage(null)}>
          {message.text}
        </Alert>
      ) : null}

      <Stack spacing={2} sx={{ maxWidth: 720 }}>
        {isDemo ? (
          <Alert severity="info">
            Modo demonstração: os dados ficam salvos <strong>somente neste navegador (IndexedDB)</strong>,
            não vão para a rede e não afetam os dados reais. Backup e restauração do servidor não se
            aplicam aqui.
          </Alert>
        ) : null}
        {!isDemo ? (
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
        ) : null}

        {!isDemo ? (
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
        ) : null}

        <Paper
          variant="outlined"
          sx={{ p: 2.5, borderColor: 'error.main', borderWidth: 2 }}
        >
          <Typography variant="h6" sx={{ fontWeight: 700, mb: 1, color: 'error.main' }}>
            {isDemo
              ? 'Zona de perigo — excluir dados da demonstração'
              : 'Zona de perigo — excluir todos os dados'}
          </Typography>
          {isDemo ? (
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              Apaga <strong>todos</strong> os dados da demonstração (timelines, planilhas e cadastros
              de exemplo) deste navegador. Os dados reais do servidor <strong>não</strong> são
              afetados.
            </Typography>
          ) : (
            <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
              Apaga <strong>todos</strong> os dados do sistema no servidor: pedidos, timelines,
              planilhas, anexos, cadastros, chat e histórico. Contas de login e cadastros de setores
              do Dashboard são mantidos. Esta ação <strong>não pode ser desfeita</strong> — baixe um
              backup antes.
            </Typography>
          )}
          <Button
            variant="contained"
            color="error"
            disabled={downloadBusy || restoreBusy || wipeBusy}
            startIcon={<DeleteForeverIcon />}
            onClick={() => setWipeStep(1)}
          >
            {isDemo ? 'Excluir dados da demonstração' : 'Excluir todos os dados do sistema'}
          </Button>
        </Paper>
      </Stack>

      <Dialog
        open={wipeStep === 1}
        onClose={closeWipe}
        fullWidth
        maxWidth="sm"
        slotProps={{ paper: redDialogPaper }}
      >
        <DialogTitle sx={redTitleSx}>
          <WarningAmberIcon />{' '}
          {isDemo ? 'Excluir os dados da demonstração?' : 'Excluir todos os dados do sistema?'}
        </DialogTitle>
        <DialogContent dividers>
          {isDemo ? (
            <>
              <Alert severity="error" sx={{ mb: 2 }}>
                <strong>Atenção:</strong> todas as timelines, planilhas e cadastros de exemplo da
                demonstração serão apagados <strong>deste navegador</strong>. Os dados reais do
                servidor não são afetados.
              </Alert>
              <Typography variant="body2">
                Esta é a <strong>etapa 1 de 2</strong>.
              </Typography>
            </>
          ) : (
            <>
              <Alert severity="error" sx={{ mb: 2 }}>
                <strong>Atenção:</strong> todos os pedidos, timelines, planilhas (IMH, Div.
                Material, consumo), anexos, cadastros de clínicas e materiais, chat, histórico e
                notificações serão apagados do servidor para todos os usuários.
              </Alert>
              <Typography variant="body2">
                Esta é a <strong>etapa 1 de 2</strong>. Se ainda não fez, cancele e use{' '}
                <strong>Baixar backup agora</strong> antes de continuar.
              </Typography>
            </>
          )}
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button onClick={closeWipe}>Cancelar</Button>
          <Button variant="contained" color="error" onClick={() => setWipeStep(2)}>
            Continuar
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={wipeStep === 2}
        onClose={closeWipe}
        fullWidth
        maxWidth="sm"
        slotProps={{ paper: redDialogPaper }}
      >
        <DialogTitle sx={redTitleSx}>
          <DeleteForeverIcon /> Confirmação final — exclusão definitiva
        </DialogTitle>
        <DialogContent dividers>
          <Alert severity="error" sx={{ mb: 2 }}>
            {isDemo ? (
              <>
                Última chance: depois de confirmar, os dados da demonstração{' '}
                <strong>não podem ser recuperados</strong>.
              </>
            ) : (
              <>
                Última chance: depois de confirmar, <strong>não há como recuperar</strong> os dados
                sem um backup.
              </>
            )}
          </Alert>
          <Typography variant="body2" sx={{ mb: 1.5 }}>
            Etapa <strong>2 de 2</strong>. Digite <strong>{SYSTEM_WIPE_CONFIRM_PHRASE}</strong>{' '}
            para habilitar o botão.
          </Typography>
          <TextField
            fullWidth
            autoFocus
            size="small"
            color="error"
            placeholder={SYSTEM_WIPE_CONFIRM_PHRASE}
            value={wipeText}
            disabled={wipeBusy}
            onChange={(e) => setWipeText(e.target.value)}
          />
        </DialogContent>
        <DialogActions sx={{ px: 3, py: 2 }}>
          <Button disabled={wipeBusy} onClick={closeWipe}>
            Cancelar
          </Button>
          <Button
            variant="contained"
            color="error"
            disabled={wipeBusy || wipeText.trim().toUpperCase() !== SYSTEM_WIPE_CONFIRM_PHRASE}
            startIcon={wipeBusy ? <CircularProgress size={18} color="inherit" /> : <DeleteForeverIcon />}
            onClick={() => void handleConfirmWipe()}
          >
            {wipeBusy ? 'Excluindo…' : 'Excluir definitivamente'}
          </Button>
        </DialogActions>
      </Dialog>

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
