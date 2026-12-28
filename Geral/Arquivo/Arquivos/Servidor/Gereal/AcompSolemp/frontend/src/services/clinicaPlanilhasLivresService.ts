import {
  loadAppDataParaPlanilha as loadAppData,
  saveAppDataPlanilha as saveAppData,
} from '@/mocks/seed'
import { useCloudAppDataSync } from '@/config/dataSource'
import type { ClinicaPlanilhasLivresState } from '@/types'
import {
  ensureFixedPlanilhas,
  type PlanilhasModo,
} from '@/utils/planilhasFixas'
import { normalizeConmedComrjForm } from '@/utils/conmedComrjForm'
import { sortDivMaterialLinhas } from '@/utils/divMaterialForm'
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
  pickRicherPlanilhasState,
  planilhasLivresContentScore,
  readPlanilhasLivresBackup,
  writePlanilhasLivresBackup,
  clearPlanilhasLivresBackup,
} from '@/utils/planilhasLivresBackup'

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
    linhasAjustadasManualmente: Boolean(state?.linhasAjustadasManualmente),
    planilhaAtualizadaEm:
      typeof state?.planilhaAtualizadaEm === 'string' && state.planilhaAtualizadaEm.trim()
        ? state.planilhaAtualizadaEm
        : undefined,
    finalizedDivMaterialIds: Array.isArray(state?.finalizedDivMaterialIds)
      ? state.finalizedDivMaterialIds.filter((id) => typeof id === 'string')
      : [],
    devolvidosDivMaterialIds: Array.isArray(state?.devolvidosDivMaterialIds)
      ? state.devolvidosDivMaterialIds.filter((id) => typeof id === 'string')
      : [],
    planilhaFiltros: normalizePlanilhaFiltrosPersistidos(state?.planilhaFiltros),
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

function rememberSticky(
  clinicaId: string,
  state: ClinicaPlanilhasLivresState,
): ClinicaPlanilhasLivresState {
  if (planilhasLivresContentScore(state) <= 0) return state
  stickyPlanilhasByClinica.set(clinicaId, state)
  return state
}

/** Edições seguidas na planilha viram um único envio (digitação não dispara upload a cada tecla). */
const PLANILHAS_SYNC_DEBOUNCE_MS = 1_000
let planilhasSyncTimer: ReturnType<typeof setTimeout> | null = null

/** Garante app_state + tabela planilhas_livres no servidor (agrupado e só se houver algo pendente). */
function syncPlanilhasToServer(): void {
  if (!useCloudAppDataSync()) return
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
      } catch (error) {
        console.warn('[AcompOPMS] Falha ao sincronizar planilhas com o servidor:', error)
      }
    })()
  }, PLANILHAS_SYNC_DEBOUNCE_MS)
}

function mesmaPlanilhaGravada(
  a: ClinicaPlanilhasLivresState | undefined,
  b: ClinicaPlanilhasLivresState,
): boolean {
  if (!a) return false
  return (
    (a.planilhaAtualizadaEm ?? '') === (b.planilhaAtualizadaEm ?? '') &&
    planilhasLivresContentScore(a) === planilhasLivresContentScore(b) &&
    (a.imh?.linhas?.length ?? 0) === (b.imh?.linhas?.length ?? 0) &&
    (a.divMaterialLinhas?.length ?? 0) === (b.divMaterialLinhas?.length ?? 0) &&
    (a.imhMedicamento?.linhas?.length ?? 0) === (b.imhMedicamento?.linhas?.length ?? 0)
  )
}

function injectIntoAppData(clinicaId: string, state: ClinicaPlanilhasLivresState): void {
  const data = loadAppData(clinicaId)
  if (!data.planilhasLivres) data.planilhasLivres = {}
  const prev = data.planilhasLivres[clinicaId]
  const chosen = pickRicherPlanilhasState(prev, state) ?? state
  if (mesmaPlanilhaGravada(prev, chosen)) return
  data.planilhasLivres[clinicaId] = chosen
  saveAppData(data, clinicaId)
}

function horarioGravacao(state: ClinicaPlanilhasLivresState | null | undefined): number {
  const raw = state?.planilhaAtualizadaEm
  if (typeof raw !== 'string' || !raw.trim()) return 0
  const ms = Date.parse(raw.trim())
  return Number.isFinite(ms) ? ms : 0
}

/** Escolhe a cópia antes de normalizar quando os horários já definem a mais recente. */
function selecionarCopias(
  data: ReturnType<typeof loadAppData>,
  clinicaId: string,
  modo: PlanilhasModo,
) {
  const appRaw = data.planilhasLivres?.[clinicaId]
  const backupRaw = readPlanilhasLivresBackup(clinicaId)
  const stickyRaw = stickyPlanilhasByClinica.get(clinicaId)
  const normalizados = new Map<ClinicaPlanilhasLivresState | null | undefined, ClinicaPlanilhasLivresState>()

  const normalizar = (state: ClinicaPlanilhasLivresState | null | undefined) => {
    const cached = normalizados.get(state)
    if (cached) return cached
    const next = normalizeState(state ?? undefined, modo)
    normalizados.set(state, next)
    return next
  }

  const escolher = (
    a: ClinicaPlanilhasLivresState | null | undefined,
    b: ClinicaPlanilhasLivresState | null | undefined,
  ): ClinicaPlanilhasLivresState | null | undefined => {
    if (a === b) return a
    const timeA = horarioGravacao(a)
    const timeB = horarioGravacao(b)
    if (timeA !== timeB) return timeB > timeA ? b : a
    const na = normalizar(a)
    const nb = normalizar(b)
    return pickRicherPlanilhasState(na, nb) === nb ? b : a
  }

  let escolhido: ClinicaPlanilhasLivresState | null | undefined = appRaw
  if (backupRaw) escolhido = escolher(escolhido, backupRaw)
  if (stickyRaw) escolhido = escolher(escolhido, stickyRaw)

  return { appRaw, escolhido, normalizar }
}

function marcarGravacao(state: ClinicaPlanilhasLivresState): ClinicaPlanilhasLivresState {
  return { ...state, planilhaAtualizadaEm: new Date().toISOString() }
}

interface DadosParaGravacao {
  imhMedicamento: { finalizedImhIds: string[]; devolvidosImhIds: string[] }
  listaMateriais: ClinicaPlanilhasLivresState['listaMateriais']
  linhasAjustadasManualmente: boolean
}

export const clinicaPlanilhasLivresService = {
  getState(
    clinicaId: string,
    modo: PlanilhasModo = 'clinica',
  ): ClinicaPlanilhasLivresState {
    const data = loadAppData(clinicaId)
    // Sempre considera sticky + backup local: evita perder import se o sync
    // na nuvem atrasar ou se o clinicaId HNMD acabou de ser vinculado.
    const { appRaw, escolhido, normalizar } = selecionarCopias(data, clinicaId, modo)
    const richer = normalizar(escolhido)

    if (planilhasLivresContentScore(richer) > 0 || richer.planilhaAtualizadaEm) {
      stickyPlanilhasByClinica.set(clinicaId, richer)
      writePlanilhasLivresBackup(clinicaId, richer)
      if (escolhido !== appRaw) {
        const fromApp = normalizar(appRaw)
        if (!mesmaPlanilhaGravada(fromApp, richer)) {
          injectIntoAppData(clinicaId, richer)
          syncPlanilhasToServer()
        }
      }
    }

    return aplicarAbaAtivaLocal(clinicaId, richer)
  },

  /** Lê apenas os dados necessários para preparar uma gravação. */
  getDadosParaGravacao(
    clinicaId: string,
    modo: PlanilhasModo = 'clinica',
    dadosCarregados?: ReturnType<typeof loadAppData>,
    controle?: { recuperacao: boolean },
  ): DadosParaGravacao {
    const data = dadosCarregados ?? loadAppData(clinicaId)
    const { appRaw, escolhido } = selecionarCopias(data, clinicaId, modo)
    if (!escolhido || escolhido !== appRaw) {
      if (controle) controle.recuperacao = true
      const state = this.getState(clinicaId, modo)
      return {
        imhMedicamento: {
          finalizedImhIds: state.imhMedicamento?.finalizedImhIds ?? [],
          devolvidosImhIds: state.imhMedicamento?.devolvidosImhIds ?? [],
        },
        listaMateriais: state.listaMateriais,
        linhasAjustadasManualmente: Boolean(state.linhasAjustadasManualmente),
      }
    }

    const imh = escolhido.imhMedicamento
    const finalized = Array.isArray(imh?.finalizedImhIds) ? imh.finalizedImhIds : []
    const devolvidos = Array.isArray(imh?.devolvidosImhIds) ? imh.devolvidosImhIds : []

    // Mantém as cópias de recuperação antes da gravação.
    if (planilhasLivresContentScore(escolhido) > 0 || horarioGravacao(escolhido) > 0) {
      stickyPlanilhasByClinica.set(clinicaId, escolhido)
      writePlanilhasLivresBackup(clinicaId, escolhido)
    }

    return {
      imhMedicamento: { finalizedImhIds: finalized, devolvidosImhIds: devolvidos },
      listaMateriais: escolhido.listaMateriais,
      linhasAjustadasManualmente: Boolean(escolhido.linhasAjustadasManualmente),
    }
  },

  /** Prepara e grava usando uma única leitura dos dados do sistema. */
  salvarComDadosAtuais(
    clinicaId: string,
    criarEstado: (
      stored: DadosParaGravacao,
    ) => ClinicaPlanilhasLivresState,
    modo: PlanilhasModo = 'clinica',
    options?: { allowEmptyOverwrite?: boolean },
  ): ClinicaPlanilhasLivresState {
    const data = loadAppData(clinicaId)
    const controle = { recuperacao: false }
    const stored = this.getDadosParaGravacao(clinicaId, modo, data, controle)
    const state = criarEstado(stored)
    return this.saveState(
      clinicaId,
      state,
      modo,
      options,
      controle.recuperacao ? undefined : data,
    )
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
    dadosCarregados?: ReturnType<typeof loadAppData>,
  ): ClinicaPlanilhasLivresState {
    const data = dadosCarregados ?? loadAppData(clinicaId)
    if (!data.planilhasLivres) data.planilhasLivres = {}
    const next = marcarGravacao(normalizeState(state, modo))
    if (abaAtivaMemoria.has(clinicaId) || temAbaAtivaLocal(clinicaId)) {
      gravarAbaAtivaLocal(clinicaId, next.abaAtivaId)
    }
    const prev = data.planilhasLivres[clinicaId]
    const fromBackup = readPlanilhasLivresBackup(clinicaId)
    const fromSticky = stickyPlanilhasByClinica.get(clinicaId)
    const baseline =
      pickRicherPlanilhasState(pickRicherPlanilhasState(prev, fromBackup), fromSticky) ??
      prev
    const scoreNext = planilhasLivresContentScore(next)
    const scoreBase = planilhasLivresContentScore(baseline)

    // Exclusão manual: zera sticky + backup + SQL.
    if (options?.allowEmptyOverwrite && scoreNext <= 0) {
      stickyPlanilhasByClinica.delete(clinicaId)
      clearPlanilhasLivresBackup(clinicaId)
      data.planilhasLivres[clinicaId] = next
      saveAppData(data, clinicaId)
      if (useCloudAppDataSync()) {
        void (async () => {
          try {
            const { deletePlanilhaLivresForClinica } = await import(
              '@/data/persistence/normalized/planilhasLivresSync'
            )
            await deletePlanilhaLivresForClinica(clinicaId)
            const { flushSupabaseAppDataSync } = await import('@/data/persistence/supabaseSync')
            await flushSupabaseAppDataSync()
          } catch (error) {
            console.warn('[AcompOPMS] Falha ao limpar planilha no servidor:', error)
          }
        })()
      }
      return next
    }

    // Nunca grava vazio por cima de import rico (F5 / troca de aba / autofill).
    if (
      scoreNext <= 0 &&
      scoreBase > 0 &&
      baseline &&
      !options?.allowEmptyOverwrite &&
      !next.linhasAjustadasManualmente
    ) {
      return rememberSticky(clinicaId, normalizeState(baseline, modo))
    }
    if (scoreNext <= 0 && next.linhasAjustadasManualmente) {
      stickyPlanilhasByClinica.delete(clinicaId)
      clearPlanilhasLivresBackup(clinicaId)
      data.planilhasLivres[clinicaId] = next
      saveAppData(data, clinicaId)
      syncPlanilhasToServer()
      return next
    }
    if (scoreNext <= 0) {
      return next
    }

    // Mescla metadados da UI com o conteúdo mais rico (não perde IMH/DM).
    let toSave = next
    if (scoreNext < scoreBase && baseline) {
      const nextImhLen = next.imh?.linhas?.length ?? 0
      const baseImhLen = baseline.imh?.linhas?.length ?? 0
      const nextDivLen = next.divMaterialLinhas?.length ?? 0
      const baseDivLen = baseline.divMaterialLinhas?.length ?? 0
      const nextConmed = next.conmedComrj?.pacientes?.length ?? 0
      const baseConmed = baseline.conmedComrj?.pacientes?.length ?? 0
      // Só aceita redução se ainda houver conteúdo e o usuário de fato editou
      // (pelo menos um domínio continua com linhas). Caso contrário mantém baseline.
      const intentionalReduce =
        Boolean(next.linhasAjustadasManualmente) ||
        ((nextImhLen > 0 || nextDivLen > 0 || nextConmed > 0) &&
          (nextImhLen < baseImhLen || nextDivLen < baseDivLen || nextConmed < baseConmed))
      if (!intentionalReduce) {
        toSave = normalizeState(
          {
            ...baseline,
            abaAtivaId: next.abaAtivaId ?? baseline.abaAtivaId,
            abas: next.abas?.length ? next.abas : baseline.abas,
            planilhaFiltros: next.planilhaFiltros ?? baseline.planilhaFiltros,
            finalizedDivMaterialIds:
              next.finalizedDivMaterialIds ?? baseline.finalizedDivMaterialIds,
            devolvidosDivMaterialIds:
              next.devolvidosDivMaterialIds ?? baseline.devolvidosDivMaterialIds,
            imh: nextImhLen >= baseImhLen ? next.imh : baseline.imh,
            conmedComrj: nextConmed >= baseConmed ? next.conmedComrj : baseline.conmedComrj,
            divMaterialLinhas:
              nextDivLen >= baseDivLen ? next.divMaterialLinhas : baseline.divMaterialLinhas,
          },
          modo,
        )
      }
    }

    data.planilhasLivres[clinicaId] = toSave
    const atualizarPrecos = modo === 'medicamento' && Boolean(toSave.listaMedicamentos)
    if (atualizarPrecos) {
      data.medicamentosPrecos = listaMedicamentosToPrecosRows(toSave.listaMedicamentos!)
    }
    saveAppData(data, clinicaId, atualizarPrecos)
    writePlanilhasLivresBackup(clinicaId, toSave)
    rememberSticky(clinicaId, toSave)
    syncPlanilhasToServer()
    return toSave
  },

  clearState(clinicaId: string): void {
    stickyPlanilhasByClinica.delete(clinicaId)
    limparAbaAtivaLocal(clinicaId)
    const data = loadAppData(clinicaId)
    if (!data.planilhasLivres?.[clinicaId]) {
      clearPlanilhasLivresBackup(clinicaId)
      return
    }
    delete data.planilhasLivres[clinicaId]
    saveAppData(data, clinicaId)
    clearPlanilhasLivresBackup(clinicaId)
    if (useCloudAppDataSync()) {
      void (async () => {
        try {
          const { deletePlanilhaLivresForClinica } = await import(
            '@/data/persistence/normalized/planilhasLivresSync'
          )
          await deletePlanilhaLivresForClinica(clinicaId)
          const { flushSupabaseAppDataSync } = await import('@/data/persistence/supabaseSync')
          await flushSupabaseAppDataSync()
        } catch (error) {
          console.warn('[AcompOPMS] Falha ao limpar planilha no servidor:', error)
        }
      })()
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
    if (!useCloudAppDataSync()) return local

    try {
      const { getTenantId } = await import('@/services/tenantService')
      for (const wait of [0, 200, 500, 1000]) {
        if (wait) await new Promise((r) => setTimeout(r, wait))
        if (getTenantId()) break
      }

      const { fetchPlanilhaLivresForClinica } = await import(
        '@/data/persistence/normalized/planilhasLivresSync'
      )
      const remoteRaw = await fetchPlanilhaLivresForClinica(clinicaId)
      if (!remoteRaw) return aplicarAbaAtivaLocal(clinicaId, local)
      const remote = normalizeState(remoteRaw, modo)
      const richer = pickRicherPlanilhasState(local, remote) ?? local
      if (planilhasLivresContentScore(richer) > 0) {
        rememberSticky(clinicaId, richer)
        writePlanilhasLivresBackup(clinicaId, richer)
        if (!mesmaPlanilhaGravada(local, richer)) {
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
