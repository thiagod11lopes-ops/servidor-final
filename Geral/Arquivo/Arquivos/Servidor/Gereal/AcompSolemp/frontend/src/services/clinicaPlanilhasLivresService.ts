import {
  loadAppData,
  peekAppDataCache,
  peekPlanilhaLivresSlice,
  savePlanilhasLivresSlices,
} from '@/mocks/seed'
import { liberarPlanilhaLivre, linhasLiberadasDaClinica } from '@/utils/exclusaoIndividual'
import { isCloudAppDataSync } from '@/config/dataSource'
import type { AppData, ClinicaPlanilhasLivresState } from '@/types'
import {
  ensureFixedPlanilhas,
  type PlanilhasModo,
} from '@/utils/planilhasFixas'
import { sortDivMaterialLinhas } from '@/utils/divMaterialForm'
import { normalizeConmedComrjForm } from '@/utils/conmedComrjForm'
import { normalizeImhAbaForm } from '@/utils/imhAbaForm'
import { normalizeImhMedicamentoForm } from '@/utils/imhMedicamentoForm'
import {
  listaMedicamentosFromPrecosRows,
  listaMedicamentosToPrecosRows,
  normalizeListaMedicamentosForm,
} from '@/utils/listaMedicamentosForm'
import { normalizeListaMateriaisForm } from '@/utils/listaMateriaisForm'
import { normalizeConsumoMaterialRows } from '@/utils/consumoMaterialOds'
import { medicamentosPrecosService } from '@/services/medicamentosPrecosService'
import { normalizePlanilhaFiltrosPersistidos } from '@/utils/planilhaDataFiltro'
import {
  clonePacientesPmeSeed,
  normalizePacientesPmeRows,
} from '@/utils/pacientesPme'
import {
  planilhasLivresContentScore,
  readAllPlanilhasLivresBackups,
  readPlanilhasLivresBackup,
  writePlanilhasLivresBackup,
  clearPlanilhasLivresBackup,
} from '@/utils/planilhasLivresBackup'
import {
  isPlanilhaNewer,
  nextPlanilhaEditedAt,
  pickNewestPlanilhasState,
  planilhaContentEqual,
} from '@/utils/planilhasLivresVersion'
import {
  errorMessage,
  markPlanilhaSyncFailed,
  markPlanilhaSyncOk,
  registerPlanilhasSyncRetry,
} from '@/utils/planilhasSyncStatus'

export { resolveAbaSheet } from '@/utils/planilhasFixas'

/**
 * Cache de sessão: sobrevive a remount/troca de aba na mesma sessão.
 * Só some com clearState / allowEmptyOverwrite (exclusão manual).
 */
const stickyPlanilhasByClinica = new Map<string, ClinicaPlanilhasLivresState>()

function normalizeState(
  state: ClinicaPlanilhasLivresState | undefined,
  modo: PlanilhasModo = 'clinica',
): ClinicaPlanilhasLivresState {
  const abas = ensureFixedPlanilhas(state?.abas ?? [], modo)
  const abaAtivaId =
    state?.abaAtivaId && abas.some((aba) => aba.id === state.abaAtivaId)
      ? state.abaAtivaId
      : (abas[0]?.id ?? null)
  const listaMedicamentosFromState = normalizeListaMedicamentosForm(state?.listaMedicamentos)
  const listaMedicamentos =
    state?.listaMedicamentos !== undefined
      ? listaMedicamentosFromState
      : modo === 'medicamento'
        ? listaMedicamentosFromPrecosRows(medicamentosPrecosService.getRows())
        : listaMedicamentosFromState
  const pacientesFromState = normalizePacientesPmeRows(state?.pacientesPme)
  const pacientesPme =
    state?.pacientesPme !== undefined
      ? pacientesFromState
      : modo === 'medicamento'
        ? clonePacientesPmeSeed()
        : pacientesFromState
  return {
    abas,
    abaAtivaId,
    conmedComrj: normalizeConmedComrjForm(state?.conmedComrj),
    imh: normalizeImhAbaForm(state?.imh),
    imhMedicamento: normalizeImhMedicamentoForm(state?.imhMedicamento),
    listaMedicamentos,
    pacientesPme,
    listaMateriais: normalizeListaMateriaisForm(state?.listaMateriais),
    consumoMaterialConsignado: normalizeConsumoMaterialRows(state?.consumoMaterialConsignado),
    divMaterialLinhas: Array.isArray(state?.divMaterialLinhas)
      ? sortDivMaterialLinhas(
          state.divMaterialLinhas.filter(
            (l) => l && typeof l === 'object' && typeof (l as { id?: unknown }).id === 'string',
          ),
        )
      : [],
    ...(typeof state?.planilhaAtualizadaEm === 'string' && state.planilhaAtualizadaEm.trim()
      ? { planilhaAtualizadaEm: state.planilhaAtualizadaEm }
      : {}),
    finalizedDivMaterialIds: Array.isArray(state?.finalizedDivMaterialIds)
      ? state.finalizedDivMaterialIds.filter((id) => typeof id === 'string')
      : [],
    devolvidosDivMaterialIds: Array.isArray(state?.devolvidosDivMaterialIds)
      ? state.devolvidosDivMaterialIds.filter((id) => typeof id === 'string')
      : [],
    planilhaFiltros: normalizePlanilhaFiltrosPersistidos(state?.planilhaFiltros),
    ...(typeof state?.editedAt === 'string' && state.editedAt ? { editedAt: state.editedAt } : {}),
  }
}

const ABA_ATIVA_PREFIX = 'acompopms:planilhas-aba-ativa:'
const abaAtivaMemoria = new Map<string, string>()

function gravarAbaAtivaLocal(clinicaId: string, abaId: string | null | undefined): void {
  if (!clinicaId || !abaId) return
  abaAtivaMemoria.set(clinicaId, abaId)
  try {
    const key = `${ABA_ATIVA_PREFIX}${clinicaId}`
    if (localStorage.getItem(key) !== abaId) localStorage.setItem(key, abaId)
  } catch {
    // Mantém a seleção em memória se o armazenamento local estiver indisponível.
  }
}

function temAbaAtivaLocal(clinicaId: string): boolean {
  try {
    return Boolean(localStorage.getItem(`${ABA_ATIVA_PREFIX}${clinicaId}`))
  } catch {
    return false
  }
}

function limparAbaAtivaLocal(clinicaId: string): void {
  abaAtivaMemoria.delete(clinicaId)
  try {
    localStorage.removeItem(`${ABA_ATIVA_PREFIX}${clinicaId}`)
  } catch {
    // Armazenamento local indisponível.
  }
}

function aplicarAbaAtivaLocal(
  clinicaId: string,
  state: ClinicaPlanilhasLivresState,
): ClinicaPlanilhasLivresState {
  let abaId = abaAtivaMemoria.get(clinicaId)
  try {
    abaId = localStorage.getItem(`${ABA_ATIVA_PREFIX}${clinicaId}`) ?? abaId
  } catch {
    // Usa a seleção em memória.
  }
  if (!abaId || abaId === state.abaAtivaId) return state
  if (!state.abas.some((aba) => aba.id === abaId)) return state
  return { ...state, abaAtivaId: abaId }
}

function liberarExcluidas(
  clinicaId: string,
  state: ClinicaPlanilhasLivresState,
): ClinicaPlanilhasLivresState {
  const data = peekAppDataCache()
  if (!data?.pedidosExclusoes) return state
  return liberarPlanilhaLivre(state, linhasLiberadasDaClinica(data, clinicaId))
}

function rememberSticky(
  clinicaId: string,
  state: ClinicaPlanilhasLivresState,
): ClinicaPlanilhasLivresState {
  if (planilhasLivresContentScore(state) <= 0) return state
  const prev = stickyPlanilhasByClinica.get(clinicaId)
  // Vence a edição mais recente — o sticky pode encolher quando o usuário exclui linhas.
  const newest = pickNewestPlanilhasState(prev, state) ?? state
  stickyPlanilhasByClinica.set(clinicaId, newest)
  return newest
}

/** Exclusões no servidor que falharam e precisam ser repetidas pelo "Tentar de novo". */
const pendingServerDeletes = new Set<string>()

async function deleteOnServer(clinicaId: string): Promise<boolean> {
  pendingServerDeletes.add(clinicaId)
  try {
    const { deletePlanilhaLivresForClinica } = await import(
      '@/data/persistence/normalized/planilhasLivresSync'
    )
    const deleted = await deletePlanilhaLivresForClinica(clinicaId)
    if (!deleted) return false
    const { flushSupabaseAppDataSync } = await import('@/data/persistence/supabaseSync')
    await flushSupabaseAppDataSync()
    pendingServerDeletes.delete(clinicaId)
    return true
  } catch (error) {
    console.warn('[AcompOPMS] Falha ao limpar planilha no servidor:', error)
    markPlanilhaSyncFailed(clinicaId, errorMessage(error))
    return false
  }
}

/** Edições seguidas na planilha viram um único envio (digitação não dispara upload a cada tecla). */
const PLANILHAS_SYNC_DEBOUNCE_MS = 1_000
let planilhasSyncTimer: ReturnType<typeof setTimeout> | null = null

/** Garante app_state + tabela planilhas_livres no servidor (agrupado e só se houver algo pendente). */
function syncPlanilhasToServer(): void {
  if (!isCloudAppDataSync()) return
  if (planilhasSyncTimer) clearTimeout(planilhasSyncTimer)
  planilhasSyncTimer = setTimeout(() => {
    planilhasSyncTimer = null
    void (async () => {
      try {
        const { ensureTenantIdForSync } = await import('@/services/ensureTenant')
        await ensureTenantIdForSync()
        const { flushSupabaseAppDataSync, isLocalAppDataSyncInFlight } = await import(
          '@/data/persistence/supabaseSync'
        )
        // saveAppData já agendou o upload; se ele já saiu, não reenvia o sistema inteiro.
        if (isLocalAppDataSyncInFlight()) await flushSupabaseAppDataSync()
        markPlanilhaSyncOk('*')
      } catch (error) {
        console.warn('[AcompOPMS] Falha ao sincronizar planilhas com o servidor:', error)
        markPlanilhaSyncFailed('*', errorMessage(error))
      }
    })()
  }, PLANILHAS_SYNC_DEBOUNCE_MS)
}

function injectIntoAppData(clinicaId: string, state: ClinicaPlanilhasLivresState): void {
  const prev = peekPlanilhaLivresSlice(clinicaId)
  if (!isPlanilhaNewer(state, prev)) return
  savePlanilhasLivresSlices({ [clinicaId]: state })
}

/**
 * Gravações pendentes (debounce da tela de planilhas): quem lê o estado precisa vê-las antes.
 * Cada tela registra uma função que grava na hora o que ainda está esperando o debounce.
 */
const pendingFlushers = new Set<() => void>()
let flushingPending = false

export function registerPlanilhasPendingFlusher(flusher: () => void): () => void {
  pendingFlushers.add(flusher)
  return () => {
    pendingFlushers.delete(flusher)
  }
}

export function flushPendingPlanilhaWrites(): void {
  if (flushingPending || pendingFlushers.size === 0) return
  flushingPending = true
  try {
    for (const flusher of [...pendingFlushers]) flusher()
  } finally {
    flushingPending = false
  }
}

/** Adota localmente os estados mesclados com edições de outras estações (resultado do conflito de versão). */
function applyMergedPlanilhas(merged: Record<string, ClinicaPlanilhasLivresState>): void {
  const ids = Object.keys(merged)
  if (ids.length === 0) return
  const updates: Record<string, ClinicaPlanilhasLivresState> = {}
  for (const id of ids) {
    const state = merged[id]
    if (!state) continue
    updates[id] = state
    stickyPlanilhasByClinica.set(id, state)
  }
  savePlanilhasLivresSlices(updates)
}

/** "Tentar de novo": reenvia exclusões, planilhas pendentes (inclui backups locais) e o app_state. */
async function retryPlanilhasSyncNow(): Promise<boolean> {
  if (!isCloudAppDataSync()) return true
  let ok = true
  try {
    const { ensureTenantIdForSync } = await import('@/services/ensureTenant')
    await ensureTenantIdForSync()

    for (const clinicaId of [...pendingServerDeletes]) {
      if (!(await deleteOnServer(clinicaId))) ok = false
    }

    const data = loadAppData()
    const map = { ...(data.planilhasLivres ?? {}) }
    for (const [clinicaId, backup] of Object.entries(readAllPlanilhasLivresBackups())) {
      if (isPlanilhaNewer(backup, map[clinicaId])) map[clinicaId] = backup
    }
    const { dualWritePlanilhasLivres } = await import(
      '@/data/persistence/normalized/planilhasLivresSync'
    )
    const result = await dualWritePlanilhasLivres({ ...data, planilhasLivres: map })
    applyMergedPlanilhas(result.merged)
    if (!result.ok) ok = false

    const { flushSupabaseAppDataSync } = await import('@/data/persistence/supabaseSync')
    await flushSupabaseAppDataSync()
    markPlanilhaSyncOk('*')
  } catch (error) {
    markPlanilhaSyncFailed('*', errorMessage(error))
    ok = false
  }
  return ok
}

registerPlanilhasSyncRetry(retryPlanilhasSyncNow)

export { applyMergedPlanilhas }

export const clinicaPlanilhasLivresService = {
  getState(
    clinicaId: string,
    modo: PlanilhasModo = 'clinica',
  ): ClinicaPlanilhasLivresState {
    flushPendingPlanilhaWrites()
    const fromApp = normalizeState(peekPlanilhaLivresSlice(clinicaId), modo)

    // Sempre considera sticky + backup local: evita perder import se o sync
    // na nuvem atrasar ou se o clinicaId HNMD acabou de ser vinculado.
    const fromBackupRaw = readPlanilhasLivresBackup(clinicaId)
    const fromBackup = fromBackupRaw ? normalizeState(fromBackupRaw, modo) : undefined
    const fromStickyRaw = stickyPlanilhasByClinica.get(clinicaId)
    const fromSticky = fromStickyRaw ? normalizeState(fromStickyRaw, modo) : undefined

    // Vence a edição mais recente (editedAt), não a cópia com mais conteúdo.
    const richer =
      pickNewestPlanilhasState(pickNewestPlanilhasState(fromApp, fromBackup), fromSticky) ??
      fromApp

    if (planilhasLivresContentScore(richer) > 0) {
      stickyPlanilhasByClinica.set(clinicaId, richer)
      // Backup só quando mudou (antes regravava o localStorage inteiro a cada leitura).
      if (
        !isCloudAppDataSync() &&
        (!fromBackupRaw || (fromBackupRaw.editedAt ?? '') !== (richer.editedAt ?? ''))
      ) {
        writePlanilhasLivresBackup(clinicaId, richer)
      }
      if (isPlanilhaNewer(richer, fromApp)) {
        injectIntoAppData(clinicaId, richer)
        syncPlanilhasToServer()
      }
    }

    return aplicarAbaAtivaLocal(clinicaId, liberarExcluidas(clinicaId, richer))
  },

  /**
   * Campos que a tela de planilhas não edita (gravados por outros fluxos), lidos da cópia mais
   * recente sem normalizar a planilha inteira — usado a cada gravação da tela.
   */
  getStoredExtras(clinicaId: string): {
    imhMedicamento: ReturnType<typeof normalizeImhMedicamentoForm>
    listaMateriais: ReturnType<typeof normalizeListaMateriaisForm>
  } {
    const raw = pickNewestPlanilhasState(
      pickNewestPlanilhasState(
        peekPlanilhaLivresSlice(clinicaId),
        readPlanilhasLivresBackup(clinicaId),
      ),
      stickyPlanilhasByClinica.get(clinicaId),
    )
    return {
      imhMedicamento: normalizeImhMedicamentoForm(raw?.imhMedicamento),
      listaMateriais: normalizeListaMateriaisForm(raw?.listaMateriais),
    }
  },

  /** Prepara e grava usando a cópia mais recente da clínica. */
  salvarComDadosAtuais(
    clinicaId: string,
    criarEstado: (stored: {
      imhMedicamento: { finalizedImhIds: string[]; devolvidosImhIds: string[] }
      listaMateriais: ClinicaPlanilhasLivresState['listaMateriais']
      linhasAjustadasManualmente: boolean
    }) => ClinicaPlanilhasLivresState,
    modo: PlanilhasModo = 'clinica',
    options?: { allowEmptyOverwrite?: boolean },
  ): ClinicaPlanilhasLivresState {
    const extras = this.getStoredExtras(clinicaId)
    const raw = pickNewestPlanilhasState(
      pickNewestPlanilhasState(
        peekPlanilhaLivresSlice(clinicaId),
        readPlanilhasLivresBackup(clinicaId),
      ),
      stickyPlanilhasByClinica.get(clinicaId),
    )
    const state = criarEstado({
      imhMedicamento: {
        finalizedImhIds: extras.imhMedicamento.finalizedImhIds ?? [],
        devolvidosImhIds: extras.imhMedicamento.devolvidosImhIds ?? [],
      },
      listaMateriais: extras.listaMateriais,
      linhasAjustadasManualmente: Boolean(raw?.linhasAjustadasManualmente),
    })
    return this.saveState(clinicaId, state, modo, options)
  },

  /** Lembra somente a aba selecionada, sem regravar o conteúdo das planilhas. */
  saveAbaAtiva(clinicaId: string, abaId: string): void {
    gravarAbaAtivaLocal(clinicaId, abaId)
  },

  saveState(
    clinicaId: string,
    state: ClinicaPlanilhasLivresState,
    modo: PlanilhasModo = 'clinica',
    options?: { allowEmptyOverwrite?: boolean },
  ): ClinicaPlanilhasLivresState {
    flushPendingPlanilhaWrites()
    const next = liberarExcluidas(clinicaId, normalizeState(state, modo))
    if (abaAtivaMemoria.has(clinicaId) || temAbaAtivaLocal(clinicaId)) {
      gravarAbaAtivaLocal(clinicaId, next.abaAtivaId)
    }
    const prev = peekPlanilhaLivresSlice(clinicaId)
    const fromBackup = readPlanilhasLivresBackup(clinicaId)
    const fromSticky = stickyPlanilhasByClinica.get(clinicaId)
    const baseline =
      pickNewestPlanilhasState(pickNewestPlanilhasState(prev, fromBackup), fromSticky) ?? prev
    const scoreNext = planilhasLivresContentScore(next)
    const scoreBase = planilhasLivresContentScore(baseline)

    // Exclusão manual: zera sticky + backup + SQL.
    if (options?.allowEmptyOverwrite && scoreNext <= 0) {
      stickyPlanilhasByClinica.delete(clinicaId)
      clearPlanilhasLivresBackup(clinicaId)
      savePlanilhasLivresSlices({ [clinicaId]: next })
      if (isCloudAppDataSync()) void deleteOnServer(clinicaId)
      return next
    }

    // Nunca grava vazio por cima de import rico (F5 / troca de aba / autofill).
    if (scoreNext <= 0 && scoreBase > 0 && baseline && !next.linhasAjustadasManualmente) {
      return rememberSticky(clinicaId, normalizeState(baseline, modo))
    }
    if (scoreNext <= 0 && next.linhasAjustadasManualmente) {
      const cleared = { ...next, editedAt: nextPlanilhaEditedAt(baseline) }
      stickyPlanilhasByClinica.delete(clinicaId)
      clearPlanilhasLivresBackup(clinicaId)
      savePlanilhasLivresSlices({ [clinicaId]: cleared })
      syncPlanilhasToServer()
      return cleared
    }
    if (scoreNext <= 0) {
      return next
    }

    // A edição do usuário (inclusive exclusão de linhas) é a versão mais nova: não é revertida
    // pela cópia "mais rica". Só recebe novo carimbo se o conteúdo de fato mudou.
    const baselineNorm = baseline ? normalizeState(baseline, modo) : undefined
    const unchanged = Boolean(baselineNorm && planilhaContentEqual(next, baselineNorm))
    const toSave: ClinicaPlanilhasLivresState = unchanged
      ? baselineNorm?.editedAt
        ? { ...next, editedAt: baselineNorm.editedAt }
        : next
      : { ...next, editedAt: nextPlanilhaEditedAt(baseline) }
    savePlanilhasLivresSlices(
      { [clinicaId]: toSave },
      modo === 'medicamento' && toSave.listaMedicamentos
        ? { medicamentosPrecos: listaMedicamentosToPrecosRows(toSave.listaMedicamentos) }
        : undefined,
    )
    // Cópia de segurança até o servidor confirmar (em nuvem é apagada após a confirmação).
    writePlanilhasLivresBackup(clinicaId, toSave, { pending: true })
    rememberSticky(clinicaId, toSave)
    syncPlanilhasToServer()
    return toSave
  },

  clearState(clinicaId: string): void {
    flushPendingPlanilhaWrites()
    stickyPlanilhasByClinica.delete(clinicaId)
    limparAbaAtivaLocal(clinicaId)
    if (!peekPlanilhaLivresSlice(clinicaId)) {
      clearPlanilhasLivresBackup(clinicaId)
      return
    }
    savePlanilhasLivresSlices({ [clinicaId]: null })
    clearPlanilhasLivresBackup(clinicaId)
    if (isCloudAppDataSync()) {
      void deleteOnServer(clinicaId)
    } else {
      syncPlanilhasToServer()
    }
  },

  /**
   * Carrega a planilha da tabela SQL (fonte durável após F5).
   * Atualiza sticky + AppData + backup; nunca substitui rico por vazio.
   */
  async loadStateFromServer(
    clinicaId: string,
    modo: PlanilhasModo = 'clinica',
  ): Promise<ClinicaPlanilhasLivresState> {
    const local = this.getState(clinicaId, modo)
    if (!isCloudAppDataSync()) return local

    try {
      const { getTenantId } = await import('@/services/tenantService')
      for (const wait of [0, 200, 500, 1000]) {
        if (wait) await new Promise((r) => setTimeout(r, wait))
        if (getTenantId()) break
      }

      // Mescla com o servidor (ciente de edição local ainda não enviada): vence a mais recente.
      const { mergePlanilhasLivresFromNormalized } = await import(
        '@/data/persistence/normalized/planilhasLivresSync'
      )
      // Só a fatia da clínica entra no merge (sem clonar o AppData inteiro).
      const merged = await mergePlanilhasLivresFromNormalized(
        { planilhasLivres: { [clinicaId]: local } } as unknown as AppData,
        clinicaId,
      )
      const remoteRaw = merged.planilhasLivres?.[clinicaId]
      if (!remoteRaw) return aplicarAbaAtivaLocal(clinicaId, local)
      const richer = liberarExcluidas(clinicaId, normalizeState(remoteRaw, modo))
      if (planilhasLivresContentScore(richer) > 0) {
        rememberSticky(clinicaId, richer)
        writePlanilhasLivresBackup(clinicaId, richer)
        if (!planilhaContentEqual(richer, local) || richer.editedAt !== local.editedAt) {
          injectIntoAppData(clinicaId, richer)
        }
      }
      return aplicarAbaAtivaLocal(clinicaId, richer)
    } catch (error) {
      console.warn('[AcompOPMS] loadStateFromServer falhou:', error)
      return aplicarAbaAtivaLocal(clinicaId, local)
    }
  },
}
