import { Component, type ErrorInfo, type ReactNode } from 'react'
import { Box, Button, Typography } from '@mui/material'
import { isChunkLoadError, reloadIfChunkLoadError } from '@/routes/lazyWithRetry'

interface RouteErrorBoundaryProps {
  children: ReactNode
}

interface RouteErrorBoundaryState {
  error: Error | null
  reloading: boolean
}

export class RouteErrorBoundary extends Component<
  RouteErrorBoundaryProps,
  RouteErrorBoundaryState
> {
  state: RouteErrorBoundaryState = { error: null, reloading: false }

  static getDerivedStateFromError(error: Error): RouteErrorBoundaryState {
    return { error, reloading: isChunkLoadError(error) }
  }

  componentDidCatch(error: Error, info: ErrorInfo): void {
    console.error('Erro ao renderizar página:', error, info.componentStack)
    if (reloadIfChunkLoadError(error)) {
      this.setState({ reloading: true })
    } else if (this.state.reloading) {
      this.setState({ reloading: false })
    }
  }

  render() {
    if (this.state.reloading) {
      return (
        <Box sx={{ p: 3, maxWidth: 560 }}>
          <Typography variant="h6" gutterBottom>
            Atualizando a página
          </Typography>
          <Typography variant="body2" color="text.secondary">
            O arquivo da tela mudou ou não chegou. O sistema está recarregando.
          </Typography>
        </Box>
      )
    }

    if (this.state.error) {
      return (
        <Box sx={{ p: 3, maxWidth: 560 }}>
          <Typography variant="h6" gutterBottom>
            Não foi possível carregar esta página
          </Typography>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            {this.state.error.message || 'Erro inesperado na interface.'}
          </Typography>
          <Button variant="contained" onClick={() => window.location.reload()}>
            Recarregar
          </Button>
        </Box>
      )
    }

    return this.props.children
  }
}
