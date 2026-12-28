import { afterEach, describe, expect, it } from 'vitest'
import { applyRemoteAppData, clearAppDataCache, replaceAppDataCache } from '@/mocks/seed'
import { createFluxoCriticoAppData, etapaByChave } from '@/test/fluxoCriticoFixture'

function dados() {
  const data = createFluxoCriticoAppData()
  const ativo = data.pedidos[0]
  const final = etapaByChave(data, 'DIV_MAT_EMPENHADO').id
  data.pedidos.push({
    ...structuredClone(ativo),
    id: 'concluido',
    concluido: true,
    etapaAtualId: final,
    etapasAtivasIds: [],
    etapasHistorico: ativo.etapasHistorico.map((h) => ({ ...h, dataConclusao: h.dataInicio })),
  })
  return data
}

afterEach(() => clearAppDataCache())

describe('pedidos concluídos ao carregar dados', () => {
  it('mantém pedidos concluídos sem etapas ativas e preserva os pedidos em andamento', () => {
    const data = dados()
    const ativas = data.pedidos[0].etapasAtivasIds
    replaceAppDataCache(data)
    const result = applyRemoteAppData(data)
    expect(result.pedidos.find((p) => p.id === 'concluido')?.etapasAtivasIds).toEqual([])
    expect(result.pedidos.find((p) => p.id === 'ped-critico-1')?.etapasAtivasIds).toEqual(ativas)
  })

  it('mantém a compatibilidade com pedidos antigos em andamento sem etapas ativas', () => {
    const data = dados()
    data.pedidos[0].etapasAtivasIds = []
    replaceAppDataCache(data)
    const result = applyRemoteAppData(data)
    expect(result.pedidos[0].etapasAtivasIds).toEqual([data.pedidos[0].etapaAtualId])
  })

  it('corrige a cópia local anterior e preserva outras alterações locais', () => {
    const remoto = dados()
    const local = structuredClone(remoto)
    local.pedidos[1].etapasAtivasIds = [local.pedidos[1].etapaAtualId]
    local.pedidos[1].observacoes = 'Alteração local'
    replaceAppDataCache(local)

    const result = applyRemoteAppData(remoto)
    const concluido = result.pedidos.find((p) => p.id === 'concluido')
    expect(concluido?.concluido).toBe(true)
    expect(concluido?.etapasAtivasIds).toEqual([])
    expect(concluido?.observacoes).toBe('Alteração local')
  })
})
