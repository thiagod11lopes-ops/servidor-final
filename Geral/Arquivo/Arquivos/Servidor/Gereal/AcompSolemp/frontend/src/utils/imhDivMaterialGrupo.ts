import type { ImhAbaFormData } from '@/types'
import type { DivMaterialLinha } from '@/utils/divMaterialForm'
import { normalizeImhNipKey } from '@/utils/imhAbaForm'
import {
  draftFromDivLinha,
  draftFromImhLinha,
  type ImhDivMaterialParDraft,
} from '@/utils/imhDivMaterialPar'

export interface ImhDivMaterialGrupo {
  drafts: ImhDivMaterialParDraft[]
  inicial: number
  rascunhosAtuais?: ImhDivMaterialParDraft[]
  adicionarAoAbrir?: boolean
}

/** Reúne os procedimentos do mesmo paciente nas duas planilhas, sem duplicar pares. */
export function criarGrupoMesmoPaciente(input: {
  form: ImhAbaFormData
  divLinhas: DivMaterialLinha[]
  origem: 'imh' | 'div'
  linhaId: string
  permitidos?: ReadonlySet<string> | null
}): ImhDivMaterialGrupo | null {
  const { form, divLinhas, origem, linhaId, permitidos } = input
  const imhSelecionada =
    origem === 'imh' ? form.linhas.find((linha) => linha.id === linhaId) : undefined
  const divSelecionada =
    origem === 'div' ? divLinhas.find((linha) => linha.id === linhaId) : undefined
  if (!imhSelecionada && !divSelecionada) return null

  const selecionado = imhSelecionada
    ? draftFromImhLinha(form, imhSelecionada, divLinhas)
    : draftFromDivLinha(form, divSelecionada!, form.linhas)
  const key = normalizeImhNipKey(imhSelecionada?.nip ?? divSelecionada?.nip ?? '')
  if (!key) return { drafts: [selecionado], inicial: 0 }

  const drafts: ImhDivMaterialParDraft[] = []
  const usadosImh = new Set<string>()
  const usadosDiv = new Set<string>()
  let inicial = 0

  const adicionar = (draft: ImhDivMaterialParDraft, escolhido = false) => {
    if (!escolhido) {
      if (
        (draft.imhId && draft.imhId === selecionado.imhId) ||
        (draft.divId && draft.divId === selecionado.divId)
      ) {
        return
      }
      if (permitidos) {
        if (
          (draft.imhId && !permitidos.has(draft.imhId)) ||
          (draft.divId && !permitidos.has(draft.divId))
        ) {
          return
        }
      }
    }
    if (
      (draft.imhId && usadosImh.has(draft.imhId)) ||
      (draft.divId && usadosDiv.has(draft.divId))
    ) {
      return
    }
    if (draft.imhId) usadosImh.add(draft.imhId)
    if (draft.divId) usadosDiv.add(draft.divId)
    if (escolhido) inicial = drafts.length
    drafts.push(draft)
  }

  const mesmoNip = (nip: string | undefined) => normalizeImhNipKey(nip ?? '') === key

  const adicionarImh = () => {
    for (const linha of form.linhas) {
      if (origem === 'imh' && linha.id === linhaId) adicionar(selecionado, true)
      else if (!usadosImh.has(linha.id) && mesmoNip(linha.nip)) {
        adicionar(draftFromImhLinha(form, linha, divLinhas))
      }
    }
  }
  const adicionarDiv = () => {
    for (const linha of divLinhas) {
      if (origem === 'div' && linha.id === linhaId) adicionar(selecionado, true)
      else if (!usadosDiv.has(linha.id) && mesmoNip(linha.nip)) {
        adicionar(draftFromDivLinha(form, linha, form.linhas))
      }
    }
  }

  if (origem === 'imh') {
    adicionarImh()
    adicionarDiv()
  } else {
    adicionarDiv()
    adicionarImh()
  }
  return { drafts, inicial }
}
