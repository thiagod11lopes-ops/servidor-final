import { useState, useSyncExternalStore } from 'react'
import { Alert, Button, Snackbar } from '@mui/material'
import {
  getPlanilhasSyncFailures,
  retryPlanilhasSync,
  subscribePlanilhasSync,
} from '@/utils/planilhasSyncStatus'

/** Aviso persistente quando a planilha não chegou ao servidor (cópia local preservada). */
export function PlanilhasSyncAlert() {
  const failures = useSyncExternalStore(
    subscribePlanilhasSync,
    getPlanilhasSyncFailures,
    getPlanilhasSyncFailures,
  )
  const [retrying, setRetrying] = useState(false)

  if (failures.length === 0) return null

  const detail = failures[0]?.message

  const onRetry = async () => {
    setRetrying(true)
    try {
      await retryPlanilhasSync()
    } finally {
      setRetrying(false)
    }
  }

  return (
    <Snackbar open anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}>
      <Alert
        severity="warning"
        variant="filled"
        action={
          <Button color="inherit" size="small" disabled={retrying} onClick={() => void onRetry()}>
            {retrying ? 'Enviando…' : 'Tentar de novo'}
          </Button>
        }
      >
        Planilha não sincronizada com o servidor. Suas alterações estão salvas neste computador
        {detail ? ` (${detail})` : ''}. Não limpe o navegador até sincronizar.
      </Alert>
    </Snackbar>
  )
}
