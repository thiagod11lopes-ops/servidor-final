import { useMemo, useState } from 'react'
import {
  Box,
  Card,
  CardContent,
  Chip,
  Typography,
  Button,
  TextField,
  Dialog,
  DialogContent,
  DialogTitle,
  alpha,
  useTheme,
} from '@mui/material'
import UndoIcon from '@mui/icons-material/Undo'
import CheckIcon from '@mui/icons-material/Check'
import ReplyIcon from '@mui/icons-material/Reply'
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined'
import { PageHeader } from '@/components/common/PageHeader'
import { LoadingSpinner } from '@/components/common/LoadingSpinner'
import { AuditoriaPlanilhaModal } from '@/components/ordenador/AuditoriaPlanilhaModal'
import {
  useReversoes,
  useMarcarReversaoCiente,
  useResponderReversao,
} from '@/hooks/useReversoes'
import { formatDateTime } from '@/utils/format'
import type { PedidoPlanilhaEnvioState, ReversaoTimeline } from '@/types'
import { NotificationPanel } from '@/components/notifications/NotificationPanel'
import { TIPOS_NOTIFICACAO_REVERSAO } from '@/utils/notificacoes'
import { pedidoPlanilhaEnvioService } from '@/services/pedidoPlanilhaEnvioService'
import { loadAppData, peekAppDataCache } from '@/mocks/seed'

const statusLabel: Record<ReversaoTimeline['status'], { label: string; color: 'warning' | 'success' | 'info' }> = {
  PENDENTE: { label: 'Pendente', color: 'warning' },
  CIENTE: { label: 'Ciência registrada', color: 'success' },
  RESPONDIDO: { label: 'Respondido', color: 'info' },
}

function resolvePreferFormatoPlanilha(
  planilha: PedidoPlanilhaEnvioState | null,
): 'imh' | 'divMaterial' | 'controleSolemp' {
  if (!planilha) return 'imh'
  if (planilha.imhAbaLinhas?.length || planilha.imhMedicamentoLinhas?.length || planilha.linhas?.length) {
    return 'imh'
  }
  if (planilha.divMaterialLinhas?.length) return 'divMaterial'
  if (planilha.controleSolempLinhas?.length) return 'controleSolemp'
  return 'imh'
}

export default function GestorReversoesPage() {
  const theme = useTheme()
  const { data: reversoes = [], isLoading } = useReversoes()
  const marcarCiente = useMarcarReversaoCiente()
  const responder = useResponderReversao()

  const [dialogOpen, setDialogOpen] = useState(false)
  const [selected, setSelected] = useState<ReversaoTimeline | null>(null)
  const [resposta, setResposta] = useState('')
  const [planilhaOpen, setPlanilhaOpen] = useState(false)
  const [planilhaRev, setPlanilhaRev] = useState<ReversaoTimeline | null>(null)

  const planilhaEnvio = useMemo(() => {
    if (!planilhaRev) return null
    return pedidoPlanilhaEnvioService.getForPedido(planilhaRev.pedidoId)
  }, [planilhaRev])
  const documentosPedido = useMemo(() => {
    if (!planilhaRev) {
      return { solempNumero: null as string | null, notaFiscalNumero: null as string | null }
    }
    const data = peekAppDataCache() ?? loadAppData()
    const solemp = data.solemp.find((s) => s.pedidoId === planilhaRev.pedidoId)
    const nota = data.notasFiscais.find((n) => n.pedidoId === planilhaRev.pedidoId)
    return {
      solempNumero: solemp?.numero?.trim() || null,
      notaFiscalNumero: nota?.numero?.trim() || null,
    }
  }, [planilhaRev])

  const handleVerPlanilha = (rev: ReversaoTimeline) => {
    setPlanilhaRev(rev)
    setPlanilhaOpen(true)
  }

  const handleResponder = () => {
    if (!selected || resposta.trim().length < 5) return
    responder.mutate(
      { reversaoId: selected.id, resposta: resposta.trim() },
      {
        onSuccess: () => {
          setDialogOpen(false)
          setResposta('')
          setSelected(null)
        },
      },
    )
  }

  if (isLoading) return <LoadingSpinner />

  return (
    <>
      <PageHeader
        title="Reversões de Timeline"
        subtitle="Planilhas e etapas devolvidas — visualize, responda ou registre ciência"
        action={
          <NotificationPanel
            tipos={TIPOS_NOTIFICACAO_REVERSAO}
            title="Notificações de reversão"
            emptyText="Nenhuma reversão notificada"
            tooltip="Notificações de reversão"
          />
        }
      />

      {reversoes.length === 0 ? (
        <Card sx={{ p: 4, textAlign: 'center' }}>
          <Typography color="text.secondary">Nenhuma reversão registrada.</Typography>
        </Card>
      ) : (
        <Box sx={{ display: 'grid', gap: 2 }}>
          {reversoes.map((rev) => {
            const st = statusLabel[rev.status]
            const temPlanilha = Boolean(pedidoPlanilhaEnvioService.getForPedido(rev.pedidoId))
            return (
              <Card
                key={rev.id}
                variant="outlined"
                sx={{
                  borderLeft: 4,
                  borderColor:
                    rev.status === 'PENDENTE' ? 'warning.main' : 'success.main',
                }}
              >
                <CardContent>
                  <Box sx={{ display: 'flex', justifyContent: 'space-between', flexWrap: 'wrap', gap: 1, mb: 1 }}>
                    <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                      {rev.pedidoNumero} — {rev.clinicaNome}
                    </Typography>
                    <Chip label={st.label} color={st.color} size="small" />
                  </Box>

                  <Box sx={{ display: 'flex', alignItems: 'center', gap: 1, mb: 1, flexWrap: 'wrap' }}>
                    <Chip label={rev.etapaDeNome} size="small" color="error" variant="outlined" />
                    <UndoIcon fontSize="small" />
                    <Chip label={rev.etapaParaNome} size="small" color="primary" variant="outlined" />
                  </Box>

                  <Typography variant="body2" sx={{ mb: 1 }}>
                    <strong>{rev.usuarioNome}</strong> · {formatDateTime(rev.data)}
                  </Typography>
                  <Typography
                    variant="body2"
                    sx={{
                      p: 2,
                      borderRadius: 2,
                      bgcolor: alpha(theme.palette.warning.main, 0.08),
                      mb: 2,
                    }}
                  >
                    {rev.motivo}
                  </Typography>

                  {rev.respostaGestor && (
                    <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
                      <strong>Resposta ({rev.gestorNome}):</strong> {rev.respostaGestor}
                    </Typography>
                  )}

                  <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                    <Button
                      variant="outlined"
                      size="small"
                      startIcon={<DescriptionOutlinedIcon />}
                      onClick={() => handleVerPlanilha(rev)}
                      disabled={!temPlanilha}
                      sx={{ textTransform: 'none', fontWeight: 700 }}
                    >
                      Ver planilha
                    </Button>
                    {rev.status === 'PENDENTE' ? (
                      <>
                        <Button
                          variant="contained"
                          color="success"
                          size="small"
                          startIcon={<CheckIcon />}
                          onClick={() => marcarCiente.mutate(rev.id)}
                          disabled={marcarCiente.isPending}
                        >
                          OK — Situação compreendida
                        </Button>
                        <Button
                          variant="outlined"
                          size="small"
                          startIcon={<ReplyIcon />}
                          onClick={() => {
                            setSelected(rev)
                            setDialogOpen(true)
                          }}
                        >
                          Responder
                        </Button>
                      </>
                    ) : null}
                  </Box>
                </CardContent>
              </Card>
            )
          })}
        </Box>
      )}

      <Dialog open={dialogOpen} onClose={() => setDialogOpen(false)} maxWidth="sm" fullWidth>
        <DialogTitle>Responder reversão — {selected?.pedidoNumero}</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Motivo: {selected?.motivo}
          </Typography>
          <TextField
            fullWidth
            multiline
            rows={4}
            label="Sua resposta"
            value={resposta}
            onChange={(e) => setResposta(e.target.value)}
          />
          <Box sx={{ display: 'flex', justifyContent: 'flex-end', gap: 1, mt: 2 }}>
            <Button onClick={() => setDialogOpen(false)}>Cancelar</Button>
            <Button
              variant="contained"
              onClick={handleResponder}
              disabled={resposta.trim().length < 5 || responder.isPending}
            >
              Enviar resposta
            </Button>
          </Box>
        </DialogContent>
      </Dialog>

      <AuditoriaPlanilhaModal
        open={planilhaOpen}
        pedidoNumero={planilhaRev?.pedidoNumero ?? ''}
        planilha={planilhaEnvio}
        preferFormato={resolvePreferFormatoPlanilha(planilhaEnvio)}
        solempNumero={documentosPedido.solempNumero}
        notaFiscalNumero={documentosPedido.notaFiscalNumero}
        title={
          planilhaRev
            ? `Planilha — ${planilhaRev.pedidoNumero} (${planilhaRev.clinicaNome})`
            : undefined
        }
        onClose={() => {
          setPlanilhaOpen(false)
          setPlanilhaRev(null)
        }}
      />
    </>
  )
}
