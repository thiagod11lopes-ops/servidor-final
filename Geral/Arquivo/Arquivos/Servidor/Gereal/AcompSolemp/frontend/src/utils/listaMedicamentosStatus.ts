import type { ListaMedicamentosLinha } from '@/types'

export type ListaMedEstoqueStatus = 'ok' | 'baixo' | 'zerado'
export type ListaMedValidadeStatus = 'ok' | 'proximo' | 'vencido'

export function parseListaMedQtdNumber(raw: string): number {
  const cleaned = raw.trim().replace(/\./g, '').replace(',', '.')
  if (!cleaned) return 0
  const n = parseFloat(cleaned)
  return Number.isFinite(n) ? n : 0
}

/** Dias de aviso de validade: somente inteiro positivo (até 4 dígitos). */
export function parseListaMedAvisoValidadeDias(raw: string | null | undefined): number | null {
  const cleaned = String(raw ?? '').trim()
  if (!cleaned) return null
  const n = Number.parseInt(cleaned, 10)
  if (!Number.isFinite(n) || n < 1) return null
  return n
}

/** Converte dd/mm/aaaa (ou d/m/aaaa) em Date local (início do dia). */
export function parseListaMedDataToDate(raw: string): Date | null {
  const match = raw.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{4})$/)
  if (!match) return null
  const day = Number(match[1])
  const month = Number(match[2])
  const year = Number(match[3])
  if (!Number.isFinite(day) || !Number.isFinite(month) || !Number.isFinite(year)) return null
  if (month < 1 || month > 12 || day < 1 || day > 31) return null
  const date = new Date(year, month - 1, day)
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null
  }
  date.setHours(0, 0, 0, 0)
  return date
}

function startOfToday(): Date {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d
}

export function getListaMedValidadeStatus(linha: ListaMedicamentosLinha): ListaMedValidadeStatus {
  const validade = parseListaMedDataToDate(linha.validade)
  if (!validade) return 'ok'
  const hoje = startOfToday()
  if (validade.getTime() < hoje.getTime()) return 'vencido'
  const diasAviso = parseListaMedAvisoValidadeDias(linha.avisoValidadeDias)
  if (diasAviso == null) return 'ok'
  const limite = new Date(hoje)
  limite.setDate(limite.getDate() + diasAviso)
  if (validade.getTime() <= limite.getTime()) return 'proximo'
  return 'ok'
}

export function getListaMedEstoqueStatus(linha: ListaMedicamentosLinha): ListaMedEstoqueStatus {
  const raw = String(linha.qtd ?? '').trim()
  if (!raw) return 'ok'
  const qtd = parseListaMedQtdNumber(raw)
  if (qtd <= 0) return 'zerado'
  const limiarRaw = String(linha.estoqueBaixo ?? '').trim()
  if (limiarRaw) {
    const limiar = parseListaMedQtdNumber(limiarRaw)
    if (qtd <= limiar) return 'baixo'
  }
  return 'ok'
}
