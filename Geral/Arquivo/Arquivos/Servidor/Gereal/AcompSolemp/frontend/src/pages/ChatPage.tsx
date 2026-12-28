import { Box } from '@mui/material'
import { ChatWorkspace } from '@/components/chat/ChatWorkspace'

/** Aba Bate-papo: ocupa o frame direito (sem modal). */
export default function ChatPage() {
  return (
    <Box
      sx={{
        height: {
          xs: 'calc(100vh - 56px - 32px)',
          md: 'calc(100vh - 64px - 48px)',
        },
        minHeight: 420,
        display: 'flex',
        flexDirection: 'column',
      }}
    >
      <ChatWorkspace />
    </Box>
  )
}
