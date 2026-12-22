import type { AppData } from '@/types'
import { dualWritePedidos } from '@/data/persistence/normalized/pedidosSync'
import { dualWriteAnexos } from '@/data/persistence/normalized/anexosSync'
import { dualWriteSimpleArray } from '@/data/persistence/normalized/simpleArraySync'
import { dualWritePlanilhasLivres } from '@/data/persistence/normalized/planilhasLivresSync'
import { dualWriteConsumoPlanilha } from '@/data/persistence/normalized/consumoPlanilhaSync'
import { dualWriteAppKv } from '@/data/persistence/normalized/appKvSync'

export interface DualWriteNormalizedOptions {
  /** Planilhas livres / consumo / kv já foram gravados antes (evita gravar duas vezes). */
  skipSqlAlreadyWritten?: boolean
}

/** Orquestra dual-write de todos os domínios com flag ativa (só regrava o que mudou). */
export async function dualWriteNormalizedDomains(
  data: AppData,
  options: DualWriteNormalizedOptions = {},
): Promise<void> {
  // Anexos dependem do pedido já gravado (regra por perfil/clínica no servidor): vêm depois dos pedidos.
  const pedidosDone = dualWritePedidos(data)
  await Promise.all([
    pedidosDone,
    pedidosDone.then(() => dualWriteAnexos(data)),
    ...(options.skipSqlAlreadyWritten
      ? []
      : [
          dualWritePlanilhasLivres(data),
          dualWriteConsumoPlanilha(data),
          dualWriteAppKv(data),
        ]),
    dualWriteSimpleArray('historico', 'pedido_historico', data.historico),
    dualWriteSimpleArray('chat', 'chat_mensagens', data.chatMensagens),
    dualWriteSimpleArray('reversoes', 'reversoes', data.reversoes),
    dualWriteSimpleArray('notificacoes', 'notificacoes', data.notificacoes),
    dualWriteSimpleArray('arquivados', 'processos_arquivados', data.processosArquivados),
    dualWriteSimpleArray('cadastros', 'clinicas', data.clinicas),
    dualWriteSimpleArray('cadastros', 'empresas', data.empresas),
    dualWriteSimpleArray('cadastros', 'materiais', data.materiais),
    dualWriteSimpleArray('cadastros', 'usuarios', data.usuarios),
    dualWriteSimpleArray('config', 'workflow_etapas', data.workflowEtapas),
    dualWriteSimpleArray('auxiliares', 'solemp', data.solemp),
    dualWriteSimpleArray('auxiliares', 'notas_fiscais', data.notasFiscais),
    dualWriteSimpleArray('auditoria', 'auditoria', data.auditoria),
    dualWriteSimpleArray('medicamentos', 'medicamentos_precos', data.medicamentosPrecos),
  ])
}
