import { useEffect, useMemo, useRef, useState } from 'react'
import {
  alpha,
  Avatar,
  Badge,
  Box,
  IconButton,
  List,
  ListItemButton,
  ListItemText,
  Typography,
  useTheme,
} from '@mui/material'
import ArrowBackRoundedIcon from '@mui/icons-material/ArrowBackRounded'
import GroupsRoundedIcon from '@mui/icons-material/GroupsRounded'
import OpenInFullRoundedIcon from '@mui/icons-material/OpenInFullRounded'
import PersonRoundedIcon from '@mui/icons-material/PersonRounded'
import { ChatComposer, type ChatComposerMode } from '@/components/chat/ChatComposer'
import { ChatLinhaAjustada } from '@/components/chat/ChatLinhaAjustada'
import { ChatMessageBubble } from '@/components/chat/ChatMessageBubble'
import { ChatModal } from '@/components/chat/ChatModal'
import { ChatStartSearch } from '@/components/chat/ChatStartSearch'
import {
  useActiveChatUser,
  useAutoMarkChatRead,
  useChatMessages,
  useChatOtherParticipantIds,
  useChatThreads,
  useEditChatMessage,
  useSendChatMessage,
} from '@/hooks/useChat'
import { rotuloFuncaoChat, type ChatThreadSummary } from '@/services/chatService'
import type { ChatMessage } from '@/types'
import { premiumTokens } from '@/theme/tokens'

interface ChatDockProps {
  /** Preenche a altura disponível (ex.: painel da clínica). */
  fillHeight?: boolean
}

function initialFromLabel(label: string): string {
  return label.trim().charAt(0).toUpperCase() || '?'
}

function previewText(thread: ChatThreadSummary): string {
  if (thread.lastMessage) {
    const t = thread.lastMessage.texto
    return t.length > 48 ? `${t.slice(0, 48)}…` : t
  }
  return thread.kind === 'grupo'
    ? 'Mensagens visíveis para todos os setores'
    : 'Toque para conversar em particular'
}

/** Bate-papo estilo WhatsApp: lista de conversas + grupo e particulares. */
export function ChatDock({ fillHeight = false }: ChatDockProps) {
  const theme = useTheme()
  const user = useActiveChatUser()
  const [threadId, setThreadId] = useState<string | null>(null)
  const [texto, setTexto] = useState('')
  const [composerMode, setComposerMode] = useState<ChatComposerMode>({ type: 'send' })
  const [modalOpen, setModalOpen] = useState(false)
  const bottomRef = useRef<HTMLDivElement | null>(null)
  const inputRef = useRef<HTMLInputElement | null>(null)
  const accent = theme.palette.primary.main

  const chatOnline = Boolean(user?.id)
  const { data: threads = [] } = useChatThreads(chatOnline)
  const { data: messages = [] } = useChatMessages(threadId, Boolean(chatOnline && threadId))
  const { data: otherParticipantIds = [] } = useChatOtherParticipantIds(chatOnline)
  const send = useSendChatMessage()
  const edit = useEditChatMessage()
  useAutoMarkChatRead(threadId ?? '', Boolean(chatOnline && threadId))

  const activeThread = useMemo(
    () => threads.find((t) => t.threadId === threadId) ?? null,
    [threads, threadId],
  )
  const grupo = threads.find((t) => t.kind === 'grupo')
  const particulares = useMemo(() => threads.filter((t) => t.kind === 'dm'), [threads])
  /** No dock: só a última conversa particular; as demais ficam no modal maximizado. */
  const ultimaParticular = useMemo(() => {
    const comMensagem = particulares.filter((t) => t.lastMessage)
    if (comMensagem.length > 0) return comMensagem[0]
    return particulares[0] ?? null
  }, [particulares])

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages.length, threadId])

  const resetComposer = () => {
    setTexto('')
    setComposerMode({ type: 'send' })
  }

  const handleOpenThread = (id: string) => {
    setThreadId(id)
    resetComposer()
    setTimeout(() => inputRef.current?.focus(), 80)
  }

  const handleBack = () => {
    setThreadId(null)
    resetComposer()
  }

  const handleEdit = (message: ChatMessage) => {
    setComposerMode({ type: 'edit', message })
    setTexto(message.texto)
    setTimeout(() => inputRef.current?.focus(), 80)
  }

  const handleReply = (message: ChatMessage) => {
    setComposerMode({ type: 'reply', message })
    setTimeout(() => inputRef.current?.focus(), 80)
  }

  const handleSubmit = () => {
    const limpo = texto.trim()
    if (!limpo || !user || !threadId) return

    if (composerMode.type === 'edit') {
      if (edit.isPending) return
      edit.mutate(
        { messageId: composerMode.message.id, texto: limpo },
        {
          onSuccess: () => {
            resetComposer()
            inputRef.current?.focus()
          },
        },
      )
      return
    }

    if (send.isPending) return
    send.mutate(
      {
        threadId,
        texto: limpo,
        respostaAId: composerMode.type === 'reply' ? composerMode.message.id : null,
      },
      {
        onSuccess: () => {
          resetComposer()
          inputRef.current?.focus()
        },
      },
    )
  }

  if (!user) return null

  const shellSx = {
    flexShrink: fillHeight ? 1 : 0,
    flex: fillHeight ? 1 : undefined,
    borderTop: fillHeight ? 'none' : `1px solid ${theme.palette.divider}`,
    display: 'flex',
    flexDirection: 'column' as const,
    maxHeight: fillHeight ? 'none' : 340,
    minHeight: fillHeight ? 0 : 240,
    height: fillHeight ? '100%' : undefined,
    mt: fillHeight ? 0 : 0.5,
    bgcolor: alpha(theme.palette.background.paper, 0.96),
  }

  // ——— Tela da conversa (estilo WhatsApp) ———
  if (threadId && activeThread) {
    const isGrupo = activeThread.kind === 'grupo'
    return (
      <Box sx={shellSx}>
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 0.75,
            px: 1,
            py: 0.85,
            borderBottom: `1px solid ${theme.palette.divider}`,
            bgcolor: alpha(accent, 0.08),
          }}
        >
          <IconButton size="small" onClick={handleBack} aria-label="Voltar às conversas">
            <ArrowBackRoundedIcon sx={{ fontSize: 20 }} />
          </IconButton>
          <Avatar
            sx={{
              width: 32,
              height: 32,
              bgcolor: isGrupo ? alpha(premiumTokens.primary, 0.2) : alpha(accent, 0.18),
              color: isGrupo ? premiumTokens.primaryDark : accent,
              fontSize: 15,
              fontWeight: 800,
            }}
          >
            {isGrupo ? (
              <GroupsRoundedIcon sx={{ fontSize: 18 }} />
            ) : (
              initialFromLabel(activeThread.label)
            )}
          </Avatar>
          <Box sx={{ minWidth: 0, flex: 1 }}>
            <Typography
              noWrap
              sx={{
                fontWeight: 800,
                fontSize: '0.90rem',
                letterSpacing: '-0.02em',
                color: premiumTokens.primaryDark,
                lineHeight: 1.2,
              }}
            >
              {activeThread.label}
            </Typography>
            {isGrupo ? (
              <Typography noWrap sx={{ fontSize: '0.71rem', color: 'text.secondary' }}>
                Grupo · todos os setores participam
              </Typography>
            ) : (
              <ChatLinhaAjustada setor={rotuloFuncaoChat(activeThread)} fontSize="0.71rem" />
            )}
          </Box>
        </Box>

        <Box
          sx={{
            flex: 1,
            minHeight: 0,
            overflow: 'auto',
            px: 1.1,
            py: 1,
            display: 'flex',
            flexDirection: 'column',
            gap: 0.75,
            backgroundImage: `radial-gradient(${alpha(theme.palette.text.primary, 0.035)} 1px, transparent 1px)`,
            backgroundSize: '16px 16px',
          }}
        >
          {messages.length === 0 ? (
            <Typography
              variant="caption"
              color="text.secondary"
              sx={{ m: 'auto', textAlign: 'center', px: 1.5, lineHeight: 1.4, fontSize: '0.86rem' }}
            >
              {isGrupo
                ? 'Nenhuma mensagem no grupo. Escreva abaixo — todos os setores verão.'
                : 'Nenhuma mensagem nesta conversa particular. Só vocês dois veem o que for escrito.'}
            </Typography>
          ) : (
            messages.slice(-50).map((m) => (
              <ChatMessageBubble
                key={m.id}
                message={m}
                allMessages={messages}
                user={user}
                isGrupo={isGrupo}
                otherParticipantIds={otherParticipantIds}
                compact
                onEdit={handleEdit}
                onReply={handleReply}
              />
            ))
          )}
          <div ref={bottomRef} />
        </Box>

        <ChatComposer
          mode={composerMode}
          texto={texto}
          onTextoChange={setTexto}
          onSubmit={handleSubmit}
          onCancelMode={resetComposer}
          inputRef={inputRef}
          user={user}
          isGrupo={isGrupo}
          pending={send.isPending || edit.isPending}
          compact
        />
      </Box>
    )
  }

  // ——— Lista de conversas (estilo WhatsApp) ———
  return (
    <Box sx={shellSx}>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          gap: 0.5,
          px: 1.5,
          py: 0.85,
          borderBottom: `1px solid ${theme.palette.divider}`,
          bgcolor: alpha(accent, 0.06),
        }}
      >
        <Typography
          sx={{
            flex: 1,
            minWidth: 0,
            fontWeight: 800,
            fontSize: '0.98rem',
            letterSpacing: '-0.02em',
            color: premiumTokens.primaryDark,
            lineHeight: 1.2,
          }}
        >
          Bate-papo
        </Typography>
        <IconButton
          size="small"
          onClick={() => setModalOpen(true)}
          aria-label="Maximizar bate-papo"
          title="Maximizar"
          sx={{
            color: accent,
            '&:hover': { bgcolor: alpha(accent, 0.12) },
          }}
        >
          <OpenInFullRoundedIcon sx={{ fontSize: 18 }} />
        </IconButton>
      </Box>
      <ChatModal open={modalOpen} onClose={() => setModalOpen(false)} />

      <Box sx={{ flex: 1, minHeight: 0, overflow: 'auto' }}>
        <ChatStartSearch
          particulares={particulares}
          onSelect={handleOpenThread}
          compact
        />
        {grupo ? (
          <List dense disablePadding>
            <ListItemButton
              onClick={() => handleOpenThread(grupo.threadId)}
              sx={{
                py: 1.1,
                px: 1.25,
                alignItems: 'flex-start',
                borderBottom: `1px solid ${alpha(theme.palette.divider, 0.7)}`,
                bgcolor: alpha(premiumTokens.primary, 0.06),
                '&:hover': { bgcolor: alpha(premiumTokens.primary, 0.1) },
              }}
            >
              <Badge
                color="error"
                badgeContent={grupo.unread}
                invisible={!grupo.unread}
                sx={{ mr: 1.1, mt: 0.25 }}
              >
                <Avatar
                  sx={{
                    width: 36,
                    height: 36,
                    bgcolor: alpha(premiumTokens.primary, 0.22),
                    color: premiumTokens.primaryDark,
                  }}
                >
                  <GroupsRoundedIcon sx={{ fontSize: 20 }} />
                </Avatar>
              </Badge>
              <ListItemText
                primary="Grupo — todos os setores"
                secondary={previewText(grupo)}
                slotProps={{
                  primary: {
                    sx: { fontWeight: 800, fontSize: '0.90rem', letterSpacing: '-0.015em' },
                  },
                  secondary: {
                    sx: { fontSize: '0.76rem', mt: 0.15 },
                    noWrap: true,
                  },
                }}
              />
            </ListItemButton>
          </List>
        ) : null}

        {ultimaParticular ? (
          <List dense disablePadding>
            <ListItemButton
              key={ultimaParticular.threadId}
              onClick={() => handleOpenThread(ultimaParticular.threadId)}
              sx={{
                py: 0.95,
                px: 1.25,
                alignItems: 'flex-start',
                borderBottom: `1px solid ${alpha(theme.palette.divider, 0.5)}`,
              }}
            >
              <Badge
                color="error"
                badgeContent={ultimaParticular.unread}
                invisible={!ultimaParticular.unread}
                sx={{ mr: 1.1, mt: 0.2 }}
              >
                <Avatar
                  sx={{
                    width: 34,
                    height: 34,
                    fontSize: 15,
                    fontWeight: 800,
                    bgcolor: alpha(accent, 0.14),
                    color: accent,
                  }}
                >
                  {ultimaParticular.peerPerfil ? (
                    initialFromLabel(ultimaParticular.label)
                  ) : (
                    <PersonRoundedIcon sx={{ fontSize: 18 }} />
                  )}
                </Avatar>
              </Badge>
              <ListItemText
                primary={ultimaParticular.label}
                secondary={
                  <ChatLinhaAjustada
                    setor={rotuloFuncaoChat(ultimaParticular)}
                    fontSize="0.74rem"
                  />
                }
                slotProps={{
                  primary: {
                    sx: { fontWeight: 700, fontSize: '0.87rem' },
                  },
                  secondary: {
                    sx: { fontSize: '0.74rem', mt: 0.1, minWidth: 0 },
                    noWrap: false,
                  },
                }}
              />
            </ListItemButton>
          </List>
        ) : null}
      </Box>

      {!threadId ? (
        <Box
          sx={{
            px: 1.25,
            py: 0.75,
            borderTop: `1px solid ${theme.palette.divider}`,
            bgcolor: alpha(theme.palette.background.default, 0.5),
          }}
        >
          <Typography sx={{ fontSize: '0.69rem', color: 'text.secondary', textAlign: 'center' }}>
            Maximizar para ver todas as conversas
          </Typography>
        </Box>
      ) : null}
    </Box>
  )
}
