import { describe, expect, it } from 'vitest'
import { EMPTY_IMH_ABA_FORM } from '@/utils/imhAbaForm'
import { createEmptyDivMaterialLinha } from '@/utils/divMaterialForm'
import {
  aplicarParNasPlanilhas,
  camposFaltandoPar,
  createEmptyParDraft,
  draftFromImhLinha,
  excluirParDasPlanilhas,
  findDivPar,
} from '@/utils/imhDivMaterialPar'

describe('par IMH e Div. Material', () => {
  it('encontra o par pelo vínculo de importação', () => {
    const imh = {
      id: 'imh-auto-consumo:abc',
      data: '10/01/26',
      nip: '00.0000.00',
      nomeUsuario: 'PACIENTE',
      vinculo: 'TITULAR',
      descricao: 'PROC',
      nipTitular: '00.0000.00',
      valorUnit: '10,00',
      quantidade: '1',
      valorTotal: '10,00',
      pctIndenizar: '20%',
    }
    const div = {
      ...createEmptyDivMaterialLinha(),
      id: 'div-1',
      nip: '00.0000.00',
      dataProcedimento: '10/01/26',
      sourceKey: '00000000|10/01/26|consumo:abc',
    }
    expect(findDivPar(imh, [div])?.id).toBe('div-1')
  })

  it('grava uma linha nova nas duas planilhas', () => {
    const draft = createEmptyParDraft('CLINICA', '1/2026')
    draft.imh = {
      ...draft.imh,
      data: '10/01/26',
      nip: '00.0000.00',
      nomeUsuario: 'PACIENTE',
      vinculo: 'TITULAR',
      descricao: 'PROC',
      valorUnit: '10,00',
      quantidade: '2',
    }
    draft.div = {
      ...draft.div,
      modalidadeLicitatoria: 'PREGAO',
      uasg: '123',
      nupModalidade: 'NUP',
      numeroItem: '1',
      descricaoMaterial: 'PROC',
      nomePaciente: 'PACIENTE',
      nip: '00.0000.00',
      mapa: '1',
      valeSala: 'VS',
      vigencia: '2026',
      nupSigad: 'SIGAD',
      fornecedor: 'FORN',
      cnpj: '12.345.678/0001-95',
      dataProcedimento: '10/01/26',
    }
    expect(camposFaltandoPar(draft)).toEqual([])
    const saved = aplicarParNasPlanilhas({
      form: EMPTY_IMH_ABA_FORM,
      divLinhas: [],
      draft,
    })
    expect(saved.imh.linhas).toHaveLength(1)
    expect(saved.divLinhas).toHaveLength(1)
    expect(saved.imh.linhas[0]?.pairId).toBe(saved.divLinhas[0]?.pairId)
  })

  it('ao editar sem par, prepara a linha que falta', () => {
    const draft = draftFromImhLinha(
      { ...EMPTY_IMH_ABA_FORM, clinica: 'CLINICA', numeroCp: '1/2026' },
      {
        id: 'imh-solta',
        data: '10/01/26',
        nip: '00.0000.00',
        nomeUsuario: 'PACIENTE',
        vinculo: '',
        descricao: 'PROC',
        nipTitular: '',
        valorUnit: '',
        quantidade: '1',
        valorTotal: '',
        pctIndenizar: '',
      },
      [],
    )
    expect(draft.divId).toBeNull()
    expect(draft.div.nip).toBe('00.0000.00')
  })

  it('exclui o par nas duas planilhas', () => {
    const draft = createEmptyParDraft('CLINICA', '1/2026')
    const saved = aplicarParNasPlanilhas({
      form: EMPTY_IMH_ABA_FORM,
      divLinhas: [],
      draft: {
        ...draft,
        imh: { ...draft.imh, data: '10/01/26', nip: '1', descricao: 'A' },
        div: { ...draft.div, dataProcedimento: '10/01/26', nip: '1', descricaoMaterial: 'A' },
      },
    })
    const removed = excluirParDasPlanilhas({
      form: saved.imh,
      divLinhas: saved.divLinhas,
      imhId: saved.imhId,
    })
    expect(removed.imh.linhas).toHaveLength(0)
    expect(removed.divLinhas).toHaveLength(0)
  })
})
