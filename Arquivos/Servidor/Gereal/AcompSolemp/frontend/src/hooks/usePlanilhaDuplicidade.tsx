import { useCallback, useRef, useState, type ReactNode } from 'react'
import { PlanilhaDuplicidadeModal } from '@/components/clinica/PlanilhaDuplicidadeModal'
import { loadAppData } from '@/mocks/seed'
import {
  buscarLinhasRepetidas,
  type BuscarDuplicidadeInput,
  type LinhaRepetida,
} from '@/utils/planilhaDuplicidade'

/**
 * Antes de enviar uma planilha: cruza as linhas marcadas com o que a clínica já enviou.
 * Sem repetidas resolve `true` na hora; com repetidas abre o modal (Cancelar / Enviar mesmo assim).
 */
export function usePlanilhaDuplicidade(): {
  confirmarEnvio: (input: Omit<BuscarDuplicidadeInput, 'data'>) => Promise<boolean>
  duplicidadeModal: ReactNode
} {
  const [linhas, setLinhas] = useState<LinhaRepetida[] | null>(null)
  const resolverRef = useRef<((continuar: boolean) => void) | null>(null)

  const confirmarEnvio = useCallback(
    (input: Omit<BuscarDuplicidadeInput, 'data'>): Promise<boolean> => {
      let repetidas: LinhaRepetida[] = []
      try {
        repetidas = buscarLinhasRepetidas({ ...input, data: loadAppData() })
      } catch (error) {
        // A conferência nunca pode impedir o envio por falha própria.
        console.warn('[AcompOPMS] Falha ao conferir linhas repetidas:', error)
        return Promise.resolve(true)
      }
      if (repetidas.length === 0) return Promise.resolve(true)
      return new Promise<boolean>((resolve) => {
        resolverRef.current?.(false)
        resolverRef.current = resolve
        setLinhas(repetidas)
      })
    },
    [],
  )

  const encerrar = useCallback((continuar: boolean) => {
    resolverRef.current?.(continuar)
    resolverRef.current = null
    setLinhas(null)
  }, [])

  const duplicidadeModal = (
    <PlanilhaDuplicidadeModal
      open={linhas !== null}
      linhas={linhas ?? []}
      onCancelar={() => encerrar(false)}
      onConfirmar={() => encerrar(true)}
    />
  )

  return { confirmarEnvio, duplicidadeModal }
}
