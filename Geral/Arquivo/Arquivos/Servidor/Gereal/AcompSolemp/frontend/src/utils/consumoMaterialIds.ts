export function rowIdFromPedidoId(pedidoId: string): string {
  return pedidoId.startsWith('pedido-') ? pedidoId.slice('pedido-'.length) : pedidoId
}

export function pedidoIdFromRowId(rowId: string): string {
  return `pedido-${rowId}`
}

export function createPedidoLoteId(): string {
  return `pedido-lote-${Date.now()}`
}

export function isPedidoLote(pedidoId: string): boolean {
  return pedidoId.startsWith('pedido-lote-')
}
