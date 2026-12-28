import type { ImhAbaFormData, ImhAbaLinha } from '@/types'
import {
  createEmptyDivMaterialLinha,
  sortDivMaterialLinhas,
  withNormalizedDivMaterialLinha,
  type DivMaterialLinha,
} from '@/utils/divMaterialForm'
import { formatCnpj } from '@/utils/format'
import { parseValorBrasileiro } from '@/utils/consumoMaterialOds'
import { parseConmedQuantidade } from '@/utils/conmedComrjForm'
import {
  createEmptyImhAbaLinha,
  isVinculoTitular,
  normalizeImhVinculo,
  sortImhLinhasByData,
  withRecalculatedImhLinha,
} from '@/utils/imhAbaForm'
import { formatNip } from '@/utils/format'

export interface ImhDivMaterialParDraft {
  pairId: string
  imhId: string | null
  divId: string | null
  clinica: string
  numeroCp: string
  imh: ImhAbaLinha
  div: DivMaterialLinha
}

function novoToken(): string {
  return `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`
}

export function createPairId(): string {
  return `par-${novoToken()}`
}

function softKey(nip: string, data: string): string | null {
  const n = formatNip(nip.trim()) || nip.trim()
  const d = data.trim()
  if (!n || !d) return null
  return `${n}|${d}`
}

function linkKeyFromImh(linha: ImhAbaLinha): string | null {
  if (linha.pairId?.trim()) return `pair:${linha.pairId.trim()}`
  if (linha.id.startsWith('imh-auto-')) return linha.id.slice('imh-auto-'.length)
  return null
}

function linkKeyFromDiv(linha: DivMaterialLinha): string | null {
  if (linha.pairId?.trim()) return `pair:${linha.pairId.trim()}`
  const sourceKey = linha.sourceKey?.trim() ?? ''
  if (!sourceKey) return null
  const origem = sourceKey.slice(sourceKey.lastIndexOf('|') + 1)
  if (
    origem.startsWith('conmed-pac:') ||
    origem.startsWith('conmed-mat:') ||
    origem.startsWith('consumo:')
  ) {
    return origem
  }
  return null
}

export function findDivPar(
  imh: ImhAbaLinha,
  divLinhas: DivMaterialLinha[],
): DivMaterialLinha | null {
  const link = linkKeyFromImh(imh)
  if (link) {
    const found = divLinhas.find((linha) => linkKeyFromDiv(linha) === link)
    if (found) return found
  }
  const soft = softKey(imh.nip, imh.data)
  if (!soft) return null
  const matches = divLinhas.filter(
    (linha) => softKey(linha.nip, linha.dataProcedimento) === soft,
  )
  return matches.length === 1 ? matches[0] : null
}

export function findImhPar(
  div: DivMaterialLinha,
  imhLinhas: ImhAbaLinha[],
): ImhAbaLinha | null {
  const link = linkKeyFromDiv(div)
  if (link) {
    const found = imhLinhas.find((linha) => linkKeyFromImh(linha) === link)
    if (found) return found
  }
  const soft = softKey(div.nip, div.dataProcedimento)
  if (!soft) return null
  const matches = imhLinhas.filter((linha) => softKey(linha.nip, linha.data) === soft)
  return matches.length === 1 ? matches[0] : null
}

export function createEmptyParDraft(clinica: string, numeroCp: string): ImhDivMaterialParDraft {
  const pairId = createPairId()
  const imh = createEmptyImhAbaLinha()
  const div = createEmptyDivMaterialLinha()
  return {
    pairId,
    imhId: null,
    divId: null,
    clinica,
    numeroCp,
    imh: { ...imh, pairId },
    div: { ...div, pairId },
  }
}

export function draftFromImhLinha(
  form: ImhAbaFormData,
  linha: ImhAbaLinha,
  divLinhas: DivMaterialLinha[],
): ImhDivMaterialParDraft {
  const div = findDivPar(linha, divLinhas)
  const pairId = linha.pairId?.trim() || div?.pairId?.trim() || createPairId()
  return {
    pairId,
    imhId: linha.id,
    divId: div?.id ?? null,
    clinica: form.clinica,
    numeroCp: form.numeroCp,
    imh: { ...linha, pairId },
    div: div
      ? { ...div, pairId }
      : {
          ...createEmptyDivMaterialLinha(),
          pairId,
          dataProcedimento: linha.data,
          nip: linha.nip,
          nomePaciente: linha.nomeUsuario,
          descricaoMaterial: linha.descricao,
          valorTotal: linha.valorTotal,
        },
  }
}

export function draftFromDivLinha(
  form: ImhAbaFormData,
  linha: DivMaterialLinha,
  imhLinhas: ImhAbaLinha[],
): ImhDivMaterialParDraft {
  const imh = findImhPar(linha, imhLinhas)
  const pairId = linha.pairId?.trim() || imh?.pairId?.trim() || createPairId()
  return {
    pairId,
    imhId: imh?.id ?? null,
    divId: linha.id,
    clinica: form.clinica,
    numeroCp: form.numeroCp,
    imh: imh
      ? { ...imh, pairId }
      : {
          ...createEmptyImhAbaLinha(),
          pairId,
          data: linha.dataProcedimento,
          nip: linha.nip,
          nomeUsuario: linha.nomePaciente,
          descricao: linha.descricaoMaterial,
          valorTotal: linha.valorTotal,
        },
    div: { ...linha, pairId },
  }
}

function filled(value: string | undefined): boolean {
  return Boolean(value?.trim())
}

function nipCompleto(value: string | undefined): boolean {
  return (value ?? '').replace(/\D/g, '').length === 8
}

function dataExistente(value: string | undefined): boolean {
  const match = (value ?? '').trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2}|\d{4})$/)
  if (!match) return false
  const dia = Number(match[1])
  const mes = Number(match[2])
  const ano = match[3].length === 2 ? 2000 + Number(match[3]) : Number(match[3])
  const data = new Date(ano, mes - 1, dia)
  return data.getFullYear() === ano && data.getMonth() === mes - 1 && data.getDate() === dia
}

export type CampoParInvalido =
  | 'clinica'
  | 'numeroCp'
  | 'nip'
  | 'vinculo'
  | 'nipTitular'
  | 'nomeUsuario'
  | 'data'
  | 'valorUnit'
  | 'quantidade'
  | 'valorTotal'
  | 'descricao'
  | 'pctIndenizar'
  | 'dataProcedimento'
  | 'modalidadeLicitatoria'
  | 'uasg'
  | 'nupModalidade'
  | 'numeroItem'
  | 'descricaoMaterial'
  | 'nomePaciente'
  | 'nipDiv'
  | 'mapa'
  | 'valeSala'
  | 'vigencia'
  | 'nupSigad'
  | 'fornecedor'
  | 'cnpj'
  | 'valorTotalDiv'

const ROTULO_CAMPO_PAR: Record<CampoParInvalido, string> = {
  clinica: 'Clínica',
  numeroCp: 'Nº CP',
  nip: 'NIP',
  vinculo: 'Vínculo',
  nipTitular: 'NIP do titular',
  nomeUsuario: 'Nome do usuário',
  data: 'Data',
  valorUnit: 'Valor unitário',
  quantidade: 'Quantidade',
  valorTotal: 'Valor total da IMH',
  descricao: 'Descrição',
  pctIndenizar: '% a indenizar',
  dataProcedimento: 'Data do procedimento',
  modalidadeLicitatoria: 'Modalidade licitatória',
  uasg: 'UASG',
  nupModalidade: 'NUP da modalidade',
  numeroItem: 'Nº do item',
  descricaoMaterial: 'Descrição do material',
  nomePaciente: 'Nome do paciente',
  nipDiv: 'NIP da Div. Material',
  mapa: 'Mapa',
  valeSala: 'Vale de sala',
  vigencia: 'Vigência',
  nupSigad: 'NUP SIGAD',
  fornecedor: 'Fornecedor',
  cnpj: 'CNPJ',
  valorTotalDiv: 'Valor total da Div. Material',
}

export function camposInvalidosPar(draft: ImhDivMaterialParDraft): CampoParInvalido[] {
  const imh = withRecalculatedImhLinha(draft.imh)
  const div = draft.div
  const invalidos: CampoParInvalido[] = []
  const exigir = (ok: boolean, campo: CampoParInvalido) => {
    if (!ok) invalidos.push(campo)
  }
  const titular = isVinculoTitular(normalizeImhVinculo(imh.vinculo) || imh.vinculo)

  exigir(filled(draft.clinica), 'clinica')
  exigir(filled(draft.numeroCp), 'numeroCp')
  exigir(dataExistente(imh.data), 'data')
  exigir(nipCompleto(imh.nip), 'nip')
  exigir(filled(imh.nomeUsuario), 'nomeUsuario')
  exigir(filled(imh.vinculo), 'vinculo')
  exigir(filled(imh.descricao), 'descricao')
  exigir(nipCompleto(titular ? imh.nip : imh.nipTitular), 'nipTitular')
  exigir(parseValorBrasileiro(imh.valorUnit) > 0, 'valorUnit')
  exigir(parseConmedQuantidade(imh.quantidade) > 0, 'quantidade')
  exigir(parseValorBrasileiro(imh.valorTotal) > 0, 'valorTotal')
  exigir(filled(imh.pctIndenizar), 'pctIndenizar')

  exigir(dataExistente(div.dataProcedimento), 'dataProcedimento')
  exigir(filled(div.modalidadeLicitatoria), 'modalidadeLicitatoria')
  exigir(filled(div.uasg), 'uasg')
  exigir(filled(div.nupModalidade), 'nupModalidade')
  exigir(filled(div.numeroItem), 'numeroItem')
  exigir(filled(div.descricaoMaterial), 'descricaoMaterial')
  exigir(filled(div.nomePaciente), 'nomePaciente')
  exigir(nipCompleto(div.nip), 'nipDiv')
  exigir(filled(div.mapa), 'mapa')
  exigir(filled(div.valeSala), 'valeSala')
  exigir(filled(div.vigencia), 'vigencia')
  exigir(filled(div.nupSigad), 'nupSigad')
  exigir(filled(div.fornecedor), 'fornecedor')
  exigir(formatCnpj(div.cnpj).replace(/\D/g, '').length === 14, 'cnpj')
  exigir(
    parseValorBrasileiro(div.valorTotal) > 0 || parseValorBrasileiro(imh.valorTotal) > 0,
    'valorTotalDiv',
  )

  return invalidos
}

export function camposFaltandoPar(draft: ImhDivMaterialParDraft): string[] {
  return camposInvalidosPar(draft).map((campo) => ROTULO_CAMPO_PAR[campo])
}

export function aplicarParNasPlanilhas(input: {
  form: ImhAbaFormData
  divLinhas: DivMaterialLinha[]
  draft: ImhDivMaterialParDraft
}): { imh: ImhAbaFormData; divLinhas: DivMaterialLinha[]; imhId: string; divId: string } {
  const pairId = input.draft.pairId
  const imhLinha = withRecalculatedImhLinha({
    ...input.draft.imh,
    id: input.draft.imhId ?? input.draft.imh.id,
    pairId,
  })
  const divLinha = withNormalizedDivMaterialLinha({
    ...input.draft.div,
    id: input.draft.divId ?? input.draft.div.id,
    pairId,
    dataProcedimento: input.draft.div.dataProcedimento || imhLinha.data,
    nip: input.draft.div.nip || imhLinha.nip,
    valorTotal: input.draft.div.valorTotal || imhLinha.valorTotal,
  })

  const imhLinhas = input.draft.imhId
    ? input.form.linhas.map((linha) => (linha.id === input.draft.imhId ? imhLinha : linha))
    : [...input.form.linhas, imhLinha]
  const nextDiv = input.draft.divId
    ? input.divLinhas.map((linha) => (linha.id === input.draft.divId ? divLinha : linha))
    : [...input.divLinhas, divLinha]

  return {
    imh: {
      ...input.form,
      clinica: input.draft.clinica,
      numeroCp: input.draft.numeroCp,
      linhas: sortImhLinhasByData(imhLinhas),
    },
    divLinhas: sortDivMaterialLinhas(nextDiv),
    imhId: imhLinha.id,
    divId: divLinha.id,
  }
}

export function excluirParDasPlanilhas(input: {
  form: ImhAbaFormData
  divLinhas: DivMaterialLinha[]
  imhId?: string | null
  divId?: string | null
}): { imh: ImhAbaFormData; divLinhas: DivMaterialLinha[]; imhIds: string[]; divIds: string[] } {
  const imhIds = new Set<string>()
  const divIds = new Set<string>()

  if (input.imhId) {
    const imh = input.form.linhas.find((linha) => linha.id === input.imhId)
    if (imh) {
      imhIds.add(imh.id)
      const div = findDivPar(imh, input.divLinhas)
      if (div) divIds.add(div.id)
    }
  }
  if (input.divId) {
    const div = input.divLinhas.find((linha) => linha.id === input.divId)
    if (div) {
      divIds.add(div.id)
      const imh = findImhPar(div, input.form.linhas)
      if (imh) imhIds.add(imh.id)
    }
  }

  return {
    imh: {
      ...input.form,
      linhas: input.form.linhas.filter((linha) => !imhIds.has(linha.id)),
      finalizedImhIds: (input.form.finalizedImhIds ?? []).filter((id) => !imhIds.has(id)),
      devolvidosImhIds: (input.form.devolvidosImhIds ?? []).filter((id) => !imhIds.has(id)),
    },
    divLinhas: input.divLinhas.filter((linha) => !divIds.has(linha.id)),
    imhIds: [...imhIds],
    divIds: [...divIds],
  }
}
