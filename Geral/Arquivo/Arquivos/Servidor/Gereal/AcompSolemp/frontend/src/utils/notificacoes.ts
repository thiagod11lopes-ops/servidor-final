import type { AppData, Notification, NotificationType } from '@/types'

export const TIPOS_NOTIFICACAO_REVERSAO: NotificationType[] = ['REVERSAO_TIMELINE']

/** Notificações da fila de Timelines do setor (ex.: IMH). */
export const TIPOS_NOTIFICACAO_TIMELINE_SETOR: NotificationType[] = [
  'ETAPA_PENDENTE',
  'PLANILHA_DEVOLVIDA',
  'PLANILHA_CORRIGIDA_REENVIADA',
  'PRAZO_CORRECAO_VENCIDO',
  'VENCENDO',
  'ATRASADO',
]

export {
  TIPOS_NOTIFICACAO_ESTOQUE_PME,
  filtrarNotificacoesEstoquePorClinica,
} from '@/utils/estoqueMedicamentoAlertas'

/**
 * O gestor só acompanha reversão, a entrada em aguardando empenho
 * e a saída desse estado quando o processo é empenhado e finalizado.
 */
export function notificacaoVisivelParaGestor(n: Notification): boolean {
  if (n.tipo === 'REVERSAO_TIMELINE') return true
  if (n.tipo === 'PAGAMENTO_REALIZADO') return true
  if (n.tipo !== 'ETAPA_PENDENTE' || n.perfilDestino != null) return false
  const titulo = n.titulo ?? ''
  return titulo.startsWith('Aguardando Empenhar') || titulo.startsWith('Fluxo finalizado')
}

export function notificacaoPertenceAosTipos(
  n: Notification,
  tipos?: NotificationType[],
  excludeTipos?: NotificationType[],
): boolean {
  if (tipos && tipos.length > 0 && !tipos.includes(n.tipo)) return false
  if (excludeTipos && excludeTipos.length > 0 && excludeTipos.includes(n.tipo)) return false
  return true
}

/** Marca como lidas as notificações de reversão ligadas a uma devolução/etapa. */
export function marcarNotificacoesReversaoComoLidas(
  data: Pick<AppData, 'notificacoes'>,
  reversaoId: string,
): void {
  data.notificacoes.forEach((n) => {
    if (n.tipo === 'REVERSAO_TIMELINE' && n.reversaoId === reversaoId) {
      n.lida = true
    }
  })
}
