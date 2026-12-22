import { describe, expect, it } from 'vitest'
import type { AppData, User } from '@/types'
import {
  mergeAppStatePayloadForRole,
  mergeAppStateUsuarios,
} from '@/data/persistence/appStateScopedMerge'

function user(partial: Partial<User> & Pick<User, 'id' | 'nome' | 'perfil'>): User {
  return {
    posto: '',
    graduacao: '',
    login: partial.login || partial.id,
    clinicaId: null,
    ativo: true,
    ...partial,
  }
}

describe('mergeAppStateUsuarios', () => {
  it('impede setor de apagar gestor e de mudar o perfil dele', () => {
    const existing = [
      user({ id: 'g1', nome: 'Gestor', perfil: 'GESTOR', login: 'gestor' }),
      user({ id: 'c1', nome: 'Clinica', perfil: 'CLINICA', login: 'opme' }),
    ]
    const incoming = [
      user({ id: 'g1', nome: 'Hack', perfil: 'CLINICA', login: 'gestor', ativo: false }),
      user({ id: 'c1', nome: 'Clinica Nova', perfil: 'CLINICA', login: 'opme' }),
    ]
    const merged = mergeAppStateUsuarios(existing, incoming)
    expect(merged).toHaveLength(2)
    const gestor = merged.find((u) => u.id === 'g1')!
    expect(gestor.perfil).toBe('GESTOR')
    expect(gestor.ativo).toBe(true)
    expect(gestor.nome).toBe('Hack')
    expect(merged.find((u) => u.id === 'c1')!.nome).toBe('Clinica Nova')
  })

  it('preserva usuario existente omitido no payload do setor', () => {
    const existing = [
      user({ id: 'a', nome: 'A', perfil: 'AUDITORIA' }),
      user({ id: 'b', nome: 'B', perfil: 'CLINICA' }),
    ]
    const incoming = [user({ id: 'b', nome: 'B2', perfil: 'CLINICA' })]
    const merged = mergeAppStateUsuarios(existing, incoming)
    expect(merged.map((u) => u.id).sort()).toEqual(['a', 'b'])
  })
})

describe('mergeAppStatePayloadForRole', () => {
  const base = {
    usuarios: [],
    clinicas: [],
    empresas: [],
    materiais: [],
    workflowEtapas: [{ id: 'e1' } as AppData['workflowEtapas'][number]],
    pedidos: [],
    solemp: [],
    notasFiscais: [],
    historico: [],
    arquivos: [],
    notificacoes: [],
    reversoes: [],
    credenciais: { gestor: { senha: 'x', userId: 'g1' } },
    tenantMeta: {
      orgCode: 'ABC',
      ownerEmail: 'a@b.c',
      ownerUid: 'u1',
      createdAt: '2024-01-01',
    },
    pedidosExcluidosIds: ['p-old'],
  } as AppData

  it('admin grava payload integral', () => {
    const incoming = {
      ...base,
      pedidosExcluidosIds: ['p-new'],
      credenciais: {},
    } as AppData
    const merged = mergeAppStatePayloadForRole(base, incoming, true)
    expect(merged.pedidosExcluidosIds).toEqual(['p-new'])
    expect(merged.credenciais).toEqual({})
  })

  it('setor preserva chaves sensiveis e ainda atualiza pedidos', () => {
    const incoming = {
      ...base,
      pedidos: [{ id: 'pedido-1' } as AppData['pedidos'][number]],
      credenciais: {},
      workflowEtapas: [],
      tenantMeta: undefined,
      pedidosExcluidosIds: ['hack'],
    } as AppData
    const merged = mergeAppStatePayloadForRole(base, incoming, false)
    expect(merged.pedidos).toHaveLength(1)
    expect(merged.credenciais).toEqual(base.credenciais)
    expect(merged.workflowEtapas).toEqual(base.workflowEtapas)
    expect(merged.tenantMeta).toEqual(base.tenantMeta)
    expect(merged.pedidosExcluidosIds).toEqual(['p-old'])
  })

  it('setor nao cria chave sensivel que o servidor ainda nao tem', () => {
    const existing = { ...base, tenantMeta: undefined } as AppData
    delete (existing as { tenantMeta?: unknown }).tenantMeta
    const incoming = { ...base, credenciais: { hack: { senha: 'x', userId: 'h' } } } as AppData
    const merged = mergeAppStatePayloadForRole(existing, incoming, false)
    expect(merged.tenantMeta).toBeUndefined()
    expect(merged.credenciais).toEqual(base.credenciais)
  })

  it('primeiro estado (sem existente) grava o payload do setor integral', () => {
    const incoming = { ...base, pedidosExcluidosIds: ['p-first'] } as AppData
    expect(mergeAppStatePayloadForRole(null, incoming, false)).toBe(incoming)
  })
})
