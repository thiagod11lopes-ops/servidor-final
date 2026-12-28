import type { DadosClinicaLancamento, PacientePedido, PedidoComDetalhes } from '@/types'
import { isCloudAppDataSync } from '@/config/dataSource'
import { flushSupabaseAppDataSync } from '@/data/persistence/supabaseSync'
import {
  DEMO_EXEMPLO_USER_PREFIX,
  ensureDemoUserById,
} from '@/services/demoCadastrosService'
import { enrichPedido } from '@/utils/workflow'
import {
  advancePedidoEtapa,
  createNotaFiscalForPedido,
  createSolempForPedido,
  revertPedidoEtapa,
} from '@/utils/workflowAdvance'
import { CLINICA_ETAPA_ACOES } from '@/utils/portal'
import { getSolempDefaults, type SolempNumeroParts } from '@/utils/solemp'
import { delay, loadAppData, loadFreshAppData, saveAppData } from '@/mocks/seed'
import { excluirPedidoIndividual, type PedidoExclusao } from '@/utils/exclusaoIndividual'
import {
  notifyPlanilhaCorrigidaReenviada,
  notifySetoresEtapasAtivas,
} from '@/utils/workflowAdvance'
import { limparEstadoDevolucaoPlanilha } from '@/utils/devolverPlanilha'
import { reabrirArquivosDasEtapasAtivas } from '@/utils/processoArquivamento'
import { formatDuracaoEntre, formatTempoCorrecaoPrefixo } from '@/utils/format'
import { requestDadosCsvExport } from '@/utils/exportDadosCsv'
import { confirmWorkflowOrRollback, ensurePedidoOnServer } from '@/services/workflowServerService'
import { appendPedidoAuditoria } from '@/utils/pedidoAuditoria'
import { getSupabaseClient } from '@/supabase/client'
import { getTenantId } from '@/services/tenantService'

export interface CreatePedidoInput {
  id?: string
  fluxo?: 'auditoria' | 'confeccao' | 'paralelo' | 'imh'
  /** Não espera o envio ao servidor: quem chama faz um único sync no fim do fluxo. */
  deferCloudSync?: boolean
  consumoRowIds?: string[]
  paciente: PacientePedido
  dadosClinica: DadosClinicaLancamento
}

function ensureEmpresaByNome(
  data: ReturnType<typeof loadAppData>,
  nome: string,
): string {
  const trimmed = nome.trim()
  const existing = data.empresas.find(
    (e) =>
      e.nomeFantasia.localeCompare(trimmed, 'pt-BR', { sensitivity: 'accent' }) === 0 ||
      e.razaoSocial.localeCompare(trimmed, 'pt-BR', { sensitivity: 'accent' }) === 0,
  )
  if (existing) return existing.id

  const id = `empresa-${Date.now()}`
  data.empresas.push({
    id,
    razaoSocial: trimmed,
    nomeFantasia: trimmed,
    cnpj: '',
    contato: '',
    telefone: '',
    email: '',
  })
  return id
}

function ensureMaterialByDescricao(
  data: ReturnType<typeof loadAppData>,
  descricaoInput: string,
): string {
  const trimmed = descricaoInput.trim()
  const existing = data.materiais.find(
    (m) => m.descricao.localeCompare(trimmed, 'pt-BR', { sensitivity: 'accent' }) === 0,
  )
  if (existing) return existing.id

  const id = `material-${Date.now()}`
  data.materiais.push({
    id,
    descricao: trimmed,
    fabricante: '',
    unidade: 'UN',
  })
  return id
}

export interface ExecutarAcaoInput {
  pedidoId: string
  usuarioId: string
  clinicaId: string
  solempNumero?: string
  notaFiscalNumero?: string
}

function resolvePlanilhaDevolvidaEm(
  pedido: ReturnType<typeof loadAppData>['pedidos'][number],
): string | null {
  if (pedido.planilhaDevolvidaEm) return pedido.planilhaDevolvidaEm
  const historico = pedido.planilhaDevolucoes
  if (!historico?.length) return null
  return historico[historico.length - 1]?.em ?? null
}

function reabrirPedidoAposDevolucaoOrigem(
  data: ReturnType<typeof loadAppData>,
  pedido: ReturnType<typeof loadAppData>['pedidos'][number],
  novaEtapaId: string,
  agora: string,
): { reabriu: boolean; devolvidaEm: string | null } {
  if (pedido.planilhaDevolvidaParaChave !== 'SOLICITACAO') {
    return { reabriu: false, devolvidaEm: null }
  }
  const devolvidaEm = resolvePlanilhaDevolvidaEm(pedido)
  limparEstadoDevolucaoPlanilha(data, pedido.id)
  pedido.planilhaDevolvidaParaChave = null
  pedido.planilhaDevolvidaEm = null
  pedido.planilhaDevolvidaJustificativa = null
  const solicitacao = data.workflowEtapas.find((e) => e.chave === 'SOLICITACAO')
  if (solicitacao) {
    const hist = pedido.etapasHistorico.find(
      (h) => h.etapaId === solicitacao.id || h.etapaNome === solicitacao.nome,
    )
    if (hist && !hist.dataConclusao) hist.dataConclusao = agora
    pedido.etapasAtivasIds = pedido.etapasAtivasIds.filter((id) => id !== solicitacao.id)
  }
  pedido.etapaAtualId = novaEtapaId
  return { reabriu: true, devolvidaEm }
}

function getContext(data: ReturnType<typeof loadAppData>) {
  return {
    clinicas: data.clinicas,
    empresas: data.empresas,
    materiais: data.materiais,
    etapas: data.workflowEtapas,
    usuarios: data.usuarios,
    solemp: data.solemp,
    notasFiscais: data.notasFiscais,
  }
}

export const clinicaPedidoService = {
  async listByClinica(clinicaId: string): Promise<PedidoComDetalhes[]> {
    await delay(null)
    const data = await loadFreshAppData()
    return data.pedidos
      .filter((p) => p.clinicaId === clinicaId)
      .map((p) => enrichPedido(p, getContext(data)))
      .filter((p): p is PedidoComDetalhes => p !== null)
      .sort((a, b) => new Date(b.dataSolicitacao).getTime() - new Date(a.dataSolicitacao).getTime())
  },

  async getById(id: string, clinicaId: string): Promise<PedidoComDetalhes | null> {
    await delay(null)
    let data = await loadFreshAppData()
    let pedido = data.pedidos.find((p) => p.id === id && p.clinicaId === clinicaId)
    // Pedido acabou de ser criado e o sync remoto ainda não refletiu: usa cache local.
    if (!pedido) {
      data = loadAppData()
      pedido = data.pedidos.find((p) => p.id === id && p.clinicaId === clinicaId)
    }
    if (!pedido) return null
    return enrichPedido(pedido, getContext(data))
  },

  getSolempDefaults(clinicaId: string): SolempNumeroParts {
    const data = loadAppData()
    return getSolempDefaults(data, clinicaId)
  },

  async create(
    input: CreatePedidoInput,
    usuarioId: string,
    clinicaId: string,
  ): Promise<PedidoComDetalhes> {
    if (usuarioId.startsWith(DEMO_EXEMPLO_USER_PREFIX)) {
      await ensureDemoUserById(usuarioId)
    }

    let data = loadAppData()
    let usuario = data.usuarios.find((u) => u.id === usuarioId)
    if (!usuario) throw new Error('Usuário não encontrado')

    if (!data.clinicas.some((clinica) => clinica.id === clinicaId)) {
      const clinicaUsuario = data.usuarios.find(
        (item) =>
          item.clinicaId === clinicaId &&
          (item.perfil === 'CLINICA' ||
            item.perfil === 'MEDICAMENTO' ||
            item.perfil === 'EMPENHADO'),
      )
      const tipoEntidade =
        clinicaUsuario?.perfil === 'MEDICAMENTO'
          ? 'medicamento'
          : clinicaUsuario?.perfil === 'EMPENHADO'
            ? 'empenhado'
            : 'clinica'
      data.clinicas.push({
        id: clinicaId,
        nome:
          clinicaUsuario?.nome ??
          (tipoEntidade === 'medicamento'
            ? 'Medicamento'
            : tipoEntidade === 'empenhado'
              ? 'Empenhado'
              : 'Clínica'),
        responsavel: clinicaUsuario?.nome ?? '—',
        telefone: '',
        tipo: tipoEntidade,
      })
    }

    const etapas = [...data.workflowEtapas].sort((a, b) => a.ordem - b.ordem)
    const solicitacao = etapas.find((e) => e.chave === 'SOLICITACAO')
    const auditoria = etapas.find((e) => e.chave === 'DIV_MAT_AUDITORIA')
    const confeccao = etapas.find((e) => e.chave === 'DIV_MAT_CONFECCAO_SOLEMP')
    const contabilidade = etapas.find((e) => e.chave === 'DIV_MAT_CONTABILIDADE_IMH')
    const somenteImh = input.fluxo === 'imh'
    if (!solicitacao || (somenteImh ? !contabilidade : !auditoria || !confeccao)) {
      throw new Error('Workflow não configurado')
    }

    const numero = `PED-${String(data.pedidos.length + 1).padStart(5, '0')}`
    const agora = new Date().toISOString()
    const pedidoId = input.id ?? `pedido-${Date.now()}`
    if (data.pedidos.some((p) => p.id === pedidoId)) {
      throw new Error('Este lançamento já possui um processo em andamento.')
    }

    const empresaId = ensureEmpresaByNome(data, input.dadosClinica.empresaConsignada)
    const materialId = ensureMaterialByDescricao(data, input.dadosClinica.materialUtilizado)
    const somenteConfeccao = input.fluxo === 'confeccao'
    // Clínica: IMH → Auditoria e Div. Material → Confecção de Solemp ao mesmo tempo.
    const fluxoParalelo = input.fluxo === 'paralelo'
    const observacaoInicial = somenteImh
      ? input.consumoRowIds && input.consumoRowIds.length > 1
        ? `Planilha enviada com ${input.consumoRowIds.length} lançamentos para IMH.`
        : `Lançamento enviado diretamente para IMH — ${input.paciente.nome}.`
      : fluxoParalelo
        ? input.consumoRowIds && input.consumoRowIds.length > 1
          ? `Planilha enviada com ${input.consumoRowIds.length} lançamentos em fluxo paralelo — Auditoria e Confecção de Solemp.`
          : `Lançamento em fluxo paralelo — Auditoria e Confecção de Solemp — ${input.paciente.nome}.`
        : input.consumoRowIds && input.consumoRowIds.length > 1
          ? somenteConfeccao
            ? `Planilha enviada com ${input.consumoRowIds.length} lançamentos para Confecção de Solemp.`
            : `Planilha enviada com ${input.consumoRowIds.length} lançamentos para Auditoria.`
          : somenteConfeccao
            ? `Lançamento enviado para Confecção de Solemp — ${input.paciente.nome}.`
            : `Lançamento do paciente ${input.paciente.nome}.`

    const historicoContabilidade = somenteImh
      ? {
          etapaId: contabilidade!.id,
          etapaNome: contabilidade!.nome,
          responsavelId: usuario.id,
          responsavelNome: usuario.nome,
          dataInicio: agora,
          dataConclusao: null as string | null,
          observacao: 'Aguardando recebimento da planilha pela IMH.',
          arquivos: [] as never[],
        }
      : null

    const historicoAuditoria = somenteImh || somenteConfeccao
      ? null
      : {
          etapaId: auditoria!.id,
          etapaNome: auditoria!.nome,
          responsavelId: usuario.id,
          responsavelNome: usuario.nome,
          dataInicio: agora,
          dataConclusao: null as string | null,
          observacao: 'Aguardando recebimento da planilha pela Auditoria.',
          arquivos: [] as never[],
        }

    // Confecção: envio só-Confecção OU paralelo (Div. Material junto com IMH→Auditoria).
    const historicoConfeccao =
      somenteConfeccao || fluxoParalelo
        ? {
            etapaId: confeccao!.id,
            etapaNome: confeccao!.nome,
            responsavelId: usuario.id,
            responsavelNome: usuario.nome,
            dataInicio: agora,
            dataConclusao: null as string | null,
            observacao: 'Aguardando recebimento da planilha pela Confecção de Solemp.',
            arquivos: [] as never[],
          }
        : null

    const pedido = {
      id: pedidoId,
      numero,
      clinicaId,
      empresaId,
      materialId,
      quantidade: input.dadosClinica.quantidade,
      valor: input.dadosClinica.valorTotal,
      observacoes: observacaoInicial,
      paciente: input.paciente,
      dadosClinica: input.dadosClinica,
      consumoRowIds: input.consumoRowIds,
      dataSolicitacao: agora,
      dataEntrega: null,
      etapaAtualId: somenteImh
        ? contabilidade!.id
        : somenteConfeccao
          ? confeccao!.id
          : fluxoParalelo
            ? confeccao!.id
            : auditoria!.id,
      etapasAtivasIds: somenteImh
        ? [contabilidade!.id]
        : somenteConfeccao
          ? [confeccao!.id]
          : fluxoParalelo
            ? [confeccao!.id, auditoria!.id]
            : [auditoria!.id],
      responsavelAtualId: usuario.id,
      concluido: false,
      etapasHistorico: [
        {
          etapaId: solicitacao.id,
          etapaNome: solicitacao.nome,
          responsavelId: usuario.id,
          responsavelNome: usuario.nome,
          dataInicio: agora,
          dataConclusao: agora,
          observacao: observacaoInicial,
          arquivos: [],
        },
        ...(historicoAuditoria ? [historicoAuditoria] : []),
        ...(historicoConfeccao ? [historicoConfeccao] : []),
        ...(historicoContabilidade ? [historicoContabilidade] : []),
      ],
    }

    data.pedidos.push(pedido)
    const obsCriacao = somenteImh
      ? `Timeline iniciada — pedido ${numero} enviado diretamente para IMH.`
      : fluxoParalelo
        ? `Timeline iniciada — pedido ${numero} em fluxo paralelo (Auditoria + Confecção de Solemp).`
        : somenteConfeccao
          ? `Timeline iniciada — pedido ${numero} enviado para Confecção de Solemp.`
          : `Timeline iniciada — pedido ${numero} enviado para Auditoria.`
    data.historico.push({
      id: `hist-${Date.now()}`,
      pedidoId: pedido.id,
      etapaId: solicitacao.id,
      etapaNome: solicitacao.nome,
      usuarioId: usuario.id,
      usuarioNome: usuario.nome,
      data: agora,
      observacao: obsCriacao,
    })
    appendPedidoAuditoria(data, {
      pedidoId: pedido.id,
      usuario,
      acao: 'PEDIDO_CRIADO',
      titulo: `Pedido ${numero} criado`,
      detalhe: obsCriacao,
      etapaChave: solicitacao.chave,
      etapaNome: solicitacao.nome,
      em: agora,
    })

    notifySetoresEtapasAtivas(data, pedido.id)
    saveAppData(data)
    if (isCloudAppDataSync() && !input.deferCloudSync) {
      await flushSupabaseAppDataSync()
      const { pedidoEstaNoServidor } = await import('@/data/persistence/normalized/pedidosSync')
      if (!(await pedidoEstaNoServidor(pedido.id))) {
        throw new Error('Pedido não gravado no servidor.')
      }
      const atual = loadAppData()
      if (atual.pedidoPlanilhaEnvio?.[pedido.id]) {
        const { planilhaEnvioEstaNoServidor } = await import(
          '@/data/persistence/normalized/pedidosSync'
        )
        if (!(await planilhaEnvioEstaNoServidor(pedido.id))) {
          throw new Error('Planilha enviada não gravada no servidor.')
        }
      }
    }
    requestDadosCsvExport()
    const enriched = enrichPedido(pedido, getContext(data))
    if (!enriched) throw new Error('Erro ao criar pedido')
    return enriched
  },

  async adicionarFluxoParalelo(
    pedidoId: string,
    fluxo: 'auditoria' | 'confeccao',
    usuarioId: string,
    clinicaId: string,
    options?: { deferCloudSync?: boolean },
  ): Promise<PedidoComDetalhes> {

    if (usuarioId.startsWith(DEMO_EXEMPLO_USER_PREFIX)) {
      await ensureDemoUserById(usuarioId)
    }

    let data = loadAppData()
    const dadosAntes = loadAppData()
    const usuario = data.usuarios.find((u) => u.id === usuarioId)
    if (!usuario) throw new Error('Usuário não encontrado')

    const pedidoIndex = data.pedidos.findIndex(
      (p) => p.id === pedidoId && p.clinicaId === clinicaId,
    )
    if (pedidoIndex < 0) throw new Error('Pedido não encontrado')

    const etapas = [...data.workflowEtapas].sort((a, b) => a.ordem - b.ordem)
    const auditoria = etapas.find((e) => e.chave === 'DIV_MAT_AUDITORIA')
    const confeccao = etapas.find((e) => e.chave === 'DIV_MAT_CONFECCAO_SOLEMP')
    if (!auditoria || !confeccao) throw new Error('Workflow não configurado')

    const targetEtapa = fluxo === 'auditoria' ? auditoria : confeccao
    const pedido = {
      ...data.pedidos[pedidoIndex],
      etapasHistorico: [...data.pedidos[pedidoIndex].etapasHistorico],
      etapasAtivasIds: [...(data.pedidos[pedidoIndex].etapasAtivasIds ?? [])],
    }

    const hasOpenTrack = pedido.etapasHistorico.some(
      (h) => h.etapaId === targetEtapa.id && !h.dataConclusao,
    )
    const alreadyInAtivas = pedido.etapasAtivasIds.includes(targetEtapa.id)
    const estavaDevolvidaOrigem = pedido.planilhaDevolvidaParaChave === 'SOLICITACAO'

    if (hasOpenTrack && alreadyInAtivas && !estavaDevolvidaOrigem) {
      const enriched = enrichPedido(pedido, getContext(data))
      if (!enriched) throw new Error('Erro ao atualizar pedido')
      return enriched
    }

    const agora = new Date().toISOString()
    const { reabriu, devolvidaEm } = reabrirPedidoAposDevolucaoOrigem(
      data,
      pedido,
      targetEtapa.id,
      agora,
    )
    const countRows = pedido.consumoRowIds?.length ?? 0
    const tempoCorrecao = reabriu ? formatDuracaoEntre(devolvidaEm, agora) : null
    const tempoTxt = formatTempoCorrecaoPrefixo(tempoCorrecao)

    if (!hasOpenTrack && !pedido.etapasHistorico.some((h) => h.etapaId === targetEtapa.id)) {
      pedido.etapasHistorico.push({
        etapaId: targetEtapa.id,
        etapaNome: targetEtapa.nome,
        responsavelId: usuario.id,
        responsavelNome: usuario.nome,
        dataInicio: agora,
        dataConclusao: null,
        observacao:
          fluxo === 'auditoria'
            ? reabriu
              ? `Planilha corrigida e reenviada${tempoTxt}. Aguardando recebimento pela Auditoria.`
              : 'Aguardando recebimento da planilha pela Auditoria.'
            : reabriu
              ? `Planilha corrigida e reenviada${tempoTxt}. Aguardando recebimento pela Confecção de Solemp.`
              : 'Aguardando recebimento da planilha pela Confecção de Solemp.',
        arquivos: [],
      })
    } else if (hasOpenTrack) {
      pedido.etapasHistorico = pedido.etapasHistorico.map((h) =>
        h.etapaId === targetEtapa.id && !h.dataConclusao
          ? {
              ...h,
              responsavelId: h.responsavelId ?? usuario.id,
              responsavelNome: h.responsavelNome ?? usuario.nome,
            }
          : h,
      )
    }

    if (!alreadyInAtivas) {
      pedido.etapasAtivasIds.push(targetEtapa.id)
    }

    const temAuditoria = pedido.etapasAtivasIds.includes(auditoria.id)
    const temConfeccao = pedido.etapasAtivasIds.includes(confeccao.id)
    if (temAuditoria && temConfeccao) {
      pedido.etapasAtivasIds = [confeccao.id, auditoria.id]
      pedido.etapaAtualId = confeccao.id
      pedido.observacoes =
        countRows > 1
          ? `Planilha enviada com ${countRows} lançamentos em fluxo paralelo — Auditoria e Confecção de Solemp.`
          : 'Planilha em fluxo paralelo — Auditoria e Confecção de Solemp.'
    }

    data.pedidos[pedidoIndex] = pedido
    if (reabriu) reabrirArquivosDasEtapasAtivas(data, pedidoId, pedido.etapasAtivasIds)
    data.historico.push({
      id: `hist-${Date.now()}`,
      pedidoId,
      etapaId: targetEtapa.id,
      etapaNome: targetEtapa.nome,
      usuarioId: usuario.id,
      usuarioNome: usuario.nome,
      data: agora,
      observacao: reabriu
        ? fluxo === 'auditoria'
          ? `Planilha corrigida e reenviada${tempoTxt} para Auditoria — ${pedido.numero}.`
          : `Planilha corrigida e reenviada${tempoTxt} para Confecção de Solemp — ${pedido.numero}.`
        : fluxo === 'auditoria'
          ? `Planilha também enviada para Auditoria — ${pedido.numero}.`
          : `Planilha também enviada para Confecção de Solemp — ${pedido.numero}.`,
    })

    if (reabriu) {
      notifyPlanilhaCorrigidaReenviada(data, pedidoId, {
        usuarioNome: usuario.nome,
        devolvidaEm,
        agora,
      })
    } else {
      notifySetoresEtapasAtivas(data, pedidoId)
    }
    await ensurePedidoOnServer(pedidoId, { before: dadosAntes, after: data })
    saveAppData(data)
    await confirmWorkflowOrRollback({ acao: 'reenviar', pedidoId, before: dadosAntes, after: data })
    if (isCloudAppDataSync() && !options?.deferCloudSync) {
      await flushSupabaseAppDataSync()
    }

    const enriched = enrichPedido(pedido, getContext(data))
    if (!enriched) throw new Error('Erro ao atualizar pedido')
    return enriched
  },

  async reabrirFluxoImh(
    pedidoId: string,
    usuarioId: string,
    clinicaId: string,
  ): Promise<PedidoComDetalhes> {

    if (usuarioId.startsWith(DEMO_EXEMPLO_USER_PREFIX)) {
      await ensureDemoUserById(usuarioId)
    }

    const data = loadAppData()
    const dadosAntes = loadAppData()
    const usuario = data.usuarios.find((u) => u.id === usuarioId)
    if (!usuario) throw new Error('Usuário não encontrado')

    const pedidoIndex = data.pedidos.findIndex(
      (p) => p.id === pedidoId && p.clinicaId === clinicaId,
    )
    if (pedidoIndex < 0) throw new Error('Pedido não encontrado')

    const etapas = [...data.workflowEtapas].sort((a, b) => a.ordem - b.ordem)
    const contabilidade = etapas.find((e) => e.chave === 'DIV_MAT_CONTABILIDADE_IMH')
    if (!contabilidade) throw new Error('Workflow não configurado')

    const pedido = {
      ...data.pedidos[pedidoIndex],
      etapasHistorico: [...data.pedidos[pedidoIndex].etapasHistorico],
      etapasAtivasIds: [...(data.pedidos[pedidoIndex].etapasAtivasIds ?? [])],
    }
    const agora = new Date().toISOString()
    const { reabriu, devolvidaEm } = reabrirPedidoAposDevolucaoOrigem(
      data,
      pedido,
      contabilidade.id,
      agora,
    )
    const tempoCorrecao = reabriu ? formatDuracaoEntre(devolvidaEm, agora) : null
    const tempoTxt = formatTempoCorrecaoPrefixo(tempoCorrecao)

    const hasOpenTrack = pedido.etapasHistorico.some(
      (h) => h.etapaId === contabilidade.id && !h.dataConclusao,
    )
    if (!hasOpenTrack && !pedido.etapasHistorico.some((h) => h.etapaId === contabilidade.id)) {
      pedido.etapasHistorico.push({
        etapaId: contabilidade.id,
        etapaNome: contabilidade.nome,
        responsavelId: usuario.id,
        responsavelNome: usuario.nome,
        dataInicio: agora,
        dataConclusao: null,
        observacao: reabriu
          ? `Planilha corrigida e reenviada${tempoTxt}. Aguardando recebimento pela IMH.`
          : 'Aguardando recebimento da planilha pela IMH.',
        arquivos: [],
      })
    }
    if (!pedido.etapasAtivasIds.includes(contabilidade.id)) {
      pedido.etapasAtivasIds.push(contabilidade.id)
    }
    pedido.etapaAtualId = contabilidade.id

    const countRows = pedido.consumoRowIds?.length ?? 0
    pedido.observacoes =
      countRows > 1
        ? reabriu
          ? `Planilha corrigida e reenviada${tempoTxt} com ${countRows} lançamentos para IMH.`
          : `Planilha reenviada com ${countRows} lançamentos para IMH.`
        : reabriu
          ? `Lançamento corrigido e reenviado${tempoTxt} para IMH.`
          : `Lançamento reenviado diretamente para IMH.`

    data.pedidos[pedidoIndex] = pedido
    if (reabriu) reabrirArquivosDasEtapasAtivas(data, pedidoId, pedido.etapasAtivasIds)
    data.historico.push({
      id: `hist-${Date.now()}`,
      pedidoId,
      etapaId: contabilidade.id,
      etapaNome: contabilidade.nome,
      usuarioId: usuario.id,
      usuarioNome: usuario.nome,
      data: agora,
      observacao: reabriu
        ? `Planilha corrigida e reenviada${tempoTxt} para IMH — ${pedido.numero}.`
        : `Planilha reenviada para IMH — ${pedido.numero}.`,
    })

    if (reabriu) {
      notifyPlanilhaCorrigidaReenviada(data, pedidoId, {
        usuarioNome: usuario.nome,
        devolvidaEm,
        agora,
      })
    } else {
      notifySetoresEtapasAtivas(data, pedidoId)
    }
    await ensurePedidoOnServer(pedidoId, { before: dadosAntes, after: data })
    saveAppData(data)
    await confirmWorkflowOrRollback({ acao: 'reenviar', pedidoId, before: dadosAntes, after: data })
    if (isCloudAppDataSync()) {
      await flushSupabaseAppDataSync()
    }

    const enriched = enrichPedido(pedido, getContext(data))
    if (!enriched) throw new Error('Erro ao atualizar pedido')
    return enriched
  },

  async executarAcao(input: ExecutarAcaoInput): Promise<PedidoComDetalhes> {
    let data = loadAppData()
    const dadosAntes = loadAppData()
    const usuario = data.usuarios.find((u) => u.id === input.usuarioId)
    const pedido = data.pedidos.find(
      (p) => p.id === input.pedidoId && p.clinicaId === input.clinicaId,
    )
    if (!usuario || !pedido) throw new Error('Pedido não encontrado')
    if (
      usuario.perfil === 'CLINICA' ||
      usuario.perfil === 'MEDICAMENTO' ||
      usuario.perfil === 'EMPENHADO'
    ) {
      throw new Error(
        'Após o envio para a Div. de Material, a clínica possui apenas visualização da timeline.',
      )
    }

    const etapa = data.workflowEtapas.find((e) => e.id === pedido.etapaAtualId)
    if (!etapa) throw new Error('Etapa não encontrada')

    const acao = CLINICA_ETAPA_ACOES[etapa.chave]
    if (!acao) throw new Error('Ação não disponível nesta etapa')

    if (etapa.chave === 'SOLEMP_CRIADA') {
      if (!input.solempNumero) throw new Error('Informe o número da SOLEMP')
      data = createSolempForPedido(data, input.pedidoId, input.solempNumero)
    }
    if (etapa.chave === 'SOLEMP_ASSINADA' || etapa.chave === 'NF_ANEXADA') {
      if (!input.notaFiscalNumero?.trim()) {
        throw new Error('Informe o número da nota fiscal')
      }
      data = createNotaFiscalForPedido(data, input.pedidoId, input.notaFiscalNumero.trim())
    }

    data = advancePedidoEtapa(data, input.pedidoId, usuario, acao.proximaObservacao)

    if (etapa.chave === 'SOLEMP_ASSINADA') {
      const pedidoIntermediario = data.pedidos.find((p) => p.id === input.pedidoId)!
      const etapaIntermediaria = data.workflowEtapas.find(
        (e) => e.id === pedidoIntermediario.etapaAtualId,
      )
      if (etapaIntermediaria?.chave === 'NF_ANEXADA') {
        data = advancePedidoEtapa(
          data,
          input.pedidoId,
          usuario,
          'Nota fiscal anexada e processo enviado ao financeiro pela clínica.',
        )
      }
    }

    const pedidoAtualizado = data.pedidos.find((p) => p.id === input.pedidoId)!

    if (etapa.chave === 'SOLEMP_CRIADA') {
      data.notificacoes.push({
        id: `notif-${Date.now()}`,
        tipo: 'SOLEMP_CRIADA',
        titulo: `SOLEMP criada — ${pedido.numero}`,
        mensagem: `SOLEMP ${input.solempNumero} confeccionada.`,
        pedidoId: input.pedidoId,
        reversaoId: null,
        perfilDestino: null,
        etapaChave: etapa.chave,
        lida: false,
        data: new Date().toISOString(),
      })
    }

    await ensurePedidoOnServer(input.pedidoId, { before: dadosAntes, after: data })
    saveAppData(data)
    await confirmWorkflowOrRollback({
      acao: 'avancar',
      pedidoId: input.pedidoId,
      before: dadosAntes,
      after: data,
    })

    const atualizado = pedidoAtualizado
    const enriched = enrichPedido(atualizado, getContext(data))
    if (!enriched) throw new Error('Erro ao atualizar pedido')
    return enriched
  },

  async reverterEtapa(
    pedidoId: string,
    usuarioId: string,
    clinicaId: string,
    motivo: string,
  ): Promise<PedidoComDetalhes> {
    let data = loadAppData()
    const dadosAntes = loadAppData()
    const usuario = data.usuarios.find((u) => u.id === usuarioId)
    const pedido = data.pedidos.find((p) => p.id === pedidoId && p.clinicaId === clinicaId)
    const clinica = data.clinicas.find((c) => c.id === clinicaId)
    if (!usuario || !pedido || !clinica) throw new Error('Pedido não encontrado')
    if (
      usuario.perfil === 'CLINICA' ||
      usuario.perfil === 'MEDICAMENTO' ||
      usuario.perfil === 'EMPENHADO'
    ) {
      throw new Error(
        'Após o envio para a Div. de Material, a clínica possui apenas visualização da timeline.',
      )
    }

    data = revertPedidoEtapa(data, pedidoId, usuario, motivo, clinica.nome)
    await ensurePedidoOnServer(pedidoId, { before: dadosAntes, after: data })
    saveAppData(data)
    await confirmWorkflowOrRollback({ acao: 'reverter', pedidoId, before: dadosAntes, after: data })

    const atualizado = data.pedidos.find((p) => p.id === pedidoId)!
    const enriched = enrichPedido(atualizado, getContext(data))
    if (!enriched) throw new Error('Erro ao reverter etapa')
    return enriched
  },

  getAcaoDisponivel(etapaChave: string): (typeof CLINICA_ETAPA_ACOES)[string] | null {
    return CLINICA_ETAPA_ACOES[etapaChave] ?? null
  },

  podeReverter(pedido: PedidoComDetalhes, etapas: { id: string; ordem: number }[]): boolean {
    if (pedido.concluido) return false
    const ordenadas = [...etapas].sort((a, b) => a.ordem - b.ordem)
    const index = ordenadas.findIndex((e) => e.id === pedido.etapaAtualId)
    return index > 0
  },

  getEtapaAnteriorNome(pedido: PedidoComDetalhes, etapas: { id: string; nome: string; ordem: number }[]): string {
    const ordenadas = [...etapas].sort((a, b) => a.ordem - b.ordem)
    const index = ordenadas.findIndex((e) => e.id === pedido.etapaAtualId)
    return ordenadas[index - 1]?.nome ?? ''
  },

  async deleteAllByClinica(clinicaId: string): Promise<number> {
    const data = loadAppData()
    const pedidoIds = new Set(
      data.pedidos.filter((p) => p.clinicaId === clinicaId).map((p) => p.id),
    )
    if (pedidoIds.size === 0) {
      saveAppData(data)
      return 0
    }

    return excluirVariosPedidos([...pedidoIds])
  },

  async deletePedidosByIds(pedidoIds: string[]): Promise<number> {
    const ids = new Set(pedidoIds)
    if (ids.size === 0) {
      saveAppData(loadAppData())
      return 0
    }
    return excluirVariosPedidos([...ids])
  },
}

async function excluirVariosPedidos(ids: string[]): Promise<number> {
  let excluidos = 0
  for (const id of ids) {
    let info: PedidoExclusao | undefined
    let paths: string[] = []
    if (isCloudAppDataSync()) {
      const tenantId = getTenantId()
      if (!tenantId) throw new Error('Hospital não identificado.')
      const atualAntes = loadAppData()
      const pedido = atualAntes.pedidos.find((p) => p.id === id)
      const { data, error } = await getSupabaseClient().rpc('delete_pedido_individual', {
        p_tenant_id: tenantId,
        p_pedido_id: id,
        p_confirmacao: pedido?.numero || id,
      })
      if (error) throw new Error(error.message || 'Não foi possível excluir a timeline.')
      const resposta = (data ?? {}) as { storagePaths?: string[]; exclusao?: PedidoExclusao }
      info = resposta.exclusao
      paths = resposta.storagePaths ?? []
    }
    const atual = loadAppData()
    excluirPedidoIndividual(atual, id, info)
    saveAppData(atual)
    excluidos += 1
    if (paths.length > 0) {
      const { error } = await getSupabaseClient().storage.from('planilha-anexos').remove(paths)
      if (error) {
        throw new Error(
          `A timeline foi excluída, mas não foi possível remover todos os arquivos anexados: ${error.message}`,
        )
      }
    }
  }
  return excluidos
}

/**
 * O reenvio da clínica reabre etapas. O servidor só aceita essa mudança pela
 * rotina de fluxo; o valor corrigido segue no mesmo pedido.
 */
export async function persistReenvioClinicaNoServidor(pedidoId: string): Promise<void> {
  if (!isCloudAppDataSync()) return
  const tenantId = getTenantId()
  if (!tenantId) throw new Error('Hospital não identificado.')

  const client = getSupabaseClient()
  const { data: atual, error: leitura } = await client
    .from('pedidos')
    .select('rev, data')
    .eq('tenant_id', tenantId)
    .eq('id', pedidoId)
    .maybeSingle()
  if (leitura) throw new Error(leitura.message)
  if (!atual?.data) return

  const data = loadAppData()
  const pedido = data.pedidos.find((item) => item.id === pedidoId)
  if (!pedido) throw new Error('Pedido não encontrado')

  const servidor = atual.data as {
    etapaAtualId?: string
    etapasAtivasIds?: string[]
    valor?: number
  }
  const etapasMudaram =
    servidor.etapaAtualId !== pedido.etapaAtualId ||
    JSON.stringify(servidor.etapasAtivasIds ?? []) !== JSON.stringify(pedido.etapasAtivasIds ?? [])

  if (etapasMudaram) {
    const { data: rpcData, error } = await client.rpc('advance_pedido_etapa', {
      p_tenant_id: tenantId,
      p_pedido_id: pedidoId,
      p_rev_esperada: atual.rev,
      p_payload: {
        acao: 'reenviar',
        pedido,
      },
    })
    if (error) throw new Error(error.message)
    const row = (Array.isArray(rpcData) ? rpcData[0] : rpcData) as
      | { result_status?: string; result_message?: string | null }
      | null
    if (!row?.result_status || row.result_status !== 'ok') {
      throw new Error(row?.result_message || 'O servidor não permitiu reenviar esta planilha.')
    }
  } else if (servidor.valor !== pedido.valor) {
    const { error } = await client.rpc('sync_pedidos_from_appdata', {
      p_tenant_id: tenantId,
      p_pedidos: [pedido],
      p_planilha_envio: {},
    })
    if (error) throw new Error(error.message)
  }

  const planilha = data.pedidoPlanilhaEnvio?.[pedidoId]
  if (!planilha) return
  const { error: planilhaError } = await client.rpc('sync_pedidos_from_appdata', {
    p_tenant_id: tenantId,
    p_pedidos: [],
    p_planilha_envio: { [pedidoId]: planilha },
  })
  if (planilhaError) throw new Error(planilhaError.message)
}
