import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import { financeiroService } from '@/services/financeiroService'
import { useFinanceiroAuth } from '@/contexts/AuthContext'

export function useFinanceiroPedidos() {
  return useQuery({
    queryKey: ['financeiro-pedidos'],
    queryFn: () => financeiroService.listTimelines(),
  })
}

export function useFinanceiroAguardandoEmpenho() {
  return useQuery({
    queryKey: ['financeiro-aguardando-empenho'],
    queryFn: () => financeiroService.listAguardandoEmpenho(),
  })
}

export function useFinanceiroPedido(id: string) {
  return useQuery({
    queryKey: ['financeiro-pedido', id],
    queryFn: () => financeiroService.getById(id),
    enabled: Boolean(id),
    staleTime: 15_000,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
  })
}

export function useRegistrarPagamento() {
  const { user } = useFinanceiroAuth()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: ({
      pedidoId,
      solempId,
      notaFiscalNumero,
      empresaNome,
      empenhoNumero,
      observacoes,
    }: {
      pedidoId: string
      solempId: string
      notaFiscalNumero: string
      empresaNome: string
      empenhoNumero: string
      observacoes?: string
    }) =>
      financeiroService.registrarPagamento(pedidoId, solempId, user!.id, {
        notaFiscalNumero,
        empresaNome,
        empenhoNumero,
        observacoes,
      }),
    onSuccess: (_, { pedidoId }) => {
      queryClient.invalidateQueries({ queryKey: ['financeiro-pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['financeiro-pedido', pedidoId] })
      queryClient.invalidateQueries({ queryKey: ['financeiro-aguardando-empenho'] })
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
      queryClient.invalidateQueries({ queryKey: ['pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['pedido', pedidoId] })
      queryClient.invalidateQueries({ queryKey: ['demo-pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['demo-pedido', pedidoId] })
      queryClient.invalidateQueries({ queryKey: ['clinica-pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['clinica-pedido', pedidoId] })
      queryClient.invalidateQueries({ queryKey: ['processos-arquivados'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
}

export function useMarcarAguardandoEmpenho() {
  const { user } = useFinanceiroAuth()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (pedidoId: string) =>
      financeiroService.marcarAguardandoEmpenho(pedidoId, user!.id),
    onSuccess: (_, pedidoId) => {
      queryClient.invalidateQueries({ queryKey: ['financeiro-pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['financeiro-pedido', pedidoId] })
      queryClient.invalidateQueries({ queryKey: ['financeiro-aguardando-empenho'] })
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
      queryClient.invalidateQueries({ queryKey: ['pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['pedido', pedidoId] })
      queryClient.invalidateQueries({ queryKey: ['demo-pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['demo-pedido', pedidoId] })
      queryClient.invalidateQueries({ queryKey: ['clinica-pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['clinica-pedido', pedidoId] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
}
