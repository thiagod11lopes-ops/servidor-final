import { useAutoMarkChatDelivered, useActiveChatUser } from '@/hooks/useChat'

/**
 * Mantém o usuário como “online” para o bate-papo:
 * mensagens recebidas no sync viram 2 traços no remetente,
 * mesmo com o painel de chat recolhido.
 */
export function ChatDeliverySync() {
  const user = useActiveChatUser()
  useAutoMarkChatDelivered(Boolean(user?.id))
  return null
}
