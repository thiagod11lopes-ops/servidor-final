import type { ConmedComrjFormData, ImhAbaFormData, ImhAbaLinha } from '@/types'
import type { CreatePedidoInput } from '@/services/clinicaPedidoService'
import {
  formatConmedData,
  formatConmedMoeda,
  formatConmedNumero,
  formatConmedPacienteNip,
  formatConmedQuantidade,
  formatConmedUppercase,
} from '@/utils/conmedComrjForm'
import {
  formatValorBrasileiro,
  parseValorBrasileiro,
  type ConsumoMaterialRow,
} from '@/utils/consumoMaterialOds'
import type { ImhPlanilha } from '@/utils/imhPlanilhaTemplate'
import { formatNip } from '@/utils/format'
import {
  isPctIndenizarManualPorVinculo,
  parsePctIndenizar,
  pctIndenizarFromVinculo,
} from '@/utils/pctIndenizarVinculo'

export function createEmptyImhAbaLinha(): ImhAbaLinha {
  return {
    id: `imh-linha-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    data: '',
    nip: '',
    nomeUsuario: '',
    vinculo: '',
    descricao: '',
    nipTitular: '',
    valorUnit: '',
    quantidade: '1',
    valorTotal: '',
    pctIndenizar: '',
  }
}

export const EMPTY_IMH_ABA_FORM: ImhAbaFormData = {
  clinica: '',
  numeroCp: '',
  linhas: [],
  finalizedImhIds: [],
  devolvidosImhIds: [],
}

export const IMH_ABA_COLUNAS = [
  { key: 'data', label: 'DATA', width: 88 },
  { key: 'nip', label: 'NIP', width: 108 },
  { key: 'nomeUsuario', label: 'NOME DO USUÁRIO', width: 220 },
  { key: 'vinculo', label: 'VÍNCULO', width: 140 },
  { key: 'descricao', label: 'DESCRIÇÃO DO PROCEDIMENTO/MEDICAMENTO', width: 360 },
  { key: 'nipTitular', label: 'NIP DO TITULAR', width: 108 },
  { key: 'valorUnit', label: 'VALOR UNIT', width: 110 },
  { key: 'quantidade', label: 'QUANTI.', width: 72 },
  { key: 'valorTotal', label: 'VALOR TOTAL', width: 110 },
  { key: 'pctIndenizar', label: '% A INDENIZAR', width: 120 },
] as const

export type ImhAbaColunaKey = (typeof IMH_ABA_COLUNAS)[number]['key']

export const IMH_ABA_INSTITUICAO = 'MARINHA DO BRASIL'
export const IMH_ABA_HOSPITAL = 'HOSPITAL NAVAL MARCÍLIO DIAS'

export function isVinculoTitular(vinculo: string): boolean {
  return vinculo.trim().toUpperCase() === 'TITULAR'
}

/** Normaliza rótulos legados de vínculo da IMH (alinhado ao PME). */
export function normalizeImhVinculo(vinculo: string): string {
  const n = vinculo
    .trim()
    .toUpperCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
  if (!n) return ''
  if (n === 'OUTRO' || n === 'OUTROS') return 'OUTROS'
  if (n === 'PENSIONISTA') return 'PENSIONISTA'
  if (n.includes('INDIRETO')) return 'DEPENDENTE INDIRETO'
  if (n.includes('DIRETO') || n === 'DEPENDENTE') return 'DEPENDENTE DIRETO'
  if (n === 'TITULAR') return 'TITULAR'
  return vinculo.trim().toUpperCase()
}

function looksLikePercentualIndenizar(raw: string): boolean {
  const t = raw.trim()
  if (!t) return false
  if (t.includes('%')) return parsePctIndenizar(t) > 0 || t.replace(/\s/g, '') === '0%'
  // Aceita 0–100 sem símbolo; rejeita valores monetários típicos (> 100).
  const n = parseFloat(t.replace(/\./g, '').replace(',', '.'))
  return Number.isFinite(n) && n >= 0 && n <= 100
}

function formatPctIndenizarDisplay(raw: string): string {
  const pct = parsePctIndenizar(raw)
  if (pct <= 0) return ''
  const asPercent = pct * 100
  const rounded = Number.isInteger(asPercent)
    ? String(asPercent)
    : String(Math.round(asPercent * 100) / 100).replace('.', ',')
  return `${rounded}%`
}

/**
 * % A INDENIZAR conforme vínculo PME (não é valor monetário):
 * TITULAR / DEPENDENTE DIRETO / PENSIONISTA → 20%
 * DEPENDENTE INDIRETO → 100%
 * OUTROS / vazio → manual (string vazia aqui; o formulário preserva o digitado)
 */
export function pctIndenizarFromVinculoETotal(vinculo: string, _valorTotal?: string): string {
  return pctIndenizarFromVinculo(normalizeImhVinculo(vinculo) || vinculo) ?? ''
}

/** Valor monetário a indenizar = VALOR TOTAL × % A INDENIZAR. */
export function linhaImhValorIndenizarNumerico(linha: ImhAbaLinha): number {
  const total = linhaImhValorTotalNumerico(linha)
  const pct = parsePctIndenizar(linha.pctIndenizar)
  return total > 0 && pct > 0 ? total * pct : 0
}

export function withRecalculatedImhLinha(linha: ImhAbaLinha): ImhAbaLinha {
  const qtd = parseQuantidade(linha.quantidade)
  const unit = parseValorBrasileiro(linha.valorUnit)
  const total = qtd > 0 && unit > 0 ? unit * qtd : parseValorBrasileiro(linha.valorTotal)
  const nip = linha.nip.trim()
  const vinculo = normalizeImhVinculo(linha.vinculo)
  const nipTitular = isVinculoTitular(vinculo) ? nip : linha.nipTitular.trim()
  const valorTotal = total > 0 ? formatValorBrasileiro(total) : linha.valorTotal.trim()
  const autoPct = pctIndenizarFromVinculo(vinculo)
  const pctIndenizar =
    autoPct !== null
      ? autoPct
      : looksLikePercentualIndenizar(linha.pctIndenizar)
        ? formatPctIndenizarDisplay(linha.pctIndenizar)
        : ''
  return {
    ...linha,
    nip,
    vinculo,
    nipTitular,
    valorTotal,
    pctIndenizar,
  }
}

export { isPctIndenizarManualPorVinculo }

function parseQuantidade(raw: string): number {
  const cleaned = raw.trim().replace(/\./g, '').replace(',', '.')
  const n = parseFloat(cleaned)
  return Number.isFinite(n) && n > 0 ? n : 0
}

/** Chave estável do NIP para agrupar merge/seleção (só dígitos; senão texto normalizado). */
export function normalizeImhNipKey(nip: string): string {
  return nip.trim().replace(/\D/g, '') || nip.trim().toLowerCase()
}

/**
 * Linhas do mesmo NIP que `linhaId` (ordem da planilha).
 * NIP vazio → só a própria linha.
 */
export function imhLinhasMesmoNipQue(
  linhas: ImhAbaLinha[],
  linhaId: string,
): ImhAbaLinha[] {
  const base = linhas.find((l) => l.id === linhaId)
  if (!base) return []
  const key = normalizeImhNipKey(base.nip)
  if (!key) return [base]
  return linhas.filter((l) => normalizeImhNipKey(l.nip) === key)
}

export function linhaHasContent(linha: ImhAbaLinha): boolean {
  return Boolean(
    linha.data.trim() ||
      linha.nip.trim() ||
      linha.nomeUsuario.trim() ||
      linha.vinculo.trim() ||
      linha.descricao.trim() ||
      linha.nipTitular.trim() ||
      linha.valorUnit.trim() ||
      (linha.quantidade.trim() && linha.quantidade.trim() !== '1') ||
      linha.valorTotal.trim() ||
      linha.pctIndenizar.trim(),
  )
}

export function normalizeImhAbaForm(value: ImhAbaFormData | undefined): ImhAbaFormData {
  const linhasRaw = Array.isArray(value?.linhas) ? value.linhas : []
  const linhas = sortImhLinhasByData(
    linhasRaw
      .filter((item) => item && typeof item === 'object')
      .map((item) =>
        withRecalculatedImhLinha({
          id: item.id || createEmptyImhAbaLinha().id,
          data: item.data ?? '',
          nip: item.nip ?? '',
          nomeUsuario: item.nomeUsuario ?? '',
          vinculo: item.vinculo ?? '',
          descricao: item.descricao ?? '',
          nipTitular: item.nipTitular ?? '',
          valorUnit: item.valorUnit ?? '',
          quantidade: item.quantidade ?? '',
          valorTotal: item.valorTotal ?? '',
          pctIndenizar: item.pctIndenizar ?? '',
          pairId: item.pairId?.trim() || undefined,
        }),
      )
      .filter((linha) => linhaHasContent(linha)),
  )
  const linhaIds = new Set(linhas.map((l) => l.id))
  return {
    clinica: value?.clinica ?? '',
    numeroCp: value?.numeroCp ?? '',
    linhas,
    finalizedImhIds: (value?.finalizedImhIds ?? []).filter((id) => linhaIds.has(id)),
    devolvidosImhIds: (value?.devolvidosImhIds ?? []).filter((id) => linhaIds.has(id)),
  }
}

function formatDataHoje(): string {
  const d = new Date()
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`
}

export function buildImhPlanilhaFromAbaForm(
  form: ImhAbaFormData,
  linhas: ImhAbaLinha[],
): ImhPlanilha {
  return {
    cabecalho: {
      numeroRelacao: form.numeroCp.trim(),
      pregaoTad: '',
      data: formatDataHoje(),
      vigencia: '',
      processo: '',
      fornecedor: form.clinica.trim(),
    },
    linhas: linhas.map((linha, index) => {
      const valorFmt =
        linha.valorTotal.trim() ||
        (parseValorBrasileiro(linha.valorUnit) > 0
          ? formatValorBrasileiro(parseValorBrasileiro(linha.valorUnit))
          : '')
      return {
        id: `imh-aba-${linha.id}`,
        pacienteGrupoId: linha.id,
        isLinhaPaciente: true,
        numero: String(index + 1),
        nip: linha.nip,
        iniciais: linha.nomeUsuario,
        data: linha.data,
        procedimento: linha.descricao,
        mapaSala: '',
        danfe: '',
        item: '',
        nebPi: '',
        descricaoMaterial: linha.descricao,
        qt: linha.quantidade.trim() || '1',
        valorUnit: linha.valorUnit || valorFmt,
        valorTotal: valorFmt || linha.valorUnit,
        subtotalPaciente: valorFmt || linha.valorUnit,
      }
    }),
  }
}

export function imhAbaLinhasToPedidoInput(
  linhas: ImhAbaLinha[],
  clinicaNome: string,
): CreatePedidoInput {
  if (linhas.length === 1) {
    const linha = linhas[0]
    const valor =
      parseValorBrasileiro(linha.valorTotal) ||
      parseValorBrasileiro(linha.valorUnit) ||
      0.01
    const qtd = parseQuantidade(linha.quantidade) || 1
    const vinculoRaw = linha.vinculo.trim().toUpperCase()
    const vinculo = vinculoRaw.includes('DEP') ? 'DEPENDENTE' : 'TITULAR'
    return {
      consumoRowIds: [linha.id],
      paciente: {
        nome: linha.nomeUsuario.trim() || '—',
        vinculo,
        nip: linha.nip.trim() || '—',
        nipTitular: linha.nipTitular.trim() || linha.nip.trim() || '—',
        nomeTitular: linha.nomeUsuario.trim() || '—',
        tipoUsuario: 'MILITAR',
      },
      dadosClinica: {
        nomeClinica: clinicaNome,
        medico: '—',
        procedimento: linha.descricao.trim() || 'Procedimento IMH',
        dataCirurgia: new Date().toISOString().slice(0, 10),
        empresaConsignada: '—',
        pregao: '—',
        materialUtilizado: linha.descricao.trim() || 'Procedimento IMH',
        quantidade: qtd,
        valorUnitario: valor / qtd,
        valorTotal: valor,
        folhaSala: '',
        descricaoCirurgica: `Envio IMH para Auditoria — ${linha.nomeUsuario.trim() || 'paciente'}.`,
        etiquetas: '',
        fotos: [],
      },
    }
  }

  const valorTotal = linhas.reduce((sum, linha) => {
    const v = parseValorBrasileiro(linha.valorTotal) || parseValorBrasileiro(linha.valorUnit)
    return sum + (v > 0 ? v : 0)
  }, 0)
  const titulo = `Planilha IMH — ${linhas.length} lançamentos`

  return {
    consumoRowIds: linhas.map((linha) => linha.id),
    paciente: {
      nome: titulo,
      vinculo: 'TITULAR',
      nip: '—',
      nipTitular: '—',
      nomeTitular: titulo,
      tipoUsuario: 'MILITAR',
    },
    dadosClinica: {
      nomeClinica: clinicaNome,
      medico: '—',
      procedimento: `Lote IMH com ${linhas.length} lançamentos`,
      dataCirurgia: new Date().toISOString().slice(0, 10),
      empresaConsignada: '—',
      pregao: '—',
      materialUtilizado: `${linhas.length} itens IMH na planilha enviada`,
      quantidade: linhas.length,
      valorUnitario: valorTotal > 0 ? valorTotal / linhas.length : 0.01,
      valorTotal: valorTotal > 0 ? valorTotal : 0.01 * linhas.length,
      folhaSala: '',
      descricaoCirurgica: `Envio de planilha IMH com ${linhas.length} lançamentos para Auditoria.`,
      etiquetas: '',
      fotos: [],
    },
  }
}

export function markImhAbaLinhasFinalized(
  form: ImhAbaFormData,
  ids: string[],
): ImhAbaFormData {
  const next = new Set([...(form.finalizedImhIds ?? []), ...ids])
  const enviados = new Set(ids)
  return {
    ...form,
    finalizedImhIds: [...next],
    devolvidosImhIds: (form.devolvidosImhIds ?? []).filter((id) => !enviados.has(id)),
  }
}

const IMH_AUTO_PREFIX = 'imh-auto-'

function isImhAutoLinhaId(id: string): boolean {
  return id.startsWith(IMH_AUTO_PREFIX)
}

/**
 * Preenche a aba IMH a partir do MODELO (CONMED / Consumo), só com o que couber:
 * - descricao ← PROCEDIMENTO
 * - nomeUsuario ← INICIAIS (ou nome, se houver no Consumo)
 * - data, nip, valorUnit, quantidade, valorTotal quando existirem
 * - numeroCp ← Nº do cabeçalho CONMED
 * Não preenche: clínica, vínculo, NIP titular, % a indenizar.
 * Linhas manuais (sem prefixo imh-auto-) são preservadas.
 */
export function syncImhAbaFromFontes(
  current: ImhAbaFormData,
  input: {
    conmed?: ConmedComrjFormData
    consumoRows?: ConsumoMaterialRow[]
  },
): ImhAbaFormData {
  const autoLinhas: ImhAbaLinha[] = []
  const seen = new Set<string>()

  for (const row of input.consumoRows ?? []) {
    const nip = formatNip(row.nip.trim()) || row.nip.trim()
    const data = row.data.trim()
    const procedimento = row.procedimento.trim()
    if (!nip && !data && !procedimento && !row.nome.trim() && !row.iniciais.trim()) continue
    const key = `consumo:${row.id}`
    if (seen.has(key)) continue
    seen.add(key)
    const qtd = row.qtd.trim() || '1'
    const unit =
      row.valorUnitario.trim() ||
      (row.valorNumerico > 0 ? formatValorBrasileiro(row.valorNumerico) : row.valor.trim())
    autoLinhas.push(
      withRecalculatedImhLinha({
        id: `${IMH_AUTO_PREFIX}${key}`,
        data,
        nip,
        nomeUsuario: row.nome.trim() || row.iniciais.trim(),
        vinculo: '',
        descricao: procedimento,
        nipTitular: '',
        valorUnit: unit,
        quantidade: qtd,
        valorTotal: '',
        pctIndenizar: '',
      }),
    )
  }

  for (const paciente of input.conmed?.pacientes ?? []) {
    const nip = formatNip(paciente.nip.trim()) || paciente.nip.trim()
    const data = paciente.data.trim()
    const procedimento = paciente.procedimento.trim()
    const materiais = paciente.materiais ?? []
    if (materiais.length === 0) {
      const key = `conmed-pac:${paciente.id}`
      if (seen.has(key)) continue
      if (!nip && !data && !procedimento && !paciente.iniciais.trim()) continue
      seen.add(key)
      autoLinhas.push(
        withRecalculatedImhLinha({
          id: `${IMH_AUTO_PREFIX}${key}`,
          data,
          nip,
          nomeUsuario: paciente.iniciais.trim(),
          vinculo: '',
          descricao: procedimento,
          nipTitular: '',
          valorUnit: '',
          quantidade: '1',
          valorTotal: '',
          pctIndenizar: '',
        }),
      )
      continue
    }
    for (const mat of materiais) {
      const key = `conmed-mat:${mat.id}`
      if (seen.has(key)) continue
      seen.add(key)
      autoLinhas.push(
        withRecalculatedImhLinha({
          id: `${IMH_AUTO_PREFIX}${key}`,
          data,
          nip,
          nomeUsuario: paciente.iniciais.trim(),
          vinculo: '',
          descricao: procedimento,
          nipTitular: '',
          valorUnit: mat.valorUnit.trim(),
          quantidade: mat.qt.trim() || '1',
          valorTotal: mat.valorTotal.trim(),
          pctIndenizar: '',
        }),
      )
    }
  }

  const manuais = current.linhas.filter((linha) => !isImhAutoLinhaId(linha.id))
  const linhas = sortImhLinhasByData(
    [...autoLinhas, ...manuais].filter((linha) => linhaHasContent(linha)),
  )
  const linhaIds = new Set(linhas.map((l) => l.id))
  const numeroCp =
    input.conmed?.numero?.trim() || current.numeroCp.trim()

  return {
    clinica: current.clinica,
    numeroCp,
    linhas,
    finalizedImhIds: (current.finalizedImhIds ?? []).filter((id) => linhaIds.has(id)),
  }
}

/**
 * Ordena lançamentos IMH por data crescente (mais recente na última linha).
 * Na mesma data, agrupa o NIP para mesclar VALOR TOTAL e % A INDENIZAR, depois o nome.
 * Data vazia ou inválida fica no fim.
 */
const comparadorImh = new Intl.Collator('pt-BR')

export function sortImhLinhasByData(linhas: ImhAbaLinha[]): ImhAbaLinha[] {
  return [...linhas].sort((a, b) => {
    const dataCmp = parseImhDataSortKey(a.data) - parseImhDataSortKey(b.data)
    if (dataCmp !== 0) return dataCmp
    const nipA = normalizeImhNipKey(a.nip)
    const nipB = normalizeImhNipKey(b.nip)
    if (nipA && nipB) {
      const nipCmp = comparadorImh.compare(nipA, nipB)
      if (nipCmp !== 0) return nipCmp
    } else if (nipA || nipB) {
      return nipA ? -1 : 1
    }
    return comparadorImh.compare(a.nomeUsuario, b.nomeUsuario)
  })
}

function parseImhDataSortKey(data: string): number {
  const match = data.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/)
  if (!match) return Number.MAX_SAFE_INTEGER
  const day = parseInt(match[1], 10)
  const month = parseInt(match[2], 10)
  let year = parseInt(match[3], 10)
  if (match[3].length === 2) year += 2000
  if (!Number.isFinite(day) || !Number.isFinite(month) || !Number.isFinite(year)) {
    return Number.MAX_SAFE_INTEGER
  }
  return year * 10000 + month * 100 + day
}

export function imhFormHasPreviewContent(value: ImhAbaFormData): boolean {
  return Boolean(value.clinica.trim() || value.numeroCp.trim() || value.linhas.length > 0)
}

export function formatImhData(raw: string): string {
  return formatConmedData(raw)
}

export function formatImhNumeroCp(raw: string): string {
  return formatConmedNumero(raw)
}

export function formatImhNip(raw: string): string {
  return formatConmedPacienteNip(raw)
}

export function formatImhUppercase(raw: string): string {
  return formatConmedUppercase(raw)
}

export function formatImhQuantidade(raw: string): string {
  return formatConmedQuantidade(raw)
}

export function formatImhMoeda(raw: string): string {
  return formatConmedMoeda(raw)
}

export function calcImhTotalGeral(value: ImhAbaFormData): number {
  return value.linhas.reduce((sum, linha) => sum + parseValorBrasileiro(linha.valorTotal), 0)
}

/** Somas: VALOR TOTAL e valor monetário a indenizar (TOTAL × %). */
export function calcImhSomasValorEIndenizar(linhas: ImhAbaLinha[]): {
  valorTotal: number
  pctIndenizar: number
} {
  return linhas.reduce(
    (acc, linha) => ({
      valorTotal: acc.valorTotal + linhaImhValorTotalNumerico(linha),
      pctIndenizar: acc.pctIndenizar + linhaImhValorIndenizarNumerico(linha),
    }),
    { valorTotal: 0, pctIndenizar: 0 },
  )
}

/** Valor numérico da linha (QT × UNIT, senão VALOR TOTAL gravado). */
export function linhaImhValorTotalNumerico(linha: ImhAbaLinha): number {
  const qtd = parseQuantidade(linha.quantidade)
  const unit = parseValorBrasileiro(linha.valorUnit)
  if (qtd > 0 && unit > 0) return qtd * unit
  return parseValorBrasileiro(linha.valorTotal)
}

export type ImhValorTotalNipSpan = {
  /** Se false, a célula não é renderizada (coberta pelo rowSpan anterior). */
  show: boolean
  rowSpan: number
  text: string
  /** Soma do grupo (NIP repetido) ou da linha isolada. */
  soma: number
}

/** Alias: mesmo formato de merge por NIP usado em VALOR TOTAL e % A INDENIZAR. */
export type ImhNipMergeSpan = ImhValorTotalNipSpan

function buildImhNipGroupSpans(
  linhas: ImhAbaLinha[],
  somaLinha: (linha: ImhAbaLinha) => number,
  fallbackText: (linha: ImhAbaLinha) => string,
  options?: {
    /** Se true, a célula mostra o %/fallback — não a soma em R$. */
    preferFallbackText?: boolean
  },
): ImhNipMergeSpan[] {
  const spans: ImhNipMergeSpan[] = linhas.map(() => ({
    show: false,
    rowSpan: 1,
    text: '—',
    soma: 0,
  }))

  let i = 0
  while (i < linhas.length) {
    const nipKey = normalizeImhNipKey(linhas[i]?.nip ?? '')
    let j = i + 1
    if (nipKey) {
      while (j < linhas.length && normalizeImhNipKey(linhas[j]?.nip ?? '') === nipKey) {
        j += 1
      }
    }

    let soma = 0
    for (let k = i; k < j; k += 1) {
      soma += somaLinha(linhas[k]!)
    }
    const text = options?.preferFallbackText
      ? fallbackText(linhas[i]!)
      : soma > 0
        ? formatValorBrasileiro(soma)
        : fallbackText(linhas[i]!)
    spans[i] = { show: true, rowSpan: j - i, text, soma }
    for (let k = i + 1; k < j; k += 1) {
      spans[k] = { show: false, rowSpan: 1, text: '', soma: 0 }
    }
    i = j
  }

  return spans
}

/**
 * Mescla VALOR TOTAL por NIP repetido em sequências consecutivas:
 * uma célula com a soma, rowSpan cobrindo as linhas do mesmo NIP.
 */
export function buildImhValorTotalNipSpans(linhas: ImhAbaLinha[]): ImhValorTotalNipSpan[] {
  return buildImhNipGroupSpans(
    linhas,
    linhaImhValorTotalNumerico,
    (linha) => linha.valorTotal.trim() || '—',
  )
}

/**
 * Mescla % A INDENIZAR pelo mesmo agrupamento de NIP do VALOR TOTAL.
 * Célula mostra o % (20%/100%/manual); `span.soma` guarda TOTAL × % para chips/cards.
 */
export function buildImhPctIndenizarNipSpans(linhas: ImhAbaLinha[]): ImhNipMergeSpan[] {
  return buildImhNipGroupSpans(
    linhas,
    linhaImhValorIndenizarNumerico,
    (linha) => linha.pctIndenizar.trim() || '—',
    { preferFallbackText: true },
  )
}
