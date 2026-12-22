import { isDemoDataSession, useCloudAppDataSync } from '@/config/dataSource'
import { getSupabaseClient } from '@/supabase/client'
import { STORAGE_KEYS, storageRemove } from '@/storage/indexedDb'
import { clearAllPlanilhasLivresBackups } from '@/utils/planilhasLivresBackup'
import { clearAllPlanilhaDrafts } from '@/utils/planilhaDraftStorage'

/** Texto que o gestor precisa digitar na confirmação final. */
export const SYSTEM_WIPE_CONFIRM_PHRASE = 'EXCLUIR TUDO'

/** Limpa tudo o que o navegador guarda dos dados do sistema (cache local, rascunhos, demo). */
function clearBrowserDomainData(): void {
  for (const key of [
    STORAGE_KEYS.APP_DATA,
    STORAGE_KEYS.CLOUD_APP_CACHE,
    STORAGE_KEYS.DEMO_APP_DATA,
    STORAGE_KEYS.FICTIONAL_BACKUP,
    STORAGE_KEYS.FICTIONAL_SNAPSHOT,
    STORAGE_KEYS.FICTIONAL_ACTIVE,
    STORAGE_KEYS.ENVIO_ANEXOS_DRAFT,
  ]) {
    storageRemove(key)
  }
  clearAllPlanilhasLivresBackups()
  clearAllPlanilhaDrafts()
}

/** Apaga só o armazenamento local da demonstração (IndexedDB); a demo recria os exemplos ao recarregar. */
export async function wipeDemoData(): Promise<void> {
  const { wipeDemoAppDataStore } = await import('@/mocks/seed')
  await wipeDemoAppDataStore()
}

/**
 * Exclui TODOS os dados do sistema (pedidos, planilhas, anexos, cadastros, chat, histórico…).
 * No servidor, a RPC `wipe_tenant_data` só aceita gestor/administrador da organização.
 * Não remove contas de login nem os cadastros HNMD do Dashboard.
 */
export async function wipeAllSystemData(): Promise<void> {
  // Demonstração: dados só no IndexedDB local — nunca toca o servidor nem os dados reais.
  if (isDemoDataSession()) {
    await wipeDemoData()
    return
  }

  if (useCloudAppDataSync()) {
    // Cancela uploads pendentes para o snapshot antigo não ressuscitar os dados.
    const { invalidateSupabaseAppDataSyncGeneration } = await import(
      '@/data/persistence/supabaseSync'
    )
    invalidateSupabaseAppDataSyncGeneration()
    // As tabelas serão esvaziadas no servidor: esquece "já gravei isto" para regravar tudo.
    const { resetUnchangedWriteGuards } = await import(
      '@/data/persistence/normalized/domainSync'
    )
    resetUnchangedWriteGuards()

    const { error } = await getSupabaseClient().rpc('wipe_tenant_data')
    if (error) {
      if (/could not find the function|does not exist|PGRST202/i.test(error.message)) {
        throw new Error(
          'O servidor ainda não tem a função de exclusão. Reinicie o servidor OMPS e tente de novo.',
        )
      }
      throw new Error(error.message || 'Falha ao excluir os dados do sistema.')
    }
  }

  clearBrowserDomainData()
}
