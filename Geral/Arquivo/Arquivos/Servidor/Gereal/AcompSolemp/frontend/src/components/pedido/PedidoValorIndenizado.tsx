import { useEffect, useReducer } from 'react'
import { Chip, Typography } from '@mui/material'
import type { Pedido } from '@/types'
import { loadAppData, peekAppDataCache, subscribeAppDataChanged } from '@/mocks/seed'
import { formatCurrency } from '@/utils/format'
import { resolverIndenizacaoPedidoImh } from '@/utils/pedidoIndenizacaoImh'

export function usePedidoIndenizacaoImh(pedido?: Pedido | null, pedidoId?: string) {
  const [, atualizar] = useReducer((n: number) => n + 1, 0)
  useEffect(() => subscribeAppDataChanged(() => atualizar()), [])
  const data = peekAppDataCache() ?? loadAppData()
  const alvo = pedido ?? (pedidoId ? data.pedidos.find((p) => p.id === pedidoId) : null)
  return alvo ? resolverIndenizacaoPedidoImh(alvo, data) : null
}

type PedidoValorIndenizadoProps = (
  | { pedido: Pedido; pedidoId?: never }
  | { pedido?: never; pedidoId: string }
) & {
  variant?: 'chip' | 'text' | 'drawer'
}

export function PedidoValorIndenizado({
  pedido,
  pedidoId,
  variant = 'chip',
}: PedidoValorIndenizadoProps) {
  const indenizacao = usePedidoIndenizacaoImh(pedido, pedidoId)
  if (!indenizacao) return null
  const texto = [indenizacao.label, indenizacao.percentual, formatCurrency(indenizacao.valor)]
    .filter(Boolean)
    .join(' ')
  if (variant === 'drawer') {
    return <span style={{ marginLeft: 10, color: '#93c5fd' }}>{texto}</span>
  }
  if (variant === 'text') {
    return (
      <Typography
        component="span"
        variant="body2"
        sx={{ fontWeight: 700, color: 'primary.main', ml: 0.5 }}
      >
        {texto}
      </Typography>
    )
  }
  return <Chip label={texto} size="small" variant="outlined" color="primary" />
}
