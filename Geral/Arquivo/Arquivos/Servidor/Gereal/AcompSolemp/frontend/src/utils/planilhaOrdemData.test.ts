import { describe, expect, it } from 'vitest'
import { createEmptyDivMaterialLinha, sortDivMaterialLinhas } from '@/utils/divMaterialForm'
import { createEmptyImhAbaLinha, sortImhLinhasByData } from '@/utils/imhAbaForm'

describe('ordem por data das planilhas', () => {
  it('IMH deixa a data mais recente na última linha e agrupa o NIP na mesma data', () => {
    const linhas = sortImhLinhasByData([
      { ...createEmptyImhAbaLinha(), id: 'sem-data', data: '', nip: '10', nomeUsuario: 'SEM DATA' },
      { ...createEmptyImhAbaLinha(), id: 'recente', data: '20/12/26', nip: '20', nomeUsuario: 'B' },
      { ...createEmptyImhAbaLinha(), id: 'antiga-b', data: '10/01/26', nip: '20', nomeUsuario: 'B' },
      { ...createEmptyImhAbaLinha(), id: 'antiga-a', data: '10/01/26', nip: '10', nomeUsuario: 'A' },
    ])
    expect(linhas.map((linha) => linha.id)).toEqual(['antiga-a', 'antiga-b', 'recente', 'sem-data'])
  })

  it('Div. Material deixa a data mais recente na última linha', () => {
    const linhas = sortDivMaterialLinhas([
      { ...createEmptyDivMaterialLinha(), id: 'recente', dataProcedimento: '20/12/26', nip: '2', nomePaciente: 'B' },
      { ...createEmptyDivMaterialLinha(), id: 'antiga', dataProcedimento: '10/01/26', nip: '1', nomePaciente: 'A' },
      { ...createEmptyDivMaterialLinha(), id: 'sem-data', dataProcedimento: '', nip: '3', nomePaciente: 'C' },
    ])
    expect(linhas.map((linha) => linha.id)).toEqual(['antiga', 'recente', 'sem-data'])
  })
})
