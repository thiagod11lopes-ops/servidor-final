import { describe, expect, it } from 'vitest'
import { isChunkLoadError } from '@/routes/lazyWithRetry'

describe('isChunkLoadError', () => {
  it('reconhece falha de módulo dinâmico', () => {
    expect(
      isChunkLoadError(
        new Error(
          'Failed to fetch dynamically imported module: https://192.168.0.177/assets/GestorTimelinesPage.js',
        ),
      ),
    ).toBe(true)
  })

  it('não trata erro de tela como falha de arquivo', () => {
    expect(isChunkLoadError(new Error('Pedido não encontrado'))).toBe(false)
  })
})
