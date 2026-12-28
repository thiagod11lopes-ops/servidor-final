import type {
  ListaMedicamentoPedidoLinha,
  ListaMedicamentosFormData,
  ListaMedicamentosLinha,
} from '@/types'
import { formatValorBrasileiro, parseValorBrasileiro } from '@/utils/consumoMaterialOds'
import { formatPrecoReferenciaMedicamento } from '@/utils/medicamentosPrecos'
import {
  getListaMedValidadeStatus,
  parseListaMedQtdNumber,
} from '@/utils/listaMedicamentosStatus'

export function chaveMedicamentoPedido(nome: string): string {
  return nome.trim().toUpperCase()
}

/** Linha no alarme: Estoque Baixo preenchido e quantidade atual menor ou igual a ele. */
export function linhaMedicamentoNoAlarmePedido(linha: ListaMedicamentosLinha): boolean {
  const limiarRaw = String(linha.estoqueBaixo ?? '').trim()
  if (!limiarRaw || !linha.medicamento.trim()) return false
  return parseListaMedQtdNumber(linha.qtd) <= parseListaMedQtdNumber(limiarRaw)
}

function formatQtdPedido(n: number): string {
  return Number.isInteger(n) ? String(n) : String(n).replace('.', ',')
}

function loteDisponivelParaPedido(linha: ListaMedicamentosLinha): boolean {
  return getListaMedValidadeStatus(linha) !== 'vencido'
}

interface GrupoMedicamentoPedido {
  key: string
  medicamento: string
  linhas: ListaMedicamentosLinha[]
  estoqueAtual: number
  estoqueNecessario: string
  candidato: boolean
  alarme: boolean
}

const comparadorPedidosMedicamentos = new Intl.Collator('pt-BR', { sensitivity: 'base' })

function agruparMedicamentosPedido(form: ListaMedicamentosFormData): GrupoMedicamentoPedido[] {
  const grupos = new Map<string, GrupoMedicamentoPedido>()
  for (const linha of form.linhas) {
    const key = chaveMedicamentoPedido(linha.medicamento)
    if (!key) continue
    const atual = grupos.get(key) ?? {
      key,
      medicamento: linha.medicamento.trim(),
      linhas: [],
      estoqueAtual: 0,
      estoqueNecessario: '',
      candidato: false,
      alarme: false,
    }
    atual.linhas.push(linha)
    if (loteDisponivelParaPedido(linha)) {
      atual.estoqueAtual += parseListaMedQtdNumber(linha.qtd)
    }
    if (!atual.estoqueNecessario && (linha.estoqueNecessario ?? '').trim()) {
      atual.estoqueNecessario = (linha.estoqueNecessario ?? '').trim()
    }
    if (linha.pedidoMarcado || linhaMedicamentoNoAlarmePedido(linha)) atual.candidato = true
    if (linhaMedicamentoNoAlarmePedido(linha)) atual.alarme = true
    grupos.set(key, atual)
  }
  return [...grupos.values()].sort((a, b) =>
    comparadorPedidosMedicamentos.compare(a.medicamento, b.medicamento),
  )
}

function pedidoAberto(form: ListaMedicamentosFormData, key: string): boolean {
  return (form.pedidosAbertos ?? []).includes(key)
}

function grupoEntraNoPedido(form: ListaMedicamentosFormData, grupo: GrupoMedicamentoPedido): boolean {
  if (!grupo.candidato || !grupo.estoqueNecessario || pedidoAberto(form, grupo.key)) return false
  return parseListaMedQtdNumber(grupo.estoqueNecessario) - grupo.estoqueAtual > 0
}

export interface EstadoPedidoMedicamento {
  noPedido: boolean
  pedidoTravado: boolean
  pedidoMarcado: boolean
  aguardaReposicao: boolean
  texto: string
}

export function pedidoMedicamentoMarcado(estado: EstadoPedidoMedicamento): boolean {
  return !estado.aguardaReposicao && (estado.noPedido || estado.pedidoMarcado)
}

export const ESTADO_PEDIDO_MEDICAMENTO_VAZIO: EstadoPedidoMedicamento = {
  noPedido: false,
  pedidoTravado: false,
  pedidoMarcado: false,
  aguardaReposicao: false,
  texto: 'Marque para incluir este medicamento no pedido.',
}

function estadoPedidoGrupo(
  grupo: GrupoMedicamentoPedido,
  aberto: boolean,
): EstadoPedidoMedicamento {
  const pedidoMarcado = grupo.linhas.some((linha) => Boolean(linha.pedidoMarcado))
  const aguardaReposicao =
    aberto &&
    (!grupo.estoqueNecessario ||
      grupo.estoqueAtual < parseListaMedQtdNumber(grupo.estoqueNecessario))
  const noPedido =
    Boolean(grupo.candidato && grupo.estoqueNecessario && !aberto) &&
    parseListaMedQtdNumber(grupo.estoqueNecessario) - grupo.estoqueAtual > 0
  const pedidoTravado = Boolean(grupo.alarme && noPedido)

  let texto = 'Marque para incluir este medicamento no pedido. O cálculo usa o Estoque necessário.'
  if (aguardaReposicao) {
    texto = 'Pedido já gerado. Aguarda o estoque disponível chegar ao Estoque necessário.'
  } else if (noPedido) {
    texto = grupo.alarme
      ? 'No pedido atual pelo Estoque Baixo. A quantidade pode ser ajustada em Fazer Pedidos.'
      : 'No pedido atual. A quantidade pode ser ajustada em Fazer Pedidos.'
  } else if (!grupo.estoqueNecessario && (grupo.candidato || pedidoMarcado)) {
    texto = 'Preencha o Estoque necessário para calcular a quantidade do pedido.'
  } else if (
    grupo.estoqueNecessario &&
    grupo.estoqueAtual >= parseListaMedQtdNumber(grupo.estoqueNecessario)
  ) {
    texto = 'O estoque disponível já cobre o Estoque necessário.'
  } else if (pedidoMarcado) {
    texto = 'Marcado para o pedido.'
  }

  return { noPedido, pedidoTravado, pedidoMarcado, aguardaReposicao, texto }
}

/** Calcula uma única vez o estado da coluna PED de todos os medicamentos. */
export function estadosPedidoMedicamentos(
  form: ListaMedicamentosFormData,
): Map<string, EstadoPedidoMedicamento> {
  const abertos = new Set(form.pedidosAbertos ?? [])
  const estados = new Map<string, EstadoPedidoMedicamento>()
  for (const grupo of agruparMedicamentosPedido(form)) {
    estados.set(grupo.key, estadoPedidoGrupo(grupo, abertos.has(grupo.key)))
  }
  return estados
}

export function medicamentosPedidoAguardandoReposicao(form: ListaMedicamentosFormData): string[] {
  if (!(form.pedidosAbertos ?? []).length) return []
  const abertos = new Set(form.pedidosAbertos ?? [])
  return agruparMedicamentosPedido(form)
    .filter(
      (grupo) =>
        abertos.has(grupo.key) &&
        (!grupo.estoqueNecessario ||
          grupo.estoqueAtual < parseListaMedQtdNumber(grupo.estoqueNecessario)),
    )
    .map((grupo) => grupo.medicamento)
}

export function medicamentosMarcadosForaDoPedido(
  form: ListaMedicamentosFormData,
): Array<{ medicamento: string; motivo: string }> {
  const abertos = new Set(form.pedidosAbertos ?? [])
  const resultado: Array<{ medicamento: string; motivo: string }> = []
  for (const grupo of agruparMedicamentosPedido(form)) {
    if (!grupo.estoqueNecessario) continue
    const estado = estadoPedidoGrupo(grupo, abertos.has(grupo.key))
    if (estado.pedidoMarcado && !estado.noPedido && !estado.aguardaReposicao) {
      resultado.push({ medicamento: grupo.medicamento, motivo: estado.texto })
    }
  }
  return resultado
}

export function medicamentosSemEstoqueNecessario(form: ListaMedicamentosFormData): string[] {
  return agruparMedicamentosPedido(form)
    .filter(
      (grupo) =>
        grupo.candidato &&
        !grupo.estoqueNecessario &&
        !pedidoAberto(form, grupo.key),
    )
    .map((grupo) => grupo.medicamento)
}

export function fecharPedidosMedicamentoRepostos(
  form: ListaMedicamentosFormData,
): ListaMedicamentosFormData {
  const abertos = form.pedidosAbertos ?? []
  if (abertos.length === 0) return form
  const grupos = new Map(agruparMedicamentosPedido(form).map((grupo) => [grupo.key, grupo]))
  const restantes = abertos.filter((key) => {
    const grupo = grupos.get(key)
    if (!grupo?.estoqueNecessario) return true
    return grupo.estoqueAtual < parseListaMedQtdNumber(grupo.estoqueNecessario)
  })
  if (restantes.length === abertos.length) return form
  return { ...form, pedidosAbertos: restantes }
}

export function totalPedidoMedicamento(precoUnitario: string, quantidadePedir: string): string {
  const qtd = parseListaMedQtdNumber(quantidadePedir)
  const preco = parseValorBrasileiro(precoUnitario)
  if (!quantidadePedir.trim() || qtd <= 0 || preco <= 0) return ''
  return formatValorBrasileiro(preco * qtd)
}

export function totalGeralPedidoMedicamento(linhas: ListaMedicamentoPedidoLinha[]): string {
  const total = linhas.reduce((acc, linha) => acc + parseValorBrasileiro(linha.total), 0)
  return total > 0 ? formatValorBrasileiro(total) : ''
}

export function proximoNumeroPedidoMedicamento(form: ListaMedicamentosFormData): string {
  const maior = (form.pedidosRealizados ?? []).reduce((acc, pedido) => {
    const n = Number(String(pedido.numero ?? '').replace(/\D/g, ''))
    return Number.isFinite(n) ? Math.max(acc, n) : acc
  }, 0)
  return `PED-${String(maior + 1).padStart(4, '0')}`
}

function montarLinhaPedidoGrupo(
  grupo: GrupoMedicamentoPedido,
  quantidadePedir: string,
): ListaMedicamentoPedidoLinha {
  const referencia = grupo.linhas.find((linha) => linha.precoReferencia.trim()) ?? grupo.linhas[0]
  const precoUnitario =
    formatPrecoReferenciaMedicamento(referencia?.precoReferencia ?? '') ||
    (referencia?.precoReferencia ?? '').trim()
  const uf = grupo.linhas.find((linha) => linha.uf.trim())?.uf.trim() ?? ''
  const qtd = quantidadePedir.trim()
  return {
    linhaId: grupo.key,
    medicamento: grupo.medicamento,
    lote: '',
    uf,
    precoUnitario,
    estoqueAtual: formatQtdPedido(grupo.estoqueAtual),
    estoqueNecessario: grupo.estoqueNecessario,
    quantidadePedir: qtd,
    total: totalPedidoMedicamento(precoUnitario, qtd),
  }
}

export function linhasPedidoMedicamentoAtual(
  form: ListaMedicamentosFormData,
  quantidades?: Record<string, string>,
): ListaMedicamentoPedidoLinha[] {
  const linhas: ListaMedicamentoPedidoLinha[] = []
  for (const grupo of agruparMedicamentosPedido(form)) {
    if (!grupoEntraNoPedido(form, grupo)) continue
    const calculada = parseListaMedQtdNumber(grupo.estoqueNecessario) - grupo.estoqueAtual
    const quantidade = quantidades?.[grupo.key] ?? formatQtdPedido(calculada)
    if (parseListaMedQtdNumber(quantidade) <= 0 && quantidades?.[grupo.key] == null) continue
    linhas.push(montarLinhaPedidoGrupo(grupo, quantidade))
  }
  return linhas
}
