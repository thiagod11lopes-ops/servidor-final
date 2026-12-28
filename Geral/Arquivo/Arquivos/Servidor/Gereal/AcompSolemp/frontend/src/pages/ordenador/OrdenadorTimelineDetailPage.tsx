import { useEffect, useMemo, useState } from 'react'
import { useParams, useSearchParams } from 'react-router-dom'
import { usePortalPaths } from '@/contexts/DemoRouteContext'
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Paper,
  Typography,
} from '@mui/material'
import ArrowBackIcon from '@mui/icons-material/ArrowBack'
import { PageHeader } from '@/components/common/PageHeader'
import { LoadingSpinner } from '@/components/common/LoadingSpinner'
import { OrdenadorInteractiveTimeline } from '@/components/workflow/OrdenadorInteractiveTimeline'
import { PedidoDetalheTabs } from '@/components/pedido/PedidoDetalheTabs'
import { SetorConclusaoModal } from '@/components/ordenador/SetorConclusaoModal'
import { useAssinarSolemp, useDevolverPlanilha, useOrdenadorPedido } from '@/hooks/useOrdenadorPedidos'
import { useProcessosArquivadosSetor } from '@/hooks/useProcessosArquivados'
import { AuditoriaPlanilhaModal } from '@/components/ordenador/AuditoriaPlanilhaModal'
import { DevolverPlanilhaModal } from '@/components/ordenador/DevolverPlanilhaModal'
import { ContabilidadeConfirmacaoModal } from '@/components/ordenador/ContabilidadeConfirmacaoModal'
import { ConfeccaoSolempModal } from '@/components/ordenador/ConfeccaoSolempModal'
import { EmpenhoEnvioModal } from '@/components/ordenador/EmpenhoEnvioModal'
import { EnvioProgressModal } from '@/components/common/EnvioProgressModal'
import { useEnvioProgress } from '@/hooks/useEnvioProgress'
import { MENSAGENS_ARQUIVAMENTO } from '@/utils/processoArquivamento'
import { useWorkflowEtapas } from '@/hooks/useCadastros'
import { useOrdenadorAuth } from '@/contexts/AuthContext'
import { formatCurrency, formatDate } from '@/utils/format'

import { PedidoValorIndenizado } from '@/components/pedido/PedidoValorIndenizado'
import { getRoleLabel, loadAppData } from '@/mocks/seed'
import {
  chavePendenteParaPerfil,
  chavesEtapaParaPerfil,
  pedidoPendenteParaChave,
  PERFIL_PARA_CHAVE_ETAPA,
} from '@/utils/perfilEtapa'
import { getSolempDefaults, parseSolempNumero } from '@/utils/solemp'
import { pedidoPlanilhaEnvioService } from '@/services/pedidoPlanilhaEnvioService'
import { isCloudAppDataSync } from '@/config/dataSource'
import { flushSupabaseAppDataSync } from '@/data/persistence/supabaseSync'
import { pedidoToConsumoRow } from '@/utils/consumoMaterialTemplate'
import { buildImhPlanilhaFromConsumo } from '@/utils/imhPlanilhaTemplate'
import { listarDestinosDevolucaoPlanilha, type DestinoDevolucaoPlanilha } from '@/utils/devolverPlanilha'
import type { PedidoPlanilhaEnvioState } from '@/types'
import { userHasPerfil } from '@/utils/userPerfis'
import { etapasNavPermitidas } from '@/utils/setorNav'
import { PlanilhaChecklistAvisoModal } from '@/components/ordenador/PlanilhaChecklistAvisoModal'
import {
  PLANILHA_CHECKLIST_INFO,
  linhasDoChecklist,
  type PlanilhaChecklistTipo,
} from '@/utils/planilhaChecklist'

export default function OrdenadorTimelineDetailPage() {
  const { id = '' } = useParams()
  const [searchParams] = useSearchParams()
  const { navigatePortal } = usePortalPaths()
  const { user } = useOrdenadorAuth()
  const { data: pedido, isLoading } = useOrdenadorPedido(id)
  const { data: etapas = [] } = useWorkflowEtapas()
  const assinar = useAssinarSolemp()
  const devolverPlanilha = useDevolverPlanilha()
  const envioProgress = useEnvioProgress()
  const [auditoriaOpen, setAuditoriaOpen] = useState(false)
  const [planilhaOpen, setPlanilhaOpen] = useState(false)
  const [devolverOpen, setDevolverOpen] = useState(false)
  const [planilhaRecebida, setPlanilhaRecebida] = useState(false)
  const [planilhaRecebidaConfeccao, setPlanilhaRecebidaConfeccao] = useState(false)
  const [planilhaRecebidaRascunho, setPlanilhaRecebidaRascunho] = useState(false)
  const [planilhaEncaminhadaImh, setPlanilhaEncaminhadaImh] = useState(false)
  const [planilhaRecebidaImh, setPlanilhaRecebidaImh] = useState(false)
  const [contabilidadeOpen, setContabilidadeOpen] = useState(false)
  const [confeccaoOpen, setConfeccaoOpen] = useState(false)
  const [empenhoOpen, setEmpenhoOpen] = useState(false)
  const [fluxoEncerrado, setFluxoEncerrado] = useState(false)
  const [mensagemFluxoEncerrado, setMensagemFluxoEncerrado] = useState<string | null>(null)
  const [envioErro, setEnvioErro] = useState<string | null>(null)
  const perfilLabel = user ? getRoleLabel(user.perfil) : 'Setor'
  const isConfeccao = Boolean(user && userHasPerfil(user, 'CONFECCAO_SOLEMP'))
  const etapasPermitidas = user ? etapasNavPermitidas(user) : []
  const etapaFocoParam = searchParams.get('etapa')
  const etapaFoco =
    etapaFocoParam && etapasPermitidas.includes(etapaFocoParam) ? etapaFocoParam : null
  const chavesArquivo = etapaFoco
    ? [etapaFoco]
    : user
      ? chavesEtapaParaPerfil(user.perfil, user)
      : []
  const { data: processosArquivados = [] } = useProcessosArquivadosSetor(chavesArquivo)
  const chavePendente = useMemo(() => {
    if (!user || !pedido) return null
    // Aba do menu (?etapa=): prioriza aquele setor no fluxo paralelo (Auditoria + Confecção).
    if (
      etapaFoco &&
      pedidoPendenteParaChave(pedido, etapas, etapaFoco, processosArquivados)
    ) {
      return etapaFoco
    }
    return chavePendenteParaPerfil(
      pedido,
      etapas,
      user.perfil,
      processosArquivados,
      user,
    )
  }, [user, pedido, etapas, processosArquivados, etapaFoco])
  const chavePerfil = chavePendente ?? (user ? PERFIL_PARA_CHAVE_ETAPA[user.perfil] : null)
  const etapaPerfil = etapas.find((e) => e.chave === chavePerfil)
  const isAuditoria = chavePendente === 'DIV_MAT_AUDITORIA'
  const isContabilidade = chavePendente === 'DIV_MAT_CONTABILIDADE_IMH'
  const isConfeccaoEtapa = chavePendente === 'DIV_MAT_CONFECCAO_SOLEMP'
  const isRascunhoEtapa = chavePendente === 'DIV_MAT_FINANCAS'
  const isEmpenhadoEtapa = chavePendente === 'DIV_MAT_EMPENHADO'

  const solempDefaults = useMemo(() => {
    if (!pedido) {
      return { prefix: '65720', sequencial: '', ano: String(new Date().getFullYear()) }
    }
    if (pedido.solemp?.numero) {
      const parsed = parseSolempNumero(pedido.solemp.numero)
      if (parsed) return parsed
    }
    return getSolempDefaults(loadAppData(), pedido.clinicaId)
  }, [pedido])

  const planilhaEnvio = useMemo<PedidoPlanilhaEnvioState | null>(() => {
    if (!pedido) return null
    const stored = pedidoPlanilhaEnvioService.getForPedido(pedido.id)
    if (stored) return stored
    // Sem snapshot: não recriar Controle a partir do consumo — a Div. Material
    // precisa vir do envio da clínica.
    if (isConfeccao) return null
    const row = pedidoToConsumoRow(pedido)
    const built = buildImhPlanilhaFromConsumo([row])
    return {
      formato: 'imh',
      cabecalho: built.cabecalho,
      linhas: built.linhas,
      enviadoEm: pedido.dataSolicitacao,
    }
  }, [pedido, isConfeccao])

  const preferFormatoPlanilha = useMemo(() => {
    // Auditoria / Contabilidade: IMH exatamente como enviada pela clínica.
    if (isAuditoria || isContabilidade) {
      if (
        planilhaEnvio?.imhAbaLinhas?.length ||
        planilhaEnvio?.imhMedicamentoLinhas?.length ||
        planilhaEnvio?.linhas?.length
      ) {
        return 'imh' as const
      }
    }
    // Confecção e seguintes: Div. Material exatamente como enviada pela clínica.
    if (planilhaEnvio?.divMaterialLinhas?.length) return 'divMaterial' as const
    if (isConfeccao || isConfeccaoEtapa || isRascunhoEtapa || isEmpenhadoEtapa) {
      return 'controleSolemp' as const
    }
    return 'imh' as const
  }, [
    isAuditoria,
    isContabilidade,
    isConfeccao,
    isConfeccaoEtapa,
    isRascunhoEtapa,
    isEmpenhadoEtapa,
    planilhaEnvio,
  ])

  const fluxoDiretoImh = useMemo(() => {
    if (!pedido) return false
    const auditoriaEtapa = etapas.find((e) => e.chave === 'DIV_MAT_AUDITORIA')
    const contabilidadeEtapa = etapas.find((e) => e.chave === 'DIV_MAT_CONTABILIDADE_IMH')
    const temHistoricoAuditoria = auditoriaEtapa
      ? pedido.etapasHistorico.some((h) => h.etapaId === auditoriaEtapa.id)
      : false
    const temHistoricoContabilidade = contabilidadeEtapa
      ? pedido.etapasHistorico.some((h) => h.etapaId === contabilidadeEtapa.id)
      : false
    return temHistoricoContabilidade && !temHistoricoAuditoria
  }, [pedido, etapas])

  useEffect(() => {
    if (!pedido) return
    const stored = pedidoPlanilhaEnvioService.getForPedido(pedido.id)
    const auditoriaEtapa = etapas.find((e) => e.chave === 'DIV_MAT_AUDITORIA')
    const auditoriaConcluida = auditoriaEtapa
      ? Boolean(
          pedido.etapasHistorico.find(
            (h) => h.etapaId === auditoriaEtapa.id && h.dataConclusao,
          ),
        )
      : false
    const contabilidadeEtapa = etapas.find((e) => e.chave === 'DIV_MAT_CONTABILIDADE_IMH')
    const contabilidadeAberta = contabilidadeEtapa
      ? pedido.etapasHistorico.some(
          (h) => h.etapaId === contabilidadeEtapa.id && !h.dataConclusao,
        )
      : false

    // Não derruba o "recebido" da sessão se um sync remoto atrasado ainda não trouxe a flag.
    setPlanilhaRecebida((prev) => prev || Boolean(stored?.recebidaEm))
    setPlanilhaRecebidaConfeccao((prev) => prev || Boolean(stored?.recebidaConfeccaoEm))
    setPlanilhaRecebidaRascunho((prev) => prev || Boolean(stored?.recebidaRascunhoEm))
    setPlanilhaEncaminhadaImh((prev) =>
      Boolean(
        prev ||
          stored?.encaminhadaImhEm ||
          (auditoriaConcluida && Boolean(stored)) ||
          (fluxoDiretoImh && (Boolean(stored?.enviadoEm) || contabilidadeAberta)),
      ),
    )
    setPlanilhaRecebidaImh((prev) => prev || Boolean(stored?.recebidaImhEm))
    // arquivadaEm é só da IMH — não deve bloquear Confecção em fluxo paralelo.
    // Se a IMH continua pendente, um arquivo antigo não pode esconder o envio.
    const encerradoContabilidade =
      Boolean(stored?.arquivadaEm) &&
      chavePerfil === 'DIV_MAT_CONTABILIDADE_IMH' &&
      chavePendente !== 'DIV_MAT_CONTABILIDADE_IMH'
    setFluxoEncerrado(encerradoContabilidade)
    if (encerradoContabilidade) {
      setMensagemFluxoEncerrado(MENSAGENS_ARQUIVAMENTO.DIV_MAT_CONTABILIDADE_IMH)
    } else {
      setMensagemFluxoEncerrado(null)
    }
  }, [pedido, etapas, chavePendente, chavePerfil, fluxoDiretoImh])

  useEffect(() => {
    if (!pedido || searchParams.get('planilha') !== '1') return
    setPlanilhaOpen(true)
  }, [pedido, searchParams])

  // Checklist por linha: Auditar (Auditoria) / Indenizar (IMH).
  const [auditadas, setAuditadas] = useState<Set<string>>(() => new Set())
  const [indenizadas, setIndenizadas] = useState<Set<string>>(() => new Set())
  const [avisoChecklist, setAvisoChecklist] = useState<{
    tipo: PlanilhaChecklistTipo
    pendentes: number
    total: number
    seguir: () => void
  } | null>(null)
  const pedidoIdChecklist = pedido?.id
  const envioEmChecklist = planilhaEnvio?.enviadoEm
  useEffect(() => {
    if (!pedidoIdChecklist) return
    const stored = pedidoPlanilhaEnvioService.getForPedido(pedidoIdChecklist)
    setAuditadas(new Set(stored?.auditadasLinhaIds ?? []))
    setIndenizadas(new Set(stored?.indenizadasLinhaIds ?? []))
  }, [pedidoIdChecklist, envioEmChecklist])

  const checklistTipo: PlanilhaChecklistTipo | null = isAuditoria
    ? 'auditoria'
    : isContabilidade
      ? 'indenizacao'
      : null
  const checklistInfo = useMemo(
    () => linhasDoChecklist(planilhaEnvio, preferFormatoPlanilha),
    [planilhaEnvio, preferFormatoPlanilha],
  )
  const checklistMarcados = checklistTipo === 'indenizacao' ? indenizadas : auditadas
  const checklistRecebida = checklistTipo === 'indenizacao' ? planilhaRecebidaImh : planilhaRecebida
  const checklistMarcadas = checklistInfo
    ? checklistInfo.ids.filter((linhaId) => checklistMarcados.has(linhaId)).length
    : 0

  const destinosDevolucao = useMemo(() => {
    if (!pedido || !chavePerfil) return []
    return listarDestinosDevolucaoPlanilha(pedido, etapas, planilhaEnvio, chavePerfil)
  }, [pedido, etapas, planilhaEnvio, chavePerfil])

  if (isLoading) return <LoadingSpinner />

  if (!pedido) {
    return (
      <Box>
        <Typography>Processo não encontrado ou sem pendência para o seu perfil.</Typography>
        <Button onClick={() => navigatePortal('/ordenador/timelines')} sx={{ mt: 2 }}>
          Voltar
        </Button>
      </Box>
    )
  }

  const concluirComSucesso = async () => {
    await envioProgress.finish()
    setAuditoriaOpen(false)
    setContabilidadeOpen(false)
    setConfeccaoOpen(false)
    setEmpenhoOpen(false)
    navigatePortal('/ordenador/arquivados')
  }

  const alertEnvioErro = (error: unknown) => {
    envioProgress.fail()
    setAuditoriaOpen(false)
    setContabilidadeOpen(false)
    setConfeccaoOpen(false)
    setEmpenhoOpen(false)
    const message =
      error instanceof Error
        ? error.message
        : 'Não foi possível enviar a planilha. Tente novamente.'
    setEnvioErro(message)
  }

  const handleAbrirEnvioConfeccao = () => {
    if (
      !planilhaRecebidaConfeccao &&
      !pedidoPlanilhaEnvioService.foiRecebidaNoSetor(pedido.id, 'DIV_MAT_CONFECCAO_SOLEMP')
    ) {
      window.alert('Receba a planilha antes de enviar. Clique em Receber Planilha primeiro.')
      return
    }
    if (!planilhaRecebidaConfeccao) setPlanilhaRecebidaConfeccao(true)
    setConfeccaoOpen(true)
  }

  const handleAbrirEnvioRascunho = () => {
    if (
      !planilhaRecebidaRascunho &&
      !pedidoPlanilhaEnvioService.foiRecebidaNoSetor(pedido.id, 'DIV_MAT_FINANCAS')
    ) {
      window.alert('Receba a planilha antes de enviar. Clique em Receber Planilha primeiro.')
      return
    }
    if (!planilhaRecebidaRascunho) setPlanilhaRecebidaRascunho(true)
    setEmpenhoOpen(true)
  }

  const handleAssinar = () => {
    // Auditoria usa onEncaminharImh — não misturar com envio da Confecção.
    if (isAuditoria) return
    if (isContabilidade) {
      if (
        !planilhaRecebidaImh &&
        !pedidoPlanilhaEnvioService.foiRecebidaNoSetor(pedido.id, 'DIV_MAT_CONTABILIDADE_IMH')
      ) {
        return
      }
      if (!planilhaRecebidaImh) setPlanilhaRecebidaImh(true)
      verificarChecklistAntesDeEnviar('indenizacao', indenizadas, () => setContabilidadeOpen(true))
      return
    }
    if (isConfeccaoEtapa) {
      handleAbrirEnvioConfeccao()
      return
    }
    if (isConfeccao && isRascunhoEtapa) {
      handleAbrirEnvioRascunho()
      return
    }
    // Empenhado não envia planilha — fica concluído ao enviar em Aguardando NE.
    if (isEmpenhadoEtapa) return
    envioProgress.start()
    assinar.mutate(
      { pedidoId: pedido.id },
      { onSuccess: () => void concluirComSucesso(), onError: alertEnvioErro },
    )
  }

  const handleEnviarEmpenho = ({
    notaFiscalNumero,
    empenhoNumero,
    observacoes,
  }: {
    notaFiscalNumero: string
    empenhoNumero: string
    observacoes: string
  }) => {
    envioProgress.start()
    assinar.mutate(
      { pedidoId: pedido.id, notaFiscalNumero, empenhoNumero, observacoes },
      {
        onSuccess: () => {
          setEmpenhoOpen(false)
          void concluirComSucesso()
        },
        onError: alertEnvioErro,
      },
    )
  }

  const persistRecebimento = async () => {
    if (isCloudAppDataSync()) {
      await flushSupabaseAppDataSync()
    }
  }

  const handleEnviarAuditoria = (anotacoes: string) => {
    if (
      !planilhaRecebida ||
      !pedidoPlanilhaEnvioService.foiRecebidaNoSetor(pedido.id, 'DIV_MAT_AUDITORIA')
    ) {
      window.alert('Receba a planilha antes de enviar. Clique em Receber Planilha primeiro.')
      return
    }
    envioProgress.start()
    assinar.mutate(
      { pedidoId: pedido.id, anotacoes },
      {
        onSuccess: async () => {
          pedidoPlanilhaEnvioService.markEncaminhadaImh(pedido.id)
          setAuditoriaOpen(false)
          await envioProgress.finish()
          navigatePortal('/ordenador/arquivados')
        },
        onError: alertEnvioErro,
      },
    )
  }

  const handleReceberPlanilhaImh = () => {
    pedidoPlanilhaEnvioService.markRecebidaImh(pedido.id)
    setPlanilhaRecebidaImh(true)
    // Drawer lateral fecha; a planilha abre em tela cheia.
    setPlanilhaOpen(true)
    void persistRecebimento()
  }

  const handleReceberPlanilha = () => {
    pedidoPlanilhaEnvioService.markRecebida(pedido.id)
    setPlanilhaRecebida(true)
    setPlanilhaOpen(true)
    void persistRecebimento()
  }

  const handleReceberPlanilhaConfeccao = () => {
    pedidoPlanilhaEnvioService.markRecebidaConfeccao(pedido.id)
    setPlanilhaRecebidaConfeccao(true)
    setPlanilhaOpen(true)
    void persistRecebimento()
  }

  const handleReceberPlanilhaRascunho = () => {
    pedidoPlanilhaEnvioService.markRecebidaRascunho(pedido.id)
    setPlanilhaRecebidaRascunho(true)
    setPlanilhaOpen(true)
    void persistRecebimento()
  }

  const handleAbrirDevolver = () => {
    setDevolverOpen(true)
  }

  const handleConfirmarDevolver = (
    destino: DestinoDevolucaoPlanilha,
    justificativa: string,
  ) => {
    devolverPlanilha.mutate(
      { pedidoId: pedido.id, destino, justificativa },
      {
        onSuccess: () => {
          setDevolverOpen(false)
          setPlanilhaOpen(false)
          navigatePortal('/ordenador/timelines')
        },
      },
    )
  }

  const handleChecklistChange = (next: Set<string>) => {
    if (!checklistTipo) return
    if (checklistTipo === 'auditoria') setAuditadas(next)
    else setIndenizadas(next)
    pedidoPlanilhaEnvioService.setChecklist(pedido.id, checklistTipo, [...next])
  }

  /** Avisa (sem bloquear de vez) quando há linhas sem marca no checklist do setor. */
  const verificarChecklistAntesDeEnviar = (
    tipo: PlanilhaChecklistTipo,
    marcados: Set<string>,
    seguir: () => void,
  ) => {
    if (!checklistInfo) {
      seguir()
      return
    }
    const pendentes = checklistInfo.ids.filter((linhaId) => !marcados.has(linhaId)).length
    if (pendentes === 0) {
      seguir()
      return
    }
    setAvisoChecklist({ tipo, pendentes, total: checklistInfo.ids.length, seguir })
  }

  const handleEncaminharImh = () => {
    if (
      !planilhaRecebida ||
      !pedidoPlanilhaEnvioService.foiRecebidaNoSetor(pedido.id, 'DIV_MAT_AUDITORIA')
    ) {
      return
    }
    verificarChecklistAntesDeEnviar('auditoria', auditadas, () => setAuditoriaOpen(true))
  }

  const acaoChecklistTimeline =
    checklistTipo && checklistInfo && checklistInfo.ids.length > 0
      ? {
          label: PLANILHA_CHECKLIST_INFO[checklistTipo].botao,
          onClick: () => setPlanilhaOpen(true),
          concluida: checklistMarcadas >= checklistInfo.ids.length,
          progresso: `${checklistMarcadas}/${checklistInfo.ids.length}`,
        }
      : undefined

  const handleConfirmarContabilidade = (anotacoes: string) => {
    envioProgress.start()
    assinar.mutate(
      { pedidoId: pedido.id, anotacoes },
      {
        onSuccess: async () => {
          setContabilidadeOpen(false)
          await envioProgress.finish()
          navigatePortal('/ordenador/arquivados')
        },
        onError: alertEnvioErro,
      },
    )
  }

  const handleEnviarConfeccao = ({
    numero,
    valor,
    comentario,
  }: {
    numero: string
    valor: number
    comentario?: string
  }) => {
    envioProgress.start()
    assinar.mutate(
      {
        pedidoId: pedido.id,
        solempNumero: numero,
        solempValor: valor,
        anotacoes: comentario,
      },
      { onSuccess: () => void concluirComSucesso(), onError: alertEnvioErro },
    )
  }

  const modalAberto =
    auditoriaOpen || planilhaOpen || contabilidadeOpen || confeccaoOpen || empenhoOpen

  const planilhaTitle = (() => {
    if (isContabilidade) return `IMH — Planilha ${pedido.numero}`
    if (isConfeccaoEtapa) return `Confecção de Solemp — Div. de Material ${pedido.numero}`
    if (isRascunhoEtapa) return `Aguardando NE — Div. de Material ${pedido.numero}`
    if (isEmpenhadoEtapa) return `Empenhado — Div. de Material ${pedido.numero}`
    if (isConfeccao) return `Cadeia Solemp — Div. de Material ${pedido.numero}`
    return undefined
  })()

  return (
    <>
      <Button
        startIcon={<ArrowBackIcon />}
        size="small"
        onClick={() =>
          navigatePortal(
            etapaFoco
              ? `/ordenador/timelines?etapa=${encodeURIComponent(etapaFoco)}`
              : '/ordenador/timelines',
          )
        }
        sx={{ mt: { xs: -1, md: -2 }, mb: 0, px: 0.5, minHeight: 28, py: 0 }}
      >
        Voltar às timelines
      </Button>

      <PageHeader
        title={`${perfilLabel} — ${pedido.numero}`}
        titleVariant="h6"
        subtitle={`${pedido.clinica.nome} · ${pedido.empresa.nomeFantasia}`}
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
          bgcolor: 'background.paper',
        }}
      >
        <Chip
          label={pedido.concluido ? 'Concluído' : (etapaPerfil?.nome ?? pedido.etapaAtual.nome)}
          color="warning"
          size="small"
          sx={{ fontWeight: 700 }}
        />
        <Typography variant="body2" color="text.secondary">
          {pedido.material.descricao}
        </Typography>
        <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5, flexWrap: 'wrap' }}>
          <Typography variant="body2" sx={{ fontWeight: 700 }}>
            {formatCurrency(pedido.valor)}
          </Typography>
          <PedidoValorIndenizado pedido={pedido} variant="text" />
        </Box>
        <Typography variant="body2" color="text.secondary">
          Solicitado em {formatDate(pedido.dataSolicitacao)}
        </Typography>
        {pedido.solemp && (
          <Chip
            label={`SOLEMP ${pedido.solemp.numero}${
              pedido.solemp.valor != null ? ` · ${formatCurrency(pedido.solemp.valor)}` : ''
            }`}
            color="primary"
            variant="outlined"
            size="small"
            sx={{ fontWeight: 700, ml: { xs: 0, sm: 'auto' } }}
          />
        )}
        {pedido.solemp && pedido.solemp.valor != null && (
          <PedidoValorIndenizado pedido={pedido} />
        )}
      </Paper>

      <PedidoDetalheTabs
        pedidoId={pedido.id}
        timeline={
          <OrdenadorInteractiveTimeline
            pedido={pedido}
            etapas={etapas}
            processosArquivados={processosArquivados}
            etapaFoco={etapaFoco}
            onAssinar={handleAssinar}
            onEnviarConfeccao={
              isConfeccaoEtapa || isConfeccao ? handleAbrirEnvioConfeccao : undefined
            }
            onEnviarRascunho={
              isConfeccao && (isRascunhoEtapa || Boolean(etapaFoco === 'DIV_MAT_FINANCAS'))
                ? handleAbrirEnvioRascunho
                : undefined
            }
            assinando={assinar.isPending && !modalAberto}
            onReceberPlanilha={isAuditoria ? handleReceberPlanilha : undefined}
            onReceberPlanilhaConfeccao={
              isConfeccaoEtapa || isConfeccao ? handleReceberPlanilhaConfeccao : undefined
            }
            onReceberPlanilhaRascunho={isConfeccao ? handleReceberPlanilhaRascunho : undefined}
            onEncaminharImh={isAuditoria ? handleEncaminharImh : undefined}
            planilhaRecebida={planilhaRecebida}
            planilhaRecebidaConfeccao={planilhaRecebidaConfeccao}
            planilhaRecebidaRascunho={planilhaRecebidaRascunho}
            onReceberPlanilhaImh={isContabilidade ? handleReceberPlanilhaImh : undefined}
            planilhaEncaminhadaImh={planilhaEncaminhadaImh}
            planilhaRecebidaImh={planilhaRecebidaImh}
            fluxoDiretoImh={fluxoDiretoImh}
            fluxoEncerrado={fluxoEncerrado}
            mensagemFluxoEncerrado={mensagemFluxoEncerrado}
            acaoAuditar={isAuditoria ? acaoChecklistTimeline : undefined}
            acaoIndenizar={isContabilidade ? acaoChecklistTimeline : undefined}
            onVerPlanilha={() => setPlanilhaOpen(true)}
          />
        }
      />
      {fluxoEncerrado && (
        <Button
          variant="contained"
          color="primary"
          sx={{ mt: 2 }}
          onClick={() => navigatePortal('/ordenador/arquivados')}
        >
          Ver arquivados
        </Button>
      )}

      <AuditoriaPlanilhaModal
        open={planilhaOpen}
        pedidoNumero={pedido.numero}
        planilha={planilhaEnvio}
        preferFormato={preferFormatoPlanilha}
        title={planilhaTitle}
        onClose={() => setPlanilhaOpen(false)}
        onDevolver={handleAbrirDevolver}
        checklist={
          checklistTipo && checklistRecebida && checklistInfo
            ? { tipo: checklistTipo, marcados: checklistMarcados, onChange: handleChecklistChange }
            : undefined
        }
      />

      {avisoChecklist ? (
        <PlanilhaChecklistAvisoModal
          open
          tipo={avisoChecklist.tipo}
          pedidoNumero={pedido.numero}
          pendentes={avisoChecklist.pendentes}
          total={avisoChecklist.total}
          onCancelar={() => setAvisoChecklist(null)}
          onConferir={() => {
            setAvisoChecklist(null)
            setPlanilhaOpen(true)
          }}
          onEnviarMesmoAssim={() => {
            const { seguir } = avisoChecklist
            setAvisoChecklist(null)
            seguir()
          }}
        />
      ) : null}

      <DevolverPlanilhaModal
        open={devolverOpen}
        destinos={destinosDevolucao}
        loading={devolverPlanilha.isPending}
        onClose={() => setDevolverOpen(false)}
        onConfirmar={handleConfirmarDevolver}
      />

      <SetorConclusaoModal
        open={auditoriaOpen}
        variante="auditoria"
        onClose={() => setAuditoriaOpen(false)}
        onEnviar={handleEnviarAuditoria}
        loading={assinar.isPending || envioProgress.open}
        pedidoNumero={pedido.numero}
      />

      <ContabilidadeConfirmacaoModal
        open={contabilidadeOpen}
        onClose={() => setContabilidadeOpen(false)}
        onConfirmar={handleConfirmarContabilidade}
        loading={assinar.isPending || envioProgress.open}
        pedido={pedido}
      />

      <ConfeccaoSolempModal
        open={confeccaoOpen}
        onClose={() => setConfeccaoOpen(false)}
        onEnviar={handleEnviarConfeccao}
        loading={assinar.isPending || envioProgress.open}
        pedidoNumero={pedido.numero}
        defaults={solempDefaults}
        valorSugerido={pedido.valor}
      />

      <EmpenhoEnvioModal
        open={empenhoOpen}
        onClose={() => setEmpenhoOpen(false)}
        onEnviar={handleEnviarEmpenho}
        loading={assinar.isPending || envioProgress.open}
        pedidoNumero={pedido.numero}
        solempNumero={pedido.solemp?.numero}
      />

      <EnvioProgressModal open={envioProgress.open} percent={envioProgress.percent} />

      <Dialog
        open={Boolean(envioErro)}
        onClose={() => setEnvioErro(null)}
        maxWidth="xs"
        fullWidth
      >
        <DialogTitle sx={{ fontWeight: 800 }}>Não foi possível enviar</DialogTitle>
        <DialogContent>
          <Alert severity="warning">{envioErro}</Alert>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button
            variant="contained"
            onClick={() => {
              const conflito = Boolean(envioErro?.includes('alterado por outra pessoa'))
              setEnvioErro(null)
              if (conflito) navigatePortal('/ordenador/timelines')
            }}
          >
            OK
          </Button>
        </DialogActions>
      </Dialog>
    </>
  )
}
