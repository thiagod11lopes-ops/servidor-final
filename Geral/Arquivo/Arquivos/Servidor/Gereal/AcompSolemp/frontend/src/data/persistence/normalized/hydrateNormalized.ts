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
import { aplicarExclusoesIndividuais } from '@/utils/exclusaoIndividual'
import { mergePedidosFromNormalized } from '@/data/persistence/normalized/pedidosSync'
import { mergeAnexosFromNormalized } from '@/data/persistence/normalized/anexosSync'
import { mergeSimpleArrayFromNormalized } from '@/data/persistence/normalized/simpleArraySync'
import { mergePlanilhasLivresFromNormalized } from '@/data/persistence/normalized/planilhasLivresSync'
import { mergeConsumoPlanilhaFromNormalized } from '@/data/persistence/normalized/consumoPlanilhaSync'
import { mergeAppKvFromNormalized } from '@/data/persistence/normalized/appKvSync'

export interface HydrateOptions {
  /**
   * Hidrata só estes domínios ('pedidos', 'anexos', 'planilhas', 'consumo', 'kv', 'historico',
   * 'chat', 'reversoes', 'notificacoes', 'arquivados', 'cadastros', 'config', 'auxiliares',
   * 'auditoria', 'medicamentos'); os demais vêm de `local`, sem leitura no servidor.
   * Ausente = todos.
   */
  onlyDomains?: ReadonlySet<string>
  /** Estado em memória usado para os domínios não hidratados. */
  local?: AppData
}

/** Deserializa o blob e mescla domínios normalizados com leitura ativa (em paralelo). */
export async function hydrateAppDataFromCloudSnapshot(
  snapshot: AppDataSnapshot,
  options: HydrateOptions = {},
): Promise<AppData> {
  const base = deserializeAppData(snapshot)
  const { onlyDomains, local } = options
  const partial = Boolean(onlyDomains && local)
  /** Domínio fora da lista: sem leitura de rede, o resultado é o estado local. */
  const run = (domain: string, read: () => Promise<AppData>): Promise<AppData> =>
    partial && !onlyDomains!.has(domain) ? Promise.resolve(local!) : read()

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
    run('pedidos', () => mergePedidosFromNormalized(base)),
    run('anexos', () => mergeAnexosFromNormalized(base)),
    run('planilhas', () => mergePlanilhasLivresFromNormalized(base)),
    run('consumo', () => mergeConsumoPlanilhaFromNormalized(base)),
    run('kv', () => mergeAppKvFromNormalized(base)),
    run('historico', () =>
      mergeSimpleArrayFromNormalized<HistoricoEvento>(
        'historico',
        'pedido_historico',
        base,
        'historico',
      ),
    ),
    run('chat', () =>
      mergeSimpleArrayFromNormalized<ChatMessage>('chat', 'chat_mensagens', base, 'chatMensagens'),
    ),
    run('reversoes', () =>
      mergeSimpleArrayFromNormalized<ReversaoTimeline>('reversoes', 'reversoes', base, 'reversoes'),
    ),
    run('notificacoes', () =>
      mergeSimpleArrayFromNormalized<Notification>(
        'notificacoes',
        'notificacoes',
        base,
        'notificacoes',
      ),
    ),
    run('arquivados', () =>
      mergeSimpleArrayFromNormalized<ProcessoArquivado>(
        'arquivados',
        'processos_arquivados',
        base,
        'processosArquivados',
      ),
    ),
    run('cadastros', () =>
      mergeSimpleArrayFromNormalized<Clinica>('cadastros', 'clinicas', base, 'clinicas'),
    ),
    run('cadastros', () =>
      mergeSimpleArrayFromNormalized<Empresa>('cadastros', 'empresas', base, 'empresas'),
    ),
    run('cadastros', () =>
      mergeSimpleArrayFromNormalized<Material>('cadastros', 'materiais', base, 'materiais'),
    ),
    run('cadastros', () =>
      mergeSimpleArrayFromNormalized<User>('cadastros', 'usuarios', base, 'usuarios'),
    ),
    run('config', () =>
      mergeSimpleArrayFromNormalized<WorkflowEtapa>(
        'config',
        'workflow_etapas',
        base,
        'workflowEtapas',
      ),
    ),
    run('auxiliares', () =>
      mergeSimpleArrayFromNormalized<Solemp>('auxiliares', 'solemp', base, 'solemp'),
    ),
    run('auxiliares', () =>
      mergeSimpleArrayFromNormalized<NotaFiscal>(
        'auxiliares',
        'notas_fiscais',
        base,
        'notasFiscais',
      ),
    ),
    run('auditoria', () =>
      mergeSimpleArrayFromNormalized<PedidoAuditoriaEvento>(
        'auditoria',
        'auditoria',
        base,
        'auditoria',
      ),
    ),
    run('medicamentos', () =>
      mergeSimpleArrayFromNormalized<MedicamentoPrecoRow>(
        'medicamentos',
        'medicamentos_precos',
        base,
        'medicamentosPrecos',
      ),
    ),
  ])
  const hydrated: AppData = {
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
  if (hydrated.pedidosExclusoes && Object.keys(hydrated.pedidosExclusoes).length > 0) {
    if (hydrated.pedidoPlanilhaEnvio) {
      hydrated.pedidoPlanilhaEnvio = { ...hydrated.pedidoPlanilhaEnvio }
    }
    if (hydrated.planilhaAnexosPorPedido) {
      hydrated.planilhaAnexosPorPedido = { ...hydrated.planilhaAnexosPorPedido }
    }
    aplicarExclusoesIndividuais(hydrated)
  }
  return hydrated
}
