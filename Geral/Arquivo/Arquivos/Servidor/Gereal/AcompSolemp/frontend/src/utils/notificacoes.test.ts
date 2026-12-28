import { describe, expect, it } from 'vitest'
import type { Notification } from '@/types'
import { notificacaoVisivelParaGestor } from '@/utils/notificacoes'

function aviso(patch: Partial<Notification>): Notification {
  return {
    id: 'n1',
    tipo: 'ETAPA_PENDENTE',
    titulo: 'Auditoria — PED-1',
    mensagem: 'movimento',
    pedidoId: 'p1',
    reversaoId: null,
    perfilDestino: 'AUDITORIA',
    etapaChave: 'DIV_MAT_AUDITORIA',
    lida: false,
    data: '2026-12-23T00:00:00.000Z',
    ...patch,
  }
}

describe('notificacaoVisivelParaGestor', () => {
  it('mostra só reversão, aguardando empenho e finalização', () => {
    expect(notificacaoVisivelParaGestor(aviso({ tipo: 'REVERSAO_TIMELINE', perfilDestino: null }))).toBe(
      true,
    )
    expect(
      notificacaoVisivelParaGestor(
        aviso({ titulo: 'Aguardando Empenhar — PED-1', perfilDestino: null }),
      ),
    ).toBe(true)
    expect(
      notificacaoVisivelParaGestor(
        aviso({ titulo: 'Fluxo finalizado — PED-1', perfilDestino: null }),
      ),
    ).toBe(true)
    expect(
      notificacaoVisivelParaGestor(aviso({ tipo: 'PAGAMENTO_REALIZADO', perfilDestino: null })),
    ).toBe(true)
    expect(notificacaoVisivelParaGestor(aviso({ tipo: 'SOLEMP_CRIADA', perfilDestino: null }))).toBe(
      false,
    )
    expect(notificacaoVisivelParaGestor(aviso({}))).toBe(false)
  })
})
