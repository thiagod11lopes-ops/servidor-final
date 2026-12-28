import { useEffect, useMemo, useState } from 'react'
import { useLocation, useSearchParams } from 'react-router-dom'
import { usePortalPaths } from '@/contexts/DemoRouteContext'
import {
  Box,
  Card,
  CardActionArea,
  CardContent,
  Chip,
  Grid,
  Typography,
} from '@mui/material'
import TimelineIcon from '@mui/icons-material/Timeline'
import { PageHeader } from '@/components/common/PageHeader'
import { LoadingSpinner } from '@/components/common/LoadingSpinner'
import { TimelineListToolbar } from '@/components/common/TimelineListToolbar'
import { NotificationPanel } from '@/components/notifications/NotificationPanel'
import { useOrdenadorPedidos } from '@/hooks/useOrdenadorPedidos'
import { useProcessosArquivadosSetor } from '@/hooks/useProcessosArquivados'
import { useOrdenadorAuth } from '@/contexts/AuthContext'
import { useWorkflowEtapas } from '@/hooks/useCadastros'
import { TIPOS_NOTIFICACAO_TIMELINE_SETOR } from '@/utils/notificacoes'
import { userHasPerfil } from '@/utils/userPerfis'
import { formatCurrency, formatDate } from '@/utils/format'
import { PedidoValorIndenizado } from '@/components/pedido/PedidoValorIndenizado'
import { resolveEmpenhoExibicao } from '@/utils/empenho'
import { getRoleLabel } from '@/mocks/seed'
import {
  chavesEtapaParaPerfil,
  pedidoEtapaConcluidaParaChave,
  pedidoPendenteParaChave,
  pedidoPendenteParaPerfil,
  pedidoRelacionadoParaChave,
} from '@/utils/perfilEtapa'
import {
  clinicasFromPedidos,
  contarTimelineList,
  filtrarTimelineList,
  type TimelineListExtraFilters,
  type TimelineListFiltro,
} from '@/utils/timelineListFilter'
import type { PedidoComDetalhes } from '@/types'
import { userTemCadeiaSolemp } from '@/utils/userPerfis'
import { etapasNavPermitidas, pathTimelinesDoPortal } from '@/utils/setorNav'
import { etapaExibeValorIndenizar } from '@/utils/pedidoIndenizacaoImh'
import { loginPerfilLabel } from '@/utils/loginPerfis'
import { nomeEtapaExibidaNoSetor } from '@/utils/etapaExibida'

const ETAPA_LABEL: Record<string, string> = {
  DIV_MAT_AUDITORIA: 'Auditoria',
  DIV_MAT_CONTABILIDADE_IMH: 'IMH',
  DIV_MAT_CONFECCAO_SOLEMP: 'Confecção de Solemp',
  DIV_MAT_FINANCAS: 'Aguardando NE',
  DIV_MAT_EMPENHADO: 'Empenhado',
  DIV_MAT_INDENIZADO: 'Indenizado',
}

export default function OrdenadorTimelinesPage() {
  const { navigatePortal } = usePortalPaths()
  const { user } = useOrdenadorAuth()
  const location = useLocation()
  const [searchParams] = useSearchParams()
  const { data: pedidos = [], isLoading } = useOrdenadorPedidos()
  const { data: etapas = [] } = useWorkflowEtapas()
  const etapaInicial = searchParams.get('etapa')
  const [filtro, setFiltro] = useState<TimelineListFiltro>(() =>
    etapaInicial === 'DIV_MAT_EMPENHADO' || etapaInicial === 'DIV_MAT_INDENIZADO'
      ? 'TODAS'
      : 'MINHAS_PENDENCIAS',
  )
  const [extras, setExtras] = useState<TimelineListExtraFilters>({})
  const perfilLabel = user ? getRoleLabel(user.perfil) : 'Setor'
  const isCadeia = Boolean(user && userTemCadeiaSolemp(user))
  const isImh = Boolean(user && userHasPerfil(user, 'CONTABILIDADE_IMH'))
  const chavesPerfil = user ? chavesEtapaParaPerfil(user.perfil, user) : []
  const etapasPermitidas = user ? etapasNavPermitidas(user) : []
  const etapaFiltro = searchParams.get('etapa')
  const etapaChaveValida =
    etapaFiltro && etapasPermitidas.includes(etapaFiltro) ? etapaFiltro : null
  const timelinesPath = pathTimelinesDoPortal(location.pathname)

  useEffect(() => {
    if (etapaChaveValida === 'DIV_MAT_EMPENHADO' || etapaChaveValida === 'DIV_MAT_INDENIZADO') {
      setFiltro('TODAS')
    }
  }, [etapaChaveValida])
  const isVistaImh =
    isImh &&
    (etapaChaveValida === 'DIV_MAT_CONTABILIDADE_IMH' ||
      (!etapaChaveValida && user?.perfil === 'CONTABILIDADE_IMH'))
  const tituloEtapa = etapaChaveValida
    ? etapaChaveValida === 'DIV_MAT_CONTABILIDADE_IMH'
      ? 'Timelines'
      : (ETAPA_LABEL[etapaChaveValida] ?? loginPerfilLabel(user!.perfil) ?? perfilLabel)
    : user && etapasPermitidas.length > 1
      ? 'Meus setores'
      : isVistaImh
        ? 'Timelines'
        : perfilLabel
  const chavesArquivo = etapaChaveValida
    ? [etapaChaveValida]
    : etapasPermitidas.length > 0
      ? etapasPermitidas
      : chavesPerfil
  const { data: processosArquivados = [] } = useProcessosArquivadosSetor(chavesArquivo)
  const mostrarValorIndenizarLista = etapaChaveValida
    ? etapaExibeValorIndenizar(etapaChaveValida)
    : (etapasPermitidas.length > 0 ? etapasPermitidas : chavesPerfil).some((chave) =>
        etapaExibeValorIndenizar(chave),
      )

  const isConcluidoSetor = useMemo(() => {
    return (pedido: PedidoComDetalhes) => {
      if (!user) return pedido.concluido
      if (etapaChaveValida) {
        return pedidoEtapaConcluidaParaChave(
          pedido,
          etapas,
          etapaChaveValida,
          processosArquivados,
        )
      }
      if (isCadeia) {
        return pedidoEtapaConcluidaParaChave(
          pedido,
          etapas,
          'DIV_MAT_EMPENHADO',
          processosArquivados,
        )
      }
      const chave = chavesPerfil[0]
      if (!chave) return pedido.concluido
      return pedidoEtapaConcluidaParaChave(pedido, etapas, chave, processosArquivados)
    }
  }, [user, etapas, etapaChaveValida, isCadeia, chavesPerfil, processosArquivados])

  const isPendenteSetor = useMemo(() => {
    return (pedido: PedidoComDetalhes) => {
      if (!user) return false
      if (etapaChaveValida) {
        return pedidoPendenteParaChave(pedido, etapas, etapaChaveValida, processosArquivados)
      }
      if (etapasPermitidas.length > 1) {
        return etapasPermitidas.some((chave) =>
          pedidoPendenteParaChave(pedido, etapas, chave, processosArquivados),
        )
      }
      return pedidoPendenteParaPerfil(
        pedido,
        etapas,
        user.perfil,
        processosArquivados,
        user,
      )
    }
  }, [user, etapas, etapaChaveValida, etapasPermitidas, processosArquivados])

  const pedidosEscopo = useMemo(() => {
    if (etapaChaveValida) {
      return pedidos.filter((p) =>
        pedidoRelacionadoParaChave(p, etapas, etapaChaveValida, processosArquivados),
      )
    }
    if (etapasPermitidas.length > 1) {
      return pedidos.filter((p) =>
        etapasPermitidas.some((chave) =>
          pedidoRelacionadoParaChave(p, etapas, chave, processosArquivados),
        ),
      )
    }
    return pedidos
  }, [pedidos, etapas, etapaChaveValida, etapasPermitidas, processosArquivados])

  const clinicas = useMemo(() => clinicasFromPedidos(pedidosEscopo), [pedidosEscopo])

  const filterOpts = useMemo(
    () => ({ concluido: isConcluidoSetor, pendente: isPendenteSetor }),
    [isConcluidoSetor, isPendenteSetor],
  )

  const contagens = useMemo(
    () => contarTimelineList(pedidosEscopo, filterOpts, extras),
    [pedidosEscopo, filterOpts, extras],
  )
  const filtrados = useMemo(
    () => filtrarTimelineList(pedidosEscopo, filtro, filterOpts, extras),
    [pedidosEscopo, filtro, filterOpts, extras],
  )

  if (isLoading) return <LoadingSpinner />

  return (
    <>
      <PageHeader
        title={isVistaImh ? 'Timelines' : `Timelines — ${tituloEtapa}`}
        subtitle={
          isCadeia
            ? 'Fila do setor: pendências, atrasos e filtros por clínica/data'
            : 'Fila do setor — minhas pendências, atrasadas e filtros'
        }
        action={
          isVistaImh ? (
            <NotificationPanel
              tipos={TIPOS_NOTIFICACAO_TIMELINE_SETOR}
              title="Notificações — Timelines"
              emptyText="Nenhuma notificação de timeline"
              tooltip="Notificações de Timelines"
              iconColor="warning"
            />
          ) : undefined
        }
      />

      <TimelineListToolbar
        filtro={filtro}
        onFiltroChange={setFiltro}
        contagens={contagens}
        extras={extras}
        onExtrasChange={setExtras}
        clinicas={clinicas}
      />

      {filtrados.length === 0 ? (
        <Card sx={{ p: 4, textAlign: 'center' }}>
          <TimelineIcon sx={{ fontSize: 48, color: 'text.disabled', mb: 1 }} />
          <Typography color="text.secondary">
            {pedidosEscopo.length === 0
              ? `Nenhum processo para ${tituloEtapa} no momento.`
              : 'Nenhuma timeline encontrada com o filtro atual.'}
          </Typography>
        </Card>
      ) : (
        <Grid container spacing={2}>
          {filtrados.map((pedido) => {
            const concluidoSetor = isConcluidoSetor(pedido)
            const pendente = isPendenteSetor(pedido)
            const atrasado = !concluidoSetor && pedido.prazoStatus === 'ATRASADO'
            const chavesCartao = etapaChaveValida
              ? [etapaChaveValida]
              : etapasPermitidas.length > 0
                ? etapasPermitidas
                : chavesPerfil
            const etapaCartao = nomeEtapaExibidaNoSetor(pedido, etapas, chavesCartao)
            return (
              <Grid key={pedido.id} size={{ xs: 12, md: 6 }}>
                <Card
                  variant="outlined"
                  sx={{
                    borderLeft: 4,
                    borderColor: concluidoSetor
                      ? 'success.main'
                      : atrasado
                        ? 'error.main'
                        : pendente
                          ? 'warning.main'
                          : 'divider',
                    opacity: concluidoSetor ? 0.85 : 1,
                  }}
                >
                  <CardActionArea
                    onClick={() =>
                      navigatePortal(
                        etapaChaveValida
                          ? `${timelinesPath}/${pedido.id}?etapa=${encodeURIComponent(etapaChaveValida)}`
                          : `${timelinesPath}/${pedido.id}`,
                      )
                    }
                  >
                    <CardContent>
                      <Box sx={{ display: 'flex', justifyContent: 'space-between', mb: 1 }}>
                        <Typography variant="subtitle1" sx={{ fontWeight: 700 }}>
                          {pedido.numero}
                        </Typography>
                        <Box sx={{ display: 'flex', gap: 0.5, alignItems: 'center', flexWrap: 'wrap', justifyContent: 'flex-end' }}>
                          {pendente && !concluidoSetor && (
                            <Chip label="Pendente" color="warning" size="small" />
                          )}
                          {atrasado && (
                            <Chip
                              label={
                                pedido.diasRestantes < 0
                                  ? `Atrasado ${Math.abs(pedido.diasRestantes)}d`
                                  : 'Atrasado'
                              }
                              color="error"
                              size="small"
                            />
                          )}
                          {concluidoSetor && (
                            <Chip label="Concluída" color="success" size="small" />
                          )}
                          {pedido.solemp && (
                            <Chip label={pedido.solemp.numero} color="primary" size="small" />
                          )}
                        </Box>
                      </Box>
                      <Typography variant="body2" color="text.secondary" gutterBottom>
                        {pedido.clinica.nome} · {pedido.material.descricao}
                      </Typography>
                      <Typography variant="body2" sx={{ mb: 1 }}>
                        <strong>Etapa:</strong>{' '}
                        {etapaCartao}
                        {` (${tituloEtapa})`}
                      </Typography>
                      <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap' }}>
                        <Chip
                          label={formatCurrency(pedido.solemp?.valor ?? pedido.valor)}
                          size="small"
                          variant="outlined"
                        />
                        {mostrarValorIndenizarLista ? (
                          <PedidoValorIndenizado pedido={pedido} />
                        ) : null}
                        <Chip
                          label={`Solicitação: ${formatDate(pedido.dataSolicitacao)}`}
                          size="small"
                          variant="outlined"
                        />
                        {pedido.clinica.tipo === 'empenhado' &&
                          resolveEmpenhoExibicao({ etiquetas: pedido.dadosClinica?.etiquetas }) && (
                            <Chip
                              label={
                                resolveEmpenhoExibicao({
                                  etiquetas: pedido.dadosClinica?.etiquetas,
                                })!
                              }
                              size="small"
                              color="secondary"
                            />
                          )}
                      </Box>
                    </CardContent>
                  </CardActionArea>
                </Card>
              </Grid>
            )
          })}
        </Grid>
      )}
    </>
  )
}
