import { useEffect } from 'react'
import { useQuery, useMutation, useQueryClient, type QueryClient } from '@tanstack/react-query'
import { clinicaPedidoService, type CreatePedidoInput } from '@/services/clinicaPedidoService'
import { consumoPlanilhaService } from '@/services/consumoPlanilhaService'
import { useClinicaAuth } from '@/contexts/AuthContext'
import { usePortalPaths } from '@/contexts/DemoRouteContext'
import { subscribeDemoAppDataChanged } from '@/mocks/seed'

function useDemoClinicaInvalidation(queryKey: readonly unknown[]): void {
  const queryClient = useQueryClient()
  const { isDemo } = usePortalPaths()

  useEffect(() => {
    if (!isDemo) return
    return subscribeDemoAppDataChanged(() => {
      queryClient.invalidateQueries({ queryKey: [...queryKey] })
    })
  }, [isDemo, queryClient, queryKey])
}

export function useClinicaPedidos() {
  const { user } = useClinicaAuth()
  const clinicaId = user?.clinicaId ?? ''
  const queryKey = ['clinica-pedidos', clinicaId] as const

  useDemoClinicaInvalidation(queryKey)

  return useQuery({
    queryKey,
    queryFn: () => clinicaPedidoService.listByClinica(clinicaId),
    enabled: Boolean(clinicaId),
    staleTime: 15_000,
    // Ao voltar da correção, a tela precisa ler o pedido já reenviado.
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    // Rede de segurança: realtime + invalidação por evento são o mecanismo principal.
    refetchInterval: 60_000,
  })
}

export function useClinicaPedido(id: string) {
  const { user } = useClinicaAuth()
  const clinicaId = user?.clinicaId ?? ''
  const queryKey = ['clinica-pedido', id, clinicaId] as const

  useDemoClinicaInvalidation(queryKey)

  return useQuery({
    queryKey,
    queryFn: () => clinicaPedidoService.getById(id, clinicaId),
    enabled: Boolean(id && clinicaId),
    staleTime: 15_000,
    refetchOnMount: 'always',
    refetchOnWindowFocus: false,
    // Rede de segurança: realtime + invalidação por evento são o mecanismo principal.
    refetchInterval: 60_000,
  })
}

/** A timeline aberta depois do reenvio não pode ficar com o estado anterior em cache. */
export async function refreshClinicaPedidoQueries(
  queryClient: QueryClient,
  pedidoId: string,
): Promise<void> {
  await Promise.all([
    queryClient.invalidateQueries({ queryKey: ['clinica-pedidos'] }),
    queryClient.invalidateQueries({ queryKey: ['clinica-pedido', pedidoId] }),
    queryClient.invalidateQueries({ queryKey: ['historico', pedidoId] }),
  ])
}

export function useSolempDefaults() {
  const { user } = useClinicaAuth()
  const clinicaId = user?.clinicaId ?? ''

  return useQuery({
    queryKey: ['solemp-defaults', clinicaId],
    queryFn: () => clinicaPedidoService.getSolempDefaults(clinicaId),
    enabled: Boolean(clinicaId),
  })
}

export function useDeleteAllClinicaPedidos() {
  const { user } = useClinicaAuth()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: () => clinicaPedidoService.deleteAllByClinica(user!.clinicaId!),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['clinica-pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['solemp-defaults'] })
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
      queryClient.invalidateQueries({ queryKey: ['consumo-planilha'] })
    },
  })
}

export function useDeletePedidosByIds() {
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (pedidoIds: string[]) => clinicaPedidoService.deletePedidosByIds(pedidoIds),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['clinica-pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['solemp-defaults'] })
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
      queryClient.invalidateQueries({ queryKey: ['consumo-planilha'] })
    },
  })
}

export function useConsumoPlanilhaState(clinicaId: string) {
  const queryKey = ['consumo-planilha', clinicaId] as const
  useDemoClinicaInvalidation(queryKey)

  return useQuery({
    queryKey,
    queryFn: () => consumoPlanilhaService.getState(clinicaId),
    enabled: Boolean(clinicaId),
    staleTime: 0,
    refetchOnWindowFocus: true,
  })
}

function invalidateAfterPedidoMutation(
  queryClient: ReturnType<typeof useQueryClient>,
  pedidoId?: string,
) {
  queryClient.invalidateQueries({ queryKey: ['clinica-pedidos'] })
  queryClient.invalidateQueries({ queryKey: ['pedidos'] })
  queryClient.invalidateQueries({ queryKey: ['demo-pedidos'] })
  queryClient.invalidateQueries({ queryKey: ['dashboard'] })
  queryClient.invalidateQueries({ queryKey: ['notifications'] })
  queryClient.invalidateQueries({ queryKey: ['ordenador-pedidos'] })
  queryClient.invalidateQueries({ queryKey: ['ordenador-pedido'] })
  queryClient.invalidateQueries({ queryKey: ['historico'] })
  queryClient.invalidateQueries({ queryKey: ['workflow-etapas'] })
  queryClient.invalidateQueries({ queryKey: ['consumo-planilha'] })
  if (pedidoId) {
    queryClient.invalidateQueries({ queryKey: ['clinica-pedido', pedidoId] })
    queryClient.invalidateQueries({ queryKey: ['demo-pedido', pedidoId] })
    queryClient.invalidateQueries({ queryKey: ['historico', pedidoId] })
  }
}

export function useCreateClinicaPedido() {
  const { user } = useClinicaAuth()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (input: CreatePedidoInput) => {
      if (!user) throw new Error('Usuário não autenticado.')
      let clinicaId = user.clinicaId || ''
      let userId = user.id
      if (!clinicaId) {
        const { resolveClinicaForSend } = await import('@/services/ensureClinicaLink')
        const resolved = await resolveClinicaForSend(user)
        if (!resolved?.clinicaId) {
          throw new Error('Clínica não identificada. Faça login novamente.')
        }
        clinicaId = resolved.clinicaId
        userId = resolved.user.id
      }
      return clinicaPedidoService.create(input, userId, clinicaId)
    },
    onSuccess: (pedido) => {
      const clinicaId = pedido.clinicaId || user?.clinicaId || ''
      // Evita "Timeline não encontrada" logo após o envio se o sync remoto atrasar.
      if (clinicaId) {
        queryClient.setQueryData(['clinica-pedido', pedido.id, clinicaId], pedido)
        queryClient.setQueryData(['clinica-pedidos', clinicaId], (prev: unknown) => {
          if (!Array.isArray(prev)) return [pedido]
          const semDuplicata = prev.filter(
            (item) =>
              item &&
              typeof item === 'object' &&
              'id' in item &&
              (item as { id: string }).id !== pedido.id,
          )
          return [pedido, ...semDuplicata]
        })
      }
      invalidateAfterPedidoMutation(queryClient, pedido.id)
    },
  })
}

export function useAdicionarFluxoParalelo() {
  const { user } = useClinicaAuth()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (params: {
      pedidoId: string
      fluxo: 'auditoria' | 'confeccao'
      deferCloudSync?: boolean
    }) => {
      if (!user) throw new Error('Usuário não autenticado.')
      let clinicaId = user.clinicaId || ''
      let userId = user.id
      if (!clinicaId) {
        const { resolveClinicaForSend } = await import('@/services/ensureClinicaLink')
        const resolved = await resolveClinicaForSend(user)
        if (!resolved?.clinicaId) {
          throw new Error('Clínica não identificada. Faça login novamente.')
        }
        clinicaId = resolved.clinicaId
        userId = resolved.user.id
      }
      return clinicaPedidoService.adicionarFluxoParalelo(
        params.pedidoId,
        params.fluxo,
        userId,
        clinicaId,
        { deferCloudSync: params.deferCloudSync },
      )
    },
    onSuccess: (pedido) => {
      invalidateAfterPedidoMutation(queryClient, pedido.id)
    },
  })
}

export function useReabrirFluxoImh() {
  const { user } = useClinicaAuth()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: async (params: { pedidoId: string }) => {
      if (!user) throw new Error('Usuário não autenticado.')
      let clinicaId = user.clinicaId || ''
      let userId = user.id
      if (!clinicaId) {
        const { resolveClinicaForSend } = await import('@/services/ensureClinicaLink')
        const resolved = await resolveClinicaForSend(user)
        if (!resolved?.clinicaId) {
          throw new Error('Setor não identificado. Faça login novamente.')
        }
        clinicaId = resolved.clinicaId
        userId = resolved.user.id
      }
      return clinicaPedidoService.reabrirFluxoImh(params.pedidoId, userId, clinicaId)
    },
    onSuccess: (pedido) => {
      invalidateAfterPedidoMutation(queryClient, pedido.id)
    },
  })
}

export function useClinicaPedidoAcao() {
  const { user } = useClinicaAuth()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (params: { pedidoId: string; solempNumero?: string; notaFiscalNumero?: string }) =>
      clinicaPedidoService.executarAcao({
        pedidoId: params.pedidoId,
        solempNumero: params.solempNumero,
        notaFiscalNumero: params.notaFiscalNumero,
        usuarioId: user!.id,
        clinicaId: user!.clinicaId!,
      }),
    onSuccess: (_, { pedidoId }) => {
      invalidatePedidoQueries(queryClient, pedidoId)
    },
  })
}

export function useClinicaReverterEtapa() {
  const { user } = useClinicaAuth()
  const queryClient = useQueryClient()

  return useMutation({
    mutationFn: (params: { pedidoId: string; motivo: string }) =>
      clinicaPedidoService.reverterEtapa(
        params.pedidoId,
        user!.id,
        user!.clinicaId!,
        params.motivo,
      ),
    onSuccess: (_, { pedidoId }) => {
      invalidatePedidoQueries(queryClient, pedidoId)
      queryClient.invalidateQueries({ queryKey: ['reversoes'] })
      queryClient.invalidateQueries({ queryKey: ['notifications'] })
    },
  })
}

function invalidatePedidoQueries(
  queryClient: ReturnType<typeof useQueryClient>,
  pedidoId: string,
) {
  queryClient.invalidateQueries({ queryKey: ['clinica-pedidos'] })
  queryClient.invalidateQueries({ queryKey: ['clinica-pedido', pedidoId] })
  queryClient.invalidateQueries({ queryKey: ['historico', pedidoId] })
  queryClient.invalidateQueries({ queryKey: ['demo-pedidos'] })
  queryClient.invalidateQueries({ queryKey: ['demo-pedido', pedidoId] })
  queryClient.invalidateQueries({ queryKey: ['solemp-defaults'] })
}
