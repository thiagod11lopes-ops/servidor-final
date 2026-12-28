import { useEffect } from 'react'
import { keepPreviousData, useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import {
  cadastroService,
  historicoService,
  notificationService,
  workflowService,
} from '@/services/cadastroService'
import { peekDemoAppData, subscribeDemoAppDataChanged } from '@/mocks/seed'
import { filtrarEtapasParaTimeline } from '@/utils/timelineFlow'

export function useClinicas() {
  return useQuery({
    queryKey: ['clinicas'],
    queryFn: cadastroService.listClinicas,
    staleTime: 30_000,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
  })
}

export function useEmpresas() {
  return useQuery({ queryKey: ['empresas'], queryFn: cadastroService.listEmpresas })
}

export function useMateriais() {
  return useQuery({ queryKey: ['materiais'], queryFn: cadastroService.listMateriais })
}

export function useUsuarios() {
  return useQuery({
    queryKey: ['usuarios'],
    queryFn: cadastroService.listUsuarios,
    staleTime: 30_000,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
  })
}

export function useWorkflowEtapas() {
  return useQuery({
    queryKey: ['workflow-etapas'],
    queryFn: workflowService.listEtapas,
    staleTime: 30_000,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
  })
}

export function useUpdateWorkflowPrazos() {
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (prazos: Array<{
      id: string
      prazoDias: number
      alertaVencimentoDias?: number
      prazoCorrecaoDias?: number
    }>) => workflowService.updatePrazos(prazos),
    onSuccess: (etapas) => {
      queryClient.setQueryData(['workflow-etapas'], etapas)
      queryClient.invalidateQueries({ queryKey: ['workflow-etapas'] })
      queryClient.invalidateQueries({ queryKey: ['pedidos'] })
      queryClient.invalidateQueries({ queryKey: ['dashboard'] })
    },
  })
}

export function useDemoWorkflowEtapas() {
  const queryClient = useQueryClient()

  useEffect(() => {
    return subscribeDemoAppDataChanged(() => {
      queryClient.invalidateQueries({ queryKey: ['demo-workflow-etapas'] })
    })
  }, [queryClient])

  return useQuery({
    queryKey: ['demo-workflow-etapas'],
    queryFn: async () => {
      const data = peekDemoAppData()
      if (!data) return []
      return filtrarEtapasParaTimeline(data.workflowEtapas)
    },
    staleTime: 30_000,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
    placeholderData: keepPreviousData,
  })
}

export function useHistorico(pedidoId?: string) {
  const queryClient = useQueryClient()

  useEffect(() => {
    return subscribeDemoAppDataChanged(() => {
      queryClient.invalidateQueries({ queryKey: ['historico', pedidoId] })
    })
  }, [queryClient, pedidoId])

  return useQuery({
    queryKey: ['historico', pedidoId],
    queryFn: () => historicoService.list(pedidoId),
    enabled: Boolean(pedidoId),
    staleTime: 15_000,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
  })
}

export function useDemoHistorico(pedidoId?: string) {
  const queryClient = useQueryClient()

  useEffect(() => {
    return subscribeDemoAppDataChanged(() => {
      queryClient.invalidateQueries({ queryKey: ['demo-historico', pedidoId] })
    })
  }, [queryClient, pedidoId])

  return useQuery({
    queryKey: ['demo-historico', pedidoId],
    queryFn: async () => {
      const data = peekDemoAppData()
      if (!data) return []
      let historico = data.historico
      if (pedidoId) historico = historico.filter((h) => h.pedidoId === pedidoId)
      return historico.sort(
        (a, b) => new Date(b.data).getTime() - new Date(a.data).getTime(),
      )
    },
    enabled: Boolean(pedidoId),
    staleTime: 0,
    refetchOnMount: 'always',
    refetchOnWindowFocus: true,
  })
}

export function useNotifications(
  perfil?: Parameters<typeof notificationService.list>[0],
  clinicaId?: string | null,
) {
  return useQuery({
    queryKey: ['notifications', perfil ?? 'all', clinicaId ?? ''],
    queryFn: () => notificationService.list(perfil, { clinicaId }),
    staleTime: 10_000,
    refetchInterval: 20_000,
    refetchOnWindowFocus: false,
  })
}
