import { isCloudAppDataSync } from '@/config/dataSource'
import type { ClinicaPlanilhasLivresState } from '@/types'

const LS_PREFIX = 'acompopms:planilhas-livres:'

/**
 * Espelho em memória do backup (evita `localStorage.getItem` + `JSON.parse` de uma planilha grande
 * a cada leitura). Mudanças feitas por OUTRA aba chegam pelo evento `storage` e invalidam a entrada.
 */
const memoryBackups = new Map<string, ClinicaPlanilhasLivresState | null>()

if (typeof window !== 'undefined') {
  window.addEventListener('storage', (event) => {
    if (event.key === null) memoryBackups.clear()
    else if (event.key.startsWith(LS_PREFIX)) memoryBackups.delete(event.key.slice(LS_PREFIX.length))
  })
}

/** Pontuação de conteúdo útil (import CONMED/IMH etc.). */
export function planilhasLivresContentScore(
  state?: Partial<ClinicaPlanilhasLivresState> | null,
): number {
  if (!state) return 0
  const conmedPac = state.conmedComrj?.pacientes?.length ?? 0
  const conmedMats = (state.conmedComrj?.pacientes ?? []).reduce(
    (n, p) => n + (p.materiais?.length ?? 0),
    0,
  )
  const imh = state.imh?.linhas?.length ?? 0
  const imhMed = state.imhMedicamento?.linhas?.length ?? 0
  const divMat = state.divMaterialLinhas?.length ?? 0
  const consumo = state.consumoMaterialConsignado?.length ?? 0
  const listaMed =
    (state.listaMedicamentos?.linhas?.length ?? 0) +
    (state.listaMedicamentos?.historicoExcluidos?.length ?? 0)
  const listaMat = state.listaMateriais?.linhas?.length ?? 0
  const pacientesPme = state.pacientesPme?.length ?? 0
  const cabecalho = [
    state.conmedComrj?.numero,
    state.conmedComrj?.processo,
    state.conmedComrj?.fornecedor,
  ].filter((v) => typeof v === 'string' && v.trim()).length
  return (
    conmedPac * 10 +
    conmedMats * 3 +
    imh * 3 +
    imhMed * 3 +
    divMat * 3 +
    consumo * 2 +
    listaMed +
    listaMat +
    pacientesPme +
    cabecalho
  )
}

/**
 * Backup local. Com servidor na rede a fonte de verdade é o Supabase: o backup só é gravado
 * como pending (cópia de segurança até o servidor confirmar) e é removido após a confirmação
 * (clearPlanilhasLivresBackupIfConfirmed). Sem nuvem / demo é mantido sempre.
 */
export function writePlanilhasLivresBackup(
  clinicaId: string,
  state: ClinicaPlanilhasLivresState,
  options?: { allowEmptyOverwrite?: boolean; pending?: boolean },
): void {
  if (!clinicaId) return
  if (isCloudAppDataSync() && !options?.pending) return
  // Nunca apaga backup rico com rascunho vazio (race do mount / F5).
  // Redução com conteúdo > 0 (apagar mês) continua permitida.
  if (planilhasLivresContentScore(state) <= 0 && !options?.allowEmptyOverwrite) {
    return
  }
  try {
    localStorage.setItem(`${LS_PREFIX}${clinicaId}`, JSON.stringify(state))
    memoryBackups.set(clinicaId, state)
  } catch (error) {
    console.warn('[AcompOPMS] Falha ao gravar backup local da planilha:', error)
  }
}

/** Remove todos os backups de planilha do localStorage (modo servidor). */
export function clearAllPlanilhasLivresBackups(): void {
  try {
    const keys: string[] = []
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key?.startsWith(LS_PREFIX)) keys.push(key)
    }
    for (const key of keys) localStorage.removeItem(key)
    memoryBackups.clear()
  } catch {
    /* private mode */
  }
}

/** Lê todos os backups locais (prefixo acompopms:planilhas-livres:). */
export function readAllPlanilhasLivresBackups(): Record<
  string,
  ClinicaPlanilhasLivresState
> {
  const out: Record<string, ClinicaPlanilhasLivresState> = {}
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (!key?.startsWith(LS_PREFIX)) continue
      const clinicaId = key.slice(LS_PREFIX.length)
      if (!clinicaId) continue
      const state = readPlanilhasLivresBackup(clinicaId)
      if (state && planilhasLivresContentScore(state) > 0) {
        out[clinicaId] = state
      }
    }
  } catch {
    /* private mode */
  }
  return out
}

export function readPlanilhasLivresBackup(
  clinicaId: string,
): ClinicaPlanilhasLivresState | null {
  if (!clinicaId) return null
  if (memoryBackups.has(clinicaId)) return memoryBackups.get(clinicaId) ?? null
  try {
    const raw = localStorage.getItem(`${LS_PREFIX}${clinicaId}`)
    const parsed = raw ? (JSON.parse(raw) as ClinicaPlanilhasLivresState) : null
    memoryBackups.set(clinicaId, parsed)
    return parsed
  } catch {
    return null
  }
}

/**
 * Remove o backup local só depois de o servidor confirmar a gravação — e apenas se o backup
 * não for mais novo que o estado confirmado (edição feita durante o envio permanece protegida).
 */
export function clearPlanilhasLivresBackupIfConfirmed(
  clinicaId: string,
  confirmed: ClinicaPlanilhasLivresState,
): void {
  const backup = readPlanilhasLivresBackup(clinicaId)
  if (!backup) return
  const backupMs = Date.parse(backup.editedAt ?? '')
  const confirmedMs = Date.parse(confirmed.editedAt ?? '')
  if (Number.isFinite(backupMs) && (!Number.isFinite(confirmedMs) || backupMs > confirmedMs)) return
  clearPlanilhasLivresBackup(clinicaId)
}

export function clearPlanilhasLivresBackup(clinicaId: string): void {
  if (!clinicaId) return
  try {
    localStorage.removeItem(`${LS_PREFIX}${clinicaId}`)
    memoryBackups.set(clinicaId, null)
  } catch {
    /* ignore */
  }
}

function planilhaAtualizadaEmMs(state?: ClinicaPlanilhasLivresState | null): number {
  const raw = state?.planilhaAtualizadaEm?.trim()
  if (!raw) return 0
  const ms = Date.parse(raw)
  return Number.isFinite(ms) ? ms : 0
}

/** Escolhe a planilha mais nova; sem horário, fica a de mais conteúdo. */
export function pickRicherPlanilhasState(
  a?: ClinicaPlanilhasLivresState | null,
  b?: ClinicaPlanilhasLivresState | null,
): ClinicaPlanilhasLivresState | undefined {
  const scoreA = planilhasLivresContentScore(a)
  const scoreB = planilhasLivresContentScore(b)
  if (scoreA === 0 && scoreB === 0) {
    const timeA = planilhaAtualizadaEmMs(a)
    const timeB = planilhaAtualizadaEmMs(b)
    if (timeA !== timeB) return (timeB > timeA ? b : a) ?? undefined
    return (a ?? b ?? undefined) as ClinicaPlanilhasLivresState | undefined
  }
  const timeA = planilhaAtualizadaEmMs(a)
  const timeB = planilhaAtualizadaEmMs(b)
  // Exclusão ou edição manual grava um horário novo. A cópia antiga, mesmo com
  // mais linhas, não pode voltar por cima dessa gravação.
  if (timeA !== timeB && (timeA > 0 || timeB > 0)) {
    return (timeB > timeA ? b : a) ?? undefined
  }
  return (scoreB > scoreA ? b : a) ?? undefined
}
