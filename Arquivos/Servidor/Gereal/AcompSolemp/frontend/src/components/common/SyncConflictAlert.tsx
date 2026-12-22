import { useState, useSyncExternalStore } from 'react'
import { Alert, Button, Snackbar } from '@mui/material'
import {
  getSyncConflicts,
  subscribeSyncConflicts,
} from '@/utils/syncConflictStatus'

/**
 * Aviso quando outra estação alterou os mesmos dados e o merge automático não resolveu
 * (após as novas tentativas). O rascunho local não é descartado.
 */
export function SyncConflictAlert() {
  const conflicts = useSyncExternalStore(subscribeSyncConflicts, getSyncConflicts, getSyncConflicts)
  const [retrying, setRetrying] = useState(false)

  if (conflicts.length === 0) return null

  const onRetry = async () => {
    setRetrying(true)
    try {
      const { flushSupabaseAppDataSyncWithRetry } = await import('@/data/persistence/supabaseSync')
      await flushSupabaseAppDataSyncWithRetry([])
    } finally {
      setRetrying(false)
    }
  }

  return (
    <Snackbar open anchorOrigin={{ vertical: 'bottom', horizontal: 'left' }}>
      <Alert
        severity="warning"
        variant="filled"
        action={
          <Button color="inherit" size="small" disabled={retrying} onClick={() => void onRetry()}>
            {retrying ? 'Enviando…' : 'Tentar de novo'}
          </Button>
        }
      >
        Outra estação alterou estes dados ao mesmo tempo. Suas alterações continuam salvas neste
        computador. Recarregue a página para ver a versão mais recente ({conflicts.map((c) => c.key).join(', ')}).
      </Alert>
    </Snackbar>
  )
}
