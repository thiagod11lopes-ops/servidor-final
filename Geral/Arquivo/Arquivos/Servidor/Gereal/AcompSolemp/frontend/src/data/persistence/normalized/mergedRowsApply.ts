import type { AppData } from '@/types'

/** Tabela normalizada → campo do AppData (linhas por `id`; pedido_planilha_envio é mapa por pedido). */
const TABLE_FIELD: Record<string, keyof AppData> = {
  pedidos: 'pedidos',
  pedido_planilha_envio: 'pedidoPlanilhaEnvio',
  pedido_historico: 'historico',
  chat_mensagens: 'chatMensagens',
  reversoes: 'reversoes',
  notificacoes: 'notificacoes',
  processos_arquivados: 'processosArquivados',
  clinicas: 'clinicas',
  empresas: 'empresas',
  materiais: 'materiais',
  usuarios: 'usuarios',
  workflow_etapas: 'workflowEtapas',
  solemp: 'solemp',
  notas_fiscais: 'notasFiscais',
  auditoria: 'auditoria',
  medicamentos_precos: 'medicamentosPrecos',
}

/** Aplica ao AppData uma cópia com as linhas mescladas/adotadas (função pura, testável). */
export function applyMergedRowsToData(
  data: AppData,
  table: string,
  rows: ReadonlyMap<string, unknown>,
): AppData | null {
  const field = TABLE_FIELD[table]
  if (!field || rows.size === 0) return null

  if (table === 'pedido_planilha_envio') {
    const next: Record<string, unknown> = { ...(data.pedidoPlanilhaEnvio ?? {}) }
    for (const [id, row] of rows) next[id] = row
    return { ...data, pedidoPlanilhaEnvio: next as AppData['pedidoPlanilhaEnvio'] }
  }

  const list = [...(((data[field] as unknown) as Array<{ id: string }> | undefined) ?? [])]
  const indexById = new Map(list.map((item, index) => [item?.id, index]))
  for (const [id, row] of rows) {
    const index = indexById.get(id)
    if (index === undefined) list.push(row as { id: string })
    else list[index] = row as { id: string }
  }
  return { ...data, [field]: list } as AppData
}

/**
 * Traz para o estado local o que o merge/adoção resolveu (outra estação mexeu no mesmo registro).
 * As linhas já estão confirmadas no servidor: a gravação seguinte as ignora (iguais à base).
 */
export async function applyMergedRows(
  table: string,
  rows: ReadonlyMap<string, unknown>,
): Promise<void> {
  if (rows.size === 0 || !TABLE_FIELD[table]) return
  try {
    const { loadAppData, saveAppData } = await import('@/mocks/seed')
    const next = applyMergedRowsToData(loadAppData(), table, rows)
    if (next) saveAppData(next)
  } catch (error) {
    console.warn('[AcompOPMS] Falha ao aplicar registros mesclados no estado local:', error)
  }
}
