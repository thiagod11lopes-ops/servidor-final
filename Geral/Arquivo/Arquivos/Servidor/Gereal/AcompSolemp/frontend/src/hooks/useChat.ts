import { useEffect } from 'react'
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query'
import type { User } from '@/types'
import { chatService } from '@/services/chatService'
import { useAuth } from '@/contexts/AuthContext'
import { subscribeAppDataChanged } from '@/mocks/seed'

function invalidateChat(
  queryClient: ReturnType<typeof useQueryClient>,
  threadId?: string,
) {
  if (threadId) {
    void queryClient.invalidateQueries({ queryKey: ['chat-messages', threadId] })
  } else {
    void queryClient.invalidateQueries({ queryKey: ['chat-messages'] })
  }
  void queryClient.invalidateQueries({ queryKey: ['chat-threads'] })
  void queryClient.invalidateQueries({ queryKey: ['chat-unread'] })
}

export function useActiveChatUser(): User | null {
  const { gestorUser, clinicaUser, ordenadorUser, financeiroUser, demoMode } = useAuth()
  return gestorUser ?? clinicaUser ?? ordenadorUser ?? financeiroUser ?? demoMode?.authUser ?? null
}

export function useChatUnreadCount() {
  const user = useActiveChatUser()
  const queryClient = useQueryClient()

  useEffect(() => {
    return subscribeAppDataChanged((change) => {
      if (change?.tipo === 'planilha') return
      // Só reage a mudanças que afetam o chat (sem detalhe = desconhecido ⇒ reage).
      const fields = change?.changedFields
      if (fields && !fields.some((f) => f === 'chatMensagens' || f === 'usuarios')) return
      void queryClient.invalidateQueries({ queryKey: ['chat-unread'] })
      void queryClient.invalidateQueries({ queryKey: ['chat-threads'] })
      void queryClient.invalidateQueries({ queryKey: ['chat-messages'] })
    })
  }, [queryClient])

  return useQuery({
    queryKey: ['chat-unread', user?.id],
    queryFn: () => chatService.unreadCount(user!),
    enabled: Boolean(user?.id),
    staleTime: 5_000,
    // Fase 5: sem poll 2s — Realtime/app_state + invalidate em subscribeAppDataChanged.
    refetchInterval: false,
    refetchOnWindowFocus: true,
    refetchIntervalInBackground: false,
  })
}

export function useChatThreads(enabled: boolean) {
  const user = useActiveChatUser()
  return useQuery({
    queryKey: ['chat-threads', user?.id],
    queryFn: () => chatService.listThreads(user!),
    enabled: enabled && Boolean(user?.id),
    staleTime: 5_000,
    refetchInterval: false,
    refetchOnWindowFocus: true,
  })
}

export function useChatMessages(threadId: string | null, enabled: boolean) {
  const user = useActiveChatUser()
  return useQuery({
    queryKey: ['chat-messages', threadId, user?.id],
    queryFn: () => chatService.listMessages(threadId!, user!),
    enabled: enabled && Boolean(threadId && user?.id),
    staleTime: 5_000,
    refetchInterval: false,
    refetchOnWindowFocus: true,
  })
}

export function useSendChatMessage() {
  const user = useActiveChatUser()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({
      threadId,
      texto,
      respostaAId,
    }: {
      threadId: string
      texto: string
      respostaAId?: string | null
    }) => {
      if (!user) throw new Error('Usuário não autenticado.')
      return chatService.sendMessage(user, threadId, texto, respostaAId)
    },
    onSuccess: (_msg, vars) => invalidateChat(queryClient, vars.threadId),
  })
}

export function useEditChatMessage() {
  const user = useActiveChatUser()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ messageId, texto }: { messageId: string; texto: string }) => {
      if (!user) throw new Error('Usuário não autenticado.')
      return chatService.editMessage(user, messageId, texto)
    },
    onSuccess: (msg) => invalidateChat(queryClient, msg.threadId),
  })
}

export function useDeleteChatMessageForMe() {
  const user = useActiveChatUser()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ messageId }: { messageId: string; threadId: string }) => {
      if (!user) throw new Error('Usuário não autenticado.')
      return chatService.deleteMessageForMe(user, messageId)
    },
    onSuccess: (_r, vars) => invalidateChat(queryClient, vars.threadId),
  })
}

export function useDeleteChatMessageForEveryone() {
  const user = useActiveChatUser()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: ({ messageId }: { messageId: string }) => {
      if (!user) throw new Error('Usuário não autenticado.')
      return chatService.deleteMessageForEveryone(user, messageId)
    },
    onSuccess: (msg) => invalidateChat(queryClient, msg.threadId),
  })
}

export function useMarkChatThreadRead() {
  const user = useActiveChatUser()
  const queryClient = useQueryClient()
  return useMutation({
    mutationFn: (threadId: string) => {
      if (!user) throw new Error('Usuário não autenticado.')
      return chatService.markThreadRead(user, threadId)
    },
    onSuccess: (_r, threadId) => invalidateChat(queryClient, threadId),
  })
}

/** Marca conversa como lida ao abrir. */
export function useAutoMarkChatRead(threadId: string | null, open: boolean) {
  const mark = useMarkChatThreadRead()
  const markMutate = mark.mutate

  useEffect(() => {
    if (!open || !threadId) return
    markMutate(threadId)
  }, [threadId, open, markMutate])
}

/**
 * Enquanto o usuário está logado (online), marca mensagens como recebidas
 * sem precisar abrir a conversa — libera os 2 traços cinza no remetente.
 * Debounce + sem loop em todo AppData change (evita flush em cascata).
 */
export function useAutoMarkChatDelivered(enabled: boolean) {
  const user = useActiveChatUser()
  const queryClient = useQueryClient()

  useEffect(() => {
    if (!enabled || !user?.id) return
    let cancelled = false
    let running = false
    let debounceTimer: ReturnType<typeof setTimeout> | null = null

    const run = async () => {
      if (running || cancelled) return
      running = true
      try {
        const changed = await chatService.markDeliveredForUser(user)
        if (!cancelled && changed) invalidateChat(queryClient)
      } catch {
        // Offline / sync transitório.
      } finally {
        running = false
      }
    }

    const schedule = () => {
      if (debounceTimer) clearTimeout(debounceTimer)
      debounceTimer = setTimeout(() => {
        debounceTimer = null
        void run()
      }, 1500)
    }

    void run()
    const unsub = subscribeAppDataChanged((change) => {
      if (change?.tipo === 'planilha') return
      schedule()
    })
    const onVisible = () => {
      if (document.visibilityState === 'visible') schedule()
    }
    document.addEventListener('visibilitychange', onVisible)
    window.addEventListener('focus', onVisible)

    return () => {
      cancelled = true
      if (debounceTimer) clearTimeout(debounceTimer)
      unsub()
      document.removeEventListener('visibilitychange', onVisible)
      window.removeEventListener('focus', onVisible)
    }
  }, [enabled, user, queryClient])
}

/** Outros participantes ativos — usado nos ticks do grupo. */
export function useChatOtherParticipantIds(enabled: boolean) {
  const user = useActiveChatUser()
  return useQuery({
    queryKey: ['chat-participants', user?.id],
    queryFn: () => chatService.listOtherParticipantIds(user!),
    enabled: enabled && Boolean(user?.id),
    staleTime: 30_000,
    refetchOnWindowFocus: true,
  })
}
