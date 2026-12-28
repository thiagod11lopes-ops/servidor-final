import { describe, expect, it } from 'vitest'
import {
  abasArquivadosParaUsuario,
  etapasNavPermitidas,
  setorNavItemsParaUsuario,
} from '@/utils/setorNav'

describe('setorNav Empenhado', () => {
  it('dá a aba Empenhado a quem tem Aguardando NE', () => {
    const items = setorNavItemsParaUsuario({ perfil: 'FINANCEIRO', perfis: ['FINANCEIRO'] })
    expect(items.map((item) => item.label)).toEqual(['Aguardando NE', 'Empenhado'])
    expect(items[0]).toMatchObject({
      path: '/financeiro/timelines',
      etapa: 'DIV_MAT_FINANCAS',
    })
    expect(items[1]).toMatchObject({
      path: '/financeiro/timelines',
      etapa: 'DIV_MAT_EMPENHADO',
    })
    expect(etapasNavPermitidas({ perfil: 'FINANCEIRO', perfis: ['FINANCEIRO'] })).toContain(
      'DIV_MAT_EMPENHADO',
    )
  })

  it('dá a aba Empenhado também na cadeia Confecção + Aguardando NE', () => {
    const user = {
      perfil: 'CONFECCAO_SOLEMP' as const,
      perfis: ['CONFECCAO_SOLEMP', 'FINANCEIRO'] as Array<'CONFECCAO_SOLEMP' | 'FINANCEIRO'>,
    }
    const items = setorNavItemsParaUsuario(user)
    expect(items.map((item) => item.etapa)).toEqual([
      'DIV_MAT_CONFECCAO_SOLEMP',
      'DIV_MAT_FINANCAS',
      'DIV_MAT_EMPENHADO',
    ])
    expect(items[2]?.path).toBe('/ordenador/timelines')
  })

  it('dá a aba Indenizado a quem tem IMH', () => {
    const items = setorNavItemsParaUsuario({
      perfil: 'CONTABILIDADE_IMH',
      perfis: ['CONTABILIDADE_IMH'],
    })
    expect(items.map((item) => item.etapa)).toEqual([
      'DIV_MAT_CONTABILIDADE_IMH',
      'DIV_MAT_INDENIZADO',
    ])
    expect(items[1]).toMatchObject({
      path: '/ordenador/timelines',
      label: 'Indenizado',
    })
    expect(
      etapasNavPermitidas({ perfil: 'CONTABILIDADE_IMH', perfis: ['CONTABILIDADE_IMH'] }),
    ).toContain('DIV_MAT_INDENIZADO')
  })
})

describe('abas de arquivados', () => {
  it('separa Empenhado de Aguardando NE na ordem do menu', () => {
    expect(
      abasArquivadosParaUsuario({ perfil: 'FINANCEIRO', perfis: ['FINANCEIRO'] }).map(
        (aba) => aba.etapa,
      ),
    ).toEqual(['DIV_MAT_FINANCAS', 'DIV_MAT_EMPENHADO'])
  })

  it('separa Indenizado de IMH e segue a ordem do menu', () => {
    expect(
      abasArquivadosParaUsuario({
        perfil: 'AUDITORIA',
        perfis: ['AUDITORIA', 'CONTABILIDADE_IMH', 'FINANCEIRO'],
      }),
    ).toEqual([
      { etapa: 'DIV_MAT_AUDITORIA', label: 'Auditoria' },
      { etapa: 'DIV_MAT_CONTABILIDADE_IMH', label: 'IMH' },
      { etapa: 'DIV_MAT_INDENIZADO', label: 'Indenizado' },
      { etapa: 'DIV_MAT_FINANCAS', label: 'Aguardando NE' },
      { etapa: 'DIV_MAT_EMPENHADO', label: 'Empenhado' },
    ])
  })

  it('mantém uma aba só para Auditoria', () => {
    expect(
      abasArquivadosParaUsuario({ perfil: 'AUDITORIA', perfis: ['AUDITORIA'] }),
    ).toEqual([{ etapa: 'DIV_MAT_AUDITORIA', label: 'Auditoria' }])
  })
})
