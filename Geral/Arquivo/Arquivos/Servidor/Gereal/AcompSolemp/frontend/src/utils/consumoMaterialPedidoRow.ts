import type { Pedido } from '@/types'
import type { ConsumoMaterialRow } from '@/utils/consumoMaterialOds'
import { rowIdFromPedidoId } from '@/utils/consumoMaterialIds'

type ConsumoSeedLookup = (rowId: string) => ConsumoMaterialRow | undefined

let consumoSeedLookup: ConsumoSeedLookup | null = null

/** A planilha registra a consulta ao modelo quando o módulo do JSON é carregado. */
export function setConsumoSeedRowLookup(lookup: ConsumoSeedLookup): void {
  consumoSeedLookup = lookup
}

function formatDataIsoParaPlanilha(iso: string): string {
  const match = iso.match(/^(\d{4})-(\d{2})-(\d{2})/)
  if (!match) return ''
  const [, year, month, day] = match
  return `${day}/${month}/${year.slice(-2)}`
}

function parseDescricaoCirurgica(descricao: string): { diagnostico: string; cid: string } {
  const match = descricao.match(/ — CID (.+)$/)
  if (match) {
    return {
      diagnostico: descricao.replace(/ — CID .+$/, '').trim(),
      cid: match[1].trim(),
    }
  }
  return { diagnostico: descricao.trim(), cid: '' }
}

function formatValorBrasileiro(value: number): string {
  return value.toLocaleString('pt-BR', { style: 'currency', currency: 'BRL' })
}

export function buildRowFromPedido(pedido: Pedido): ConsumoMaterialRow {
  const paciente = pedido.paciente
  const dados = pedido.dadosClinica
  const { diagnostico, cid } = parseDescricaoCirurgica(dados?.descricaoCirurgica ?? '')
  const folhaParts = (dados?.folhaSala ?? '').split(' / ')
  const mapaSala = folhaParts[0]?.trim() ?? ''
  const mapa = folhaParts.slice(1).join(' / ').trim()
  const etiquetaParts = (dados?.etiquetas ?? '').split(' | ').map((p) => p.trim())
  const valorNumerico = dados?.valorTotal ?? pedido.valor ?? 0
  const numeroMatch = pedido.numero.match(/(\d+)\s*$/)

  return {
    id: rowIdFromPedidoId(pedido.id),
    numero: numeroMatch ? String(parseInt(numeroMatch[1], 10)) : '',
    postoGrad: '',
    nip: paciente?.nip ?? '',
    nome: paciente?.nome ?? '',
    iniciais: '',
    data: dados?.dataCirurgia ? formatDataIsoParaPlanilha(dados.dataCirurgia) : '',
    idade: '',
    diagnostico,
    cid,
    procedimento: dados?.procedimento ?? '',
    materiais: dados?.materialUtilizado ?? '',
    et: etiquetaParts[0] ?? '',
    fornecedor: dados?.empresaConsignada ?? '',
    cirurgiao: dados?.medico ?? '',
    mapaSala,
    mapa,
    ref: dados?.pregao?.split(' ')[0] ?? '',
    safin: dados?.pregao?.includes(' ') ? dados.pregao.split(' ').slice(1).join(' ') : '',
    empenho: etiquetaParts[2] ?? '',
    danfe: etiquetaParts[1] ?? '',
    valor: valorNumerico > 0 ? formatValorBrasileiro(valorNumerico) : '',
    valorNumerico,
    ata: etiquetaParts[3] ?? '',
    itemPme: dados?.materialUtilizado ?? '',
    qtd: dados?.quantidade ? String(dados.quantidade) : valorNumerico > 0 ? '1' : '',
    valorUnitario:
      dados?.valorUnitario && dados.valorUnitario > 0
        ? formatValorBrasileiro(dados.valorUnitario)
        : valorNumerico > 0
          ? formatValorBrasileiro(valorNumerico)
          : '',
    nipTitular: paciente?.nipTitular ?? paciente?.nip ?? '',
    vinculo: paciente?.vinculo ?? '',
    pctIndenizar: '',
    om: '',
    unidadeFornecimento: '',
    quantidadeAdquirida: '',
    maneiraDispensacao: '',
    valorIndenizar: '',
    qtdFornecidaOse: '',
    maneiraFornecimento: '',
  }
}

export function pedidoToConsumoRow(pedido: Pedido): ConsumoMaterialRow {
  if (pedido.id.startsWith('pedido-') && consumoSeedLookup) {
    const rowId = rowIdFromPedidoId(pedido.id)
    const seed = consumoSeedLookup(rowId)
    if (seed) return { ...seed }
  }
  return buildRowFromPedido(pedido)
}
