import { useMemo, useState } from 'react'
import {
  alpha,
  Avatar,
  Box,
  InputAdornment,
  List,
  ListItemButton,
  ListItemText,
  TextField,
  Typography,
  useTheme,
} from '@mui/material'
import SearchRoundedIcon from '@mui/icons-material/SearchRounded'
import ClearRoundedIcon from '@mui/icons-material/ClearRounded'
import IconButton from '@mui/material/IconButton'
import { ChatLinhaAjustada } from '@/components/chat/ChatLinhaAjustada'
import { rotuloFuncaoChat, type ChatThreadSummary } from '@/services/chatService'

function normalizeQuery(value: string): string {
  return value
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .trim()
}

function initialFromLabel(label: string): string {
  return label.trim().charAt(0).toUpperCase() || '?'
}

function matchesThread(thread: ChatThreadSummary, query: string): boolean {
  if (!query) return false
  const hay = normalizeQuery(
    [thread.label, thread.subtitle, thread.peerPerfil || ''].filter(Boolean).join(' '),
  )
  return query.split(/\s+/).every((part) => hay.includes(part))
}

interface ChatStartSearchProps {
  particulares: ChatThreadSummary[]
  onSelect: (threadId: string) => void
  compact?: boolean
}

/** Campo acima do grupo: busca setor, gestor ou responsável para iniciar conversa. */
export function ChatStartSearch({ particulares, onSelect, compact = false }: ChatStartSearchProps) {
  const theme = useTheme()
  const accent = theme.palette.primary.main
  const [query, setQuery] = useState('')
  const normalized = normalizeQuery(query)

  const results = useMemo(() => {
    if (!normalized) return []
    return particulares.filter((t) => matchesThread(t, normalized)).slice(0, compact ? 6 : 12)
  }, [particulares, normalized, compact])

  const handleSelect = (threadId: string) => {
    onSelect(threadId)
    setQuery('')
  }

  return (
    <Box
      sx={{
        px: compact ? 1 : 1.25,
        pt: compact ? 0.75 : 1,
        pb: compact ? 0.5 : 0.75,
        borderBottom: `1px solid ${alpha(theme.palette.divider, 0.7)}`,
      }}
    >
      <TextField
        size="small"
        fullWidth
        value={query}
        onChange={(e) => setQuery(e.target.value)}
        placeholder="Buscar setor, gestor ou responsável"
        aria-label="Buscar setor, gestor ou responsável"
        slotProps={{
          input: {
            startAdornment: (
              <InputAdornment position="start">
                <SearchRoundedIcon sx={{ fontSize: compact ? 18 : 20, color: 'text.secondary' }} />
              </InputAdornment>
            ),
            endAdornment: query ? (
              <InputAdornment position="end">
                <IconButton
                  size="small"
                  aria-label="Limpar busca"
                  onClick={() => setQuery('')}
                  edge="end"
                >
                  <ClearRoundedIcon sx={{ fontSize: 16 }} />
                </IconButton>
              </InputAdornment>
            ) : undefined,
            sx: {
              fontSize: compact ? '0.82rem' : '0.9rem',
              bgcolor: alpha(theme.palette.background.paper, 0.9),
            },
          },
        }}
      />

      {normalized ? (
        results.length === 0 ? (
          <Typography
            sx={{
              mt: 0.75,
              px: 0.5,
              fontSize: compact ? '0.72rem' : '0.8rem',
              color: 'text.secondary',
            }}
          >
            Nenhum resultado para “{query.trim()}”.
          </Typography>
        ) : (
          <List dense disablePadding sx={{ mt: 0.5, maxHeight: compact ? 160 : 220, overflow: 'auto' }}>
            {results.map((t) => (
              <ListItemButton
                key={t.threadId}
                onClick={() => handleSelect(t.threadId)}
                sx={{
                  borderRadius: 1.5,
                  py: compact ? 0.55 : 0.75,
                  px: 0.75,
                  alignItems: 'flex-start',
                  '&:hover': { bgcolor: alpha(accent, 0.1) },
                }}
              >
                <Avatar
                  sx={{
                    width: compact ? 28 : 32,
                    height: compact ? 28 : 32,
                    fontSize: compact ? 12 : 13,
                    fontWeight: 800,
                    mr: 1,
                    mt: 0.15,
                    bgcolor: alpha(accent, 0.14),
                    color: accent,
                  }}
                >
                  {initialFromLabel(t.label)}
                </Avatar>
                <ListItemText
                  primary={t.label}
                  secondary={
                    <ChatLinhaAjustada
                      setor={rotuloFuncaoChat(t)}
                      fontSize={compact ? '0.7rem' : '0.76rem'}
                    />
                  }
                  slotProps={{
                    primary: {
                      sx: {
                        fontWeight: 700,
                        fontSize: compact ? '0.82rem' : '0.9rem',
                      },
                    },
                    secondary: {
                      sx: { fontSize: compact ? '0.7rem' : '0.76rem', minWidth: 0 },
                      noWrap: false,
                    },
                  }}
                />
              </ListItemButton>
            ))}
          </List>
        )
      ) : null}
    </Box>
  )
}
