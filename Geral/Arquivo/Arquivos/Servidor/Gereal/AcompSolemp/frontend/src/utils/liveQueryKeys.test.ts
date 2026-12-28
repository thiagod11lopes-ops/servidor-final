import { describe, expect, it } from 'vitest'
import { ALL_LIVE_QUERY_KEYS, queryKeysForChangedFields } from '@/utils/liveQueryKeys'

describe('queryKeysForChangedFields', () => {
  it('sem informação invalida tudo', () => {
    expect(queryKeysForChangedFields(undefined)).toEqual([...ALL_LIVE_QUERY_KEYS])
  })

  it('só chat: não toca nas listas de pedidos', () => {
    const keys = queryKeysForChangedFields(['chatMensagens'])
    expect(keys.sort()).toEqual(['chat-messages', 'chat-threads', 'chat-unread'])
  })

  it('só notificações invalida apenas notifications', () => {
    expect(queryKeysForChangedFields(['notificacoes'])).toEqual(['notifications'])
  })

  it('pedidos invalida listas/detalhes mas não o chat', () => {
    const keys = queryKeysForChangedFields(['pedidos'])
    expect(keys).toContain('ordenador-pedidos')
    expect(keys).toContain('clinica-pedidos')
    expect(keys).not.toContain('chat-unread')
    expect(keys.length).toBeLessThan(ALL_LIVE_QUERY_KEYS.length)
  })

  it('campo desconhecido cai no comportamento seguro (tudo)', () => {
    expect(queryKeysForChangedFields(['campoNovo'])).toEqual([...ALL_LIVE_QUERY_KEYS])
  })

  it('campos ignorados não invalidam nada', () => {
    expect(queryKeysForChangedFields(['syncMeta', 'tenantMeta'])).toEqual([])
  })

  it('lista vazia não invalida nada', () => {
    expect(queryKeysForChangedFields([])).toEqual([])
  })
})
