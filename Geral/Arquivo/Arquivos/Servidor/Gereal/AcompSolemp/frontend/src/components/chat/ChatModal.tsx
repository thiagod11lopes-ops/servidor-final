import { Dialog } from '@mui/material'
import { ChatWorkspace } from '@/components/chat/ChatWorkspace'

interface ChatModalProps {
  open: boolean
  onClose: () => void
}

/** Compat: modal legado. A UI principal é a aba /bate-papo (ChatWorkspace). */
export function ChatModal({ open, onClose }: ChatModalProps) {
  return (
    <Dialog open={open} onClose={onClose} fullWidth maxWidth="md" fullScreen>
      {open ? <ChatWorkspace /> : null}
    </Dialog>
  )
}
