import { useParams } from 'react-router-dom'
import { usePortalPaths } from '@/contexts/DemoRouteContext'
import {
  Paper,
  Typography,
  Button,
  Chip,
  Box,
  Alert,
} from '@mui/material'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import VisibilityIcon from '@mui/icons-material/Visibility'
import { PageHeader } from '@/components/common/PageHeader'
import { LoadingSpinner } from '@/components/common/LoadingSpinner'
import { StatusChip } from '@/components/common/StatusChip'
import { ClinicaInteractiveTimeline } from '@/components/workflow/ClinicaInteractiveTimeline'
import { PedidoDetalheTabs } from '@/components/pedido/PedidoDetalheTabs'
import { useClinicaPedido } from '@/hooks/useClinicaPedidos'
import { useWorkflowEtapas } from '@/hooks/useCadastros'
import { resolveEtapaNomeExibicao } from '@/utils/timelineFlow'
import { formatCurrency, formatNip } from '@/utils/format'
import { PedidoValorIndenizado } from '@/components/pedido/PedidoValorIndenizado'

export default function ClinicaTimelineDetailPage() {
  const { id = '' } = useParams()
  const { navigatePortal } = usePortalPaths()
  const { data: pedido, isLoading } = useClinicaPedido(id)
  const { data: etapas = [] } = useWorkflowEtapas()

  if (isLoading) return <LoadingSpinner />
  if (!pedido) {
    return (
      <Box>
        <Typography>Timeline não encontrada.</Typography>
        <Button onClick={() => navigatePortal('/clinica/timelines')} sx={{ mt: 2 }}>
          Voltar
        </Button>
      </Box>
    )
  }

  return (
    <>
      <Button
        startIcon={<ArrowBackIcon />}
        size="small"
        onClick={() => navigatePortal('/clinica/timelines')}
        sx={{ mt: { xs: -1, md: -2 }, mb: 0, px: 0.5, minHeight: 28, py: 0 }}
      >
        Voltar às timelines
      </Button>

      <PageHeader
        title={`Timeline — ${pedido.numero}`}
        titleVariant="h6"
        subtitle={
          pedido.paciente
            ? `${pedido.paciente.nome} · NIP ${formatNip(pedido.paciente.nip)}`
            : `${pedido.empresa.nomeFantasia} · ${pedido.material.descricao}`
        }
        dense
      />

      <Alert
        severity="info"
        icon={<VisibilityIcon />}
        sx={{
          mt: 0.25,
          mb: 0.25,
          py: 0.25,
          alignItems: 'center',
          '& .MuiAlert-message': {
            width: '100%',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 1.5,
            flexWrap: 'wrap',
            py: 0.25,
          },
        }}
      >
        <Typography variant="body2" component="span" sx={{ flex: '1 1 220px' }}>
          Após o envio para a Div. de Material, a clínica acompanha todas as etapas em
          visualização até a conclusão do processo.
        </Typography>
        <StatusChip status={pedido.prazoStatus} concluido={pedido.concluido} />
      </Alert>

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
        {(pedido.concluido
          ? []
          : pedido.etapasAtivasIds?.length
            ? etapas.filter((e) => pedido.etapasAtivasIds.includes(e.id))
            : [pedido.etapaAtual]
        ).map((etapa) => (
          <Chip
            key={etapa.id}
            label={resolveEtapaNomeExibicao(etapa, pedido)}
            color="primary"
            size="small"
            sx={{ fontWeight: 700 }}
          />
        ))}
        {pedido.concluido && (
          <Chip label="Concluído" color="success" size="small" sx={{ fontWeight: 700 }} />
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
              somenteLeitura
              destacarSetorClinica
            />
          }
        />
      </Box>
    </>
  )
}
