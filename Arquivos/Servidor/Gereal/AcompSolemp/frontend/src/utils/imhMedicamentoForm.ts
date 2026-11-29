import type { ImhMedicamentoFormData, ImhMedicamentoLinha } from '@/types'
import type { CreatePedidoInput } from '@/services/clinicaPedidoService'
import {
  formatImhData,
  formatImhMoeda,
  formatImhNip,
  formatImhQuantidade,
  formatImhUppercase,
} from '@/utils/imhAbaForm'
import {
  formatValorBrasileiro,
  parseValorBrasileiro,
} from '@/utils/consumoMaterialOds'
import type { ImhPlanilha } from '@/utils/imhPlanilhaTemplate'
import { parsePctIndenizar, pctIndenizarFromVinculo } from '@/utils/pctIndenizarVinculo'

export {
  isPctIndenizarManualPorVinculo,
  parsePctIndenizar,
  pctIndenizarFromVinculo,
} from '@/utils/pctIndenizarVinculo'

function formatDataHojeImh(): string {
  const d = new Date()
  const dd = String(d.getDate()).padStart(2, '0')
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  return `${dd}/${mm}/${d.getFullYear()}`
}

export function createEmptyImhMedicamentoLinha(): ImhMedicamentoLinha {
  return {
    id: `imh-med-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    data: formatDataHojeImh(),
    nip: '',
    nome: '',
    itemPme: '',
    lote: '',
    validade: '',
    qtd: '1',
    valorUnitario: '',
    total: '',
    nipTitular: '',
    postoGrad: '',
    vinculo: '',
    pctIndenizar: '',
    valorIndenizar: '',
    om: '',
    unidadeFornecimento: '',
    quantidadeAdquirida: '',
    qtdFornecidaOse: '',
    maneiraFornecimento: '',
  }
}

export const EMPTY_IMH_MEDICAMENTO_FORM: ImhMedicamentoFormData = {
  linhas: [],
  finalizedImhIds: [],
  devolvidosImhIds: [],
}

export const IMH_MEDICAMENTO_COLUNAS = [
  { key: 'data', label: 'DATA', width: 88 },
  { key: 'nip', label: 'NIP', width: 108 },
  { key: 'nome', label: 'NOME', width: 200 },
  {
    key: 'itemPme',
    label: 'ITEM (PME) — DESCRIÇÃO DO MEDICAMENTO',
    width: 280,
  },
  { key: 'lote', label: 'LOTE', width: 110 },
  { key: 'validade', label: 'VALIDADE', width: 100 },
  { key: 'qtd', label: 'QTD', width: 56 },
  { key: 'valorUnitario', label: 'VALOR UNITÁRIO', width: 110 },
  { key: 'total', label: 'TOTAL', width: 110 },
  { key: 'nipTitular', label: 'NIP TITULAR', width: 108 },
  { key: 'postoGrad', label: 'POSTO/GRAD', width: 100 },
  { key: 'vinculo', label: 'VINCULO', width: 100 },
  { key: 'pctIndenizar', label: '% A INDENIZAR', width: 100 },
  { key: 'valorIndenizar', label: 'VALOR A INDENIZAR', width: 130 },
  { key: 'unidadeFornecimento', label: 'UNIDADE DE FORNECIMENTO', width: 140 },
] as const

export type ImhMedicamentoColunaKey = (typeof IMH_MEDICAMENTO_COLUNAS)[number]['key']

/**
 * Colunas que seguem para a planilha IMH ao enviar.
 * Exclui LOTE, VALIDADE, UNIDADE DE FORNECIMENTO e colunas de estoque da clínica.
 */
export const IMH_MEDICAMENTO_COLUNAS_ENVIO_KEYS = [
  'data',
  'nip',
  'nome',
  'itemPme',
  'qtd',
  'valorUnitario',
  'total',
  'nipTitular',
  'postoGrad',
  'vinculo',
  'pctIndenizar',
  'valorIndenizar',
] as const satisfies readonly ImhMedicamentoColunaKey[]

export const IMH_MEDICAMENTO_COLUNAS_ENVIO = IMH_MEDICAMENTO_COLUNAS_ENVIO_KEYS.map(
  (key) => IMH_MEDICAMENTO_COLUNAS.find((col) => col.key === key)!,
)

export const IMH_MEDICAMENTO_WRAP_KEYS = new Set<ImhMedicamentoColunaKey>([
  'nome',
  'itemPme',
])

function parseQuantidade(raw: string): number {
  const cleaned = raw.trim().replace(/\./g, '').replace(',', '.')
  const n = parseFloat(cleaned)
  return Number.isFinite(n) && n > 0 ? n : 0
}

export function withRecalculatedImhMedicamentoLinha(
  linha: ImhMedicamentoLinha,
  precoTabela?: string,
): ImhMedicamentoLinha {
  const precoRef = precoTabela?.trim() || ''
  const unitario = precoRef || linha.valorUnitario
  const qtd = parseQuantidade(linha.qtd)
  const unit = parseValorBrasileiro(unitario)
  const total = qtd > 0 && unit > 0 ? unit * qtd : parseValorBrasileiro(linha.total)
  const totalFmt = total > 0 ? formatValorBrasileiro(total) : linha.total.trim()
  const autoPct = pctIndenizarFromVinculo(linha.vinculo)
  const pctIndenizar = autoPct !== null ? autoPct : linha.pctIndenizar.trim()
  const pct = parsePctIndenizar(pctIndenizar)
  const valorIndenizar = total > 0 && pct > 0 ? formatValorBrasileiro(total * pct) : ''
  return {
    ...linha,
    valorUnitario: precoRef || linha.valorUnitario,
    total: totalFmt,
    pctIndenizar,
    valorIndenizar,
  }
}

/** Valor monetário a indenizar = TOTAL × % (após regra de vínculo). */
export function linhaImhMedicamentoValorIndenizarNumerico(linha: ImhMedicamentoLinha): number {
  const recalc = withRecalculatedImhMedicamentoLinha(linha)
  return parseValorBrasileiro(recalc.valorIndenizar)
}

export function linhaImhMedicamentoHasContent(linha: ImhMedicamentoLinha): boolean {
  return Boolean(
    linha.data.trim() ||
      linha.nip.trim() ||
      linha.nome.trim() ||
      linha.itemPme.trim() ||
      linha.lote.trim() ||
      linha.validade.trim() ||
      (linha.qtd.trim() && linha.qtd.trim() !== '1') ||
      linha.valorUnitario.trim() ||
      linha.total.trim() ||
      linha.nipTitular.trim() ||
      linha.postoGrad.trim() ||
      linha.vinculo.trim() ||
      linha.pctIndenizar.trim() ||
      linha.valorIndenizar.trim() ||
      linha.om.trim() ||
      linha.unidadeFornecimento.trim() ||
      linha.quantidadeAdquirida.trim() ||
      linha.qtdFornecidaOse.trim() ||
      linha.maneiraFornecimento.trim(),
  )
}

export function normalizeImhMedicamentoForm(
  value: ImhMedicamentoFormData | undefined,
): ImhMedicamentoFormData {
  const linhasRaw = Array.isArray(value?.linhas) ? value.linhas : []
  const linhas = linhasRaw
    .filter((item) => item && typeof item === 'object')
    .map((item) =>
      withRecalculatedImhMedicamentoLinha({
        id: item.id || createEmptyImhMedicamentoLinha().id,
        data: item.data ?? '',
        nip: item.nip ?? '',
        nome: item.nome ?? '',
        itemPme: item.itemPme ?? '',
        lote: item.lote ?? '',
        validade: item.validade ?? '',
        qtd: item.qtd ?? '',
        valorUnitario: item.valorUnitario ?? '',
        total: item.total ?? '',
        nipTitular: item.nipTitular ?? '',
        postoGrad: item.postoGrad ?? '',
        vinculo: item.vinculo ?? '',
        pctIndenizar: item.pctIndenizar ?? '',
        valorIndenizar: item.valorIndenizar ?? '',
        om: item.om ?? '',
        unidadeFornecimento: item.unidadeFornecimento ?? '',
        quantidadeAdquirida: item.quantidadeAdquirida ?? '',
        qtdFornecidaOse: item.qtdFornecidaOse ?? '',
        maneiraFornecimento: item.maneiraFornecimento ?? '',
        listaMedicamentoId:
          typeof item.listaMedicamentoId === 'string' ? item.listaMedicamentoId : undefined,
        estoqueQtdMovida:
          typeof item.estoqueQtdMovida === 'string' ? item.estoqueQtdMovida : undefined,
      }),
    )
    .filter((linha) => linhaImhMedicamentoHasContent(linha))
  const linhaIds = new Set(linhas.map((l) => l.id))
  const finalizedRaw = Array.isArray(value?.finalizedImhIds) ? value.finalizedImhIds : []
  const devolvidosRaw = Array.isArray(value?.devolvidosImhIds) ? value.devolvidosImhIds : []
  return {
    linhas,
    finalizedImhIds: finalizedRaw.filter((id) => typeof id === 'string' && linhaIds.has(id)),
    devolvidosImhIds: devolvidosRaw.filter((id) => typeof id === 'string' && linhaIds.has(id)),
  }
}

function iniciaisFromNome(nome: string): string {
  const parts = nome
    .trim()
    .split(/\s+/)
    .filter(Boolean)
  if (parts.length === 0) return '—'
  if (parts.length === 1) return parts[0].slice(0, 3).toUpperCase()
  return `${parts[0][0] ?? ''}${parts[parts.length - 1][0] ?? ''}`.toUpperCase()
}

export function buildImhPlanilhaFromMedicamentoLinhas(
  linhas: ImhMedicamentoLinha[],
): ImhPlanilha {
  return {
    cabecalho: {
      numeroRelacao: '',
      pregaoTad: '',
      data: formatDataHojeImh(),
      vigencia: '',
      processo: '',
      fornecedor: '',
    },
    linhas: linhas.map((linha, index) => {
      const valorFmt =
        parseValorBrasileiro(linha.total) > 0
          ? linha.total
          : parseValorBrasileiro(linha.valorUnitario) > 0
            ? linha.valorUnitario
            : ''
      return {
        id: `imh-med-envio-${linha.id}`,
        pacienteGrupoId: linha.id,
        isLinhaPaciente: true,
        numero: String(index + 1),
        nip: linha.nip,
        iniciais: iniciaisFromNome(linha.nome),
        data: linha.data,
        procedimento: linha.itemPme,
        mapaSala: '',
        danfe: '',
        item: String((index + 1) * 10),
        nebPi: '',
        descricaoMaterial: linha.itemPme,
        qt: linha.qtd.trim() || '1',
        valorUnit: linha.valorUnitario || valorFmt,
        valorTotal: valorFmt || linha.valorUnitario,
        subtotalPaciente: valorFmt || linha.valorUnitario,
      }
    }),
  }
}

export function imhMedicamentoLinhasToPedidoInput(
  linhas: ImhMedicamentoLinha[],
  clinicaNome: string,
): CreatePedidoInput {
  if (linhas.length === 1) {
    const linha = linhas[0]
    const valor =
      parseValorBrasileiro(linha.total) ||
      parseValorBrasileiro(linha.valorUnitario) ||
      0.01
    const qtd = parseQuantidade(linha.qtd) || 1
    const vinculoRaw = linha.vinculo.trim().toUpperCase()
    const vinculo = vinculoRaw.includes('DEP') ? 'DEPENDENTE' : 'TITULAR'
    return {
      consumoRowIds: [linha.id],
      paciente: {
        nome: linha.nome.trim() || '—',
        vinculo,
        nip: linha.nip.trim() || '—',
        nipTitular: linha.nipTitular.trim() || linha.nip.trim() || '—',
        nomeTitular: linha.nome.trim() || '—',
        tipoUsuario: 'MILITAR',
      },
      dadosClinica: {
        nomeClinica: clinicaNome,
        medico: '—',
        procedimento: linha.itemPme.trim() || 'Medicamento PME',
        dataCirurgia: new Date().toISOString().slice(0, 10),
        empresaConsignada: '—',
        pregao: '—',
        materialUtilizado: linha.itemPme.trim() || 'Medicamento PME',
        quantidade: qtd,
        valorUnitario: valor / qtd,
        valorTotal: valor,
        folhaSala: '',
        descricaoCirurgica: `Envio PME direto para IMH — ${linha.nome.trim() || 'paciente'}.`,
        etiquetas: '',
        fotos: [],
      },
    }
  }

  const valorTotal = linhas.reduce((sum, linha) => {
    const v = parseValorBrasileiro(linha.total) || parseValorBrasileiro(linha.valorUnitario)
    return sum + (v > 0 ? v : 0)
  }, 0)
  const titulo = `Planilha IMH PME — ${linhas.length} lançamentos`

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
      procedimento: `Lote PME com ${linhas.length} lançamentos`,
      dataCirurgia: new Date().toISOString().slice(0, 10),
      empresaConsignada: '—',
      pregao: '—',
      materialUtilizado: `${linhas.length} itens PME na planilha enviada`,
      quantidade: linhas.length,
      valorUnitario: valorTotal > 0 ? valorTotal / linhas.length : 0.01,
      valorTotal: valorTotal > 0 ? valorTotal : 0.01 * linhas.length,
      folhaSala: '',
      descricaoCirurgica: `Envio de planilha PME com ${linhas.length} lançamentos diretamente para IMH.`,
      etiquetas: '',
      fotos: [],
    },
  }
}

export function markImhMedicamentoLinhasFinalized(
  value: ImhMedicamentoFormData,
  ids: string[],
): ImhMedicamentoFormData {
  const next = new Set(value.finalizedImhIds ?? [])
  const devolvidos = new Set(value.devolvidosImhIds ?? [])
  for (const id of ids) {
    next.add(id)
    devolvidos.delete(id)
  }
  return {
    ...value,
    finalizedImhIds: [...next],
    devolvidosImhIds: [...devolvidos],
  }
}

export function imhMedicamentoHasPreviewContent(value: ImhMedicamentoFormData): boolean {
  return value.linhas.length > 0
}

export function calcImhMedicamentoTotalGeral(value: ImhMedicamentoFormData): number {
  return value.linhas.reduce((sum, linha) => sum + parseValorBrasileiro(linha.total), 0)
}

export {
  formatImhData as formatImhMedData,
  formatImhMoeda as formatImhMedMoeda,
  formatImhNip as formatImhMedNip,
  formatImhQuantidade as formatImhMedQtd,
  formatImhUppercase as formatImhMedUppercase,
}
