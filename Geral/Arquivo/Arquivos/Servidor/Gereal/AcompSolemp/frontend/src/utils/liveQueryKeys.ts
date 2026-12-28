/**
 * Mapa "campo do AppData que mudou" → query keys do React Query a invalidar.
 * Evita invalidar ~30 queries a cada atualização remota.
 */

/** Todas as query keys "vivas" (usado quando não se sabe o que mudou). */
export const ALL_LIVE_QUERY_KEYS = [
  'notifications',
  'pedidos',
  'pedido',
  'dashboard',
  'clinica-pedidos',
  'clinica-pedido',
  'ordenador-pedidos',
  'ordenador-pedido',
  'financeiro-pedidos',
  'financeiro-pedido',
  'financeiro-aguardando-empenho',
  'historico',
  'demo-pedidos',
  'demo-pedido',
  'demo-historico',
  'demo-workflow-etapas',
  'reversoes',
  'consumo-planilha',
  'processos-arquivados',
  'chat-unread',
  'chat-threads',
  'chat-messages',
  'usuarios',
  'clinicas',
] as const

const PEDIDO_KEYS = [
  'pedidos',
  'pedido',
  'dashboard',
  'clinica-pedidos',
  'clinica-pedido',
  'ordenador-pedidos',
  'ordenador-pedido',
  'financeiro-pedidos',
  'financeiro-pedido',
  'financeiro-aguardando-empenho',
  'historico',
  'demo-pedidos',
  'demo-pedido',
  'demo-historico',
  'demo-workflow-etapas',
  'reversoes',
  'processos-arquivados',
  'notifications',
] as const

const CHAT_KEYS = ['chat-unread', 'chat-threads', 'chat-messages'] as const

const FIELD_KEYS: Record<string, readonly string[]> = {
  pedidos: PEDIDO_KEYS,
  pedidoPlanilhaEnvio: PEDIDO_KEYS,
  arquivos: PEDIDO_KEYS,
  planilhaAnexosPorPedido: PEDIDO_KEYS,
  historico: PEDIDO_KEYS,
  reversoes: PEDIDO_KEYS,
  processosArquivados: PEDIDO_KEYS,
  solemp: PEDIDO_KEYS,
  notasFiscais: PEDIDO_KEYS,
  auditoria: PEDIDO_KEYS,
  pedidosExcluidosIds: PEDIDO_KEYS,
  workflowEtapas: PEDIDO_KEYS,
  planilhasLivres: [...PEDIDO_KEYS, 'consumo-planilha'],
  consumoPlanilha: ['consumo-planilha'],
  notificacoes: ['notifications'],
  chatMensagens: CHAT_KEYS,
  usuarios: ['usuarios', ...CHAT_KEYS, ...PEDIDO_KEYS],
  clinicas: ['clinicas', ...PEDIDO_KEYS],
}

/** Campos que não alimentam nenhuma lista/tela (não invalidam nada). */
const IGNORED_FIELDS = new Set(['syncMeta', '_version', 'tenantMeta', 'credenciais'])

/**
 * Query keys afetadas por uma mudança. `undefined` (desconhecido) ou campo não mapeado
 * → invalida tudo (comportamento seguro).
 */
export function queryKeysForChangedFields(changedFields?: readonly string[]): string[] {
  if (!changedFields) return [...ALL_LIVE_QUERY_KEYS]
  const keys = new Set<string>()
  for (const field of changedFields) {
    if (IGNORED_FIELDS.has(field)) continue
    const mapped = FIELD_KEYS[field]
    if (!mapped) return [...ALL_LIVE_QUERY_KEYS]
    for (const key of mapped) keys.add(key)
  }
  return [...keys]
}
