import type { PedidoComDetalhes, User, UserRole } from '@/types'
import { isCloudAppDataSync } from '@/config/dataSource'
import {
  flushSupabaseAppDataSync,
  refreshAppDataIfRemoteChanged,
} from '@/data/persistence/supabaseSync'
import {
  DEMO_EXEMPLO_USER_PREFIX,
  ensureDemoUserById,
} from '@/services/demoCadastrosService'
import {
  delay,
  loadAppData,
  loadFreshAppDataReadonly,
  loadLatestAppData,
  saveAppData,
} from '@/mocks/seed'
import { enrichPedido, enrichPedidoCached } from '@/utils/workflow'
import { advancePedidoEtapa, assinarSolempForPedido } from '@/utils/workflowAdvance'
import {
  devolverPlanilhaParaDestino,
  type DestinoDevolucaoPlanilha,
} from '@/utils/devolverPlanilha'
import {
  PERFIS_SETOR,
  PERFIL_PARA_CHAVE_ETAPA,
  CHAVES_CONFECCAO_CADEIA,
  chavePendenteParaPerfil,
  pedidoPendenteParaChave,
  pedidoPendenteParaPerfil,
  pedidoRelacionadoParaPerfil,
} from '@/utils/perfilEtapa'
import { userHasPerfil } from '@/utils/userPerfis'
import { pedidoPlanilhaEnvioService } from '@/services/pedidoPlanilhaEnvioService'
import {
  confirmWorkflowOrRollback,
  ensurePedidoOnServer,
  type WorkflowAcao,
} from '@/services/workflowServerService'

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

function isPendentePerfil(
  pedido: ReturnType<typeof loadAppData>['pedidos'][0],
  data: ReturnType<typeof loadAppData>,
  usuario: { perfil: UserRole; perfis?: UserRole[] },
): boolean {
  return pedidoPendenteParaPerfil(
    pedido,
    data.workflowEtapas,
    usuario.perfil,
    data.processosArquivados,
    usuario,
  )
}

function isRelacionadoPerfil(
  pedido: ReturnType<typeof loadAppData>['pedidos'][0],
  data: ReturnType<typeof loadAppData>,
  usuario: { perfil: UserRole; perfis?: UserRole[] },
): boolean {
  return pedidoRelacionadoParaPerfil(
    pedido,
    data.workflowEtapas,
    usuario.perfil,
    data.processosArquivados,
    usuario,
  )
}

async function resolveDataForSetor(
  usuarioId: string,
  options: { reload?: boolean } = {},
): Promise<{
  data: ReturnType<typeof loadAppData>
  usuario: User | null
}> {
  // Ações que alteram dados (`reload`) puxam a nuvem antes. Leituras (lista/detalhe) usam os dados
  // em memória: realtime/invalidations os mantêm atualizados e, como rede de segurança, uma
  // consulta barata de `updated_at` (no máx. a cada 15 s) só baixa tudo se outra estação gravou.
  let data: ReturnType<typeof loadAppData>
  if (options.reload) {
    data = await loadLatestAppData()
  } else {
    if (isCloudAppDataSync()) {
      try {
        await refreshAppDataIfRemoteChanged()
      } catch {
        // segue com a memória
      }
    }
    // Leitura sem clonar o AppData inteiro (somente leitura; ações usam reload)
    data = await loadFreshAppDataReadonly()
  }
  let usuario = data.usuarios.find((item) => item.id === usuarioId && item.ativo) ?? null

  if (!usuario && usuarioId.startsWith(DEMO_EXEMPLO_USER_PREFIX)) {
    await ensureDemoUserById(usuarioId)
    data = loadAppData()
    usuario = data.usuarios.find((item) => item.id === usuarioId && item.ativo) ?? null
  }

  // HNMD (Auditoria/Confecção/IMH): sessão Auth existe, mas o usuário pode não estar no AppData.
  if (!usuario || !PERFIS_SETOR.some((perfil) => userHasPerfil(usuario!, perfil))) {
    try {
      const { authService } = await import('@/services/authService')
      const session =
        authService.getOrdenadorUser() ||
        authService.getFinanceiroUser() ||
        null
      if (
        session &&
        session.id === usuarioId &&
        PERFIS_SETOR.some((perfil) => userHasPerfil(session, perfil))
      ) {
        const usuarios = Array.isArray(data.usuarios) ? data.usuarios : []
        const nextUser: User = {
          ...session,
          ativo: true,
          clinicaId: session.clinicaId ?? null,
        }
        data = {
          ...data,
          usuarios: [
            ...usuarios.filter((u) => u.id !== nextUser.id && u.login !== nextUser.login),
            nextUser,
          ],
        }
        saveAppData(data)
        usuario = nextUser
      }
    } catch {
      // segue com o que houver
    }
  }

  if (!usuario || !PERFIS_SETOR.some((perfil) => userHasPerfil(usuario!, perfil))) {
    return { data, usuario: null }
  }

  return { data, usuario }
}

async function persistSetorData(
  data: ReturnType<typeof loadAppData>,
  workflow?: { acao: WorkflowAcao; pedidoId: string; before: ReturnType<typeof loadAppData> },
): Promise<void> {
  // Otimista: aplica localmente; o servidor valida a mudança de etapa (perfil, etapa, rev) e,
  // se negar, o estado anterior é restaurado e o motivo é lançado como erro.
  saveAppData(data)
  if (workflow) {
    await confirmWorkflowOrRollback({ ...workflow, after: data })
  }
  if (isCloudAppDataSync()) {
    await flushSupabaseAppDataSync()
  }
}

export const ordenadorService = {
  async listPendentesAssinatura(usuarioId: string): Promise<PedidoComDetalhes[]> {
    await delay(null)
    const { data, usuario } = await resolveDataForSetor(usuarioId)
    if (!usuario) return []

    const ctx = getContext(data)
    return data.pedidos
      .filter((p) => isPendentePerfil(p, data, usuario))
      .map((p) => enrichPedidoCached(p, ctx))
      .filter((p): p is PedidoComDetalhes => p !== null)
      .sort((a, b) => new Date(b.dataSolicitacao).getTime() - new Date(a.dataSolicitacao).getTime())
  },

  /** Pendentes e já tratados pelo setor (abas Em andamento / Todas / Concluídas). */
  async listTimelines(usuarioId: string): Promise<PedidoComDetalhes[]> {
    await delay(null)
    const { data, usuario } = await resolveDataForSetor(usuarioId)
    if (!usuario) return []

    const ctx = getContext(data)
    return data.pedidos
      .filter((p) => isRelacionadoPerfil(p, data, usuario))
      .map((p) => enrichPedidoCached(p, ctx))
      .filter((p): p is PedidoComDetalhes => p !== null)
      .sort((a, b) => new Date(b.dataSolicitacao).getTime() - new Date(a.dataSolicitacao).getTime())
  },

  async getById(pedidoId: string, usuarioId: string): Promise<PedidoComDetalhes | null> {
    await delay(null)
    const { data, usuario } = await resolveDataForSetor(usuarioId)
    if (!usuario) return null

    const pedido = data.pedidos.find((p) => p.id === pedidoId)
    if (!pedido || !isRelacionadoPerfil(pedido, data, usuario)) return null
    return enrichPedidoCached(pedido, getContext(data))
  },

  async executarAcao(
    pedidoId: string,
    usuarioId: string,
    options?: {
      anotacoes?: string
      solempNumero?: string
      solempValor?: number
      assinanteNome?: string
      notaFiscalNumero?: string
      empenhoNumero?: string
      observacoes?: string
    },
  ): Promise<PedidoComDetalhes> {
    const { data: initialData, usuario } = await resolveDataForSetor(usuarioId, { reload: true })
    if (!usuario) throw new Error('Usuário não autorizado')
    let data = initialData

    const anotacoes = options?.anotacoes

    const pedidoAtual = data.pedidos.find((p) => p.id === pedidoId)
    if (!pedidoAtual) throw new Error('Pedido não encontrado')
    await ensurePedidoOnServer(pedidoId)
    const dadosAntes = loadAppData()

    // SOLEMP / NE: força a trilha da Confecção mesmo se Auditoria também estiver pendente
    // (fluxo paralelo — qualquer uma das duas pode ser a primeira).
    const forcarCadeiaSolemp =
      Boolean(options?.solempNumero) ||
      options?.solempValor != null ||
      Boolean(options?.notaFiscalNumero) ||
      Boolean(options?.empenhoNumero)
    const chavePendenteNatural = chavePendenteParaPerfil(
      pedidoAtual,
      data.workflowEtapas,
      usuario.perfil,
      data.processosArquivados,
      usuario,
    )
    let chavePendente = chavePendenteNatural
    if (
      forcarCadeiaSolemp &&
      (userHasPerfil(usuario, 'CONFECCAO_SOLEMP') || userHasPerfil(usuario, 'FINANCEIRO'))
    ) {
      // Envio com NF = Aguardando NE (não a Confecção, mesmo se ambas pendentes).
      if (
        options?.notaFiscalNumero?.trim() &&
        pedidoPendenteParaChave(
          pedidoAtual,
          data.workflowEtapas,
          'DIV_MAT_FINANCAS',
          data.processosArquivados,
        )
      ) {
        chavePendente = 'DIV_MAT_FINANCAS'
      } else {
        const chaveCadeia = (CHAVES_CONFECCAO_CADEIA as readonly string[]).find((chave) =>
          pedidoPendenteParaChave(
            pedidoAtual,
            data.workflowEtapas,
            chave,
            data.processosArquivados,
          ),
        )
        if (chaveCadeia) chavePendente = chaveCadeia
      }
    } else if (
      userHasPerfil(usuario, 'CONFECCAO_SOLEMP') &&
      !userHasPerfil(usuario, 'AUDITORIA') &&
      pedidoPendenteParaChave(
        pedidoAtual,
        data.workflowEtapas,
        'DIV_MAT_CONFECCAO_SOLEMP',
        data.processosArquivados,
      )
    ) {
      chavePendente = 'DIV_MAT_CONFECCAO_SOLEMP'
    }

    const usaCadeiaSolemp =
      Boolean(chavePendente) &&
      (CHAVES_CONFECCAO_CADEIA as readonly string[]).includes(chavePendente!) &&
      (userHasPerfil(usuario, 'CONFECCAO_SOLEMP') || userHasPerfil(usuario, 'FINANCEIRO'))

    const chaveGate =
      chavePendente ??
      (usaCadeiaSolemp ? null : PERFIL_PARA_CHAVE_ETAPA[usuario.perfil]) ??
      null
    if (chaveGate === 'DIV_MAT_EMPENHADO') {
      throw new Error(
        'Empenhado não encaminha planilha: ele já fica concluído ao enviar em Aguardando NE.',
      )
    }

    if (
      chaveGate &&
      (chaveGate === 'DIV_MAT_AUDITORIA' ||
        chaveGate === 'DIV_MAT_CONTABILIDADE_IMH' ||
        chaveGate === 'DIV_MAT_CONFECCAO_SOLEMP' ||
        chaveGate === 'DIV_MAT_FINANCAS') &&
      !pedidoPlanilhaEnvioService.foiRecebidaNoSetor(pedidoId, chaveGate)
    ) {
      throw new Error(
        'Receba a planilha antes de enviar. Clique em Receber Planilha primeiro.',
      )
    }

    let comentarioParaSalvar: {
      texto: string
      etapaChave: string
      etapaNome: string
    } | null = null

    if (usaCadeiaSolemp) {
      const notasCadeia = (options?.observacoes ?? options?.anotacoes)?.trim()
      if (notasCadeia && chavePendente) {
        const etapaCadeia = data.workflowEtapas.find((e) => e.chave === chavePendente)
        comentarioParaSalvar = {
          texto: notasCadeia,
          etapaChave: chavePendente,
          etapaNome: etapaCadeia?.nome ?? chavePendente,
        }
      }
      data = assinarSolempForPedido(data, pedidoId, usuario, {
        numero: options?.solempNumero,
        valor: options?.solempValor,
        assinanteNome: options?.assinanteNome,
        notaFiscalNumero: options?.notaFiscalNumero,
        empenhoNumero: options?.empenhoNumero,
        observacoes: options?.observacoes ?? options?.anotacoes,
      })
    } else {
      const chave = chavePendente ?? PERFIL_PARA_CHAVE_ETAPA[usuario.perfil]
      if (!chave) throw new Error('Perfil sem etapa associada')

      if (
        !pedidoPendenteParaChave(
          pedidoAtual,
          data.workflowEtapas,
          chave,
          data.processosArquivados,
        )
      ) {
        throw new Error('Nenhuma etapa ativa para o seu perfil')
      }

      const etapa = data.workflowEtapas.find((item) => item.chave === chave)
      if (!etapa) throw new Error('Etapa do workflow não encontrada')

      const notas = anotacoes?.trim()
      let observacao: string
      if (chave === 'DIV_MAT_AUDITORIA') {
        observacao = notas
          ? `Auditoria concluída por ${usuario.nome}. Planilha enviada para IMH (Confecção de Solemp segue em paralelo). Comentários: ${notas}`
          : `Auditoria concluída por ${usuario.nome}. Planilha enviada para IMH (Confecção de Solemp segue em paralelo).`
      } else if (chave === 'DIV_MAT_CONTABILIDADE_IMH') {
        observacao = notas
          ? `IMH concluída por ${usuario.nome}. Itens conferidos e confirmados como corretos. Comentários: ${notas}`
          : `IMH concluída por ${usuario.nome}. Itens conferidos e confirmados como corretos. Etapa finalizada.`
      } else {
        observacao = notas
          ? `${etapa.nome} concluída por ${usuario.nome}. Comentários: ${notas}`
          : `${etapa.nome} concluída por ${usuario.nome}.`
      }

      if (notas) {
        comentarioParaSalvar = {
          texto: notas,
          etapaChave: chave,
          etapaNome: etapa.nome,
        }
      }

      data = advancePedidoEtapa(data, pedidoId, usuario, observacao, etapa.id)
    }

    await persistSetorData(data, { acao: 'avancar', pedidoId, before: dadosAntes })

    // Depois do avanço: comentário cumulativo + encaminhamento (não sobrescrever o pedido).
    if (comentarioParaSalvar) {
      pedidoPlanilhaEnvioService.addComentario(pedidoId, {
        texto: comentarioParaSalvar.texto,
        responsavelId: usuario.id,
        responsavelNome: usuario.nome,
        etapaChave: comentarioParaSalvar.etapaChave,
        etapaNome: comentarioParaSalvar.etapaNome,
      })
    }
    if (!usaCadeiaSolemp) {
      const chaveFinal = chavePendente ?? PERFIL_PARA_CHAVE_ETAPA[usuario.perfil]
      if (chaveFinal === 'DIV_MAT_AUDITORIA') {
        pedidoPlanilhaEnvioService.markEncaminhadaImh(pedidoId)
      }
    }
    if (
      (comentarioParaSalvar ||
        (!usaCadeiaSolemp &&
          (chavePendente ?? PERFIL_PARA_CHAVE_ETAPA[usuario.perfil]) ===
            'DIV_MAT_AUDITORIA')) &&
      isCloudAppDataSync()
    ) {
      await flushSupabaseAppDataSync()
    }

    const dataFinal = loadAppData()
    const pedido = dataFinal.pedidos.find((p) => p.id === pedidoId)!
    const enriched = enrichPedido(pedido, getContext(dataFinal))
    if (!enriched) throw new Error('Erro ao atualizar pedido')
    return enriched
  },

  async devolverPlanilha(
    pedidoId: string,
    usuarioId: string,
    destino: DestinoDevolucaoPlanilha,
    justificativa: string,
  ): Promise<PedidoComDetalhes> {
    const { data: initialData, usuario } = await resolveDataForSetor(usuarioId, { reload: true })
    if (!usuario) throw new Error('Usuário não autorizado')
    await ensurePedidoOnServer(pedidoId)
    const dadosAntes = loadAppData()

    const data = devolverPlanilhaParaDestino(
      initialData,
      pedidoId,
      destino,
      usuario,
      justificativa,
    )
    await persistSetorData(data, { acao: 'devolver', pedidoId, before: dadosAntes })

    const pedido = data.pedidos.find((p) => p.id === pedidoId)
    if (!pedido) throw new Error('Pedido não encontrado')
    const enriched = enrichPedido(pedido, getContext(data))
    if (!enriched) throw new Error('Erro ao devolver planilha')
    return enriched
  },

  /** @deprecated use executarAcao */
  async assinarSolemp(pedidoId: string, usuarioId: string): Promise<PedidoComDetalhes> {
    return this.executarAcao(pedidoId, usuarioId)
  },
}
