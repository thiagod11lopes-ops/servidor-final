import type {
  AppData,
  ChatMessage,
  Clinica,
  Empresa,
  HistoricoEvento,
  Material,
  NotaFiscal,
  Notification,
  PedidoAuditoriaEvento,
  ProcessoArquivado,
  ReversaoTimeline,
  Solemp,
  User,
  WorkflowEtapa,
} from '@/types'
import type { MedicamentoPrecoRow } from '@/utils/medicamentosPrecos'
import type { AppDataSnapshot } from '@/data/persistence/types'
import { deserializeAppData } from '@/data/persistence/types'
import { mergePedidosFromNormalized } from '@/data/persistence/normalized/pedidosSync'
import { mergeAnexosFromNormalized } from '@/data/persistence/normalized/anexosSync'
import { mergeSimpleArrayFromNormalized } from '@/data/persistence/normalized/simpleArraySync'
import { mergePlanilhasLivresFromNormalized } from '@/data/persistence/normalized/planilhasLivresSync'
import { mergeConsumoPlanilhaFromNormalized } from '@/data/persistence/normalized/consumoPlanilhaSync'
import { mergeAppKvFromNormalized } from '@/data/persistence/normalized/appKvSync'

/** Deserializa o blob e mescla domínios normalizados com leitura ativa (em paralelo). */
export async function hydrateAppDataFromCloudSnapshot(
  snapshot: AppDataSnapshot,
): Promise<AppData> {
  const base = deserializeAppData(snapshot)

  const [
    pedidosData,
    anexosData,
    planilhasData,
    consumoData,
    kvData,
    historicoData,
    chatData,
    reversoesData,
    notificacoesData,
    arquivadosData,
    clinicasData,
    empresasData,
    materiaisData,
    usuariosData,
    workflowData,
    solempData,
    notasData,
    auditoriaData,
    medicamentosData,
  ] = await Promise.all([
    mergePedidosFromNormalized(base),
    mergeAnexosFromNormalized(base),
    mergePlanilhasLivresFromNormalized(base),
    mergeConsumoPlanilhaFromNormalized(base),
    mergeAppKvFromNormalized(base),
    mergeSimpleArrayFromNormalized<HistoricoEvento>(
      'historico',
      'pedido_historico',
      base,
      'historico',
    ),
    mergeSimpleArrayFromNormalized<ChatMessage>('chat', 'chat_mensagens', base, 'chatMensagens'),
    mergeSimpleArrayFromNormalized<ReversaoTimeline>('reversoes', 'reversoes', base, 'reversoes'),
    mergeSimpleArrayFromNormalized<Notification>(
      'notificacoes',
      'notificacoes',
      base,
      'notificacoes',
    ),
    mergeSimpleArrayFromNormalized<ProcessoArquivado>(
      'arquivados',
      'processos_arquivados',
      base,
      'processosArquivados',
    ),
    mergeSimpleArrayFromNormalized<Clinica>('cadastros', 'clinicas', base, 'clinicas'),
    mergeSimpleArrayFromNormalized<Empresa>('cadastros', 'empresas', base, 'empresas'),
    mergeSimpleArrayFromNormalized<Material>('cadastros', 'materiais', base, 'materiais'),
    mergeSimpleArrayFromNormalized<User>('cadastros', 'usuarios', base, 'usuarios'),
    mergeSimpleArrayFromNormalized<WorkflowEtapa>(
      'config',
      'workflow_etapas',
      base,
      'workflowEtapas',
    ),
    mergeSimpleArrayFromNormalized<Solemp>('auxiliares', 'solemp', base, 'solemp'),
    mergeSimpleArrayFromNormalized<NotaFiscal>('auxiliares', 'notas_fiscais', base, 'notasFiscais'),
    mergeSimpleArrayFromNormalized<PedidoAuditoriaEvento>(
      'auditoria',
      'auditoria',
      base,
      'auditoria',
    ),
    mergeSimpleArrayFromNormalized<MedicamentoPrecoRow>(
      'medicamentos',
      'medicamentos_precos',
      base,
      'medicamentosPrecos',
    ),
  ])

  return {
    ...base,
    pedidos: pedidosData.pedidos,
    pedidoPlanilhaEnvio: pedidosData.pedidoPlanilhaEnvio ?? base.pedidoPlanilhaEnvio,
    arquivos: anexosData.arquivos,
    planilhaAnexosPorPedido: anexosData.planilhaAnexosPorPedido ?? base.planilhaAnexosPorPedido,
    planilhasLivres: planilhasData.planilhasLivres ?? base.planilhasLivres,
    consumoPlanilha: consumoData.consumoPlanilha ?? base.consumoPlanilha,
    credenciais: kvData.credenciais ?? base.credenciais,
    pedidosExcluidosIds: kvData.pedidosExcluidosIds ?? base.pedidosExcluidosIds,
    tenantMeta: kvData.tenantMeta ?? base.tenantMeta,
    historico: historicoData.historico,
    chatMensagens: chatData.chatMensagens,
    reversoes: reversoesData.reversoes,
    notificacoes: notificacoesData.notificacoes,
    processosArquivados: arquivadosData.processosArquivados,
    clinicas: clinicasData.clinicas,
    empresas: empresasData.empresas,
    materiais: materiaisData.materiais,
    usuarios: usuariosData.usuarios,
    workflowEtapas: workflowData.workflowEtapas,
    solemp: solempData.solemp,
    notasFiscais: notasData.notasFiscais,
    auditoria: auditoriaData.auditoria,
    medicamentosPrecos: medicamentosData.medicamentosPrecos,
  }
}
