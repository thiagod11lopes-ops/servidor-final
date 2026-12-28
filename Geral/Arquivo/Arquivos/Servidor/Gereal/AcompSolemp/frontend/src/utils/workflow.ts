import { differenceInCalendarDays, isValid, parseISO } from 'date-fns'
import {
  ALERTA_VENCIMENTO_PADRAO_DIAS,
  type Pedido,
  type PedidoComDetalhes,
  type PrazoStatus,
  type User,
  type WorkflowEtapa,
  type Clinica,
  type Empresa,
  type Material,
  type Solemp,
  type NotaFiscal,
} from '@/types'

export function resolveEtapaFromRef(
  etapaId: string | undefined,
  etapaNome: string | undefined,
  etapas: WorkflowEtapa[],
): WorkflowEtapa | undefined {
  if (etapaId) {
    const porId = etapas.find((etapa) => etapa.id === etapaId)
    if (porId) return porId

    if (etapaId.startsWith('etapa-')) {
      const chaveGuess = etapaId.slice('etapa-'.length).replace(/-/g, '_')
      const porChave = etapas.find((etapa) => etapa.chave.toLowerCase() === chaveGuess)
      if (porChave) return porChave
    }
  }

  if (etapaNome) {
    return etapas.find((etapa) => etapa.nome === etapaNome)
  }

  return undefined
}

function etapaConcluidaPorChave(
  pedido: Pedido,
  etapas: WorkflowEtapa[],
  chave: string,
): WorkflowEtapa | undefined {
  const etapa = etapas.find((item) => item.chave === chave)
  if (!etapa) return undefined
  const concluida = pedido.etapasHistorico.some((item) => {
    if (!item.dataConclusao) return false
    const resolvida = resolveEtapaFromRef(item.etapaId, item.etapaNome, etapas)
    return resolvida?.id === etapa.id || item.etapaId === etapa.id
  })
  return concluida ? etapa : undefined
}

export function getEtapaAtual(
  pedido: Pedido,
  etapas: WorkflowEtapa[],
): WorkflowEtapa | undefined {
  if (pedido.concluido) {
    const terminal =
      etapaConcluidaPorChave(pedido, etapas, 'DIV_MAT_EMPENHADO') ??
      etapaConcluidaPorChave(pedido, etapas, 'DIV_MAT_INDENIZADO') ??
      etapaConcluidaPorChave(pedido, etapas, 'DIV_MAT_CONTABILIDADE_IMH')
    if (terminal) return terminal
  }

  const ativas = pedido.etapasAtivasIds?.length
    ? pedido.etapasAtivasIds
    : pedido.etapaAtualId
      ? [pedido.etapaAtualId]
      : []

  const porAtual = resolveEtapaFromRef(pedido.etapaAtualId, undefined, etapas)
  if (porAtual) {
    const atualAindaAberta =
      pedido.concluido ||
      ativas.length === 0 ||
      ativas.some((id) => {
        const resolvida = resolveEtapaFromRef(id, undefined, etapas)
        return id === porAtual.id || resolvida?.id === porAtual.id
      })
    if (atualAindaAberta) return porAtual
  }

  for (const id of ativas) {
    const etapa = resolveEtapaFromRef(id, undefined, etapas)
    if (etapa) return etapa
  }

  const historicoAberto = pedido.etapasHistorico.find((h) => h.dataConclusao === null)
  if (historicoAberto) {
    return resolveEtapaFromRef(historicoAberto.etapaId, historicoAberto.etapaNome, etapas)
  }

  if (pedido.concluido) {
    const concluidas = [...pedido.etapasHistorico]
      .filter((h) => h.dataConclusao)
      .sort(
        (a, b) =>
          new Date(b.dataConclusao!).getTime() - new Date(a.dataConclusao!).getTime(),
      )
    for (const item of concluidas) {
      const etapa = resolveEtapaFromRef(item.etapaId, item.etapaNome, etapas)
      if (etapa) return etapa
    }
  }

  const ultimoHistorico = pedido.etapasHistorico[pedido.etapasHistorico.length - 1]
  if (ultimoHistorico) {
    return resolveEtapaFromRef(ultimoHistorico.etapaId, ultimoHistorico.etapaNome, etapas)
  }

  return etapas.find((etapa) => etapa.chave === 'SOLICITACAO') ?? etapas[0]
}

function resolveClinica(pedido: Pedido, clinicas: Clinica[]): Clinica | undefined {
  const found = clinicas.find((c) => c.id === pedido.clinicaId)
  if (found) return found

  const nome = pedido.dadosClinica?.nomeClinica?.trim()
  if (!nome || !pedido.clinicaId) return undefined

  return {
    id: pedido.clinicaId,
    nome,
    responsavel: nome,
    telefone: '',
  }
}

function resolveEmpresa(pedido: Pedido, empresas: Empresa[]): Empresa | undefined {
  const found = empresas.find((e) => e.id === pedido.empresaId)
  if (found) return found

  const nome = pedido.dadosClinica?.empresaConsignada?.trim()
  if (!nome) return undefined

  return {
    id: pedido.empresaId || `empresa-${pedido.id}`,
    razaoSocial: nome,
    nomeFantasia: nome,
    cnpj: '',
    contato: '',
    telefone: '',
    email: '',
  }
}

function resolveMaterial(pedido: Pedido, materiais: Material[]): Material | undefined {
  const found = materiais.find((m) => m.id === pedido.materialId)
  if (found) return found

  const descricao = pedido.dadosClinica?.materialUtilizado?.trim()
  if (!descricao) return undefined

  return {
    id: pedido.materialId || `material-${pedido.id}`,
    descricao,
    fabricante: '',
    unidade: 'UN',
  }
}

export function getEtapaHistoricoAtual(pedido: Pedido) {
  return pedido.etapasHistorico.find((h) => h.dataConclusao === null)
}

export function calcularDiasNaEtapa(pedido: Pedido): number {
  const atual = getEtapaHistoricoAtual(pedido)
  if (!atual?.dataInicio) return 0
  const inicio = parseISO(atual.dataInicio)
  if (!isValid(inicio)) return 0
  return Math.max(0, differenceInCalendarDays(new Date(), inicio))
}

export function resolveAlertaVencimentoDias(
  alertaVencimentoDias: number | undefined,
  prazoDias: number,
): number {
  const prazo = Math.max(0, Math.round(prazoDias) || 0)
  if (typeof alertaVencimentoDias === 'number' && Number.isFinite(alertaVencimentoDias)) {
    return Math.max(0, Math.min(prazo, Math.round(alertaVencimentoDias)))
  }
  return Math.min(ALERTA_VENCIMENTO_PADRAO_DIAS, prazo)
}

export function calcularPrazoStatus(
  diasNaEtapa: number,
  prazoDias: number,
  alertaVencimentoDias: number = ALERTA_VENCIMENTO_PADRAO_DIAS,
): PrazoStatus {
  const diasRestantes = prazoDias - diasNaEtapa
  if (diasRestantes < 0) return 'ATRASADO'
  if (diasRestantes <= alertaVencimentoDias) return 'PROXIMO_VENCIMENTO'
  return 'NO_PRAZO'
}

export function calcularDiasRestantes(diasNaEtapa: number, prazoDias: number): number {
  return prazoDias - diasNaEtapa
}

export interface EnrichContext {
  clinicas: Clinica[]
  empresas: Empresa[]
  materiais: Material[]
  etapas: WorkflowEtapa[]
  usuarios: User[]
  solemp: Solemp[]
  notasFiscais: NotaFiscal[]
}

interface EnrichLookup {
  usuarioById: Map<string, User>
  solempByPedido: Map<string, Solemp>
  notaByPedido: Map<string, NotaFiscal>
}

function sameEnrichContext(a: EnrichContext, b: EnrichContext): boolean {
  return (
    a.clinicas === b.clinicas &&
    a.empresas === b.empresas &&
    a.materiais === b.materiais &&
    a.etapas === b.etapas &&
    a.usuarios === b.usuarios &&
    a.solemp === b.solemp &&
    a.notasFiscais === b.notasFiscais
  )
}

/** Índices por id (primeira ocorrência vence, como o `find` original): O(1) por pedido. */
function buildEnrichLookup(context: EnrichContext): EnrichLookup {
  const usuarioById = new Map<string, User>()
  for (const u of context.usuarios) if (!usuarioById.has(u.id)) usuarioById.set(u.id, u)
  const solempByPedido = new Map<string, Solemp>()
  for (const s of context.solemp) if (!solempByPedido.has(s.pedidoId)) solempByPedido.set(s.pedidoId, s)
  const notaByPedido = new Map<string, NotaFiscal>()
  for (const n of context.notasFiscais) if (!notaByPedido.has(n.pedidoId)) notaByPedido.set(n.pedidoId, n)
  return { usuarioById, solempByPedido, notaByPedido }
}

let lastLookup: { context: EnrichContext; lookup: EnrichLookup } | null = null

function lookupFor(context: EnrichContext): EnrichLookup {
  if (lastLookup && sameEnrichContext(lastLookup.context, context)) return lastLookup.lookup
  const lookup = buildEnrichLookup(context)
  lastLookup = { context, lookup }
  return lookup
}

interface EnrichCacheEntry {
  context: EnrichContext
  /** `diasNaEtapa`/prazo dependem do dia corrente. */
  day: string
  value: PedidoComDetalhes | null
}

/**
 * Cache por pedido. Os snapshots do AppData são imutáveis (cada gravação gera novos objetos),
 * então a identidade do pedido + das listas de contexto + o dia equivale a "id + updatedAt":
 * qualquer alteração (ou nova gravação) invalida a entrada automaticamente.
 */
const enrichCache = new WeakMap<Pedido, EnrichCacheEntry>()

function todayKey(): string {
  const d = new Date()
  return `${d.getFullYear()}-${d.getMonth()}-${d.getDate()}`
}

/** Versão com cache de `enrichPedido` (use em listagens; o resultado é compartilhado: não altere). */
export function enrichPedidoCached(pedido: Pedido, context: EnrichContext): PedidoComDetalhes | null {
  const day = todayKey()
  const hit = enrichCache.get(pedido)
  if (hit && hit.day === day && sameEnrichContext(hit.context, context)) return hit.value
  const value = enrichPedido(pedido, context, lookupFor(context))
  enrichCache.set(pedido, { context, day, value })
  return value
}

export function enrichPedido(
  pedido: Pedido,
  context: EnrichContext,
  lookup?: EnrichLookup,
): PedidoComDetalhes | null {
  const clinica = resolveClinica(pedido, context.clinicas)
  const empresa = resolveEmpresa(pedido, context.empresas)
  const material = resolveMaterial(pedido, context.materiais)
  const etapaAtual = getEtapaAtual(pedido, context.etapas)

  if (!clinica || !empresa || !material || !etapaAtual) return null

  const responsavelAtual = lookup
    ? (lookup.usuarioById.get(pedido.responsavelAtualId as string) ?? null)
    : (context.usuarios.find((u) => u.id === pedido.responsavelAtualId) ?? null)
  const diasNaEtapa = calcularDiasNaEtapa(pedido)
  const alertaVencimentoDias = resolveAlertaVencimentoDias(
    etapaAtual.alertaVencimentoDias,
    etapaAtual.prazoDias,
  )
  const prazoStatus = calcularPrazoStatus(diasNaEtapa, etapaAtual.prazoDias, alertaVencimentoDias)
  const diasRestantes = calcularDiasRestantes(diasNaEtapa, etapaAtual.prazoDias)

  return {
    ...pedido,
    clinica,
    empresa,
    material,
    etapaAtual,
    responsavelAtual,
    prazoStatus,
    diasNaEtapa,
    diasRestantes,
    solemp: lookup
      ? (lookup.solempByPedido.get(pedido.id) ?? null)
      : (context.solemp.find((s) => s.pedidoId === pedido.id) ?? null),
    notaFiscal: lookup
      ? (lookup.notaByPedido.get(pedido.id) ?? null)
      : (context.notasFiscais.find((n) => n.pedidoId === pedido.id) ?? null),
  }
}

import { filtrarEtapasParaTimeline } from '@/utils/timelineFlow'

export function getProximaEtapa(
  etapaAtual: WorkflowEtapa,
  etapas: WorkflowEtapa[],
): WorkflowEtapa | null {
  const ordenadas = filtrarEtapasParaTimeline(etapas)
  const index = ordenadas.findIndex((e) => e.id === etapaAtual.id)
  return ordenadas[index + 1] ?? null
}

export function getResponsavelParaEtapa(
  etapa: WorkflowEtapa,
  usuarios: User[],
  clinicaId: string,
): User | null {
  const candidatos = usuarios.filter(
    (u) => u.ativo && u.perfil === etapa.perfilResponsavel,
  )

  if (etapa.perfilResponsavel === 'CLINICA') {
    const daClinica = usuarios.filter(
      (u) =>
        u.ativo &&
        u.clinicaId === clinicaId &&
        (u.perfil === 'CLINICA' || u.perfil === 'MEDICAMENTO' || u.perfil === 'EMPENHADO'),
    )
    return daClinica[0] ?? candidatos[0] ?? null
  }

  return candidatos[0] ?? null
}

export function getPrazoStatusLabel(status: PrazoStatus): string {
  const labels: Record<PrazoStatus, string> = {
    NO_PRAZO: 'No prazo',
    PROXIMO_VENCIMENTO: 'Próximo do vencimento',
    ATRASADO: 'Atrasado',
  }
  return labels[status]
}

export function getPrazoStatusColor(
  status: PrazoStatus,
): 'success' | 'warning' | 'error' {
  const colors: Record<PrazoStatus, 'success' | 'warning' | 'error'> = {
    NO_PRAZO: 'success',
    PROXIMO_VENCIMENTO: 'warning',
    ATRASADO: 'error',
  }
  return colors[status]
}
