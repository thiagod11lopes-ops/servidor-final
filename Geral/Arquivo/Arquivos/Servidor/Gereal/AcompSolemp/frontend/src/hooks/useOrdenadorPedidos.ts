import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { ordenadorService } from '@/services/ordenadorService'
import { useOrdenadorAuth } from '@/contexts/AuthContext'
import type { DestinoDevolucaoPlanilha } from '@/utils/devolverPlanilha'

/** Rede de segurança: o mecanismo principal é realtime + invalidação por evento. */
export const ORDENADOR_SAFETY_POLL_MS = 60_000

/**
 * Opções ÚNICAS da lista do Ordenador — usadas por `useOrdenadorPedidos` e por
 * `useContagemPendenciasSetores` (mesma query key ⇒ um só cálculo/ciclo de polling).
 */
export function ordenadorPedidosQueryOptions(userId: string | undefined) {
  return {
    queryKey: ['ordenador-pedidos', userId] as const,
    queryFn: () => ordenadorService.listTimelines(userId!),
    enabled: Boolean(userId),
    staleTime: 30_000,
    refetchOnMount: 'always' as const,
    refetchOnWindowFocus: false as const,
    refetchInterval: ORDENADOR_SAFETY_POLL_MS,
  }
}

export function useOrdenadorPedidos() {
  const { user } = useOrdenadorAuth()
  return useQuery(ordenadorPedidosQueryOptions(user?.id))
}

export function useOrdenadorPedido(id: string) {
  const { user } = useOrdenadorAuth()
  return useQuery({
    queryKey: ['ordenador-pedido', id, user?.id],
    queryFn: () => ordenadorService.getById(id, user!.id),
    enabled: Boolean(id && user?.id),
    staleTime: 30_000,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    // Sem polling próprio: a lista já faz a verificação periódica e o evento invalida o detalhe.
    refetchInterval: false,
  })
}

export function useDevolverPlanilha() {
  const { user } = useOrdenadorAuth()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({
      pedidoId,
      destino,
      justificativa,
    }: {
      pedidoId: string
      destino: DestinoDevolucaoPlanilha
      justificativa: string
    }) => ordenadorService.devolverPlanilha(pedidoId, user!.id, destino, justificativa),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ordenador-pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['ordenador-pedido'] })
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
      queryClient.invalidateQueries({ queryKey: ['pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['pedido'] })
      queryClient.invalidateQueries({ queryKey: ['demo-pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['demo-pedido'] })
      queryClient.invalidateQueries({ queryKey: ['processos-arquivados'] })
      queryClient.invalidateQueries({ queryKey: ['clinica-pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['clinica-pedido'] })
      queryClient.invalidateQueries({ queryKey: ['reversoes'] })
    },
  })
}

export function useAssinarSolemp() {
  const { user } = useOrdenadorAuth()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({
      pedidoId,
      anotacoes,
      solempNumero,
      solempValor,
      assinanteNome,
      notaFiscalNumero,
      empenhoNumero,
      observacoes,
    }: {
      pedidoId: string
      anotacoes?: string
      solempNumero?: string
      solempValor?: number
      assinanteNome?: string
      notaFiscalNumero?: string
      empenhoNumero?: string
      observacoes?: string
    }) =>
      ordenadorService.executarAcao(pedidoId, user!.id, {
        anotacoes,
        solempNumero,
        solempValor,
        assinanteNome,
        notaFiscalNumero,
        empenhoNumero,
        observacoes,
      }),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['ordenador-pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['ordenador-pedido'] })
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
      queryClient.invalidateQueries({ queryKey: ['pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['pedido'] })
      queryClient.invalidateQueries({ queryKey: ['demo-pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['demo-pedido'] })
      queryClient.invalidateQueries({ queryKey: ['processos-arquivados'] })
    },
    onError: () => {
      queryClient.invalidateQueries({ queryKey: ['ordenador-pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['ordenador-pedido'] })
      queryClient.invalidateQueries({ queryKey: ['processos-arquivados'] })
    },
  })
}
