import type { ClinicaPlanilhasLivresState } from '@/types'
import { planilhasLivresContentScore } from '@/utils/planilhasLivresBackup'

type PlanilhaState = ClinicaPlanilhasLivresState | null | undefined

/** Instante (ms) da última edição carimbada na planilha; 0 para dados legados sem `editedAt`. */
export function planilhaEditedAtMs(state: PlanilhaState): number {
  const raw = state?.editedAt || state?.planilhaAtualizadaEm
  if (typeof raw !== 'string') return 0
  const ms = Date.parse(raw)
  return Number.isFinite(ms) ? ms : 0
}

/**
 * True quando `candidate` deve prevalecer sobre `current`.
 * Critério: data da edição. Só quando as datas empatam (ou ambas são legadas)
 * usa a quantidade de conteúdo como desempate.
 */
export function isPlanilhaNewer(candidate: PlanilhaState, current: PlanilhaState): boolean {
  if (!candidate) return false
  if (!current) return true
  const tCandidate = planilhaEditedAtMs(candidate)
  const tCurrent = planilhaEditedAtMs(current)
  if (tCandidate !== tCurrent) return tCandidate > tCurrent
  return planilhasLivresContentScore(candidate) > planilhasLivresContentScore(current)
}

/** Escolhe a versão mais recente (uma exclusão feita depois vence a cópia antiga mais rica). */
export function pickNewestPlanilhasState(
  a: ClinicaPlanilhasLivresState | null | undefined,
  b: ClinicaPlanilhasLivresState | null | undefined,
): ClinicaPlanilhasLivresState | undefined {
  if (!a) return b ?? undefined
  if (!b) return a
  return isPlanilhaNewer(b, a) ? b : a
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/** Igualdade profunda de JSON, independente da ordem das chaves. */
export function jsonEqual(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    return a.every((item, index) => jsonEqual(item, b[index]))
  }
  if (isPlainObject(a) && isPlainObject(b)) {
    const keysA = Object.keys(a).filter((key) => a[key] !== undefined)
    const keysB = Object.keys(b).filter((key) => b[key] !== undefined)
    if (keysA.length !== keysB.length) return false
    return keysA.every((key) => key in b && jsonEqual(a[key], b[key]))
  }
  return false
}

function allHaveId(items: unknown[]): items is Array<Record<string, unknown>> {
  return items.every(
    (item) => isPlainObject(item) && typeof item.id === 'string' && item.id.trim() !== '',
  )
}

function mergeById(
  base: Array<Record<string, unknown>>,
  mine: Array<Record<string, unknown>>,
  theirs: Array<Record<string, unknown>>,
): unknown[] {
  const index = (items: Array<Record<string, unknown>>) =>
    new Map(items.map((item) => [item.id as string, item]))
  const baseById = index(base)
  const mineById = index(mine)
  const theirsById = index(theirs)
  const order = [
    ...mineById.keys(),
    ...[...theirsById.keys()].filter((id) => !mineById.has(id)),
  ]

  const out: unknown[] = []
  for (const id of order) {
    const b = baseById.get(id)
    const m = mineById.get(id)
    const t = theirsById.get(id)
    if (m && t) {
      out.push(mergeValue(b, m, t))
    } else if (m) {
      // Só eu tenho: nova linha minha, ou o outro excluiu. Exclusão alheia só vale se eu não editei.
      if (!b || !jsonEqual(b, m)) out.push(m)
    } else if (t) {
      // Só o outro tem: nova linha dele, ou eu excluí. Minha exclusão só vale se ele não editou.
      if (!b || !jsonEqual(b, t)) out.push(t)
    }
  }
  return out
}

/** Merge de 3 vias (base = última versão conhecida do servidor). Conflito escalar: "minha" edição vence. */
function mergeValue(base: unknown, mine: unknown, theirs: unknown): unknown {
  if (jsonEqual(mine, theirs)) return mine
  if (jsonEqual(base, mine)) return theirs
  if (jsonEqual(base, theirs)) return mine

  if (isPlainObject(mine) && isPlainObject(theirs)) {
    const baseObj = isPlainObject(base) ? base : {}
    const out: Record<string, unknown> = {}
    const keys = [...Object.keys(mine), ...Object.keys(theirs).filter((key) => !(key in mine))]
    for (const key of keys) {
      const merged = mergeValue(baseObj[key], mine[key], theirs[key])
      if (merged !== undefined) out[key] = merged
    }
    return out
  }

  if (Array.isArray(mine) && Array.isArray(theirs)) {
    const baseArr = Array.isArray(base) ? base : base === undefined ? [] : null
    if (baseArr && allHaveId(mine) && allHaveId(theirs) && allHaveId(baseArr)) {
      return mergeById(baseArr, mine, theirs)
    }
  }

  return mine
}

function withoutEditedAt(state: ClinicaPlanilhasLivresState): Record<string, unknown> {
  const { editedAt: _editedAt, ...rest } = state
  void _editedAt
  return rest
}

/** Mesmo conteúdo, ignorando o carimbo de edição. */
export function planilhaContentEqual(
  a: ClinicaPlanilhasLivresState,
  b: ClinicaPlanilhasLivresState,
): boolean {
  return jsonEqual(withoutEditedAt(a), withoutEditedAt(b))
}

/** Novo carimbo de edição: agora, mas sempre posterior à versão de partida (relógios desalinhados). */
export function nextPlanilhaEditedAt(
  previous: PlanilhaState,
  now: number = Date.now(),
): string {
  return new Date(Math.max(now, planilhaEditedAtMs(previous) + 1)).toISOString()
}

/**
 * Mescla duas edições concorrentes da mesma clínica a partir da base comum.
 * Edições em linhas diferentes (por `id`) são somadas; na mesma linha/campo vence `mine`.
 * Se o resultado difere de ambos, recebe um `editedAt` novo (mais recente que os dois).
 */
export function mergePlanilhasLivresStates(
  base: ClinicaPlanilhasLivresState | null | undefined,
  mine: ClinicaPlanilhasLivresState,
  theirs: ClinicaPlanilhasLivresState,
  now: number = Date.now(),
): ClinicaPlanilhasLivresState {
  const mergedContent = mergeValue(
    base ? withoutEditedAt(base) : undefined,
    withoutEditedAt(mine),
    withoutEditedAt(theirs),
  ) as Record<string, unknown>

  if (jsonEqual(mergedContent, withoutEditedAt(theirs))) return theirs
  if (jsonEqual(mergedContent, withoutEditedAt(mine))) return mine

  const editedAtMs = Math.max(now, planilhaEditedAtMs(mine) + 1, planilhaEditedAtMs(theirs) + 1)
  return {
    ...(mergedContent as unknown as ClinicaPlanilhasLivresState),
    editedAt: new Date(editedAtMs).toISOString(),
  }
}

/**
 * Merge de 3 vias genérico (objetos por chave; arrays com `id` por id; conflito escalar: `mine` vence).
 * `base` = última versão conhecida do servidor (pode ser undefined: então só há "mine" x "theirs").
 */
export function mergeJsonThreeWay(base: unknown, mine: unknown, theirs: unknown): unknown {
  return mergeValue(base, mine, theirs)
}
