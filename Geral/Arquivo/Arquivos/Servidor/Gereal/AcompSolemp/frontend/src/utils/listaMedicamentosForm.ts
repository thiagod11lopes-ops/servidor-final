import type {
  ListaMedicamentoHistoricoExcluido,
  ListaMedicamentoMovimentacao,
  ListaMedicamentosFormData,
  ListaMedicamentosLinha,
} from '@/types'
import { formatImhData, formatImhUppercase } from '@/utils/imhAbaForm'
import { formatPrecoReferenciaMedicamento } from '@/utils/medicamentosPrecos'
import type { MedicamentoPrecoRow } from '@/utils/medicamentosPrecos'
import {
  getListaMedEstoqueStatus,
  getListaMedValidadeStatus,
  parseListaMedAvisoValidadeDias,
  parseListaMedDataToDate,
  parseListaMedQtdNumber,
  type ListaMedEstoqueStatus,
  type ListaMedValidadeStatus,
} from '@/utils/listaMedicamentosStatus'

export function createEmptyListaMedicamentosLinha(): ListaMedicamentosLinha {
  return {
    id: `lista-med-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    neb: '',
    medicamento: '',
    lote: '',
    validade: '',
    uf: '',
    qtd: '',
    estoqueBaixo: '',
    estoqueNecessario: '',
    avisoValidadeDias: '',
    precoReferencia: '',
  }
}

export const EMPTY_LISTA_MEDICAMENTOS_FORM: ListaMedicamentosFormData = {
  linhas: [],
}

export const LISTA_MEDICAMENTOS_COLUNAS = [
  { key: 'neb', label: 'NEB', width: 120 },
  { key: 'medicamento', label: 'Medicamento', width: 420 },
  { key: 'lote', label: 'LOTE', width: 110 },
  { key: 'validade', label: 'VALIDADE', width: 100 },
  { key: 'uf', label: 'UF', width: 64 },
  { key: 'qtd', label: 'QTD', width: 72 },
  { key: 'precoReferencia', label: 'Preço referência 2026', width: 150 },
] as const

export type ListaMedicamentosColunaKey = (typeof LISTA_MEDICAMENTOS_COLUNAS)[number]['key']

export {
  getListaMedEstoqueStatus,
  getListaMedValidadeStatus,
  parseListaMedAvisoValidadeDias,
  parseListaMedDataToDate,
  parseListaMedQtdNumber,
  type ListaMedEstoqueStatus,
  type ListaMedValidadeStatus,
}

export type ListaMedEstoqueFiltro = 'todos' | 'baixo' | 'zerado'
export type ListaMedValidadeFiltro = 'todos' | 'vencido' | 'proximo'
export type ListaMedToolbarFiltro =
  | { tipo: 'todos' }
  | { tipo: 'estoque'; value: Exclude<ListaMedEstoqueFiltro, 'todos'> }
  | { tipo: 'validade'; value: Exclude<ListaMedValidadeFiltro, 'todos'> }
  | { tipo: 'pedidos'; value: 'marcados' }

export function formatListaMedQtd(raw: string): string {
  const negative = raw.trim().startsWith('-')
  const cleaned = raw.replace(/[^\d,]/g, '')
  const firstComma = cleaned.indexOf(',')
  let result: string
  if (firstComma === -1) {
    result = cleaned.slice(0, 12)
  } else {
    const intPart = cleaned.slice(0, firstComma).replace(/,/g, '').slice(0, 9)
    const decPart = cleaned
      .slice(firstComma + 1)
      .replace(/,/g, '')
      .slice(0, 3)
    result = `${intPart},${decPart}`
  }
  if (!result) return negative ? '-' : ''
  return negative ? `-${result}` : result
}

/** Dias de aviso de validade: somente inteiro positivo (até 4 dígitos). */
export function formatListaMedAvisoValidadeDias(raw: string): string {
  return raw.replace(/[^\d]/g, '').slice(0, 4)
}

export function countListaMedValidade(
  value: ListaMedicamentosFormData,
): { vencido: number; proximo: number } {
  let vencido = 0
  let proximo = 0
  for (const linha of value.linhas) {
    const status = getListaMedValidadeStatus(linha)
    if (status === 'vencido') vencido += 1
    else if (status === 'proximo') proximo += 1
  }
  return { vencido, proximo }
}

export function filterListaMedicamentosByToolbarFiltro(
  value: ListaMedicamentosFormData,
  filtro: ListaMedToolbarFiltro,
): ListaMedicamentosLinha[] {
  if (filtro.tipo === 'todos') return value.linhas
  if (filtro.tipo === 'estoque') {
    return value.linhas.filter((linha) => getListaMedEstoqueStatus(linha) === filtro.value)
  }
  if (filtro.tipo === 'pedidos') return value.linhas
  return value.linhas.filter((linha) => getListaMedValidadeStatus(linha) === filtro.value)
}

export function countListaMedEstoque(
  value: ListaMedicamentosFormData,
): { baixo: number; zerado: number } {
  let baixo = 0
  let zerado = 0
  for (const linha of value.linhas) {
    const status = getListaMedEstoqueStatus(linha)
    if (status === 'zerado') zerado += 1
    else if (status === 'baixo') baixo += 1
  }
  return { baixo, zerado }
}

export function filterListaMedicamentosByEstoque(
  value: ListaMedicamentosFormData,
  filtro: ListaMedEstoqueFiltro,
): ListaMedicamentosLinha[] {
  if (filtro === 'todos') return value.linhas
  return value.linhas.filter((linha) => getListaMedEstoqueStatus(linha) === filtro)
}

/** Autorização explícita para deixar o estoque negativo. */
export type AutorizacaoEstoqueNegativo = {
  /** Motivo obrigatório (mín. 5 caracteres após trim). */
  motivo: string
}

/** Metadados de auditoria ao ajustar estoque via IMH PME. */
export type AjusteEstoqueImhMeta = {
  /** Nome do usuário logado (obrigatório para rastreio). */
  responsavel: string
  usuarioId?: string | null
  usuarioNome?: string | null
  /** Data dd/mm/aaaa do lançamento IMH; fallback = hoje. */
  data?: string
  /** Ex.: id da linha IMH, NIP, número do PED. */
  referencia?: string | null
  /** Texto livre em origemDestino (default conforme modo). */
  origemDestino?: string
  pacienteNome?: string | null
  pacienteNip?: string | null
  /**
   * Obrigatório se a baixa deixar QTD < 0.
   * Sem motivo válido a baixa é bloqueada (form inalterado).
   */
  autorizacaoNegativo?: AutorizacaoEstoqueNegativo
}

export function motivoEstoqueNegativoValido(motivo: string | null | undefined): boolean {
  return (motivo?.trim().length ?? 0) >= 5
}

/** Baixa estoque da linha (id da lista ou medicamento + lote) ao lançar no IMH. */
export function baixarEstoqueListaMedicamentos(
  form: ListaMedicamentosFormData,
  itemPme: string,
  lote: string,
  qtdBaixaRaw: string,
  listaMedicamentoId?: string,
  meta?: AjusteEstoqueImhMeta,
): ListaMedicamentosFormData {
  return ajustarEstoqueListaMedicamentos(
    form,
    itemPme,
    lote,
    qtdBaixaRaw,
    'baixar',
    listaMedicamentoId,
    meta,
  )
}

/** Devolve ao estoque a quantidade do lançamento IMH excluído. */
export function devolverEstoqueListaMedicamentos(
  form: ListaMedicamentosFormData,
  itemPme: string,
  lote: string,
  qtdDevolverRaw: string,
  listaMedicamentoId?: string,
  meta?: AjusteEstoqueImhMeta,
): ListaMedicamentosFormData {
  return ajustarEstoqueListaMedicamentos(
    form,
    itemPme,
    lote,
    qtdDevolverRaw,
    'devolver',
    listaMedicamentoId,
    meta,
  )
}

function formatQtdEstoque(n: number): string {
  return Number.isInteger(n) ? String(n) : String(n).replace('.', ',')
}

/** Aplica entrada/saída manual na linha e registra o histórico. */
export function aplicarMovimentacaoListaMedicamentos(
  form: ListaMedicamentosFormData,
  linhaId: string,
  input: {
    tipo: 'entrada' | 'saida'
    qtdRaw: string
    data: string
    origemDestino: string
    responsavel: string
    usuario?: { id?: string | null; nome?: string | null } | null
    /** Obrigatório quando a saída deixa estoque negativo. */
    motivoNegativo?: string
  },
): ListaMedicamentosFormData {
  const qtdMov = parseListaMedQtdNumber(input.qtdRaw)
  if (!linhaId.trim() || qtdMov <= 0) return form

  let changed = false
  let blocked = false
  const linhas = form.linhas.map((linha) => {
    if (linha.id !== linhaId) return linha
    const atual = parseListaMedQtdNumber(linha.qtd)
    const nextQtd = input.tipo === 'entrada' ? atual + qtdMov : atual - qtdMov
    const ficouNegativo = input.tipo === 'saida' && nextQtd < 0
    if (ficouNegativo && !motivoEstoqueNegativoValido(input.motivoNegativo)) {
      blocked = true
      return linha
    }
    const mov = {
      id: `lista-med-mov-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      tipo: input.tipo,
      qtd: formatQtdEstoque(qtdMov),
      data: formatListaMedValidade(input.data) || formatListaMedDataHoje(),
      origemDestino: input.origemDestino.trim(),
      responsavel: input.responsavel.trim(),
      origemTipo: 'manual' as const,
      ...(input.usuario
        ? {
            usuarioId: input.usuario.id ?? null,
            usuarioNome: input.usuario.nome?.trim() || 'Usuário',
          }
        : {}),
      estoqueAntes: formatQtdEstoque(atual),
      estoqueDepois: formatQtdEstoque(nextQtd),
      ...(ficouNegativo
        ? {
            autorizouNegativo: true,
            motivoNegativo: input.motivoNegativo!.trim(),
          }
        : {}),
      createdAt: new Date().toISOString(),
    }
    changed = true
    return {
      ...linha,
      qtd: formatQtdEstoque(nextQtd),
      movimentacoes: [...(linha.movimentacoes ?? []), mov],
    }
  })

  if (blocked) return form
  return changed ? { ...form, linhas } : form
}

/** Item do histórico de movimentações com dados da linha de estoque. */
export interface ListaMedicamentoHistoricoItem {
  movId: string
  linhaId: string
  tipo: 'entrada' | 'saida'
  qtd: string
  data: string
  origemDestino: string
  responsavel: string
  usuarioNome?: string
  motivoAjuste?: string
  createdAt: string
  neb: string
  medicamento: string
  lote: string
  validade: string
  uf: string
  autorizouNegativo?: boolean
  motivoNegativo?: string | null
  estoqueAntes?: string | null
  estoqueDepois?: string | null
  origemTipo?: ListaMedicamentoMovimentacao['origemTipo']
  medicamentoExcluido?: boolean
  paciente?: string
}

export type ListaMedicamentoHistoricoCategoria =
  | 'entrada'
  | 'saida'
  | 'cadastro'
  | 'importacao'
  | 'imh_baixa'
  | 'imh_devolucao'
  | 'ajuste'
  | 'exclusao'
  | 'exclusao_importacao'

export const LISTA_MED_HISTORICO_CATEGORIAS: Record<ListaMedicamentoHistoricoCategoria, string> = {
  cadastro: 'Cadastro inicial',
  importacao: 'Importação',
  entrada: 'Entrada',
  saida: 'Saída',
  imh_baixa: 'Retirada pelo paciente',
  imh_devolucao: 'Devolução / estorno IMH',
  ajuste: 'Ajuste',
  exclusao: 'Exclusão',
  exclusao_importacao: 'Remoção por importação',
}

export function categoriaHistoricoMedicamento(
  item: Pick<ListaMedicamentoHistoricoItem, 'tipo' | 'origemTipo'>,
): ListaMedicamentoHistoricoCategoria {
  if (item.origemTipo && item.origemTipo !== 'manual') return item.origemTipo
  return item.tipo === 'entrada' ? 'entrada' : 'saida'
}

function pacienteHistorico(mov: ListaMedicamentoMovimentacao): string {
  if (mov.origemTipo !== 'imh_baixa' && mov.origemTipo !== 'imh_devolucao') return ''
  let nome = mov.pacienteNome?.trim() || ''
  let nip = mov.pacienteNip?.trim() || ''
  if (!nome && !nip && mov.referencia) {
    const partes = mov.referencia.split(' · ')
    if (partes[0]?.startsWith('IMH:')) partes.shift()
    if (partes[0]?.startsWith('NIP ')) nip = partes.shift()!.slice(4).trim()
    nome = partes.join(' · ').trim()
  }
  return [nome, nip ? `NIP ${nip}` : ''].filter(Boolean).join(' · ')
}

function destinoPacienteHistorico(mov: ListaMedicamentoMovimentacao): string {
  const paciente = pacienteHistorico(mov)
  return paciente ? `${mov.origemDestino}: ${paciente}` : mov.origemDestino
}

function parseDataListaMedToSortKey(data: string): number {
  const parts = data.trim().split('/')
  if (parts.length !== 3) return 0
  const d = Number(parts[0])
  const m = Number(parts[1])
  const y = Number(parts[2])
  if (!Number.isFinite(d) || !Number.isFinite(m) || !Number.isFinite(y)) return 0
  return y * 10_000 + m * 100 + d
}

/** Achata o histórico de todas as linhas (mais recente primeiro). */
export function listarHistoricoMovimentacoesListaMedicamentos(
  form: ListaMedicamentosFormData | undefined,
): ListaMedicamentoHistoricoItem[] {
  const items: ListaMedicamentoHistoricoItem[] = []
  const arquivados = form?.historicoExcluidos ?? []
  const linhas: Array<ListaMedicamentosLinha | ListaMedicamentoHistoricoExcluido> =
    arquivados.length ? [...(form?.linhas ?? []), ...arquivados] : (form?.linhas ?? [])
  const totalAtivas = form?.linhas?.length ?? 0
  for (let index = 0; index < linhas.length; index += 1) {
    const linha = linhas[index]
    const excluido = index >= totalAtivas
    for (const mov of linha.movimentacoes ?? []) {
      items.push({
        ...(excluido ? { medicamentoExcluido: true } : {}),
        movId: mov.id,
        linhaId: linha.id,
        tipo: mov.tipo,
        qtd: mov.qtd,
        data: mov.data?.trim() || '',
        origemDestino: destinoPacienteHistorico(mov),
        paciente: pacienteHistorico(mov),
        origemTipo: mov.origemTipo,
        responsavel: mov.responsavel,
        usuarioNome:
          mov.usuarioNome?.trim() ||
          (mov.usuarioId && mov.origemTipo && mov.origemTipo !== 'manual'
            ? mov.responsavel
            : ''),
        motivoAjuste: mov.motivoAjuste,
        createdAt: mov.createdAt,
        neb: mov.dadosHistoricos?.neb ?? linha.neb,
        medicamento: mov.dadosHistoricos?.medicamento ?? linha.medicamento,
        lote: mov.dadosHistoricos?.lote ?? linha.lote,
        validade: mov.dadosHistoricos?.validade ?? linha.validade,
        uf: mov.dadosHistoricos?.uf ?? linha.uf,
        autorizouNegativo: mov.autorizouNegativo,
        motivoNegativo: mov.motivoNegativo,
        estoqueAntes: mov.estoqueAntes,
        estoqueDepois: mov.estoqueDepois,
      })
    }
  }
  return items.sort((a, b) => {
    const byData = parseDataListaMedToSortKey(b.data) - parseDataListaMedToSortKey(a.data)
    if (byData !== 0) return byData
    return String(b.createdAt).localeCompare(String(a.createdAt))
  })
}

export type ListaMedicamentoHistoricoTipoFiltro =
  | ''
  | 'entrada'
  | 'saida'
  | 'cadastro'
  | 'importacao'
  | 'imh_baixa'
  | 'imh_devolucao'
  | 'ajuste'
  | 'exclusao'
  | 'exclusao_importacao'

export type ListaMedicamentoHistoricoFiltros = {
  tipo: ListaMedicamentoHistoricoTipoFiltro
  paciente?: string
  buscaPaciente?: string
  data: string
  medicamento: string
  neb: string
  lote: string
  validade: string
  uf: string
}

export const EMPTY_LISTA_MED_HISTORICO_FILTROS: ListaMedicamentoHistoricoFiltros = {
  tipo: '',
  data: '',
  medicamento: '',
  neb: '',
  lote: '',
  validade: '',
  uf: '',
}

function incluiFiltroTexto(valor: string, filtro: string): boolean {
  const f = filtro.trim().toUpperCase()
  if (!f) return true
  return valor.trim().toUpperCase().includes(f)
}

export function filtrarHistoricoMovimentacoesListaMedicamentos(
  items: ListaMedicamentoHistoricoItem[],
  filtros: ListaMedicamentoHistoricoFiltros,
): ListaMedicamentoHistoricoItem[] {
  return items.filter((item) => {
    if (filtros.tipo && categoriaHistoricoMedicamento(item) !== filtros.tipo) return false
    if (filtros.paciente && !incluiFiltroTexto(item.origemDestino, filtros.paciente)) return false
    if (filtros.buscaPaciente?.trim()) {
      const normalizar = (texto: string) =>
        texto.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toUpperCase()
      const paciente = normalizar(item.paciente ?? '')
      const busca = normalizar(filtros.buscaPaciente.trim())
      if (!paciente || !paciente.includes(busca)) return false
    }
    if (!incluiFiltroTexto(item.data, filtros.data)) return false
    if (!incluiFiltroTexto(item.medicamento, filtros.medicamento)) return false
    if (!incluiFiltroTexto(item.neb, filtros.neb)) return false
    if (!incluiFiltroTexto(item.lote, filtros.lote)) return false
    if (!incluiFiltroTexto(item.validade, filtros.validade)) return false
    if (!incluiFiltroTexto(item.uf, filtros.uf)) return false
    return true
  })
}

function normMedKey(value: string): string {
  return value.trim().toUpperCase()
}

export function findListaMedicamentoById(
  id: string | undefined,
  form: ListaMedicamentosFormData | undefined,
): ListaMedicamentosLinha | null {
  const key = id?.trim()
  if (!key) return null
  return form?.linhas.find((linha) => linha.id === key) ?? null
}

/** Resolve a linha de estoque por id (preferencial) ou nome + lote. */
export function resolveListaMedicamentoEstoque(
  form: ListaMedicamentosFormData | undefined,
  itemPme: string,
  lote: string,
  listaMedicamentoId?: string,
): ListaMedicamentosLinha | null {
  return (
    findListaMedicamentoById(listaMedicamentoId, form) ??
    findListaMedicamentoByNomeELote(itemPme, lote, form)
  )
}

/** Resultado previsto da baixa (permite estoque negativo). */
export function previewBaixaEstoqueListaMedicamentos(
  form: ListaMedicamentosFormData | undefined,
  itemPme: string,
  lote: string,
  qtdBaixaRaw: string,
  listaMedicamentoId?: string,
): {
  encontrado: boolean
  listaMedicamentoId: string
  medicamento: string
  lote: string
  estoqueAtual: number
  qtdBaixa: number
  estoqueApos: number
  insuficiente: boolean
} | null {
  const qtdBaixa = parseListaMedQtdNumber(qtdBaixaRaw)
  const nome = itemPme.trim()
  if (!nome || qtdBaixa <= 0) return null
  const alvo = resolveListaMedicamentoEstoque(form, itemPme, lote, listaMedicamentoId)
  if (!alvo) {
    return {
      encontrado: false,
      listaMedicamentoId: '',
      medicamento: nome,
      lote: lote.trim(),
      estoqueAtual: 0,
      qtdBaixa,
      estoqueApos: -qtdBaixa,
      insuficiente: true,
    }
  }
  const estoqueAtual = parseListaMedQtdNumber(alvo.qtd)
  const estoqueApos = estoqueAtual - qtdBaixa
  return {
    encontrado: true,
    listaMedicamentoId: alvo.id,
    medicamento: alvo.medicamento.trim() || nome,
    lote: alvo.lote.trim() || lote.trim(),
    estoqueAtual,
    qtdBaixa,
    estoqueApos,
    insuficiente: estoqueApos < 0,
  }
}

function ajustarEstoqueListaMedicamentos(
  form: ListaMedicamentosFormData,
  itemPme: string,
  lote: string,
  qtdRaw: string,
  modo: 'baixar' | 'devolver',
  listaMedicamentoId?: string,
  meta?: AjusteEstoqueImhMeta,
): ListaMedicamentosFormData {
  const nome = normMedKey(itemPme)
  const qtd = parseListaMedQtdNumber(qtdRaw)
  if ((!nome && !listaMedicamentoId?.trim()) || qtd <= 0) return form

  const alvo = resolveListaMedicamentoEstoque(form, itemPme, lote, listaMedicamentoId)
  if (!alvo) return form

  const atualAlvo = parseListaMedQtdNumber(alvo.qtd)
  const nextAlvo = modo === 'baixar' ? atualAlvo - qtd : atualAlvo + qtd
  const ficouNegativo = modo === 'baixar' && nextAlvo < 0
  if (ficouNegativo && !motivoEstoqueNegativoValido(meta?.autorizacaoNegativo?.motivo)) {
    // Política: bloqueia estoque negativo sem motivo explícito de autorização.
    return form
  }

  let changed = false
  const linhas = form.linhas.map((linha) => {
    if (linha.id !== alvo.id) return linha
    const atual = parseListaMedQtdNumber(linha.qtd)
    const next = modo === 'baixar' ? atual - qtd : atual + qtd
    changed = true

    const responsavel = meta?.responsavel?.trim() || 'Sistema'
    const dataMov =
      formatListaMedValidade(meta?.data?.trim() || '') || formatListaMedDataHoje()
    const origemDestino =
      meta?.origemDestino?.trim() ||
      (modo === 'baixar' ? 'Paciente / IMH PME' : 'Estorno IMH PME')
    const mov = {
      id: `lista-med-mov-imh-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      tipo: (modo === 'baixar' ? 'saida' : 'entrada') as 'entrada' | 'saida',
      qtd: formatQtdEstoque(qtd),
      data: dataMov,
      origemDestino,
      responsavel,
      usuarioId: meta?.usuarioId ?? null,
      ...(meta?.usuarioNome ? { usuarioNome: meta.usuarioNome } : {}),
      origemTipo: (modo === 'baixar' ? 'imh_baixa' : 'imh_devolucao') as
        | 'imh_baixa'
        | 'imh_devolucao',
      referencia: meta?.referencia?.trim() || null,
      ...(meta?.pacienteNome ? { pacienteNome: meta.pacienteNome } : {}),
      ...(meta?.pacienteNip ? { pacienteNip: meta.pacienteNip } : {}),
      estoqueAntes: formatQtdEstoque(atual),
      estoqueDepois: formatQtdEstoque(next),
      ...(ficouNegativo
        ? {
            autorizouNegativo: true,
            motivoNegativo: meta!.autorizacaoNegativo!.motivo.trim(),
          }
        : {}),
      createdAt: new Date().toISOString(),
    }

    return {
      ...linha,
      qtd: formatQtdEstoque(next),
      movimentacoes: [...(linha.movimentacoes ?? []), mov],
    }
  })

  return changed ? { ...form, linhas } : form
}

export function linhaListaMedicamentosHasContent(linha: ListaMedicamentosLinha): boolean {
  return Boolean(
    linha.neb.trim() ||
      linha.medicamento.trim() ||
      linha.lote.trim() ||
      linha.validade.trim() ||
      linha.uf.trim() ||
      linha.qtd.trim() ||
      linha.estoqueBaixo.trim() ||
      linha.avisoValidadeDias.trim() ||
      linha.precoReferencia.trim(),
  )
}

export function withNormalizedListaMedicamentosLinha(
  linha: ListaMedicamentosLinha,
): ListaMedicamentosLinha {
  return {
    ...linha,
    neb: linha.neb.trim(),
    medicamento: linha.medicamento.trim(),
    lote: formatImhUppercase(linha.lote).trim(),
    validade: formatListaMedValidade(linha.validade),
    uf: formatImhUppercase(linha.uf).trim(),
    qtd: linha.qtd.trim(),
    estoqueBaixo: linha.estoqueBaixo.trim(),
    estoqueNecessario: (linha.estoqueNecessario ?? '').trim(),
    avisoValidadeDias: formatListaMedAvisoValidadeDias(linha.avisoValidadeDias ?? ''),
    precoReferencia:
      formatPrecoReferenciaMedicamento(linha.precoReferencia) || linha.precoReferencia.trim(),
    pedidoMarcado: Boolean(linha.pedidoMarcado),
  }
}

const comparadorListaMedicamentos = new Intl.Collator('pt-BR', { sensitivity: 'base' })

function compararListaMedicamentos(a: ListaMedicamentosLinha, b: ListaMedicamentosLinha): number {
  const byNome = comparadorListaMedicamentos.compare(a.medicamento.trim(), b.medicamento.trim())
  if (byNome !== 0) return byNome
  const byLote = comparadorListaMedicamentos.compare(a.lote.trim(), b.lote.trim())
  if (byLote !== 0) return byLote
  return comparadorListaMedicamentos.compare(a.neb.trim(), b.neb.trim())
}

/** Ordena por medicamento (A–Z); empate por lote e NEB. */
export function sortListaMedicamentosLinhas(
  linhas: ListaMedicamentosLinha[],
): ListaMedicamentosLinha[] {
  return [...linhas].sort(compararListaMedicamentos)
}

const listasOrdenadas = new WeakSet<ListaMedicamentosLinha[]>()

/** Reordena somente quando a sequência atual deixou de estar em ordem. */
function manterOrdemListaMedicamentos(
  linhas: ListaMedicamentosLinha[],
): ListaMedicamentosLinha[] {
  let resultado = linhas
  for (let i = 1; i < linhas.length; i += 1) {
    if (compararListaMedicamentos(linhas[i - 1], linhas[i]) > 0) {
      resultado = sortListaMedicamentosLinhas(linhas)
      break
    }
  }
  listasOrdenadas.add(resultado)
  return resultado
}

const CAMPOS_LINHA_MEDICAMENTO = new Set([
  'id',
  'neb',
  'medicamento',
  'lote',
  'validade',
  'uf',
  'qtd',
  'estoqueBaixo',
  'estoqueNecessario',
  'avisoValidadeDias',
  'precoReferencia',
  'movimentacoes',
  'pedidoMarcado',
])
const linhasCanonicas = new WeakSet<ListaMedicamentosLinha>()
const cacheNormalizacao = new WeakMap<object, ListaMedicamentosLinha | null>()
const cacheLinhasFormulario = new WeakMap<ListaMedicamentosLinha, ListaMedicamentosLinha>()

function normalizarLinhaSalva(item: ListaMedicamentosLinha): ListaMedicamentosLinha | null {
  if (linhasCanonicas.has(item)) return item
  if (cacheNormalizacao.has(item)) return cacheNormalizacao.get(item) ?? null
  const linha = withNormalizedListaMedicamentosLinha({
    id: item.id || createEmptyListaMedicamentosLinha().id,
    neb: item.neb ?? '',
    medicamento: item.medicamento ?? '',
    lote: item.lote ?? '',
    validade: item.validade ?? '',
    uf: item.uf ?? '',
    qtd: item.qtd ?? '',
    estoqueBaixo: item.estoqueBaixo ?? '',
    estoqueNecessario: item.estoqueNecessario ?? '',
    avisoValidadeDias: item.avisoValidadeDias ?? '',
    precoReferencia: item.precoReferencia ?? '',
    movimentacoes: Array.isArray(item.movimentacoes) ? item.movimentacoes : undefined,
    pedidoMarcado: Boolean(item.pedidoMarcado),
  })
  if (!linhaListaMedicamentosHasContent(linha)) {
    cacheNormalizacao.set(item, null)
    return null
  }
  linhasCanonicas.add(linha)
  cacheNormalizacao.set(item, linha)
  return linha
}

/** Prepara as linhas editadas no formulário, reutilizando as que não mudaram. */
function preservarOrdemAnterior(
  anteriores: ListaMedicamentosLinha[],
  atuais: ListaMedicamentosLinha[],
): boolean {
  if (!listasOrdenadas.has(anteriores)) return false
  // Edição sem mudar nome, lote ou NEB, ou exclusão: a ordem anterior continua válida.
  let j = 0
  for (const atual of atuais) {
    while (j < anteriores.length && anteriores[j].id !== atual.id) j += 1
    if (j >= anteriores.length) return false
    const anterior = anteriores[j]
    if (
      anterior.medicamento !== atual.medicamento ||
      anterior.lote !== atual.lote ||
      anterior.neb !== atual.neb
    ) {
      return false
    }
    j += 1
  }
  return true
}

export function normalizarLinhasEditadasListaMedicamentos(
  linhas: ListaMedicamentosLinha[],
  anteriores?: ListaMedicamentosLinha[],
): ListaMedicamentosLinha[] {
  const resultado: ListaMedicamentosLinha[] = []
  let mesmasLinhas = listasOrdenadas.has(linhas)
  for (const linha of linhas) {
    let normalizada = linhasCanonicas.has(linha) ? linha : cacheLinhasFormulario.get(linha)
    if (!normalizada) {
      normalizada = withNormalizedListaMedicamentosLinha(linha)
      cacheLinhasFormulario.set(linha, normalizada)
      cacheLinhasFormulario.set(normalizada, normalizada)
      if (
        normalizada.id &&
        (normalizada.movimentacoes === undefined || Array.isArray(normalizada.movimentacoes)) &&
        Object.keys(normalizada).every((key) => CAMPOS_LINHA_MEDICAMENTO.has(key)) &&
        linhaListaMedicamentosHasContent(normalizada)
      ) {
        linhasCanonicas.add(normalizada)
      }
    }
    if (linhaListaMedicamentosHasContent(normalizada)) {
      resultado.push(normalizada)
      if (normalizada !== linha) mesmasLinhas = false
    } else {
      mesmasLinhas = false
    }
  }
  if (mesmasLinhas || (anteriores && preservarOrdemAnterior(anteriores, resultado))) {
    listasOrdenadas.add(resultado)
    return resultado
  }
  return manterOrdemListaMedicamentos(resultado)
}

export function normalizeListaMedicamentosForm(
  value: ListaMedicamentosFormData | undefined,
): ListaMedicamentosFormData {
  const linhasRaw = Array.isArray(value?.linhas) ? value.linhas : []
  const linhas: ListaMedicamentosLinha[] = []
  let mesmasLinhas = listasOrdenadas.has(linhasRaw)
  for (const item of linhasRaw) {
    if (!item || typeof item !== 'object') {
      mesmasLinhas = false
      continue
    }
    const linha = normalizarLinhaSalva(item)
    if (linha) {
      linhas.push(linha)
      if (
        mesmasLinhas &&
        linha !== item &&
        (linha.medicamento !== item.medicamento ||
          linha.lote !== item.lote ||
          linha.neb !== item.neb)
      ) {
        mesmasLinhas = false
      }
    }
  }
  let linhasOrdenadas: ListaMedicamentosLinha[]
  if (mesmasLinhas) {
    linhasOrdenadas = linhas
    listasOrdenadas.add(linhasOrdenadas)
  } else {
    linhasOrdenadas = manterOrdemListaMedicamentos(linhas)
  }
  return {
    linhas: linhasOrdenadas,
    pedidosConfig: Array.isArray(value?.pedidosConfig)
      ? value.pedidosConfig
          .filter((item) => item && typeof item === 'object' && String(item.medicamento ?? '').trim())
          .map((item) => ({
            medicamento: String(item.medicamento).trim(),
            quantidadePedir: String(item.quantidadePedir ?? '').trim(),
          }))
      : [],
    pedidosRealizados: Array.isArray(value?.pedidosRealizados)
      ? value.pedidosRealizados.filter((item) => item && typeof item === 'object' && item.id)
      : [],
    pedidosAbertos: Array.isArray(value?.pedidosAbertos)
      ? [...new Set(value.pedidosAbertos.map((item) => String(item ?? '').trim()).filter(Boolean))]
      : [],
    ...(Array.isArray(value?.historicoExcluidos)
      ? { historicoExcluidos: value.historicoExcluidos }
      : {}),
  }
}

export function listaMedicamentosHasPreviewContent(value: ListaMedicamentosFormData): boolean {
  return value.linhas.length > 0
}

export function listaMedicamentosToPrecosRows(
  value: ListaMedicamentosFormData,
): MedicamentoPrecoRow[] {
  const linhas =
    Array.isArray(value?.linhas) &&
    listasOrdenadas.has(value.linhas) &&
    value.linhas.every((linha) => linhasCanonicas.has(linha))
      ? value.linhas
      : normalizeListaMedicamentosForm(value).linhas
  return linhas.map((linha) => ({
    id: linha.id,
    neb: linha.neb,
    medicamento: linha.medicamento,
    uf: linha.uf,
    precoReferencia: linha.precoReferencia,
  }))
}

export function listaMedicamentosFromPrecosRows(
  rows: MedicamentoPrecoRow[] | undefined,
): ListaMedicamentosFormData {
  return normalizeListaMedicamentosForm({
    linhas: (rows ?? []).map((row) => ({
      id: row.id || createEmptyListaMedicamentosLinha().id,
      neb: row.neb ?? '',
      medicamento: row.medicamento ?? '',
      lote: '',
      validade: '',
      uf: row.uf ?? '',
      qtd: '',
      estoqueBaixo: '',
      avisoValidadeDias: '',
      precoReferencia: row.precoReferencia ?? '',
    })),
  })
}

export function formatListaMedNeb(raw: string): string {
  return raw.trim().toUpperCase()
}

export function formatListaMedUf(raw: string): string {
  return formatImhUppercase(raw).slice(0, 8)
}

export function formatListaMedNome(raw: string): string {
  return formatImhUppercase(raw)
}

export function formatListaMedLote(raw: string): string {
  return formatImhUppercase(raw).slice(0, 24)
}

/** Validade no formato dd/mm/aaaa enquanto digita. */
export function formatListaMedValidade(raw: string): string {
  return formatImhData(raw)
}

/** Data de hoje no formato dd/mm/aaaa. */
export function formatListaMedDataHoje(): string {
  const d = new Date()
  return `${d.getDate()}/${d.getMonth() + 1}/${d.getFullYear()}`
}

export function findListaMedicamentosByNome(
  nome: string,
  form: ListaMedicamentosFormData | undefined,
): ListaMedicamentosLinha[] {
  const key = normMedKey(nome)
  if (!key) return []
  return (form?.linhas ?? []).filter((linha) => normMedKey(linha.medicamento) === key)
}

/** Retorna a linha só quando há exatamente um cadastro com aquele nome. */
export function findListaMedicamentoByNome(
  nome: string,
  form: ListaMedicamentosFormData | undefined,
): ListaMedicamentosLinha | null {
  const matches = findListaMedicamentosByNome(nome, form)
  return matches.length === 1 ? matches[0]! : null
}

/**
 * Ordenação FEFO (First Expiry First Out):
 * 1) com estoque > 0
 * 2) não vencidos antes de vencidos
 * 3) validade mais próxima primeiro
 * 4) sem validade por último entre os do mesmo grupo
 */
export function compareListaMedFefo(
  a: ListaMedicamentosLinha,
  b: ListaMedicamentosLinha,
): number {
  const estoqueRank = (linha: ListaMedicamentosLinha) =>
    parseListaMedQtdNumber(linha.qtd) > 0 ? 0 : 1
  const byEstoque = estoqueRank(a) - estoqueRank(b)
  if (byEstoque !== 0) return byEstoque

  const vencidoRank = (linha: ListaMedicamentosLinha) =>
    getListaMedValidadeStatus(linha) === 'vencido' ? 1 : 0
  const byVencido = vencidoRank(a) - vencidoRank(b)
  if (byVencido !== 0) return byVencido

  const dateA = parseListaMedDataToDate(a.validade)
  const dateB = parseListaMedDataToDate(b.validade)
  if (dateA && !dateB) return -1
  if (!dateA && dateB) return 1
  if (dateA && dateB && dateA.getTime() !== dateB.getTime()) {
    return dateA.getTime() - dateB.getTime()
  }

  return a.lote.localeCompare(b.lote, 'pt-BR', { sensitivity: 'base' })
}

export function sortListaMedicamentosFefo(
  linhas: ListaMedicamentosLinha[],
): ListaMedicamentosLinha[] {
  return [...linhas].sort(compareListaMedFefo)
}

/**
 * Sugere o lote FEFO para um medicamento (nome).
 * Por padrão evita vencidos se houver alternativa com validade ok/próxima.
 */
export function suggestListaMedicamentoFefo(
  nome: string,
  form: ListaMedicamentosFormData | undefined,
  options?: { qtdMinima?: number; incluirVencidos?: boolean },
): ListaMedicamentosLinha | null {
  let matches = findListaMedicamentosByNome(nome, form)
  if (matches.length === 0) return null

  const qtdMin = options?.qtdMinima ?? 0
  if (qtdMin > 0) {
    const comSaldo = matches.filter((linha) => parseListaMedQtdNumber(linha.qtd) >= qtdMin)
    if (comSaldo.length > 0) matches = comSaldo
  }

  if (!options?.incluirVencidos) {
    const naoVencidos = matches.filter((linha) => getListaMedValidadeStatus(linha) !== 'vencido')
    if (naoVencidos.length > 0) matches = naoVencidos
  }

  return sortListaMedicamentosFefo(matches)[0] ?? null
}

/** Validade já passou. Aceita dd/mm/aaaa e dd/mm/aa. */
export function validadeMedicamentoVencida(validade: string, hoje = new Date()): boolean {
  const raw = validade.trim()
  if (!raw) return false
  const completa = parseListaMedDataToDate(raw)
  const curta = raw.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2})$/)
  let data = completa
  if (!data && curta) {
    const dia = Number(curta[1])
    const mes = Number(curta[2])
    const ano = 2000 + Number(curta[3])
    const parsed = new Date(ano, mes - 1, dia)
    if (
      parsed.getFullYear() === ano &&
      parsed.getMonth() === mes - 1 &&
      parsed.getDate() === dia
    ) {
      data = parsed
    }
  }
  if (!data) return false
  const ref = new Date(hoje)
  ref.setHours(0, 0, 0, 0)
  data.setHours(0, 0, 0, 0)
  return data.getTime() < ref.getTime()
}

export interface LoteValidadeLancamento {
  linha: ListaMedicamentosLinha
  lote: string
  validade: string
  semLote: boolean
  semValidade: boolean
  vencido: boolean
}

/** Lote FEFO do lançamento e os avisos de LOTE, VALIDADE e vencimento. */
export function resolverLoteFefoLancamento(
  nome: string,
  form: ListaMedicamentosFormData | undefined,
  qtd?: string,
): LoteValidadeLancamento | null {
  const linha = suggestListaMedicamentoFefo(nome, form, {
    qtdMinima: parseListaMedQtdNumber(qtd || '0'),
  })
  if (!linha) return null
  const lote = linha.lote.trim()
  const validade = linha.validade.trim()
  return {
    linha,
    lote,
    validade,
    semLote: !lote,
    semValidade: !validade,
    vencido: validadeMedicamentoVencida(validade),
  }
}

export interface BloqueioLancamentoMedicamento {
  bloqueado: boolean
  semLote: boolean
  semValidade: boolean
  vencido: boolean
  semCadastro: boolean
  estoqueZerado: boolean
  estoqueInsuficiente: boolean
  estoqueAtual: number
  qtdBaixa: number
  medicamento: string
  lote: string
  validade: string
}

/** Impede lançamento sem lote, sem validade, vencido, sem estoque ou com quantidade maior que o saldo. */
export function avaliarBloqueioLancamentoMedicamento(
  form: ListaMedicamentosFormData | undefined,
  linha: {
    itemPme: string
    lote: string
    validade: string
    qtd: string
    listaMedicamentoId?: string
  },
): BloqueioLancamentoMedicamento {
  const lote = linha.lote.trim()
  const validade = linha.validade.trim()
  const qtdBaixa = parseListaMedQtdNumber(linha.qtd)
  const alvo = resolveListaMedicamentoEstoque(
    form,
    linha.itemPme,
    lote,
    linha.listaMedicamentoId,
  )
  const estoqueAtual = alvo ? parseListaMedQtdNumber(alvo.qtd) : 0
  const semLote = !lote
  const semValidade = !validade
  const vencido = validadeMedicamentoVencida(validade)
  const semCadastro = Boolean(linha.itemPme.trim()) && !alvo
  const estoqueZerado = Boolean(alvo) && estoqueAtual <= 0
  const estoqueInsuficiente = Boolean(alvo) && estoqueAtual > 0 && qtdBaixa > estoqueAtual
  return {
    bloqueado:
      semLote ||
      semValidade ||
      vencido ||
      semCadastro ||
      estoqueZerado ||
      estoqueInsuficiente,
    semLote,
    semValidade,
    vencido,
    semCadastro,
    estoqueZerado,
    estoqueInsuficiente,
    estoqueAtual,
    qtdBaixa,
    medicamento: alvo?.medicamento.trim() || linha.itemPme.trim(),
    lote,
    validade,
  }
}

/** Mapa nome → id do lote FEFO sugerido (para badge na UI). */
export function mapaFefoIdPorMedicamento(
  linhas: ListaMedicamentosLinha[],
): Map<string, string> {
  const byNome = new Map<string, ListaMedicamentosLinha[]>()
  for (const linha of linhas) {
    const key = normMedKey(linha.medicamento)
    if (!key) continue
    const list = byNome.get(key) ?? []
    list.push(linha)
    byNome.set(key, list)
  }
  const map = new Map<string, string>()
  for (const [key, list] of byNome) {
    const best = sortListaMedicamentosFefo(list)[0]
    if (best) map.set(key, best.id)
  }
  return map
}

/** Cada lote é uma linha: localiza por nome + lote; sem lote → FEFO. */
export function findListaMedicamentoByNomeELote(
  nome: string,
  lote: string,
  form: ListaMedicamentosFormData | undefined,
): ListaMedicamentosLinha | null {
  const nomeKey = normMedKey(nome)
  const loteKey = normMedKey(lote)
  if (!nomeKey) return null
  const matches = findListaMedicamentosByNome(nome, form)
  if (matches.length === 0) return null
  if (loteKey) {
    return matches.find((linha) => normMedKey(linha.lote) === loteKey) ?? null
  }
  return suggestListaMedicamentoFefo(nome, form)
}

/** Rótulo das opções do Autocomplete no IMH (nome + lote + validade). */
export function formatListaMedEstoqueOptionLabel(linha: ListaMedicamentosLinha): string {
  const nome = linha.medicamento.trim() || '—'
  const parts = [nome]
  if (linha.lote.trim()) parts.push(`Lote ${linha.lote.trim()}`)
  if (linha.validade.trim()) parts.push(`Val. ${linha.validade.trim()}`)
  if (linha.qtd.trim()) parts.push(`QTD ${linha.qtd.trim()}`)
  return parts.join(' · ')
}

export function formatListaMedPreco(raw: string): string {
  return formatPrecoReferenciaMedicamento(raw) || raw
}
