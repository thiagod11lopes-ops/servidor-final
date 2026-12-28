import type { AppData } from '@/types'
import {
  isNormalizedStripFromBlobEnabled,
  type NormalizedDomain,
} from '@/config/normalizedDataFlags'

/**
 * Mantém as listas locais dos domínios que o blob não carrega (stripados). Usado quando a
 * reidratação das tabelas falha, para não esvaziar pedidos, cadastros, chat etc.
 */
export function keepLocalNormalizedDomains(
  remote: AppData,
  local: AppData,
  isStripped: (domain: NormalizedDomain) => boolean = isNormalizedStripFromBlobEnabled,
): AppData {
  const next: AppData = { ...remote }
  if (isStripped('pedidos')) {
    next.pedidos = local.pedidos
    next.pedidoPlanilhaEnvio = local.pedidoPlanilhaEnvio
  }
  if (isStripped('anexos')) {
    next.arquivos = local.arquivos
    next.planilhaAnexosPorPedido = local.planilhaAnexosPorPedido
  }
  if (isStripped('historico')) next.historico = local.historico
  if (isStripped('chat')) next.chatMensagens = local.chatMensagens
  if (isStripped('reversoes')) next.reversoes = local.reversoes
  if (isStripped('notificacoes')) next.notificacoes = local.notificacoes
  if (isStripped('arquivados')) next.processosArquivados = local.processosArquivados
  if (isStripped('cadastros')) {
    next.clinicas = local.clinicas
    next.empresas = local.empresas
    next.materiais = local.materiais
    next.usuarios = local.usuarios
  }
  if (isStripped('config')) next.workflowEtapas = local.workflowEtapas
  if (isStripped('auxiliares')) {
    next.solemp = local.solemp
    next.notasFiscais = local.notasFiscais
  }
  if (isStripped('auditoria')) next.auditoria = local.auditoria
  if (isStripped('medicamentos')) next.medicamentosPrecos = local.medicamentosPrecos
  if (isStripped('consumo')) next.consumoPlanilha = local.consumoPlanilha
  return next
}

/**
 * Remove do payload de `app_state` os domínios já normalizados (Fase 9).
 * A hidratação reconstrói esses campos a partir das tabelas.
 */
export function stripNormalizedDomainsFromAppData(data: AppData): AppData {
  const next: AppData = { ...data }

  if (isNormalizedStripFromBlobEnabled('pedidos')) {
    next.pedidos = []
    next.pedidoPlanilhaEnvio = {}
  }
  if (isNormalizedStripFromBlobEnabled('anexos')) {
    next.arquivos = []
    next.planilhaAnexosPorPedido = {}
  }
  if (isNormalizedStripFromBlobEnabled('historico')) {
    next.historico = []
  }
  if (isNormalizedStripFromBlobEnabled('chat')) {
    next.chatMensagens = []
  }
  if (isNormalizedStripFromBlobEnabled('reversoes')) {
    next.reversoes = []
  }
  if (isNormalizedStripFromBlobEnabled('notificacoes')) {
    next.notificacoes = []
  }
  if (isNormalizedStripFromBlobEnabled('arquivados')) {
    next.processosArquivados = []
  }
  if (isNormalizedStripFromBlobEnabled('cadastros')) {
    next.clinicas = []
    next.empresas = []
    next.materiais = []
    next.usuarios = []
  }
  if (isNormalizedStripFromBlobEnabled('config')) {
    next.workflowEtapas = []
  }
  if (isNormalizedStripFromBlobEnabled('auxiliares')) {
    next.solemp = []
    next.notasFiscais = []
  }
  if (isNormalizedStripFromBlobEnabled('auditoria')) {
    next.auditoria = []
  }
  if (isNormalizedStripFromBlobEnabled('medicamentos')) {
    next.medicamentosPrecos = []
  }
  if (isNormalizedStripFromBlobEnabled('consumo')) {
    next.consumoPlanilha = {}
  }

  return next
}
