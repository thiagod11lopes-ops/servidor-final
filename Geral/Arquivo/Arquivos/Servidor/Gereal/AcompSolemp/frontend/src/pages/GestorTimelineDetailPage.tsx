import { useState } from 'react'
import { useParams, useNavigate } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import {
  Paper,
  Typography,
  Button,
  Chip,
  Box,
  Alert,
  Dialog,
  DialogTitle,
  DialogContent,
  DialogActions,
  TextField,
} from '@mui/material'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import { PageHeader } from '@/components/common/PageHeader'
import { LoadingSpinner } from '@/components/common/LoadingSpinner'
import { StatusChip } from '@/components/common/StatusChip'
import { ClinicaInteractiveTimeline } from '@/components/workflow/ClinicaInteractiveTimeline'
import { PedidoDetalheTabs } from '@/components/pedido/PedidoDetalheTabs'
import { usePedido } from '@/hooks/usePedidos'
import { useWorkflowEtapas } from '@/hooks/useCadastros'
import { useGestorAuth } from '@/contexts/AuthContext'
import { gestorReverterEtapa } from '@/services/gestorPedidoService'
import { resolveEtapaNomeExibicao } from '@/utils/timelineFlow'
import { formatCurrency } from '@/utils/format'
import { PedidoValorIndenizado } from '@/components/pedido/PedidoValorIndenizado'

export default function GestorTimelineDetailPage() {
  const { id = '' } = useParams()
  const navigate = useNavigate()
  const { data: pedido, isLoading } = usePedido(id)
  const { data: etapas = [] } = useWorkflowEtapas()
  const { user } = useGestorAuth()
  const queryClient = useQueryClient()
  const [dialogoAberto, setDialogoAberto] = useState(false)
  const [motivo, setMotivo] = useState('')
  const [revertendo, setRevertendo] = useState(false)
  const [erro, setErro] = useState<string | null>(null)

  const voltar = () => {
    navigate('/gestor/timeline')
  }

  if (isLoading) return <LoadingSpinner />
  if (!pedido) {
    return (
      <Box>
        <Typography>Timeline não encontrada.</Typography>
        <Button onClick={voltar} sx={{ mt: 2 }}>
          Voltar
        </Button>
      </Box>
    )
  }

  const etapasAtivas = pedido.concluido
    ? []
    : pedido.etapasAtivasIds?.length
      ? etapas.filter((e) => pedido.etapasAtivasIds.includes(e.id))
      : [pedido.etapaAtual]
  const etapasOrdenadas = [...etapas].sort((a, b) => a.ordem - b.ordem)
  const podeReverter =
    !pedido.concluido &&
    etapasOrdenadas.findIndex((etapa) => etapa.id === pedido.etapaAtualId) > 0

  const confirmarReversao = async () => {
    if (!user) return
    setRevertendo(true)
    setErro(null)
    try {
      await gestorReverterEtapa(pedido.id, user, motivo)
      setDialogoAberto(false)
      setMotivo('')
      await queryClient.invalidateQueries({ queryKey: ['pedido', pedido.id] })
      await queryClient.invalidateQueries({ queryKey: ['pedidos'] })
      await queryClient.refetchQueries({ queryKey: ['pedido', pedido.id] })
    } catch (error) {
      setErro(error instanceof Error ? error.message : 'Não foi possível voltar a etapa.')
    } finally {
      setRevertendo(false)
    }
  }

  return (
    <>
      <Button
        startIcon={<ArrowBackIcon />}
        onClick={voltar}
        size="small"
        sx={{ mt: { xs: -1, md: -2 }, mb: 0, px: 0.5, minHeight: 28, py: 0 }}
      >
        Voltar às timelines
      </Button>

      <PageHeader
        title={`Timeline — ${pedido.numero}`}
        titleVariant="h6"
        subtitle={`${pedido.clinica.nome} · ${pedido.empresa.nomeFantasia}`}
        action={<StatusChip status={pedido.prazoStatus} concluido={pedido.concluido} />}
        dense
      />

      <Paper
        elevation={0}
        sx={{
          mt: 0.25,
          mb: 0.25,
          px: 1.25,
          py: 0.5,
          borderRadius: 2,
          border: 1,
          borderColor: 'divider',
          display: 'flex',
          flexWrap: 'wrap',
          gap: 0.75,
          alignItems: 'center',
        }}
      >
        {pedido.concluido ? (
          <Chip label="Concluído" color="success" size="small" sx={{ fontWeight: 700 }} />
        ) : (
          etapasAtivas.map((etapa) => (
            <Chip
              key={etapa.id}
              label={resolveEtapaNomeExibicao(etapa, pedido)}
              color="primary"
              size="small"
              sx={{ fontWeight: 700 }}
            />
          ))
        )}
        <Typography variant="body2" color="text.secondary">
          {pedido.material.descricao}
        </Typography>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
          <Typography variant="body2" sx={{ fontWeight: 700 }}>
            {formatCurrency(pedido.valor)}
          </Typography>
          <PedidoValorIndenizado pedido={pedido} variant="text" />
        </Box>
      </Paper>

      <Box sx={{ mb: 0.5 }}>
        <PedidoDetalheTabs
          pedidoId={pedido.id}
          timeline={
            <ClinicaInteractiveTimeline
              pedido={pedido}
              etapas={etapas}
              somenteLeitura={!podeReverter}
              podeReverter={podeReverter}
              revertendo={revertendo}
              onReverter={podeReverter ? () => setDialogoAberto(true) : undefined}
            />
          }
        />
      </Box>
      {erro && (
        <Alert severity="error" sx={{ mt: 1 }} onClose={() => setErro(null)}>
          {erro}
        </Alert>
      )}
      <Dialog open={dialogoAberto} onClose={() => !revertendo && setDialogoAberto(false)} fullWidth maxWidth="sm">
        <DialogTitle>Voltar uma etapa</DialogTitle>
        <DialogContent>
          <TextField
            autoFocus
            margin="dense"
            label="Motivo"
            fullWidth
            multiline
            minRows={2}
            value={motivo}
            onChange={(event) => setMotivo(event.target.value)}
            helperText="Mínimo de 10 caracteres."
          />
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setDialogoAberto(false)} disabled={revertendo}>
            Cancelar
          </Button>
          <Button onClick={() => void confirmarReversao()} disabled={revertendo || motivo.trim().length < 10}>
            {revertendo ? 'Voltando...' : 'Confirmar'}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  )
}
