import { describe, expect, it } from 'vitest'
import {
  chavesAtivas,
  createFluxoCriticoAppData,
  etapaByChave,
  historicoConcluido,
  pedidoOf,
  usersOf,
} from '@/test/fluxoCriticoFixture'
import { advancePedidoEtapa, revertPedidoEtapa } from '@/utils/workflowAdvance'

const PEDIDO_ID = 'ped-critico-1'

describe('advancePedidoEtapa', () => {
  it('conclui a Auditoria e abre a IMH (caso feliz)', () => {
    const data = createFluxoCriticoAppData()
    const users = usersOf(data)

    const next = advancePedidoEtapa(
      data,
      PEDIDO_ID,
      users.auditoria,
      'Planilha conferida.',
      etapaByChave(data, 'DIV_MAT_AUDITORIA').id,
    )

    expect(historicoConcluido(next, 'DIV_MAT_AUDITORIA')).toBe(true)
    expect(chavesAtivas(next, PEDIDO_ID)).toContain('DIV_MAT_CONTABILIDADE_IMH')
    expect(chavesAtivas(next, PEDIDO_ID)).not.toContain('DIV_MAT_AUDITORIA')
    expect(pedidoOf(next).concluido).toBe(false)
  })

  it('recusa avançar uma etapa que não está ativa no fluxo', () => {
    const data = createFluxoCriticoAppData()
    const users = usersOf(data)

    // IMH só abre depois que a Auditoria encaminha.
    expect(() =>
      advancePedidoEtapa(
        data,
        PEDIDO_ID,
        users.imh,
        'Tentativa fora de ordem.',
        etapaByChave(data, 'DIV_MAT_CONTABILIDADE_IMH').id,
      ),
    ).toThrow('Esta etapa não está ativa no fluxo paralelo')
  })

  it('recusa pedido inexistente', () => {
    const data = createFluxoCriticoAppData()
    const users = usersOf(data)

    expect(() => advancePedidoEtapa(data, 'ped-nao-existe', users.auditoria, 'x')).toThrow(
      'Pedido não encontrado',
    )
  })

  it('recusa avançar processo já encerrado', () => {
    const data = createFluxoCriticoAppData()
    const users = usersOf(data)
    data.pedidos[0] = { ...data.pedidos[0], concluido: true }

    expect(() =>
      advancePedidoEtapa(
        data,
        PEDIDO_ID,
        users.auditoria,
        'x',
        etapaByChave(data, 'DIV_MAT_AUDITORIA').id,
      ),
    ).toThrow('Processo já encerrado')
  })
})

describe('revertPedidoEtapa', () => {
  it('volta o pedido para a etapa anterior e registra a reversão pendente (caso feliz)', () => {
    const data = createFluxoCriticoAppData()
    const users = usersOf(data)
    const ordenadas = [...data.workflowEtapas].sort((a, b) => a.ordem - b.ordem)
    const atualId = pedidoOf(data).etapaAtualId
    const anterior = ordenadas[ordenadas.findIndex((e) => e.id === atualId) - 1]

    const next = revertPedidoEtapa(data, PEDIDO_ID, users.clinica, 'Dados incorretos', 'Clínica Teste')

    const pedido = pedidoOf(next)
    expect(pedido.etapaAtualId).toBe(anterior.id)
    expect(pedido.etapasAtivasIds).toEqual([anterior.id])
    expect(pedido.concluido).toBe(false)
    expect(next.reversoes).toHaveLength(1)
    expect(next.reversoes[0]).toMatchObject({
      pedidoId: PEDIDO_ID,
      motivo: 'Dados incorretos',
      status: 'PENDENTE',
    })
    expect(next.historico.some((h) => h.observacao?.startsWith('Reversão:'))).toBe(true)
  })

  it('recusa voltar a partir da primeira etapa', () => {
    const data = createFluxoCriticoAppData()
    const users = usersOf(data)
    const primeira = [...data.workflowEtapas].sort((a, b) => a.ordem - b.ordem)[0]
    data.pedidos[0] = { ...data.pedidos[0], etapaAtualId: primeira.id }

    expect(() =>
      revertPedidoEtapa(data, PEDIDO_ID, users.clinica, 'Motivo', 'Clínica Teste'),
    ).toThrow('Não é possível voltar nesta etapa')
  })

  it('recusa reverter processo já encerrado', () => {
    const data = createFluxoCriticoAppData()
    const users = usersOf(data)
    data.pedidos[0] = { ...data.pedidos[0], concluido: true }

    expect(() =>
      revertPedidoEtapa(data, PEDIDO_ID, users.clinica, 'Motivo', 'Clínica Teste'),
    ).toThrow('Processo já encerrado')
  })

  it('recusa pedido inexistente', () => {
    const data = createFluxoCriticoAppData()
    const users = usersOf(data)

    expect(() =>
      revertPedidoEtapa(data, 'ped-nao-existe', users.clinica, 'Motivo', 'Clínica Teste'),
    ).toThrow('Pedido não encontrado')
  })
})
