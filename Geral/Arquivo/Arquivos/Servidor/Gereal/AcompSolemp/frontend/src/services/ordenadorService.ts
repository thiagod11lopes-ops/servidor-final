import type { PedidoComDetalhes, User, UserRole } from '@/types'
import { useCloudAppDataSync } from '@/config/dataSource'
import { flushSupabaseAppDataSync } from '@/data/persistence/supabaseSync'
import {
  DEMO_EXEMPLO_USER_PREFIX,
  ensureDemoUserById,
} from '@/services/demoCadastrosService'
import { applyRemoteAppData, delay, loadAppData, loadLatestAppData, saveAppData } from '@/mocks/seed'
import { getSupabaseClient } from '@/supabase/client'
import { getTenantId } from '@/services/tenantService'
import type { Pedido } from '@/types'
import { enrichPedido } from '@/utils/workflow'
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

const CONFLITO_PEDIDO =
  'O pedido foi alterado por outra pessoa. Recarregue e tente de novo.'

async function alinharPedidoAoServidor(): Promise<void> {
  if (!useCloudAppDataSync()) return
  // Conflito: a outra estação já gravou. A janela local não pode manter a etapa antiga.
  const { refreshAppDataFromCloud } = await import('@/data/persistence/supabaseSync')
  const remote = await refreshAppDataFromCloud()
  if (remote) applyRemoteAppData(remote)
  else await loadLatestAppData()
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

async function resolveDataForSetor(usuarioId: string): Promise<{
  data: ReturnType<typeof loadAppData>
  usuario: User | null
}> {
  // Sempre puxa a nuvem: o envio da clínica ocorre em outra sessão/aba.
  let data = await loadLatestAppData()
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

async function persistSetorData(data: ReturnType<typeof loadAppData>): Promise<void> {
  saveAppData(data)
  if (useCloudAppDataSync()) {
    await flushSupabaseAppDataSync()
  }
}

function newRows<T extends { id: string; pedidoId?: string | null }>(
  before: T[] | undefined,
  after: T[] | undefined,
  pedidoId: string,
): T[] {
  const known = new Set((before ?? []).map((row) => row.id))
  return (after ?? []).filter(
    (row) => row?.id && !known.has(row.id) && row.pedidoId === pedidoId,
  )
}

/** O setor só muda etapa pela rotina de fluxo; o flush comum não grava essa mudança. */
async function persistAvancoSetorNoServidor(
  pedidoId: string,
  revEsperada: number | null,
  data: ReturnType<typeof loadAppData>,
  antes: {
    historico: ReturnType<typeof loadAppData>['historico']
    notificacoes: ReturnType<typeof loadAppData>['notificacoes']
    auditoria: ReturnType<typeof loadAppData>['auditoria']
  },
): Promise<void> {
  if (!useCloudAppDataSync()) return
  const tenantId = getTenantId()
  if (!tenantId) throw new Error('Hospital não identificado.')
  const pedidoNovo = data.pedidos.find((item) => item.id === pedidoId)
  if (!pedidoNovo) throw new Error('Pedido não encontrado')
  const client = getSupabaseClient()
  const { data: rpcData, error } = await client.rpc('advance_pedido_etapa', {
    p_tenant_id: tenantId,
    p_pedido_id: pedidoId,
    p_rev_esperada: revEsperada,
    p_payload: {
      acao: 'avancar',
      pedido: pedidoNovo,
      historico: newRows(antes.historico, data.historico, pedidoId),
      notificacoes: newRows(antes.notificacoes, data.notificacoes, pedidoId),
      auditoria: newRows(antes.auditoria, data.auditoria, pedidoId),
    },
  })
  if (error) throw new Error(error.message)
  const row = (Array.isArray(rpcData) ? rpcData[0] : rpcData) as
    | { result_status?: string; result_message?: string | null }
    | null
  if (!row?.result_status || row.result_status !== 'ok') {
    await alinharPedidoAoServidor()
    if (row?.result_status === 'conflict') {
      throw new Error(row.result_message || CONFLITO_PEDIDO)
    }
    throw new Error(row?.result_message || 'O servidor não permitiu enviar esta planilha.')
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
      .map((p) => enrichPedido(p, ctx))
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
      .map((p) => enrichPedido(p, ctx))
      .filter((p): p is PedidoComDetalhes => p !== null)
      .sort((a, b) => new Date(b.dataSolicitacao).getTime() - new Date(a.dataSolicitacao).getTime())
  },

  async getById(pedidoId: string, usuarioId: string): Promise<PedidoComDetalhes | null> {
    await delay(null)
    const { data, usuario } = await resolveDataForSetor(usuarioId)
    if (!usuario) return null

    const pedido = data.pedidos.find((p) => p.id === pedidoId)
    if (!pedido || !isRelacionadoPerfil(pedido, data, usuario)) return null
    return enrichPedido(pedido, getContext(data))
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
    await delay(null, 500)
    const { data: initialData, usuario } = await resolveDataForSetor(usuarioId)
    if (!usuario) throw new Error('Usuário não autorizado')
    let data = initialData
    let revEsperada: number | null = null
    if (useCloudAppDataSync()) {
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
      if (!atual?.data) throw new Error('Pedido não encontrado no servidor.')
      revEsperada = atual.rev
      const pedidoServidor = atual.data as Pedido
      data = {
        ...initialData,
        pedidos: initialData.pedidos.some((item) => item.id === pedidoId)
          ? initialData.pedidos.map((item) => (item.id === pedidoId ? pedidoServidor : item))
          : [...initialData.pedidos, pedidoServidor],
      }
    }

    const anotacoes = options?.anotacoes

    const pedidoAtual = data.pedidos.find((p) => p.id === pedidoId)
    if (!pedidoAtual) throw new Error('Pedido não encontrado')

    // SOLEMP / NE: força a trilha da Confecção mesmo se Auditoria também estiver pendente
    // (fluxo paralelo — qualquer uma das duas pode ser a primeira).
    const forcarCadeiaSolemp =
      Boolean(options?.solempNumero) ||
      options?.solempValor != null ||
      Boolean(options?.notaFiscalNumero) ||
      Boolean(options?.empenhoNumero)

    // A etapa desta tela já saiu do servidor: outra estação concluiu.
    // Sem isso, o envio da Confecção cai na etapa seguinte (Aguardando NE)
    // e a segunda estação vê o erro de recebimento em vez do conflito.
    const etapaDaAcao = options?.notaFiscalNumero?.trim()
      ? 'DIV_MAT_FINANCAS'
      : options?.empenhoNumero?.trim()
        ? 'DIV_MAT_EMPENHADO'
        : options?.solempNumero || options?.solempValor != null
          ? 'DIV_MAT_CONFECCAO_SOLEMP'
          : null
    if (
      useCloudAppDataSync() &&
      etapaDaAcao &&
      !pedidoPendenteParaChave(
        pedidoAtual,
        data.workflowEtapas,
        etapaDaAcao,
        data.processosArquivados,
      )
    ) {
      await alinharPedidoAoServidor()
      throw new Error(CONFLITO_PEDIDO)
    }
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

    // O pedido já lido do servidor não tem mais etapa deste setor: outra estação concluiu.
    // Isso precisa vir antes do gate de recebimento, senão a segunda estação vê outro erro.
    if (!chavePendente && useCloudAppDataSync()) {
      await alinharPedidoAoServidor()
      throw new Error(CONFLITO_PEDIDO)
    }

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

    const historicoAntes = [...(data.historico ?? [])]
    const notificacoesAntes = [...(data.notificacoes ?? [])]
    const auditoriaAntes = [...(data.auditoria ?? [])]

    if (usaCadeiaSolemp) {
      if (
        !chavePendente ||
        !pedidoPendenteParaChave(
          pedidoAtual,
          data.workflowEtapas,
          chavePendente,
          data.processosArquivados,
        )
      ) {
        if (useCloudAppDataSync()) {
          await alinharPedidoAoServidor()
          throw new Error(CONFLITO_PEDIDO)
        }
        throw new Error('Nenhuma etapa ativa para o seu perfil')
      }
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
        if (useCloudAppDataSync()) {
          await alinharPedidoAoServidor()
          throw new Error(CONFLITO_PEDIDO)
        }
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

    try {
      await persistAvancoSetorNoServidor(pedidoId, revEsperada, data, {
        historico: historicoAntes,
        notificacoes: notificacoesAntes,
        auditoria: auditoriaAntes,
      })
    } catch (error) {
      await alinharPedidoAoServidor()
      throw error
    }

    await persistSetorData(data)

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
      useCloudAppDataSync()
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
    await delay(null, 400)
    const { data: initialData, usuario } = await resolveDataForSetor(usuarioId)
    if (!usuario) throw new Error('Usuário não autorizado')

    let dataBase = initialData
    let revEsperada: number | null = null
    if (useCloudAppDataSync()) {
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
      if (!atual?.data) throw new Error('Pedido não encontrado no servidor.')
      revEsperada = atual.rev
      const pedidoServidor = atual.data as Pedido
      dataBase = {
        ...initialData,
        pedidos: initialData.pedidos.some((item) => item.id === pedidoId)
          ? initialData.pedidos.map((item) => (item.id === pedidoId ? pedidoServidor : item))
          : [...initialData.pedidos, pedidoServidor],
      }
    }

    const antes = structuredClone(dataBase)
    const reversoesAntes = [...(antes.reversoes ?? [])]
    const historicoAntes = [...(antes.historico ?? [])]
    const notificacoesAntes = [...(antes.notificacoes ?? [])]
    const auditoriaAntes = [...(antes.auditoria ?? [])]
    const data = devolverPlanilhaParaDestino(
      antes,
      pedidoId,
      destino,
      usuario,
      justificativa,
    )

    if (useCloudAppDataSync()) {
      const tenantId = getTenantId()
      if (!tenantId) throw new Error('Hospital não identificado.')
      const pedidoNovo = data.pedidos.find((item) => item.id === pedidoId)
      if (!pedidoNovo) throw new Error('Pedido não encontrado')
      const reversoes = newRows(reversoesAntes, data.reversoes, pedidoId)
      const client = getSupabaseClient()
      const { data: rpcData, error } = await client.rpc('advance_pedido_etapa', {
        p_tenant_id: tenantId,
        p_pedido_id: pedidoId,
        p_rev_esperada: revEsperada,
        p_payload: {
          acao: 'devolver',
          pedido: pedidoNovo,
          historico: newRows(historicoAntes, data.historico, pedidoId),
          notificacoes: newRows(notificacoesAntes, data.notificacoes, pedidoId),
          auditoria: newRows(auditoriaAntes, data.auditoria, pedidoId),
          reversao: reversoes[reversoes.length - 1],
        },
      })
      if (error) throw new Error(error.message)
      const row = (Array.isArray(rpcData) ? rpcData[0] : rpcData) as
        | { result_status?: string; result_message?: string | null }
        | null
      if (!row?.result_status || row.result_status !== 'ok') {
        await alinharPedidoAoServidor()
        if (row?.result_status === 'conflict') {
          throw new Error(row.result_message || CONFLITO_PEDIDO)
        }
        throw new Error(row?.result_message || 'O servidor não permitiu devolver esta planilha.')
      }
    }

    await persistSetorData(data)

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
