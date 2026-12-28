import {
  Alert,
  Box,
  Button,
  Snackbar,
  Tab,
  Tabs,
  Typography,
  alpha,
} from '@mui/material'
import { PlanilhaBuscaField } from '@/components/clinica/PlanilhaBuscaField'
import { SelecionarPacienteEnvio } from '@/components/clinica/SelecionarPacienteEnvio'
import SendIcon from '@mui/icons-material/Send'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react'
import { Navigate, useLocation, useSearchParams } from 'react-router-dom'
import { useQueryClient } from '@tanstack/react-query'
import { stripDemoRouteBase } from '@/utils/portalPaths'
import { subscribeAppDataChanged } from '@/mocks/seed'
import { useClinicaAuth } from '@/contexts/AuthContext'
import { usePageTitle } from '@/contexts/PageTitleContext'
import { usePortalPaths } from '@/contexts/DemoRouteContext'
import { useClinicas, useEmpresas } from '@/hooks/useCadastros'
import {
  useAdicionarFluxoParalelo,
  useCreateClinicaPedido,
  useClinicaPedidos,
  refreshClinicaPedidoQueries,
} from '@/hooks/useClinicaPedidos'
import { usePlanilhaDuplicidade } from '@/hooks/usePlanilhaDuplicidade'
import { useEnvioProgress } from '@/hooks/useEnvioProgress'
import { EnvioProgressModal } from '@/components/common/EnvioProgressModal'
import { ConmedEscolherAbaModal } from '@/components/clinica/ConmedEscolherAbaModal'
import { DivMaterialForm } from '@/components/clinica/DivMaterialForm'
import { ImhAbaForm } from '@/components/clinica/ImhAbaForm'
import { ImhDivMaterialEnvioModal } from '@/components/clinica/ImhDivMaterialEnvioModal'
import { ImhDivMaterialLancamentoDialog } from '@/components/clinica/ImhDivMaterialLancamentoDialog'
import { ImhDivMaterialGrupoDialog } from '@/components/clinica/ImhDivMaterialGrupoDialog'
import {
  criarGrupoMesmoPaciente,
  type ImhDivMaterialGrupo,
} from '@/utils/imhDivMaterialGrupo'
import { PlanilhaExcluirLinhaModal } from '@/components/clinica/PlanilhaExcluirLinhaModal'
import {
  PlanilhaApagarModal,
  type PlanilhaApagarConfirmacao,
} from '@/components/clinica/PlanilhaApagarModal'
import { ImhMedicamentoForm } from '@/components/clinica/ImhMedicamentoForm'
import { ListaMedicamentosForm } from '@/components/clinica/ListaMedicamentosForm'
import { PacientesPmeSpreadsheet } from '@/components/clinica/PacientesPmeSpreadsheet'
import {
  clinicaPlanilhasLivresService,
  registerPlanilhasPendingFlusher,
} from '@/services/clinicaPlanilhasLivresService'
import { pedidoAnexoService } from '@/services/pedidoAnexoService'
import { pedidoPlanilhaEnvioService } from '@/services/pedidoPlanilhaEnvioService'
import {
  clearEnvioAnexosDraft,
  loadEnvioAnexosDraft,
  saveEnvioAnexosDraft,
} from '@/utils/envioAnexosDraftStorage'
import type {
  ConmedComrjFormData,
  ImhAbaFormData,
  ImhAbaLinha,
  ImhMedicamentoFormData,
  ListaMedicamentosFormData,
  PlanilhaLivreAba,
} from '@/types'
import {
  getFixedPlanilhas,
  type PlanilhasModo,
} from '@/utils/planilhasFixas'
import {
  EMPTY_CONMED_COMRJ_FORM,
  normalizeConmedComrjForm,
} from '@/utils/conmedComrjForm'
import {
  loadConmedSheetsFromFile,
  mergeConmedImport,
  parseConmedComrjFromGrid,
} from '@/utils/conmedComrjImport'
import { EMPTY_IMH_MEDICAMENTO_FORM } from '@/utils/imhMedicamentoForm'
import { EMPTY_LISTA_MEDICAMENTOS_FORM } from '@/utils/listaMedicamentosForm'
import {
  clonePacientesPmeSeed,
  type PacientePmeRow,
} from '@/utils/pacientesPme'
import {
  normalizeConsumoMaterialRows,
  type ConsumoMaterialRow,
  type SpreadsheetSheetImport,
} from '@/utils/consumoMaterialOds'
import {
  createPedidoLoteId,
  findPedidoParaMesmasLinhas,
} from '@/utils/consumoMaterialTemplate'
import {
  buildDivMaterialLinhas,
  divMaterialLinhasToPedidoInput,
  sortDivMaterialLinhas,
  type DivMaterialLinha,
} from '@/utils/divMaterialForm'
import {
  createFiltroMesAtualEnviar,
  ensureFiltroMostraAlgumaLinha,
  lerFiltrosPlanilhaLocal,
  salvarFiltrosPlanilhaLocal,
  filtroAposLancamentosNoMes,
  normalizePlanilhaDataFiltro,
  type PlanilhaDataFiltro,
  type PlanilhaFiltrosPersistidos,
} from '@/utils/planilhaDataFiltro'
import { EMPTY_LISTA_MATERIAIS_FORM } from '@/utils/listaMateriaisForm'
import {
  liberarLinhasParaCorrecao,
  mergeLinhasCorrigir,
  resolveCorrigirLinhaIds,
} from '@/utils/corrigirDevolucao'
import {
  filterPlanilhaAnexoFiles,
  PLANILHA_ANEXO_ACCEPT,
} from '@/utils/planilhaAnexoAccept'
import {
  EMPTY_IMH_ABA_FORM,
  imhAbaLinhasToPedidoInput,
  linhaHasContent,
  markImhAbaLinhasFinalized,
  sortImhLinhasByData,
  syncImhAbaFromFontes,
} from '@/utils/imhAbaForm'
import {
  syncNomesFromDivChange,
  syncNomesFromImhChange,
} from '@/utils/syncNomePacienteImhDivMat'
import {
  syncSelecaoDivFromImh,
  syncSelecaoImhFromDiv,
} from '@/utils/syncSelecaoImhDivMat'
import {
  aplicarParNasPlanilhas,
  createEmptyParDraft,
  draftFromDivLinha,
  draftFromImhLinha,
  excluirParDasPlanilhas,
  findDivPar,
  findImhPar,
  type ImhDivMaterialParDraft,
} from '@/utils/imhDivMaterialPar'
import { planilhasLivresContentScore } from '@/utils/planilhasLivresBackup'

const IMH_ABA_ID = 'imh'
const DIV_MATERIAL_ABA_ID = 'div-material'
/** Edições seguidas na planilha viram uma gravação só (300–500 ms). */
const PERSIST_DEBOUNCE_MS = 400
const LISTA_MEDICAMENTOS_ABA_ID = 'lista-de-medicamentos'
const PACIENTES_ABA_ID = 'pacientes'

type PersistPayload = {
  abas?: PlanilhaLivreAba[]
  abaAtivaId?: string | null
  conmed?: ConmedComrjFormData
  consumo?: ConsumoMaterialRow[]
  imh?: ImhAbaFormData
  imhMedicamento?: ImhMedicamentoFormData
  listaMedicamentos?: ListaMedicamentosFormData
  pacientesPme?: PacientePmeRow[]
  divMaterialLinhas?: DivMaterialLinha[]
  linhasAjustadasManualmente?: boolean
  finalizedDivMaterialIds?: string[]
  devolvidosDivMaterialIds?: string[]
  planilhaFiltros?: PlanilhaFiltrosPersistidos
}

function AbaVaziaPlaceholder({ titulo }: { titulo: string }) {
  return (
    <Box
      sx={(theme) => ({
        border: `1px dashed ${alpha(theme.palette.divider, 0.9)}`,
        borderRadius: 2,
        px: 3,
        py: 6,
        textAlign: 'center',
        bgcolor: alpha(theme.palette.background.paper, 0.6),
      })}
    >
      <Typography variant="subtitle1" sx={{ fontWeight: 700, mb: 0.5 }}>
        {titulo}
      </Typography>
      <Typography variant="body2" color="text.secondary">
        Sem conteúdo no momento.
      </Typography>
    </Box>
  )
}

function preferModeloSheetIndex(sheets: SpreadsheetSheetImport[]): number {
  const exact = sheets.findIndex((s) => s.nome.trim().toUpperCase() === 'MODELO')
  if (exact >= 0) return exact
  const partial = sheets.findIndex((s) => s.nome.toUpperCase().includes('MODELO'))
  return partial >= 0 ? partial : 0
}

export default function ClinicaNovoPedidoPage() {
  const [searchParams] = useSearchParams()
  const location = useLocation()
  const { user } = useClinicaAuth()
  const { navigatePortal, mapPath, demoBannerHeight } = usePortalPaths()
  const queryClient = useQueryClient()
  const [clinicaIdOverride, setClinicaIdOverride] = useState<string | null>(null)
  const clinicaId = clinicaIdOverride || user?.clinicaId || ''
  const { data: clinicas = [], refetch: refetchClinicas } = useClinicas()
  const { data: empresas = [] } = useEmpresas()
  const { data: pedidos = [] } = useClinicaPedidos()
  const createPedido = useCreateClinicaPedido()
  const adicionarFluxo = useAdicionarFluxoParalelo()
  const { confirmarEnvio: confirmarEnvioSemRepeticao, duplicidadeModal } = usePlanilhaDuplicidade()
  const envioProgress = useEnvioProgress()
  const clinicaLogada =
    clinicas.find((c) => c.id === clinicaId) ||
    (user?.setorNome
      ? clinicas.find(
          (c) =>
            c.nome.localeCompare(user.setorNome!, 'pt-BR', { sensitivity: 'accent' }) === 0,
        )
      : undefined)

  // HNMD sem clinicaId na sessão: cria/vincula clínica pelo setor e segue o envio.
  useEffect(() => {
    if (!user || user.clinicaId || clinicaIdOverride) return
    let cancelled = false
    void import('@/services/ensureClinicaLink')
      .then(({ ensureClinicaLinkForAuthUser }) => {
        if (cancelled) return
        const linked = ensureClinicaLinkForAuthUser(user)
        if (linked.clinicaId) {
          setClinicaIdOverride(linked.clinicaId)
          void refetchClinicas()
        }
      })
      .catch(() => {})
    return () => {
      cancelled = true
    }
  }, [user, clinicaIdOverride, refetchClinicas])
  const isMedicamento =
    user?.perfil === 'MEDICAMENTO' || clinicaLogada?.tipo === 'medicamento'
  const isPlanilhasRoute = stripDemoRouteBase(location.pathname).startsWith(
    '/clinica/planilhas',
  )
  usePageTitle(
    isPlanilhasRoute ? 'Planilhas' : isMedicamento ? 'Lançamento' : 'Enviar',
    isMedicamento && !isPlanilhasRoute
      ? `${clinicaLogada?.nome ? `${clinicaLogada.nome} — ` : ''}registre a saída de medicamentos para pacientes e envie ao IMH`
      : clinicaLogada?.nome
      ? isPlanilhasRoute
        ? 'Planilhas de Medicamentos e Pacientes'
        : `${clinicaLogada.nome} — edite e envie as planilhas da clínica`
      : isPlanilhasRoute
        ? 'Planilhas de Medicamentos e Pacientes'
        : 'Edite e envie as planilhas da clínica',
  )
  const planilhasModo: PlanilhasModo = isMedicamento ? 'medicamento' : 'clinica'
  const fixedPlanilhas = useMemo(() => getFixedPlanilhas(planilhasModo), [planilhasModo])

  const [abas, setAbas] = useState<PlanilhaLivreAba[]>([])
  const [abaAtivaId, setAbaAtivaId] = useState<string | null>(null)
  const [conmedForm, setConmedForm] = useState<ConmedComrjFormData>(EMPTY_CONMED_COMRJ_FORM)
  const [imhForm, setImhForm] = useState<ImhAbaFormData>(EMPTY_IMH_ABA_FORM)
  const [imhMedicamentoForm, setImhMedicamentoForm] = useState<ImhMedicamentoFormData>(
    EMPTY_IMH_MEDICAMENTO_FORM,
  )
  const [listaMedicamentosForm, setListaMedicamentosForm] = useState<ListaMedicamentosFormData>(
    EMPTY_LISTA_MEDICAMENTOS_FORM,
  )
  const [pacientesPmeRows, setPacientesPmeRows] = useState<PacientePmeRow[]>([])
  const [consumoRows, setConsumoRows] = useState<ConsumoMaterialRow[]>([])
  const [divMaterialLinhas, setDivMaterialLinhas] = useState<DivMaterialLinha[]>([])
  const [selectedImhIds, setSelectedImhIds] = useState<Set<string>>(() => new Set())
  const [selectedDivMaterialIds, setSelectedDivMaterialIds] = useState<Set<string>>(
    () => new Set(),
  )
  const [finalizedDivMaterialIds, setFinalizedDivMaterialIds] = useState<Set<string>>(
    () => new Set(),
  )
  const [devolvidosDivMaterialIds, setDevolvidosDivMaterialIds] = useState<Set<string>>(
    () => new Set(),
  )
  const [imhDataFiltro, setImhDataFiltro] = useState<PlanilhaDataFiltro>(() =>
    createFiltroMesAtualEnviar(),
  )
  const [divMaterialDataFiltro, setDivMaterialDataFiltro] = useState<PlanilhaDataFiltro>(() =>
    createFiltroMesAtualEnviar(),
  )
  const [todosLoad, setTodosLoad] = useState({ open: false, percent: 0 })
  const todosLoadTimersRef = useRef<number[]>([])
  const [buscaDivMaterial, setBuscaDivMaterial] = useState('')
  const [envioAnexos, setEnvioAnexos] = useState<File[]>([])
  const [envioModalOpen, setEnvioModalOpen] = useState(false)
  const [isEnviando, setIsEnviando] = useState(false)
  const [importing, setImporting] = useState(false)
  const [sheetPicker, setSheetPicker] = useState<{
    open: boolean
    fileName: string
    sheets: SpreadsheetSheetImport[]
    initialSheetIndex: number
  }>({ open: false, fileName: '', sheets: [], initialSheetIndex: 0 })
  const [feedback, setFeedback] = useState<{
    open: boolean
    severity: 'success' | 'error'
    message: string
  }>({ open: false, severity: 'success', message: '' })
  /** Só libera persistência/grades após hidratar store+SQL (evita flush vazio no F5). */
  const [planilhasReady, setPlanilhasReady] = useState(false)

  const importInputRef = useRef<HTMLInputElement | null>(null)
  const anexoInputRef = useRef<HTMLInputElement | null>(null)
  const envioModalIgnoreCloseUntilRef = useRef(0)
  const envioAnexosRef = useRef<File[]>([])
  const hydratedModoRef = useRef<string | null>(null)
  const planilhasReadyRef = useRef(false)
  const empresasRef = useRef(empresas)
  empresasRef.current = empresas
  planilhasReadyRef.current = planilhasReady
  const abasRef = useRef(abas)
  const abaAtivaIdRef = useRef(abaAtivaId)
  const conmedFormRef = useRef(conmedForm)
  const imhFormRef = useRef(imhForm)
  const imhMedicamentoFormRef = useRef(imhMedicamentoForm)
  const listaMedicamentosFormRef = useRef(listaMedicamentosForm)
  const pacientesPmeRowsRef = useRef(pacientesPmeRows)
  const consumoRowsRef = useRef(consumoRows)
  const divMaterialLinhasRef = useRef(divMaterialLinhas)
  const finalizedDivMaterialIdsRef = useRef(finalizedDivMaterialIds)
  const devolvidosDivMaterialIdsRef = useRef(devolvidosDivMaterialIds)
  const imhDataFiltroRef = useRef(imhDataFiltro)
  const divMaterialDataFiltroRef = useRef(divMaterialDataFiltro)
  const modoRef = useRef(planilhasModo)
  abasRef.current = abas
  abaAtivaIdRef.current = abaAtivaId
  conmedFormRef.current = conmedForm
  imhFormRef.current = imhForm
  imhMedicamentoFormRef.current = imhMedicamentoForm
  listaMedicamentosFormRef.current = listaMedicamentosForm
  pacientesPmeRowsRef.current = pacientesPmeRows
  consumoRowsRef.current = consumoRows
  divMaterialLinhasRef.current = divMaterialLinhas
  finalizedDivMaterialIdsRef.current = finalizedDivMaterialIds
  devolvidosDivMaterialIdsRef.current = devolvidosDivMaterialIds
  imhDataFiltroRef.current = imhDataFiltro
  divMaterialDataFiltroRef.current = divMaterialDataFiltro
  modoRef.current = planilhasModo

  useEffect(() => {
    if (!clinicaId) return
    const hydrateKey = `${clinicaId}:${planilhasModo}`
    let cancelled = false
    let filtroAberturaAplicado = false
    let filtrosSalvosRestaurados = false
    setPlanilhasReady(false)

    const uiContentScore = () =>
      planilhasLivresContentScore({
        imh: imhFormRef.current,
        conmedComrj: conmedFormRef.current,
        divMaterialLinhas: divMaterialLinhasRef.current,
        consumoMaterialConsignado: consumoRowsRef.current,
      })

    const applyHydratedState = (
      state: ReturnType<typeof clinicaPlanilhasLivresService.getState>,
      opts?: { forceEmpty?: boolean },
    ) => {
      if (cancelled) return
      const nextScore = planilhasLivresContentScore(state)
      const currentScore = uiContentScore()
      // Definitivo: nunca trocar grade rica por vazia/pobre (só exclusão manual).
      if (!opts?.forceEmpty && currentScore > 0 && nextScore < currentScore) {
        return
      }

      setAbas(state.abas)
      setAbaAtivaId((prev) => state.abaAtivaId ?? prev ?? fixedPlanilhas[0]?.id ?? null)
      setConmedForm(state.conmedComrj ?? EMPTY_CONMED_COMRJ_FORM)
      setImhMedicamentoForm(state.imhMedicamento ?? EMPTY_IMH_MEDICAMENTO_FORM)
      setListaMedicamentosForm(state.listaMedicamentos ?? EMPTY_LISTA_MEDICAMENTOS_FORM)
      setPacientesPmeRows(state.pacientesPme ?? (isMedicamento ? clonePacientesPmeSeed() : []))
      const consumo = normalizeConsumoMaterialRows(state.consumoMaterialConsignado)
      setConsumoRows(isMedicamento ? consumo : [])
      setFinalizedDivMaterialIds(new Set(state.finalizedDivMaterialIds ?? []))
      setDevolvidosDivMaterialIds(new Set(state.devolvidosDivMaterialIds ?? []))
      if (!isMedicamento) {
        const conmed = state.conmedComrj ?? EMPTY_CONMED_COMRJ_FORM
        const storedImh = state.imh ?? EMPTY_IMH_ABA_FORM
        const syncedImh = syncImhAbaFromFontes(storedImh, {
          conmed,
          consumoRows: normalizeConsumoMaterialRows(state.consumoMaterialConsignado),
        })
        const imhToUse =
          state.linhasAjustadasManualmente ||
          (storedImh.linhas?.length ?? 0) >= (syncedImh.linhas?.length ?? 0)
            ? storedImh
            : syncedImh
        const rebuiltDiv = buildDivMaterialLinhas({
          consumoRows: normalizeConsumoMaterialRows(state.consumoMaterialConsignado),
          conmed,
          empresas: empresasRef.current,
        })
        const snapshotDiv = Array.isArray(state.divMaterialLinhas)
          ? state.divMaterialLinhas
          : []
        const nextDiv =
          state.linhasAjustadasManualmente || snapshotDiv.length >= rebuiltDiv.length
            ? snapshotDiv
            : rebuiltDiv
        const filtrosLocais = lerFiltrosPlanilhaLocal(clinicaId, planilhasModo)
        const temConteudo =
          imhToUse.linhas.length > 0 ||
          nextDiv.length > 0 ||
          planilhasLivresContentScore(state) > 0
        const imhSalvo =
          filtrosLocais.imh ?? (temConteudo ? state.planilhaFiltros?.imh : undefined)
        const divSalvo =
          filtrosLocais.divMaterial ??
          (temConteudo ? state.planilhaFiltros?.divMaterial : undefined)
        const restaurarServidor =
          filtroAberturaAplicado && !filtrosSalvosRestaurados && Boolean(imhSalvo || divSalvo)
        const imhFiltro = ensureFiltroMostraAlgumaLinha(
          imhSalvo ?? createFiltroMesAtualEnviar(),
          imhToUse.linhas.map((l) => l.data),
          imhToUse.linhas.length,
        )
        const divFiltro = ensureFiltroMostraAlgumaLinha(
          divSalvo ?? createFiltroMesAtualEnviar(),
          nextDiv.map((l) => l.dataProcedimento),
          nextDiv.length,
        )
        if (!filtroAberturaAplicado || restaurarServidor) {
          imhDataFiltroRef.current = imhFiltro
          divMaterialDataFiltroRef.current = divFiltro
          setImhDataFiltro(imhFiltro)
          setDivMaterialDataFiltro(divFiltro)
          filtroAberturaAplicado = true
        }
        if (imhSalvo || divSalvo) filtrosSalvosRestaurados = true
        setImhForm(imhToUse)
        setDivMaterialLinhas(sortDivMaterialLinhas(nextDiv))
        if (
          planilhasLivresContentScore({
            ...state,
            imh: imhToUse,
            conmedComrj: conmed,
            divMaterialLinhas: nextDiv,
          }) > 0
        ) {
          clinicaPlanilhasLivresService.saveState(
            clinicaId,
            {
              ...state,
              imh: imhToUse,
              conmedComrj: conmed,
              divMaterialLinhas: nextDiv,
              planilhaFiltros: filtroAberturaAplicado
                ? { imh: imhDataFiltroRef.current, divMaterial: divMaterialDataFiltroRef.current }
                : { imh: imhFiltro, divMaterial: divFiltro },
            },
            planilhasModo,
          )
        }
      } else {
        if (!filtroAberturaAplicado) {
          setImhDataFiltro(createFiltroMesAtualEnviar())
          setDivMaterialDataFiltro(createFiltroMesAtualEnviar())
          filtroAberturaAplicado = true
        }
        setImhForm(state.imh ?? EMPTY_IMH_ABA_FORM)
        setDivMaterialLinhas([])
      }
    }

    hydratedModoRef.current = hydrateKey
    applyHydratedState(clinicaPlanilhasLivresService.getState(clinicaId, planilhasModo))

    void (async () => {
      const fromServer = await clinicaPlanilhasLivresService.loadStateFromServer(
        clinicaId,
        planilhasModo,
      )
      if (cancelled) return
      applyHydratedState(fromServer)
      setPlanilhasReady(true)
    })()

    return () => {
      cancelled = true
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- hydrate por clínica/modo
  }, [clinicaId, planilhasModo, fixedPlanilhas, isMedicamento])

  useEffect(() => {
    if (!clinicaId) return
    const syncFlagsFromStore = () => {
      const state = clinicaPlanilhasLivresService.getState(clinicaId, modoRef.current)
      const score = planilhasLivresContentScore(state)
      const imhMed = state.imhMedicamento
      if (imhMed) {
        setImhMedicamentoForm((prev) => ({
          ...prev,
          finalizedImhIds: imhMed.finalizedImhIds ?? prev.finalizedImhIds,
          devolvidosImhIds: imhMed.devolvidosImhIds ?? prev.devolvidosImhIds,
        }))
      }
      if (state.imh) {
        setImhForm((prev) => {
          const stored = state.imh!
          const storedCount = stored.linhas?.length ?? 0
          const storedIds = (stored.linhas ?? []).map((linha) => linha.id).join('\n')
          const prevIds = (prev.linhas ?? []).map((linha) => linha.id).join('\n')
          // Exclusão manual: a grade gravada, inclusive com menos linhas, é a válida.
          if (state.linhasAjustadasManualmente && storedIds !== prevIds) {
            return stored
          }
          if (storedCount > (prev.linhas?.length ?? 0)) {
            const filtro = ensureFiltroMostraAlgumaLinha(
              imhDataFiltroRef.current,
              stored.linhas.map((l) => l.data),
            )
            if (filtro.mostrarTodos !== imhDataFiltroRef.current.mostrarTodos) {
              setImhDataFiltro(filtro)
            }
            return stored
          }
          // Store rico e UI ainda vazia (hidratação SQL chegou depois do mount).
          if (storedCount > 0 && (prev.linhas?.length ?? 0) === 0) {
            return stored
          }
          return {
            ...prev,
            finalizedImhIds: stored.finalizedImhIds ?? prev.finalizedImhIds,
            devolvidosImhIds: stored.devolvidosImhIds ?? prev.devolvidosImhIds,
          }
        })
      }
      if (state.finalizedDivMaterialIds) {
        setFinalizedDivMaterialIds(new Set(state.finalizedDivMaterialIds))
      }
      if (state.devolvidosDivMaterialIds) {
        setDevolvidosDivMaterialIds(new Set(state.devolvidosDivMaterialIds))
      }
      if (!isMedicamento && (state.conmedComrj || score > 0)) {
        const conmed = state.conmedComrj ?? EMPTY_CONMED_COMRJ_FORM
        const rebuilt = buildDivMaterialLinhas({
          consumoRows: normalizeConsumoMaterialRows(state.consumoMaterialConsignado),
          conmed,
          empresas,
        })
        const snap = state.divMaterialLinhas ?? []
        const nextDiv =
          state.linhasAjustadasManualmente || snap.length >= rebuilt.length ? snap : rebuilt
        setDivMaterialLinhas((prev) =>
          state.linhasAjustadasManualmente || nextDiv.length >= prev.length || prev.length === 0
            ? sortDivMaterialLinhas(nextDiv)
            : prev,
        )
        setConmedForm((prev) =>
          (conmed.pacientes?.length ?? 0) > (prev.pacientes?.length ?? 0) ? conmed : prev,
        )
        if (nextDiv.length > 0) {
          setDivMaterialDataFiltro((prev) =>
            ensureFiltroMostraAlgumaLinha(
              prev,
              nextDiv.map((l) => l.dataProcedimento),
              nextDiv.length,
            ),
          )
        }
      }
      if (state.imh && (state.imh.linhas?.length ?? 0) > 0) {
        setImhDataFiltro((prev) =>
          ensureFiltroMostraAlgumaLinha(
            prev,
            state.imh!.linhas.map((l) => l.data),
            state.imh!.linhas.length,
          ),
        )
      }
    }
    syncFlagsFromStore()
    return subscribeAppDataChanged((change) => {
      if (change?.tipo === 'planilha' && !change.clinicaIds.includes(clinicaId)) return
      syncFlagsFromStore()
    })
  }, [clinicaId, empresas, isMedicamento])

  const persistNow = useCallback(
    (patch: PersistPayload = {}, options?: { allowEmptyOverwrite?: boolean }) => {
      const writeWithId = (id: string) => {
        // Antes da hidratação: só grava se for exclusão manual ou conteúdo real (import).
        if (!planilhasReadyRef.current && !options?.allowEmptyOverwrite) {
          const probe = planilhasLivresContentScore({
            imh: patch.imh ?? imhFormRef.current,
            conmedComrj: patch.conmed ?? conmedFormRef.current,
            divMaterialLinhas: patch.divMaterialLinhas ?? divMaterialLinhasRef.current,
            consumoMaterialConsignado: patch.consumo ?? consumoRowsRef.current,
          })
          if (probe <= 0) return
        }
        clinicaPlanilhasLivresService.salvarComDadosAtuais(
          id,
          (stored) => ({
            abas: patch.abas ?? abasRef.current,
            abaAtivaId:
              patch.abaAtivaId !== undefined ? patch.abaAtivaId : abaAtivaIdRef.current,
            conmedComrj: patch.conmed ?? conmedFormRef.current,
            consumoMaterialConsignado: patch.consumo ?? consumoRowsRef.current,
            imh: patch.imh ?? imhFormRef.current,
            imhMedicamento: patch.imhMedicamento ?? {
              ...imhMedicamentoFormRef.current,
              finalizedImhIds:
                stored.imhMedicamento.finalizedImhIds,
              devolvidosImhIds:
                stored.imhMedicamento.devolvidosImhIds,
            },
            listaMedicamentos: patch.listaMedicamentos ?? listaMedicamentosFormRef.current,
            pacientesPme: patch.pacientesPme ?? pacientesPmeRowsRef.current,
            listaMateriais: stored.listaMateriais ?? EMPTY_LISTA_MATERIAIS_FORM,
            divMaterialLinhas:
              patch.divMaterialLinhas ?? divMaterialLinhasRef.current,
            linhasAjustadasManualmente:
              patch.linhasAjustadasManualmente ?? stored.linhasAjustadasManualmente,
            finalizedDivMaterialIds:
              patch.finalizedDivMaterialIds ?? [...finalizedDivMaterialIdsRef.current],
            devolvidosDivMaterialIds:
              patch.devolvidosDivMaterialIds ?? [...devolvidosDivMaterialIdsRef.current],
            planilhaFiltros: patch.planilhaFiltros ?? {
              imh: imhDataFiltroRef.current,
              divMaterial: divMaterialDataFiltroRef.current,
            },
          }),
          modoRef.current,
          options,
        )
      }

      if (clinicaId) {
        writeWithId(clinicaId)
        return
      }

      // HNMD sem clinicaId ainda: resolve e grava (senão a importação some no F5).
      if (!user) return
      void import('@/services/ensureClinicaLink')
        .then(({ resolveClinicaForSend }) => resolveClinicaForSend(user))
        .then((resolved) => {
          if (!resolved?.clinicaId) return
          setClinicaIdOverride(resolved.clinicaId)
          writeWithId(resolved.clinicaId)
        })
        .catch(() => {})
    },
    [clinicaId, user],
  )

  // Debounce das gravações: edições seguidas viram UMA gravação (um clone/serialização/backup por
  // lote). Os valores vêm das refs, então o lote sempre grava o estado mais recente.
  const pendingPersistRef = useRef<{ patch: PersistPayload; write: typeof persistNow } | null>(null)
  const persistTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const persistNowRef = useRef(persistNow)
  persistNowRef.current = persistNow

  /** Grava já o lote pendente. Devolve true se havia algo a gravar. */
  const flushPersist = useCallback((): boolean => {
    if (persistTimerRef.current) {
      clearTimeout(persistTimerRef.current)
      persistTimerRef.current = null
    }
    const pending = pendingPersistRef.current
    if (!pending) return false
    pendingPersistRef.current = null
    pending.write(pending.patch)
    return true
  }, [])

  const persist = useCallback(
    (patch: PersistPayload = {}, options?: { allowEmptyOverwrite?: boolean }) => {
      if (options?.allowEmptyOverwrite) {
        // Exclusão manual: ordem preservada (o lote pendente sai antes) e sem espera.
        flushPersist()
        persistNowRef.current(patch, options)
        return
      }
      const pending = pendingPersistRef.current
      pendingPersistRef.current = {
        patch: { ...(pending?.patch ?? {}), ...patch },
        write: persistNowRef.current,
      }
      if (persistTimerRef.current) clearTimeout(persistTimerRef.current)
      persistTimerRef.current = setTimeout(() => {
        persistTimerRef.current = null
        flushPersist()
      }, PERSIST_DEBOUNCE_MS)
    },
    [flushPersist],
  )

  useEffect(() => {
    // Leituras do serviço (getState/saveState/clearState) enxergam o que ainda espera o debounce.
    const unregister = registerPlanilhasPendingFlusher(() => {
      flushPersist()
    })
    // Sair da página/aba ou desmontar: grava o lote e empurra o envio ao servidor (o backup local
    // pendente cobre o caso de a aba fechar antes de a rede responder).
    const flushOnLeave = () => {
      if (!flushPersist()) return
      void import('@/data/persistence/supabaseSync')
        .then(({ flushSupabaseAppDataSync }) => flushSupabaseAppDataSync())
        .catch(() => {})
    }
    const onVisibility = () => {
      if (document.visibilityState === 'hidden') flushOnLeave()
    }
    window.addEventListener('pagehide', flushOnLeave)
    window.addEventListener('beforeunload', flushOnLeave)
    document.addEventListener('visibilitychange', onVisibility)
    return () => {
      window.removeEventListener('pagehide', flushOnLeave)
      window.removeEventListener('beforeunload', flushOnLeave)
      document.removeEventListener('visibilitychange', onVisibility)
      unregister()
      flushOnLeave()
    }
  }, [flushPersist])

  // Troca de clínica/usuário: o lote pendente pertence à clínica anterior e sai antes de seguir.
  useEffect(() => () => void flushPersist(), [clinicaId, flushPersist])

  const mostrarTodosComCarregamento = useCallback((aplicar: () => void) => {
    for (const timer of todosLoadTimersRef.current) window.clearTimeout(timer)
    todosLoadTimersRef.current = []
    setTodosLoad({ open: true, percent: 0 })
    const agendar = (fn: () => void, ms: number) => {
      const id = window.setTimeout(fn, ms)
      todosLoadTimersRef.current.push(id)
    }
    agendar(() => setTodosLoad({ open: true, percent: 40 }), 40)
    agendar(() => {
      aplicar()
      setTodosLoad({ open: true, percent: 80 })
    }, 90)
    agendar(() => setTodosLoad({ open: true, percent: 100 }), 180)
    agendar(() => setTodosLoad({ open: false, percent: 100 }), 420)
  }, [])

  const handleImhDataFiltroChange = useCallback(
    (next: PlanilhaDataFiltro) => {
      const normalized = normalizePlanilhaDataFiltro(next)
      const aplicar = () => {
        imhDataFiltroRef.current = normalized
        setImhDataFiltro(normalized)
        salvarFiltrosPlanilhaLocal(clinicaId, modoRef.current, { imh: normalized })
        persist({
          planilhaFiltros: {
            imh: normalized,
            divMaterial: divMaterialDataFiltroRef.current,
          },
        })
      }
      if (normalized.mostrarTodos && !imhDataFiltroRef.current.mostrarTodos) {
        mostrarTodosComCarregamento(aplicar)
        return
      }
      aplicar()
    },
    [clinicaId, mostrarTodosComCarregamento, persist],
  )

  const handleDivMaterialDataFiltroChange = useCallback(
    (next: PlanilhaDataFiltro) => {
      const normalized = normalizePlanilhaDataFiltro(next)
      const aplicar = () => {
        divMaterialDataFiltroRef.current = normalized
        setDivMaterialDataFiltro(normalized)
        salvarFiltrosPlanilhaLocal(clinicaId, modoRef.current, { divMaterial: normalized })
        persist({
          planilhaFiltros: {
            imh: imhDataFiltroRef.current,
            divMaterial: normalized,
          },
        })
      }
      if (normalized.mostrarTodos && !divMaterialDataFiltroRef.current.mostrarTodos) {
        mostrarTodosComCarregamento(aplicar)
        return
      }
      aplicar()
    },
    [clinicaId, mostrarTodosComCarregamento, persist],
  )

  const abaAtiva = useMemo(
    () => abas.find((aba) => aba.id === abaAtivaId) ?? abas[0] ?? null,
    [abas, abaAtivaId],
  )

  const corrigirPedidoId = searchParams.get('corrigir')
  const abaCorrigir = searchParams.get('aba')
  const corrigirHydratedRef = useRef<string | null>(null)

  const pedidoCorrigir = useMemo(
    () =>
      corrigirPedidoId ? (pedidos.find((p) => p.id === corrigirPedidoId) ?? null) : null,
    [corrigirPedidoId, pedidos],
  )

  const planilhaCorrigir = useMemo(
    () =>
      corrigirPedidoId ? pedidoPlanilhaEnvioService.getForPedido(corrigirPedidoId) : null,
    [corrigirPedidoId, pedidos],
  )

  const idsCorrigir = useMemo(() => {
    if (!pedidoCorrigir) return null
    const ids = resolveCorrigirLinhaIds(pedidoCorrigir, planilhaCorrigir)
    return ids.size > 0 ? ids : null
  }, [pedidoCorrigir, planilhaCorrigir])

  const modoCorrigir = Boolean(idsCorrigir)
  const [idsAdicionadosCorrecao, setIdsAdicionadosCorrecao] = useState<string[]>([])
  const [parDraft, setParDraft] = useState<ImhDivMaterialParDraft | null>(null)
  const [parGrupo, setParGrupo] = useState<ImhDivMaterialGrupo | null>(null)
  const [exclusaoLinha, setExclusaoLinha] = useState<{
    origem: 'imh' | 'div'
    linhaId: string
    temPar: boolean
  } | null>(null)
  const [exclusaoPeriodo, setExclusaoPeriodo] = useState<'imh' | 'div' | null>(null)
  const [parModo, setParModo] = useState<'adicionar' | 'editar'>('adicionar')
  const idsCorrigirVisiveis = useMemo(() => {
    if (!idsCorrigir) return null
    if (idsAdicionadosCorrecao.length === 0) return idsCorrigir
    return new Set([...idsCorrigir, ...idsAdicionadosCorrecao])
  }, [idsAdicionadosCorrecao, idsCorrigir])

  const selectedImhCount = useMemo(() => {
    const finalized = new Set(imhForm.finalizedImhIds ?? [])
    const linhas = idsCorrigirVisiveis
      ? imhForm.linhas.filter((l) => idsCorrigirVisiveis.has(l.id))
      : imhForm.linhas
    return linhas.filter(
      (l) => selectedImhIds.has(l.id) && !finalized.has(l.id) && linhaHasContent(l),
    ).length
  }, [imhForm, selectedImhIds, idsCorrigirVisiveis])

  const selectedDivCount = useMemo(() => {
    const linhas = idsCorrigirVisiveis
      ? divMaterialLinhas.filter((l) => idsCorrigirVisiveis.has(l.id))
      : divMaterialLinhas
    return linhas.filter(
      (l) => selectedDivMaterialIds.has(l.id) && !finalizedDivMaterialIds.has(l.id),
    ).length
  }, [divMaterialLinhas, selectedDivMaterialIds, finalizedDivMaterialIds, idsCorrigirVisiveis])

  const applyModeloSheet = useCallback(
    (sheet: SpreadsheetSheetImport) => {
      const parsed = normalizeConmedComrjForm(parseConmedComrjFromGrid(sheet.rows))
      const hasProcess = Boolean(
        parsed.numero ||
          parsed.data ||
          parsed.processo ||
          parsed.pregaoTad ||
          parsed.vigencia ||
          parsed.fornecedor,
      )
      const hasPatients = parsed.pacientes.length > 0
      if (!hasProcess && !hasPatients) {
        setFeedback({
          open: true,
          severity: 'error',
          message:
            'Não foi possível identificar o MODELO nessa aba. Use a planilha CONMED (aba MODELO).',
        })
        return
      }

      const nextConmed = mergeConmedImport(EMPTY_CONMED_COMRJ_FORM, parsed)
      const nextConsumo: ConsumoMaterialRow[] = []
      const nextImh = syncImhAbaFromFontes(imhFormRef.current, {
        conmed: nextConmed,
        consumoRows: nextConsumo,
      })
      const nextDiv = buildDivMaterialLinhas({
        consumoRows: nextConsumo,
        conmed: nextConmed,
        empresas,
      })

      const datasImhAntes = new Map(
        imhFormRef.current.linhas.map((linha) => [linha.id, linha.data]),
      )
      const datasDivAntes = new Map(
        divMaterialLinhasRef.current.map((linha) => [linha.id, linha.dataProcedimento]),
      )
      const datasImhImportadas = nextImh.linhas
        .filter((linha) => datasImhAntes.get(linha.id) !== linha.data)
        .map((linha) => linha.data)
      const datasDivImportadas = nextDiv
        .filter((linha) => datasDivAntes.get(linha.id) !== linha.dataProcedimento)
        .map((linha) => linha.dataProcedimento)
      const filtroImhImport = filtroAposLancamentosNoMes(
        imhDataFiltroRef.current,
        datasImhImportadas,
        nextImh.linhas.map((linha) => linha.data),
        nextImh.linhas.length,
      )
      const filtroDivImport = filtroAposLancamentosNoMes(
        divMaterialDataFiltroRef.current,
        datasDivImportadas,
        nextDiv.map((linha) => linha.dataProcedimento),
        nextDiv.length,
      )

      setConmedForm(nextConmed)
      setConsumoRows(nextConsumo)
      setImhForm(nextImh)
      setDivMaterialLinhas(sortDivMaterialLinhas(nextDiv))
      setSelectedImhIds(new Set())
      setSelectedDivMaterialIds(new Set())

      salvarFiltrosPlanilhaLocal(clinicaId, planilhasModo, {
        imh: filtroImhImport,
        divMaterial: filtroDivImport,
      })
      const aplicarFiltroImport = () => {
        setImhDataFiltro(filtroImhImport)
        setDivMaterialDataFiltro(filtroDivImport)
      }
      if (
        (filtroImhImport.mostrarTodos && !imhDataFiltroRef.current.mostrarTodos) ||
        (filtroDivImport.mostrarTodos && !divMaterialDataFiltroRef.current.mostrarTodos)
      ) {
        mostrarTodosComCarregamento(aplicarFiltroImport)
      } else {
        aplicarFiltroImport()
      }

      const goToImh =
        abaAtivaIdRef.current !== IMH_ABA_ID && abaAtivaIdRef.current !== DIV_MATERIAL_ABA_ID
      if (goToImh) setAbaAtivaId(IMH_ABA_ID)

      // Garante clinicaId + gravação local/nuvem antes do feedback de sucesso.
      void (async () => {
        let syncOk = true
        let detailErro = ''
        let id = clinicaId
        try {
          // Garante tenant antes do flush (HNMD às vezes entra sem setTenantId).
          try {
            const { getTenantId, setTenantId } = await import('@/services/tenantService')
            if (!getTenantId()) {
              const { getProfileForCurrentUser } = await import(
                '@/data/persistence/supabaseTenant'
              )
              const profile = await getProfileForCurrentUser()
              if (profile?.tenant_id) setTenantId(profile.tenant_id)
            }
          } catch {
            /* segue — flush vai reportar se ainda faltar */
          }

          if (!id && user) {
            const { resolveClinicaForSend } = await import('@/services/ensureClinicaLink')
            const resolved = await resolveClinicaForSend(user)
            if (resolved?.clinicaId) {
              id = resolved.clinicaId
              setClinicaIdOverride(resolved.clinicaId)
            }
          }
          if (!id) throw new Error('Clínica não identificada para gravar a planilha.')

          clinicaPlanilhasLivresService.saveState(
            id,
            {
              abas: abasRef.current,
              abaAtivaId: goToImh ? IMH_ABA_ID : abaAtivaIdRef.current,
              conmedComrj: nextConmed,
              consumoMaterialConsignado: nextConsumo,
              imh: nextImh,
              imhMedicamento: imhMedicamentoFormRef.current,
              listaMedicamentos: listaMedicamentosFormRef.current,
              pacientesPme: pacientesPmeRowsRef.current,
              listaMateriais: EMPTY_LISTA_MATERIAIS_FORM,
              divMaterialLinhas: nextDiv,
              finalizedDivMaterialIds: [...finalizedDivMaterialIdsRef.current],
              devolvidosDivMaterialIds: [...devolvidosDivMaterialIdsRef.current],
              planilhaFiltros: { imh: filtroImhImport, divMaterial: filtroDivImport },
            },
            modoRef.current,
          )

          // 1º: tabela dedicada (fonte do F5). 2º: app_state (pode falhar sem bloquear).
          const data = (await import('@/mocks/seed')).loadAppData()
          const { dualWritePlanilhasLivres } = await import(
            '@/data/persistence/normalized/planilhasLivresSync'
          )
          const writeResult = await dualWritePlanilhasLivres(data)
          if (!writeResult.ok) {
            const motivo = Object.values(writeResult.failed)[0]
            // Cópia local preservada; o aviso "não sincronizado" oferece tentar de novo.
            throw new Error(motivo || 'servidor não confirmou a gravação da planilha')
          }

          try {
            const { flushSupabaseAppDataSync } = await import('@/data/persistence/supabaseSync')
            await flushSupabaseAppDataSync()
          } catch (flushError) {
            // Planilha já foi para planilhas_livres — não tratar como falha total.
            console.warn(
              '[AcompOPMS] app_state flush falhou após dual-write da planilha:',
              flushError,
            )
          }
        } catch (error) {
          syncOk = false
          detailErro = error instanceof Error ? error.message : String(error)
          console.warn('[AcompOPMS] Sync da planilha importada falhou:', error)
          setFeedback({
            open: true,
            severity: 'error',
            message: detailErro
              ? `Planilha na tela, mas falhou ao gravar no servidor: ${detailErro}`
              : 'Planilha na tela, mas falhou ao gravar no servidor. Não atualize (F5) até a sincronização funcionar.',
          })
        }
        try {
          const { requestDadosCsvExport } = await import('@/utils/exportDadosCsv')
          requestDadosCsvExport()
        } catch {
          /* API local opcional */
        }
        if (syncOk) {
          setFeedback({
            open: true,
            severity: 'success',
            message: `Planilha importada${sheet.nome ? ` (aba “${sheet.nome}”)` : ''}: ${nextImh.linhas.length} linha(s) IMH e ${nextDiv.length} na Div. Material.`,
          })
        }
      })()

      setFeedback({
        open: true,
        severity: 'success',
        message: `Planilha importada${sheet.nome ? ` (aba “${sheet.nome}”)` : ''}: ${nextImh.linhas.length} linha(s) IMH e ${nextDiv.length} na Div. Material. Gravando no servidor…`,
      })
    },
    [empresas, persist],
  )

  const handleImportClick = () => {
    importInputRef.current?.click()
  }

  const handleImportFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setImporting(true)
    try {
      const sheets = await loadConmedSheetsFromFile(file)
      if (sheets.length === 0) {
        setFeedback({
          open: true,
          severity: 'error',
          message: 'O arquivo não contém abas legíveis.',
        })
        return
      }
      if (sheets.length === 1) {
        applyModeloSheet(sheets[0])
        return
      }
      setSheetPicker({
        open: true,
        fileName: file.name,
        sheets,
        initialSheetIndex: preferModeloSheetIndex(sheets),
      })
    } catch (err) {
      setFeedback({
        open: true,
        severity: 'error',
        message: err instanceof Error ? err.message : 'Falha ao ler a planilha.',
      })
    } finally {
      setImporting(false)
    }
  }

  const handleConfirmSheet = (sheetIndex: number) => {
    const sheet = sheetPicker.sheets[sheetIndex]
    setSheetPicker({ open: false, fileName: '', sheets: [], initialSheetIndex: 0 })
    if (sheet) applyModeloSheet(sheet)
  }

  const handleImhChange = useCallback(
    (next: ImhAbaFormData) => {
      const synced = syncNomesFromImhChange(
        imhFormRef.current,
        next,
        divMaterialLinhasRef.current,
        conmedFormRef.current,
      )
      if (synced.changed) {
        setImhForm(synced.imh)
        setDivMaterialLinhas(synced.divLinhas)
        setConmedForm(synced.conmed)
        persist({ imh: synced.imh, conmed: synced.conmed })
        return
      }
      setImhForm(next)
      persist({ imh: next })
    },
    [persist],
  )

  const handleImhMedicamentoChange = useCallback(
    (next: ImhMedicamentoFormData) => {
      setImhMedicamentoForm(next)
      persist({ imhMedicamento: next })
    },
    [persist],
  )

  const handleListaMedicamentosChange = useCallback(
    (next: ListaMedicamentosFormData) => {
      setListaMedicamentosForm(next)
      persist({ listaMedicamentos: next })
    },
    [persist],
  )

  const handlePacientesPmeChange = useCallback(
    (next: PacientePmeRow[]) => {
      setPacientesPmeRows(next)
      persist({ pacientesPme: next })
    },
    [persist],
  )

  const handleChangeAba = (abaId: string) => {
    setAbaAtivaId(abaId)
    abaAtivaIdRef.current = abaId
    if (abaId !== DIV_MATERIAL_ABA_ID) setBuscaDivMaterial('')
    if (clinicaId) {
      clinicaPlanilhasLivresService.saveAbaAtiva(clinicaId, abaId)
    } else {
      persist({ abaAtivaId: abaId })
    }

    // Troca de aba: recoloca grades do sticky/backup (nunca some sem exclusão manual).
    if (!clinicaId || isMedicamento) return
    const local = clinicaPlanilhasLivresService.getState(clinicaId, planilhasModo)
    const storedImh = local.imh ?? EMPTY_IMH_ABA_FORM
    if ((storedImh.linhas?.length ?? 0) > (imhFormRef.current.linhas?.length ?? 0)) {
      setImhForm(storedImh)
      setImhDataFiltro((prev) =>
        ensureFiltroMostraAlgumaLinha(
          prev,
          storedImh.linhas.map((l) => l.data),
          storedImh.linhas.length,
        ),
      )
    }
    const conmed = local.conmedComrj ?? EMPTY_CONMED_COMRJ_FORM
    const rebuilt = buildDivMaterialLinhas({
      consumoRows: normalizeConsumoMaterialRows(local.consumoMaterialConsignado),
      conmed,
      empresas: empresasRef.current,
    })
    const snap = local.divMaterialLinhas ?? []
    const nextDiv =
      local.linhasAjustadasManualmente || snap.length >= rebuilt.length ? snap : rebuilt
    if (nextDiv.length > divMaterialLinhasRef.current.length) {
      setDivMaterialLinhas(sortDivMaterialLinhas(nextDiv))
      setConmedForm(conmed)
      setDivMaterialDataFiltro((prev) =>
        ensureFiltroMostraAlgumaLinha(
          prev,
          nextDiv.map((l) => l.dataProcedimento),
          nextDiv.length,
        ),
      )
    }
  }

  // Hidrata linhas ausentes a partir do snapshot enviado e pré-seleciona para reenvio.
  useEffect(() => {
    if (!planilhasReady || !corrigirPedidoId || !idsCorrigir) return
    if (corrigirHydratedRef.current === corrigirPedidoId) return
    corrigirHydratedRef.current = corrigirPedidoId

    const planilha = planilhaCorrigir
    if (isMedicamento) {
      const existing = new Set(imhMedicamentoFormRef.current.linhas.map((l) => l.id))
      const fromSnap = (planilha?.imhMedicamentoLinhas ?? []).filter(
        (l) => idsCorrigir.has(l.id) && !existing.has(l.id),
      )
      const liberadas = liberarLinhasParaCorrecao(
        imhMedicamentoFormRef.current.finalizedImhIds,
        imhMedicamentoFormRef.current.devolvidosImhIds,
        idsCorrigir,
      )
      const next: ImhMedicamentoFormData = {
        ...imhMedicamentoFormRef.current,
        linhas:
          fromSnap.length > 0
            ? [...imhMedicamentoFormRef.current.linhas, ...fromSnap]
            : imhMedicamentoFormRef.current.linhas,
        finalizedImhIds: liberadas.finalized,
        devolvidosImhIds: liberadas.devolvidos,
      }
      setImhMedicamentoForm(next)
      persist({ imhMedicamento: next })
      return
    }

    const existingImh = new Set(imhFormRef.current.linhas.map((l) => l.id))
    const fromImhSnap: ImhAbaLinha[] = (planilha?.imhAbaLinhas?.length
      ? planilha.imhAbaLinhas
      : (planilha?.linhas ?? []).map((linha) => {
          const id = linha.pacienteGrupoId || linha.id
          if (!id) return null
          return {
            id,
            data: linha.data ?? '',
            nip: linha.nip ?? '',
            nomeUsuario: linha.iniciais ?? '',
            vinculo: '',
            descricao: linha.descricaoMaterial || linha.procedimento || '',
            nipTitular: '',
            valorUnit: linha.valorUnit ?? '',
            quantidade: linha.qt ?? '',
            valorTotal: linha.valorTotal ?? '',
            pctIndenizar: '',
          } satisfies ImhAbaLinha
        })
    )
      .filter((l): l is ImhAbaLinha => Boolean(l))
      .filter((l) => idsCorrigir.has(l.id) && !existingImh.has(l.id))

    const liberadasImh = liberarLinhasParaCorrecao(
      imhFormRef.current.finalizedImhIds,
      imhFormRef.current.devolvidosImhIds,
      idsCorrigir,
    )
    const nextImh: ImhAbaFormData = {
      ...imhFormRef.current,
      linhas:
        fromImhSnap.length > 0
          ? sortImhLinhasByData([...imhFormRef.current.linhas, ...fromImhSnap])
          : imhFormRef.current.linhas,
      finalizedImhIds: liberadasImh.finalized,
      devolvidosImhIds: liberadasImh.devolvidos,
    }
    imhFormRef.current = nextImh
    setImhForm(nextImh)
    persist({ imh: nextImh })

    const existingDiv = new Set(divMaterialLinhasRef.current.map((l) => l.id))
    const fromDivSnap = (planilha?.divMaterialLinhas ?? []).filter(
      (l) => idsCorrigir.has(l.id) && !existingDiv.has(l.id),
    )
    if (fromDivSnap.length > 0) {
      setDivMaterialLinhas(
        sortDivMaterialLinhas([...divMaterialLinhasRef.current, ...fromDivSnap]),
      )
    }

    const imhIds = new Set<string>()
    const divIds = new Set<string>()
    for (const id of idsCorrigir) {
      if (
        imhFormRef.current.linhas.some((l) => l.id === id) ||
        fromImhSnap.some((l) => l.id === id)
      ) {
        imhIds.add(id)
      }
      if (
        divMaterialLinhasRef.current.some((l) => l.id === id) ||
        fromDivSnap.some((l) => l.id === id)
      ) {
        divIds.add(id)
      }
    }
    if (imhIds.size > 0) setSelectedImhIds(imhIds)
    if (divIds.size > 0) setSelectedDivMaterialIds(divIds)

    const liberadasDiv = liberarLinhasParaCorrecao(
      finalizedDivMaterialIdsRef.current,
      devolvidosDivMaterialIdsRef.current,
      idsCorrigir,
    )
    finalizedDivMaterialIdsRef.current = new Set(liberadasDiv.finalized)
    devolvidosDivMaterialIdsRef.current = new Set(liberadasDiv.devolvidos)
    setFinalizedDivMaterialIds(finalizedDivMaterialIdsRef.current)
    setDevolvidosDivMaterialIds(devolvidosDivMaterialIdsRef.current)
    persist({
      imh: imhFormRef.current,
      finalizedDivMaterialIds: liberadasDiv.finalized,
      devolvidosDivMaterialIds: liberadasDiv.devolvidos,
    })
  }, [corrigirPedidoId, idsCorrigir, isMedicamento, persist, planilhaCorrigir, planilhasReady])

  useEffect(() => {
    if (!abaCorrigir) return
    const ids = new Set([
      ...fixedPlanilhas.map((f) => f.id),
      ...abasRef.current.map((a) => a.id),
    ])
    if (!ids.has(abaCorrigir)) return
    setAbaAtivaId(abaCorrigir)
    abaAtivaIdRef.current = abaCorrigir
    if (clinicaId) {
      clinicaPlanilhasLivresService.saveAbaAtiva(clinicaId, abaCorrigir)
    } else {
      persist({ abaAtivaId: abaCorrigir })
    }
  }, [abaCorrigir, fixedPlanilhas, persist, corrigirPedidoId, clinicaId])

  const imhFormVisivel = useMemo(() => {
    if (!idsCorrigirVisiveis) return imhForm
    return {
      ...imhForm,
      linhas: sortImhLinhasByData(imhForm.linhas.filter((l) => idsCorrigirVisiveis.has(l.id))),
    }
  }, [imhForm, idsCorrigirVisiveis])

  const imhMedicamentoFormVisivel = useMemo(() => {
    if (!idsCorrigir) return imhMedicamentoForm
    return {
      ...imhMedicamentoForm,
      linhas: imhMedicamentoForm.linhas.filter((l) => idsCorrigir.has(l.id)),
    }
  }, [imhMedicamentoForm, idsCorrigir])

  const divMaterialLinhasVisiveis = useMemo(() => {
    if (!idsCorrigirVisiveis) return divMaterialLinhas
    return divMaterialLinhas.filter((l) => idsCorrigirVisiveis.has(l.id))
  }, [divMaterialLinhas, idsCorrigirVisiveis])

  const handleImhChangeCorrigir = useCallback(
    (next: ImhAbaFormData) => {
      if (!idsCorrigirVisiveis) {
        handleImhChange(next)
        return
      }
      const merged: ImhAbaFormData = {
        ...next,
        linhas: sortImhLinhasByData(
          mergeLinhasCorrigir(imhFormRef.current.linhas, next.linhas, idsCorrigirVisiveis),
        ),
        finalizedImhIds: next.finalizedImhIds ?? imhFormRef.current.finalizedImhIds,
        devolvidosImhIds: next.devolvidosImhIds ?? imhFormRef.current.devolvidosImhIds,
      }
      handleImhChange(merged)
    },
    [handleImhChange, idsCorrigirVisiveis],
  )

  const handleImhMedicamentoChangeCorrigir = useCallback(
    (next: ImhMedicamentoFormData) => {
      if (!idsCorrigir) {
        handleImhMedicamentoChange(next)
        return
      }
      const merged: ImhMedicamentoFormData = {
        ...next,
        linhas: mergeLinhasCorrigir(
          imhMedicamentoFormRef.current.linhas,
          next.linhas,
          idsCorrigir,
        ),
        finalizedImhIds:
          next.finalizedImhIds ?? imhMedicamentoFormRef.current.finalizedImhIds,
        devolvidosImhIds:
          next.devolvidosImhIds ?? imhMedicamentoFormRef.current.devolvidosImhIds,
      }
      handleImhMedicamentoChange(merged)
    },
    [handleImhMedicamentoChange, idsCorrigir],
  )

  const handleDivMaterialChange = useCallback(
    (next: DivMaterialLinha[]) => {
      const synced = syncNomesFromDivChange(
        divMaterialLinhasRef.current,
        next,
        imhFormRef.current,
        conmedFormRef.current,
      )
      if (synced.changed) {
        setDivMaterialLinhas(synced.divLinhas)
        setImhForm(synced.imh)
        setConmedForm(synced.conmed)
        persist({ imh: synced.imh, conmed: synced.conmed })
        return
      }
      setDivMaterialLinhas(next)
    },
    [persist],
  )

  const handleDivMaterialChangeCorrigir = useCallback(
    (next: DivMaterialLinha[]) => {
      const merged = idsCorrigirVisiveis
        ? mergeLinhasCorrigir(divMaterialLinhasRef.current, next, idsCorrigirVisiveis)
        : next
      handleDivMaterialChange(merged)
    },
    [handleDivMaterialChange, idsCorrigirVisiveis],
  )

  const handleSelectedImhIdsChange = useCallback((next: Set<string>) => {
    setSelectedImhIds(next)
    setSelectedDivMaterialIds((prevDiv) =>
      syncSelecaoDivFromImh(
        next,
        imhFormRef.current.linhas,
        divMaterialLinhasRef.current,
        prevDiv,
      ),
    )
  }, [])

  const handleSelectedDivMaterialIdsChange = useCallback((next: Set<string>) => {
    setSelectedDivMaterialIds(next)
    setSelectedImhIds((prevImh) =>
      syncSelecaoImhFromDiv(
        next,
        imhFormRef.current.linhas,
        divMaterialLinhasRef.current,
        prevImh,
      ),
    )
  }, [])

  const persistEnvioAnexosDraft = useCallback(
    (files: File[]) => {
      if (!clinicaId) return
      void saveEnvioAnexosDraft(clinicaId, files).catch((error) => {
        console.warn('[AcompOPMS] Falha ao salvar rascunho de anexos:', error)
      })
    },
    [clinicaId],
  )

  // Restaura anexos do modal Enviar após F5.
  useEffect(() => {
    if (!clinicaId) return
    let cancelled = false
    void (async () => {
      try {
        const files = await loadEnvioAnexosDraft(clinicaId)
        if (cancelled || files.length === 0) return
        envioAnexosRef.current = files
        setEnvioAnexos(files)
      } catch (error) {
        console.warn('[AcompOPMS] Falha ao restaurar rascunho de anexos:', error)
      }
    })()
    return () => {
      cancelled = true
    }
  }, [clinicaId])

  const handleAbrirEnvio = () => {
    if (selectedImhCount === 0 && selectedDivCount === 0) {
      setFeedback({
        open: true,
        severity: 'error',
        message: 'Marque ao menos um lançamento na IMH ou na Div. Material para enviar.',
      })
      return
    }
    // Mantém anexos já escolhidos / restaurados do rascunho (não zera no abrir).
    setEnvioModalOpen(true)
  }

  const mergeEnvioAnexos = (atuais: File[], novos: File[]): File[] => {
    const keyOf = (file: File) => `${file.name}|${file.size}|${file.lastModified}`
    const seen = new Set(atuais.map(keyOf))
    const merged = [...atuais]
    for (const file of novos) {
      const key = keyOf(file)
      if (seen.has(key)) continue
      seen.add(key)
      merged.push(file)
    }
    return merged
  }

  const aplicarAnexosSelecionados = (validos: File[]) => {
    // Bloqueia fechamento imediato por clique fantasma do diálogo do Windows.
    envioModalIgnoreCloseUntilRef.current = Date.now() + 800
    const merged = mergeEnvioAnexos(envioAnexosRef.current, validos)
    envioAnexosRef.current = merged
    setEnvioAnexos(merged)
    persistEnvioAnexosDraft(merged)
  }

  const handleAdicionarAnexosNoEnvio = async () => {
    const picker = (
      window as Window & {
        showOpenFilePicker?: (options?: {
          multiple?: boolean
          excludeAcceptAllOption?: boolean
        }) => Promise<Array<{ getFile: () => Promise<File> }>>
      }
    ).showOpenFilePicker

    // Chromium/Edge: API mais estável que input+Dialog no Windows.
    if (typeof picker === 'function') {
      try {
        const handles = await picker({
          multiple: true,
          excludeAcceptAllOption: false,
        })
        const files = await Promise.all(handles.map((handle) => handle.getFile()))
        const validos = filterPlanilhaAnexoFiles(files)
        if (validos.length === 0 && files.length > 0) {
          setFeedback({
            open: true,
            severity: 'error',
            message:
              'Nenhum arquivo com formato aceito. Use documentos, PDF, Word, Excel ou LibreOffice.',
          })
          return
        }
        if (validos.length < files.length) {
          setFeedback({
            open: true,
            severity: 'error',
            message: `${files.length - validos.length} arquivo(s) ignorado(s) por formato não aceito.`,
          })
        }
        if (validos.length > 0) aplicarAnexosSelecionados(validos)
        return
      } catch (error) {
        if (error instanceof DOMException && error.name === 'AbortError') return
        // Fallback para <input type="file">.
      }
    }

    anexoInputRef.current?.click()
  }

  const handleRemoverAnexoEnvio = (index: number) => {
    const next = envioAnexosRef.current.filter((_, i) => i !== index)
    envioAnexosRef.current = next
    setEnvioAnexos(next)
    persistEnvioAnexosDraft(next)
  }

  const handleAnexoFileChange = (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files
    event.target.value = ''

    // Cancelou o seletor: não altera anexos.
    if (!selected || selected.length === 0) return

    const validos = filterPlanilhaAnexoFiles(selected)

    if (validos.length === 0) {
      setFeedback({
        open: true,
        severity: 'error',
        message:
          'Nenhum arquivo com formato aceito. Use documentos, PDF, Word, Excel ou LibreOffice.',
      })
      return
    }

    if (validos.length < selected.length) {
      setFeedback({
        open: true,
        severity: 'error',
        message: `${selected.length - validos.length} arquivo(s) ignorado(s) por formato não aceito.`,
      })
    }

    aplicarAnexosSelecionados(validos)
  }

  const handleFecharEnvioModal = () => {
    if (isEnviando) return
    if (Date.now() < envioModalIgnoreCloseUntilRef.current) return
    setEnvioModalOpen(false)
    // Mantém anexos no rascunho (F5 / reabrir modal).
  }

  const handleEnviarPlanilhas = async (comentarioEnvio = '') => {
    flushPersist()
    if (!user) {
      setFeedback({
        open: true,
        severity: 'error',
        message: 'Clínica não identificada. Faça login novamente.',
      })
      return
    }

    const finalizedImh = new Set(imhForm.finalizedImhIds ?? [])
    const imhSelecionadas = imhForm.linhas.filter(
      (l) => selectedImhIds.has(l.id) && !finalizedImh.has(l.id) && linhaHasContent(l),
    )
    const divSelecionadas = divMaterialLinhas.filter(
      (l) => selectedDivMaterialIds.has(l.id) && !finalizedDivMaterialIds.has(l.id),
    )

    if (imhSelecionadas.length === 0 && divSelecionadas.length === 0) {
      setFeedback({
        open: true,
        severity: 'error',
        message: 'Marque ao menos um lançamento na IMH ou na Div. Material para enviar.',
      })
      return
    }

    const temImh = imhSelecionadas.length > 0
    const temDiv = divSelecionadas.length > 0
    const fluxo = temImh && temDiv ? 'paralelo' : temImh ? 'auditoria' : 'confeccao'

    // Resolve clínica no clique (sessão HNMD pode estar sem clinicaId/setorNome).
    let resolvedClinicaId = clinicaId
    let clinicaNome = clinicaLogada?.nome || user.setorNome || ''
    try {
      const { resolveClinicaForSend } = await import('@/services/ensureClinicaLink')
      const resolved = await resolveClinicaForSend(user)
      if (resolved?.clinicaId) {
        resolvedClinicaId = resolved.clinicaId
        clinicaNome = resolved.clinicaNome || clinicaNome
        setClinicaIdOverride(resolved.clinicaId)
      }
    } catch {
      // usa o que já houver na sessão
    }
    if (!resolvedClinicaId || !clinicaNome) {
      setFeedback({
        open: true,
        severity: 'error',
        message: 'Clínica não identificada. Faça login novamente.',
      })
      return
    }

    // Linhas idênticas a envios anteriores desta clínica: avisa (Cancelar / Enviar mesmo assim).
    const seguirComEnvio = await confirmarEnvioSemRepeticao({
      clinicaId: resolvedClinicaId,
      ignorarPedidoId: corrigirPedidoId,
      imhAba: imhSelecionadas,
      divMaterial: divSelecionadas,
    })
    if (!seguirComEnvio) return

    setIsEnviando(true)
    envioProgress.start()
    let envioConcluido = false
    try {
      // HNMD às vezes entra sem tenant: garante antes de criar/sincronizar o pedido.
      const { ensureTenantIdForSync } = await import('@/services/ensureTenant')
      await ensureTenantIdForSync()

      const rowIds = [
        ...imhSelecionadas.map((l) => l.id),
        ...divSelecionadas.map((l) => l.id),
      ]
      let pedidoId: string

      if (corrigirPedidoId && pedidos.some((p) => p.id === corrigirPedidoId)) {
        pedidoId = corrigirPedidoId
        if (temImh)
          await adicionarFluxo.mutateAsync({ pedidoId, fluxo: 'auditoria', deferCloudSync: true })
        if (temDiv)
          await adicionarFluxo.mutateAsync({ pedidoId, fluxo: 'confeccao', deferCloudSync: true })
      } else {
        const pedidoExistente = findPedidoParaMesmasLinhas(
          pedidos,
          rowIds,
          resolvedClinicaId,
        )
        if (pedidoExistente) {
          pedidoId = pedidoExistente.id
          if (temImh)
          await adicionarFluxo.mutateAsync({ pedidoId, fluxo: 'auditoria', deferCloudSync: true })
          if (temDiv)
          await adicionarFluxo.mutateAsync({ pedidoId, fluxo: 'confeccao', deferCloudSync: true })
        } else {
          pedidoId = createPedidoLoteId()
          const baseInput = temImh
            ? imhAbaLinhasToPedidoInput(imhSelecionadas, clinicaNome)
            : divMaterialLinhasToPedidoInput(divSelecionadas, clinicaNome)
          await createPedido.mutateAsync({
            ...baseInput,
            id: pedidoId,
            fluxo,
            consumoRowIds: rowIds,
            deferCloudSync: true,
          })
        }
      }

      if (temImh) {
        // Envia a IMH exatamente como na aba (linhas marcadas, colunas intactas).
        pedidoPlanilhaEnvioService.saveImhAbaForPedido(
          pedidoId,
          { clinica: imhForm.clinica, numeroCp: imhForm.numeroCp },
          imhSelecionadas,
        )
      }
      if (temDiv) {
        // Envia a Div. Material exatamente como na aba (linhas marcadas, colunas intactas).
        pedidoPlanilhaEnvioService.saveDivMaterialForPedido(pedidoId, divSelecionadas)
      }

      pedidoPlanilhaEnvioService.saveEnvioMeta(pedidoId, {
        comentarioEnvio,
        enviadoPorId: user?.id ?? null,
        enviadoPorNome: user?.nome ?? clinicaNome,
        etapaChave: 'SOLICITACAO',
        etapaNome: 'Clínica',
      })

      const anexosParaEnviar =
        envioAnexosRef.current.length > 0 ? envioAnexosRef.current : envioAnexos
      if (anexosParaEnviar.length > 0) {
        await pedidoAnexoService.saveForPedido(pedidoId, anexosParaEnviar)
      }

      const nextImh = temImh
        ? markImhAbaLinhasFinalized(
            imhForm,
            imhSelecionadas.map((l) => l.id),
          )
        : imhForm
      const nextDivFinalized = new Set(finalizedDivMaterialIds)
      const nextDivDevolvidos = new Set(devolvidosDivMaterialIds)
      for (const linha of divSelecionadas) {
        nextDivFinalized.add(linha.id)
        nextDivDevolvidos.delete(linha.id)
      }

      if (temImh) setImhForm(nextImh)
      if (temDiv) {
        setFinalizedDivMaterialIds(nextDivFinalized)
        setDevolvidosDivMaterialIds(nextDivDevolvidos)
      }
      persist({
        ...(temImh ? { imh: nextImh } : {}),
        ...(temDiv
          ? {
              finalizedDivMaterialIds: [...nextDivFinalized],
              devolvidosDivMaterialIds: [...nextDivDevolvidos],
            }
          : {}),
      })
      // O envio ao servidor logo abaixo precisa do estado já gravado.
      flushPersist()

      if (temImh) {
        setSelectedImhIds((prev) => {
          const next = new Set(prev)
          for (const linha of imhSelecionadas) next.delete(linha.id)
          return next
        })
      }
      if (temDiv) {
        setSelectedDivMaterialIds((prev) => {
          const next = new Set(prev)
          for (const linha of divSelecionadas) next.delete(linha.id)
          return next
        })
      }

      setEnvioModalOpen(false)
      const partes: string[] = []
      if (temImh) partes.push(`IMH (${imhSelecionadas.length}) → Auditoria`)
      if (temDiv) partes.push(`Div. Material (${divSelecionadas.length}) → Confecção de Solemp`)
      if (anexosParaEnviar.length > 0) partes.push(`${anexosParaEnviar.length} anexo(s)`)
      envioAnexosRef.current = []
      setEnvioAnexos([])
      void clearEnvioAnexosDraft(resolvedClinicaId)

      const { useCloudAppDataSync } = await import('@/config/dataSource')
      if (useCloudAppDataSync()) {
        const { flushSupabaseAppDataSyncWithRetry } = await import('@/data/persistence/supabaseSync')
        const gravou = await flushSupabaseAppDataSyncWithRetry()
        const { pedidoEstaNoServidor, planilhaEnvioEstaNoServidor } = await import(
          '@/data/persistence/normalized/pedidosSync'
        )
        if (!gravou || !(await pedidoEstaNoServidor(pedidoId))) {
          throw new Error('Pedido não gravado no servidor.')
        }
        const { loadAppData } = await import('@/mocks/seed')
        if (
          loadAppData().pedidoPlanilhaEnvio?.[pedidoId] &&
          !(await planilhaEnvioEstaNoServidor(pedidoId))
        ) {
          throw new Error('Planilha enviada não gravada no servidor.')
        }
        const { persistReenvioClinicaNoServidor } = await import('@/services/clinicaPedidoService')
        await persistReenvioClinicaNoServidor(pedidoId)
      }

      setFeedback({
        open: true,
        severity: 'success',
        message: `${partes.join(' · ')}.`,
      })

      envioConcluido = true
      await envioProgress.finish()
      await refreshClinicaPedidoQueries(queryClient, pedidoId)
      navigatePortal(`/clinica/timeline/${pedidoId}`)
    } catch (error) {
      envioProgress.fail()
      console.error('[AcompOPMS] Erro ao enviar planilhas:', error)
      const detalhe = error instanceof Error && error.message ? ` (${error.message})` : ''
      setFeedback({
        open: true,
        severity: 'error',
        message: `Erro ao enviar planilhas${detalhe}. Tente novamente.`,
      })
    } finally {
      if (!envioConcluido) envioProgress.fail()
      setIsEnviando(false)
    }
  }

  const tabsSourceAll = abas.length
    ? abas
    : fixedPlanilhas.map((f) => ({ id: f.id, nome: f.nome }))
  // Planilhas (medicamento): só Lista e Pacientes. Enviar: IMH em tela cheia (sem abas).
  const tabsSource =
    isMedicamento && !isPlanilhasRoute
      ? []
      : isMedicamento
        ? tabsSourceAll.filter((aba) => aba.id !== IMH_ABA_ID)
        : tabsSourceAll
  const abaVisivelId =
    abaAtivaId && tabsSource.some((a) => a.id === abaAtivaId)
      ? abaAtivaId
      : (tabsSource[0]?.id ?? null)
  const tabValue = abaVisivelId ?? false
  // Enviar (medicamento): IMH deixa de ser aba e vira título de seção.
  const mostrarTituloImh = isMedicamento && !isPlanilhasRoute
  const fixarPlanilhaMaterial =
    (isMedicamento && !isPlanilhasRoute) ||
    abaVisivelId === IMH_ABA_ID ||
    abaVisivelId === DIV_MATERIAL_ABA_ID

  useEffect(() => {
    if (!fixarPlanilhaMaterial) return
    const anterior = document.body.style.overflow
    document.body.style.overflow = 'hidden'
    return () => {
      document.body.style.overflow = anterior
    }
  }, [fixarPlanilhaMaterial])

  useEffect(() => {
    return () => {
      for (const timer of todosLoadTimersRef.current) window.clearTimeout(timer)
    }
  }, [])

  const abrirNovoPar = () => {
    setParGrupo(null)
    setParModo('adicionar')
    setParDraft(
      createEmptyParDraft(
        imhFormRef.current.clinica || clinicaLogada?.nome || '',
        imhFormRef.current.numeroCp,
      ),
    )
  }

  const abrirEdicaoParImh = (linhaId: string) => {
    const linha = imhFormRef.current.linhas.find((item) => item.id === linhaId)
    if (!linha) return
    setParModo('editar')
    const grupo =
      user?.perfil === 'CLINICA'
        ? criarGrupoMesmoPaciente({
            form: imhFormRef.current,
            divLinhas: divMaterialLinhasRef.current,
            origem: 'imh',
            linhaId,
            permitidos: idsCorrigirVisiveis,
          })
        : null
    if (grupo && grupo.drafts.length > 1) {
      setParGrupo(grupo)
      return
    }
    setParGrupo(null)
    setParDraft(draftFromImhLinha(imhFormRef.current, linha, divMaterialLinhasRef.current))
  }

  const abrirEdicaoParDiv = (linhaId: string) => {
    const linha = divMaterialLinhasRef.current.find((item) => item.id === linhaId)
    if (!linha) return
    setParModo('editar')
    const grupo =
      user?.perfil === 'CLINICA'
        ? criarGrupoMesmoPaciente({
            form: imhFormRef.current,
            divLinhas: divMaterialLinhasRef.current,
            origem: 'div',
            linhaId,
            permitidos: idsCorrigirVisiveis,
          })
        : null
    if (grupo && grupo.drafts.length > 1) {
      setParGrupo(grupo)
      return
    }
    setParGrupo(null)
    setParDraft(draftFromDivLinha(imhFormRef.current, linha, imhFormRef.current.linhas))
  }

  const salvarPar = (draft: ImhDivMaterialParDraft) => salvarPares([draft])

  const salvarPares = (drafts: ImhDivMaterialParDraft[]) => {
    if (drafts.length === 0) {
      setParGrupo(null)
      return
    }
    let saved = {
      imh: imhFormRef.current,
      divLinhas: divMaterialLinhasRef.current,
      imhId: '',
      divId: '',
    }
    const idsSalvos: { imhId: string; divId: string }[] = []
    for (const draft of drafts) {
      saved = aplicarParNasPlanilhas({
        form: saved.imh,
        divLinhas: saved.divLinhas,
        draft,
      })
      idsSalvos.push({ imhId: saved.imhId, divId: saved.divId })
    }
    imhFormRef.current = saved.imh
    divMaterialLinhasRef.current = saved.divLinhas
    setImhForm(saved.imh)
    setDivMaterialLinhas(saved.divLinhas)
    if (idsCorrigir) {
      setIdsAdicionadosCorrecao((prev) => [
        ...new Set([...prev, ...idsSalvos.flatMap((ids) => [ids.imhId, ids.divId])]),
      ])
    }
    const datasImhSalvas = idsSalvos.map(
      (ids) => saved.imh.linhas.find((linha) => linha.id === ids.imhId)?.data ?? '',
    )
    const datasDivSalvas = idsSalvos.map(
      (ids) =>
        saved.divLinhas.find((linha) => linha.id === ids.divId)?.dataProcedimento ?? '',
    )
    const filtroImh = filtroAposLancamentosNoMes(
      imhDataFiltroRef.current,
      datasImhSalvas,
      saved.imh.linhas.map((linha) => linha.data),
      saved.imh.linhas.length,
    )
    const filtroDiv = filtroAposLancamentosNoMes(
      divMaterialDataFiltroRef.current,
      datasDivSalvas,
      saved.divLinhas.map((linha) => linha.dataProcedimento),
      saved.divLinhas.length,
    )
    salvarFiltrosPlanilhaLocal(clinicaId, planilhasModo, {
      imh: filtroImh,
      divMaterial: filtroDiv,
    })
    const aplicarFiltroSalvo = () => {
      setImhDataFiltro(filtroImh)
      setDivMaterialDataFiltro(filtroDiv)
    }
    if (
      (filtroImh.mostrarTodos && !imhDataFiltroRef.current.mostrarTodos) ||
      (filtroDiv.mostrarTodos && !divMaterialDataFiltroRef.current.mostrarTodos)
    ) {
      mostrarTodosComCarregamento(aplicarFiltroSalvo)
    } else {
      aplicarFiltroSalvo()
    }
    persist({
      imh: saved.imh,
      divMaterialLinhas: saved.divLinhas,
      linhasAjustadasManualmente: true,
      planilhaFiltros: { imh: filtroImh, divMaterial: filtroDiv },
    })
    setParDraft(null)
    setParGrupo(null)
  }

  const excluirParImh = (linhaId: string) => {
    const removed = excluirParDasPlanilhas({
      form: imhFormRef.current,
      divLinhas: divMaterialLinhasRef.current,
      imhId: linhaId,
    })
    imhFormRef.current = removed.imh
    divMaterialLinhasRef.current = removed.divLinhas
    setImhForm(removed.imh)
    setDivMaterialLinhas(removed.divLinhas)
    setSelectedImhIds((prev) => new Set([...prev].filter((id) => !removed.imhIds.includes(id))))
    setSelectedDivMaterialIds(
      (prev) => new Set([...prev].filter((id) => !removed.divIds.includes(id))),
    )
    const nextFinalized = [...finalizedDivMaterialIdsRef.current].filter(
      (id) => !removed.divIds.includes(id),
    )
    const nextDevolvidos = [...devolvidosDivMaterialIdsRef.current].filter(
      (id) => !removed.divIds.includes(id),
    )
    finalizedDivMaterialIdsRef.current = new Set(nextFinalized)
    devolvidosDivMaterialIdsRef.current = new Set(nextDevolvidos)
    setFinalizedDivMaterialIds(finalizedDivMaterialIdsRef.current)
    setDevolvidosDivMaterialIds(devolvidosDivMaterialIdsRef.current)
    const ficouVazia =
      removed.imh.linhas.length === 0 &&
      removed.divLinhas.length === 0 &&
      (conmedFormRef.current.pacientes?.length ?? 0) === 0
    persist(
      {
        imh: removed.imh,
        divMaterialLinhas: removed.divLinhas,
        linhasAjustadasManualmente: true,
        finalizedDivMaterialIds: nextFinalized,
        devolvidosDivMaterialIds: nextDevolvidos,
      },
      ficouVazia ? { allowEmptyOverwrite: true } : undefined,
    )
  }

  const excluirParDiv = (linhaId: string) => {
    const removed = excluirParDasPlanilhas({
      form: imhFormRef.current,
      divLinhas: divMaterialLinhasRef.current,
      divId: linhaId,
    })
    imhFormRef.current = removed.imh
    divMaterialLinhasRef.current = removed.divLinhas
    setImhForm(removed.imh)
    setDivMaterialLinhas(removed.divLinhas)
    setSelectedImhIds((prev) => new Set([...prev].filter((id) => !removed.imhIds.includes(id))))
    setSelectedDivMaterialIds(
      (prev) => new Set([...prev].filter((id) => !removed.divIds.includes(id))),
    )
    const nextFinalized = [...finalizedDivMaterialIdsRef.current].filter(
      (id) => !removed.divIds.includes(id),
    )
    const nextDevolvidos = [...devolvidosDivMaterialIdsRef.current].filter(
      (id) => !removed.divIds.includes(id),
    )
    finalizedDivMaterialIdsRef.current = new Set(nextFinalized)
    devolvidosDivMaterialIdsRef.current = new Set(nextDevolvidos)
    setFinalizedDivMaterialIds(finalizedDivMaterialIdsRef.current)
    setDevolvidosDivMaterialIds(devolvidosDivMaterialIdsRef.current)
    const ficouVazia =
      removed.imh.linhas.length === 0 &&
      removed.divLinhas.length === 0 &&
      (conmedFormRef.current.pacientes?.length ?? 0) === 0
    persist(
      {
        imh: removed.imh,
        divMaterialLinhas: removed.divLinhas,
        linhasAjustadasManualmente: true,
        finalizedDivMaterialIds: nextFinalized,
        devolvidosDivMaterialIds: nextDevolvidos,
      },
      ficouVazia ? { allowEmptyOverwrite: true } : undefined,
    )
  }

  const dataNoMes = (data: string, mes: number, ano: number) => {
    const match = data.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/)
    if (!match) return false
    const month = parseInt(match[2], 10)
    const yearRaw = match[3]
    const year = yearRaw.length === 2 ? 2000 + parseInt(yearRaw, 10) : parseInt(yearRaw, 10)
    return month === mes && year === ano
  }

  const linhasParaApagar = (origem: 'imh' | 'div', opts: PlanilhaApagarConfirmacao) => {
    if (origem === 'imh') {
      return imhFormVisivel.linhas.filter(
        (linha) => opts.apagarTudo || dataNoMes(linha.data, opts.mes, opts.ano),
      )
    }
    return divMaterialLinhasVisiveis.filter(
      (linha) => opts.apagarTudo || dataNoMes(linha.dataProcedimento, opts.mes, opts.ano),
    )
  }

  const excluirPeriodo = (origem: 'imh' | 'div', opts: PlanilhaApagarConfirmacao) => {
    let form = imhFormRef.current
    let divLinhas = divMaterialLinhasRef.current
    const alvos =
      origem === 'imh'
        ? linhasParaApagar('imh', opts).map((linha) => ({ imhId: linha.id }))
        : linhasParaApagar('div', opts).map((linha) => ({ divId: linha.id }))
    const imhIds = new Set<string>()
    const divIds = new Set<string>()
    for (const alvo of alvos) {
      const removed = excluirParDasPlanilhas({
        form,
        divLinhas,
        ...alvo,
      })
      form = removed.imh
      divLinhas = removed.divLinhas
      for (const id of removed.imhIds) imhIds.add(id)
      for (const id of removed.divIds) divIds.add(id)
    }
    imhFormRef.current = form
    divMaterialLinhasRef.current = divLinhas
    setImhForm(form)
    setDivMaterialLinhas(divLinhas)
    setSelectedImhIds((prev) => new Set([...prev].filter((id) => !imhIds.has(id))))
    setSelectedDivMaterialIds((prev) => new Set([...prev].filter((id) => !divIds.has(id))))
    const nextFinalized = [...finalizedDivMaterialIdsRef.current].filter((id) => !divIds.has(id))
    const nextDevolvidos = [...devolvidosDivMaterialIdsRef.current].filter((id) => !divIds.has(id))
    finalizedDivMaterialIdsRef.current = new Set(nextFinalized)
    devolvidosDivMaterialIdsRef.current = new Set(nextDevolvidos)
    setFinalizedDivMaterialIds(finalizedDivMaterialIdsRef.current)
    setDevolvidosDivMaterialIds(devolvidosDivMaterialIdsRef.current)
    const ficouVazia =
      form.linhas.length === 0 &&
      divLinhas.length === 0 &&
      (conmedFormRef.current.pacientes?.length ?? 0) === 0
    persist(
      {
        imh: form,
        divMaterialLinhas: divLinhas,
        linhasAjustadasManualmente: true,
        finalizedDivMaterialIds: nextFinalized,
        devolvidosDivMaterialIds: nextDevolvidos,
      },
      ficouVazia ? { allowEmptyOverwrite: true } : undefined,
    )
  }

  const renderContent = () => {
    if (isMedicamento) {
      // Enviar / correção: formulário IMH (não vive mais como aba em Planilhas).
      if (!isPlanilhasRoute) {
        return (
          <ImhMedicamentoForm
            value={imhMedicamentoFormVisivel}
            onChange={handleImhMedicamentoChangeCorrigir}
            pacientes={pacientesPmeRows}
            onPacientesChange={handlePacientesPmeChange}
            listaMedicamentos={listaMedicamentosForm}
            onListaMedicamentosChange={handleListaMedicamentosChange}
            corrigirPedidoId={corrigirPedidoId}
            corrigirLinhaIds={idsCorrigir}
          />
        )
      }
      if (abaVisivelId === LISTA_MEDICAMENTOS_ABA_ID) {
        return (
          <ListaMedicamentosForm
            value={listaMedicamentosForm}
            onChange={handleListaMedicamentosChange}
          />
        )
      }
      if (abaVisivelId === PACIENTES_ABA_ID) {
        return (
          <PacientesPmeSpreadsheet
            value={pacientesPmeRows}
            onChange={handlePacientesPmeChange}
          />
        )
      }
      return abaAtiva ? <AbaVaziaPlaceholder titulo={abaAtiva.nome} /> : null
    }

    if (abaVisivelId === IMH_ABA_ID) {
      return (
        <ImhAbaForm
          value={imhFormVisivel}
          onChange={handleImhChangeCorrigir}
          selectedImhIds={selectedImhIds}
          onSelectedImhIdsChange={handleSelectedImhIdsChange}
          hideImport
          importing={importing}
          onImportClick={modoCorrigir ? undefined : handleImportClick}
          onAdicionarLinha={abrirNovoPar}
          onEditarLinha={abrirEdicaoParImh}
          onExcluirLinha={(linhaId) => {
            const imh = imhFormRef.current.linhas.find((linha) => linha.id === linhaId)
            setExclusaoLinha({
              origem: 'imh',
              linhaId,
              temPar: Boolean(imh && findDivPar(imh, divMaterialLinhasRef.current)),
            })
          }}
          onExcluirPeriodo={() => setExclusaoPeriodo('imh')}
          dataFiltro={
            modoCorrigir ? { ...imhDataFiltro, mostrarTodos: true } : imhDataFiltro
          }
          onDataFiltroChange={handleImhDataFiltroChange}
          clinicaNomePadrao={clinicaLogada?.nome ?? ''}
          ancoraDataRecente={
            !isPlanilhasRoute && planilhasReady ? `enviar-imh-${abaVisivelId}` : undefined
          }
        />
      )
    }
    if (abaVisivelId === DIV_MATERIAL_ABA_ID) {
      return (
        <DivMaterialForm
          linhas={divMaterialLinhasVisiveis}
          onChange={handleDivMaterialChangeCorrigir}
          selectedIds={selectedDivMaterialIds}
          onSelectedIdsChange={handleSelectedDivMaterialIdsChange}
          finalizedIds={finalizedDivMaterialIds}
          onRevertFinalizadoIds={(ids) => {
            const remove = new Set(ids)
            const next = new Set(
              [...finalizedDivMaterialIds].filter((id) => !remove.has(id)),
            )
            setFinalizedDivMaterialIds(next)
            persist({ finalizedDivMaterialIds: [...next] })
          }}
          devolvidosIds={devolvidosDivMaterialIds}
          importing={importing}
          onImportClick={modoCorrigir ? undefined : handleImportClick}
          onAdicionarLinha={abrirNovoPar}
          onEditarLinha={abrirEdicaoParDiv}
          onExcluirLinha={(linhaId) => {
            const div = divMaterialLinhasRef.current.find((linha) => linha.id === linhaId)
            setExclusaoLinha({
              origem: 'div',
              linhaId,
              temPar: Boolean(div && findImhPar(div, imhFormRef.current.linhas)),
            })
          }}
          onExcluirPeriodo={() => setExclusaoPeriodo('div')}
          dataFiltro={
            modoCorrigir
              ? { ...divMaterialDataFiltro, mostrarTodos: true }
              : divMaterialDataFiltro
          }
          onDataFiltroChange={handleDivMaterialDataFiltroChange}
          buscaGeral={buscaDivMaterial}
          ancoraDataRecente={
            !isPlanilhasRoute && planilhasReady ? `enviar-div-${abaVisivelId}` : undefined
          }
        />
      )
    }
    return abaAtiva ? <AbaVaziaPlaceholder titulo={abaAtiva.nome} /> : null
  }

  // Planilhas é exclusivo do setor medicamento; demais setores seguem só com Enviar.
  if (isPlanilhasRoute && !isMedicamento) {
    return <Navigate to={mapPath('/clinica/pedidos/novo')} replace />
  }

  return (
    <>
    <Box
      sx={
        fixarPlanilhaMaterial
          ? {
              display: 'flex',
              flexDirection: 'column',
              minHeight: 0,
              overflow: 'hidden',
              height: {
                xs: `calc(100dvh - ${demoBannerHeight}px - 56px - 32px)`,
                sm: `calc(100dvh - ${demoBannerHeight}px - 64px - 32px)`,
                md: `calc(100dvh - ${demoBannerHeight}px - 64px - 48px)`,
              },
            }
          : undefined
      }
    >
      <Box
        sx={(theme) => ({
          mb: 1.5,
          // Nesta tela o quadro já não rola: o deslocamento do topo empurrava as abas sobre a barra.
          position: fixarPlanilhaMaterial ? 'relative' : 'sticky',
          top: fixarPlanilhaMaterial ? 0 : { xs: 56, sm: 64 },
          zIndex: theme.zIndex.appBar - 1,
          flexShrink: 0,
          bgcolor: theme.palette.background.paper,
        })}
      >
        {mostrarTituloImh ? (
          <Box
            sx={(theme) => ({
              borderBottom: 1,
              borderColor: 'divider',
              bgcolor: theme.palette.background.paper,
              backgroundImage: `linear-gradient(
                180deg,
                ${alpha(theme.palette.primary.main, 0.06)} 0%,
                ${alpha(theme.palette.primary.main, 0.03)} 100%
              )`,
              borderRadius: '8px 8px 0 0',
              px: 0.5,
              py: 0.25,
              display: 'flex',
              alignItems: 'center',
              minHeight: 36,
              boxShadow: `0 1px 0 ${theme.palette.divider}`,
            })}
          >
            <Typography
              component="h2"
              sx={{
                m: 0,
                minHeight: 32,
                height: 32,
                my: 0.25,
                px: 1.75,
                display: 'inline-flex',
                alignItems: 'center',
                borderRadius: '999px',
                border: '1px solid rgba(63, 107, 86, 0.42)',
                bgcolor: 'rgba(85, 139, 113, 0.24)',
                backdropFilter: 'blur(16px)',
                WebkitBackdropFilter: 'blur(16px)',
                color: '#1f4d38',
                fontWeight: 700,
                fontSize: '0.82rem',
                letterSpacing: '0.01em',
                lineHeight: 1,
                boxShadow:
                  'inset 0 1px 0 rgba(255, 255, 255, 0.95), 0 8px 18px rgba(63, 107, 86, 0.16)',
              }}
            >
              Dados Destinados ao IMH
            </Typography>
          </Box>
        ) : (
          <Box
            sx={(theme) => ({
              borderBottom: 1,
              borderColor: 'divider',
              bgcolor: theme.palette.background.paper,
              backgroundImage: `linear-gradient(
                180deg,
                ${alpha(theme.palette.primary.main, 0.06)} 0%,
                ${alpha(theme.palette.primary.main, 0.03)} 100%
              )`,
              borderRadius: '8px 8px 0 0',
              px: 0.5,
              py: 0.25,
              display: 'flex',
              alignItems: 'center',
              gap: 0.75,
              flexWrap: 'wrap',
              boxShadow: `0 1px 0 ${theme.palette.divider}`,
            })}
          >
            <Tabs
              value={tabValue}
              onChange={(_, value: string) => handleChangeAba(value)}
              variant="scrollable"
              scrollButtons="auto"
              slotProps={{
                indicator: {
                  sx: {
                    display:
                      abaVisivelId === IMH_ABA_ID || abaVisivelId === DIV_MATERIAL_ABA_ID
                        ? 'none'
                        : 'block',
                  },
                },
              }}
              sx={{
                flex: 1,
                minHeight: 36,
                minWidth: 0,
                '& .MuiTabs-flexContainer': { gap: 0.5, alignItems: 'center' },
                '& .MuiTab-root': {
                  minHeight: 36,
                  textTransform: 'none',
                  fontWeight: 600,
                  fontSize: '0.82rem',
                  px: 1.25,
                },
              }}
            >
              {tabsSource.map((aba) => {
                const abaVidro = aba.id === IMH_ABA_ID || aba.id === DIV_MATERIAL_ABA_ID
                return (
                  <Tab
                    key={aba.id}
                    value={aba.id}
                    label={aba.nome}
                    disableRipple={abaVidro}
                    sx={
                      abaVidro
                        ? {
                            minHeight: 32,
                            height: 32,
                            my: 0.25,
                            px: 1.75,
                            borderRadius: '999px',
                            border: '1px solid rgba(255, 255, 255, 0.78)',
                            bgcolor: 'rgba(255, 255, 255, 0.42)',
                            backdropFilter: 'blur(16px)',
                            WebkitBackdropFilter: 'blur(16px)',
                            color: 'text.secondary',
                            fontWeight: 700,
                            letterSpacing: '0.01em',
                            boxShadow:
                              'inset 0 1px 0 rgba(255, 255, 255, 0.9), 0 1px 2px rgba(15, 23, 42, 0.05)',
                            transition:
                              'background-color 160ms ease, border-color 160ms ease, box-shadow 160ms ease, color 160ms ease',
                            '&:hover': {
                              bgcolor: 'rgba(255, 255, 255, 0.68)',
                              borderColor: 'rgba(63, 107, 86, 0.28)',
                              color: 'text.primary',
                            },
                            '&.Mui-selected': {
                              color: '#1f4d38',
                              bgcolor: 'rgba(85, 139, 113, 0.24)',
                              borderColor: 'rgba(63, 107, 86, 0.42)',
                              boxShadow:
                                'inset 0 1px 0 rgba(255, 255, 255, 0.95), 0 8px 18px rgba(63, 107, 86, 0.16)',
                            },
                          }
                        : undefined
                    }
                  />
                )
              })}
            </Tabs>
            {!isMedicamento ? (
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1,
                  flexShrink: 0,
                  mr: 1,
                  my: 0.25,
                  ...(abaAtivaId === IMH_ABA_ID || abaAtivaId === DIV_MATERIAL_ABA_ID
                    ? {
                        flexWrap: { xs: 'wrap', md: 'nowrap' },
                        justifyContent: { xs: 'flex-end', md: 'flex-start' },
                        width: { xs: '100%', md: 'auto' },
                        mr: { xs: 0, md: 1 },
                        px: { xs: 0.5, md: 0 },
                        boxSizing: 'border-box',
                      }
                    : {}),
                }}
              >
                {abaAtivaId === DIV_MATERIAL_ABA_ID ? (
                  <PlanilhaBuscaField
                    value={buscaDivMaterial}
                    onCommit={setBuscaDivMaterial}
                    sx={{
                      minWidth: { xs: 160, sm: 220 },
                      maxWidth: { xs: '100%', md: 280 },
                      flex: { xs: '1 1 100%', md: 1 },
                    }}
                  />
                ) : null}
                {abaAtivaId === IMH_ABA_ID || abaAtivaId === DIV_MATERIAL_ABA_ID ? (
                  <SelecionarPacienteEnvio
                    imhLinhas={imhFormVisivel.linhas}
                    divLinhas={divMaterialLinhasVisiveis}
                    finalizedImhIds={imhForm.finalizedImhIds}
                    finalizedDivIds={finalizedDivMaterialIds}
                    selectedImhIds={selectedImhIds}
                    selectedDivIds={selectedDivMaterialIds}
                    disabled={isEnviando}
                    selectedImhCount={selectedImhCount}
                    selectedDivCount={selectedDivCount}
                    imhFiltro={imhDataFiltro}
                    divFiltro={divMaterialDataFiltro}
                    onToggle={(imhIds, divIds, selecionar) => {
                      setSelectedImhIds((prev) => {
                        const next = new Set(prev)
                        for (const id of imhIds) {
                          if (selecionar) next.add(id)
                          else next.delete(id)
                        }
                        return next
                      })
                      setSelectedDivMaterialIds((prev) => {
                        const next = new Set(prev)
                        for (const id of divIds) {
                          if (selecionar) next.add(id)
                          else next.delete(id)
                        }
                        return next
                      })
                    }}
                  />
                ) : null}
                <Button
                  size="small"
                  variant="contained"
                  startIcon={<SendIcon sx={{ fontSize: 16 }} />}
                  onClick={handleAbrirEnvio}
                  disabled={isEnviando}
                  sx={{
                    flexShrink: 0,
                    height: 32,
                    textTransform: 'none',
                    fontWeight: 700,
                    fontSize: '0.8rem',
                    whiteSpace: 'nowrap',
                    borderRadius: '8px',
                    px: 1.5,
                    boxShadow: '0 6px 14px rgba(63, 107, 86, 0.22)',
                    background: 'linear-gradient(135deg, #558b71 0%, #3f6b56 100%)',
                    '&:hover': {
                      background: 'linear-gradient(135deg, #61987d 0%, #4a7a63 100%)',
                      boxShadow: '0 8px 18px rgba(63, 107, 86, 0.3)',
                    },
                  }}
                >
                  {modoCorrigir ? 'Reenviar planilha' : 'Enviar planilha'}
                </Button>
              </Box>
            ) : null}
          </Box>
        )}
      </Box>

      {modoCorrigir && idsCorrigirVisiveis ? (
        <Alert severity="warning" sx={{ mb: 1.5, flexShrink: 0 }}>
          Corrigindo planilha devolvida — exibindo as {idsCorrigirVisiveis.size} linha(s)
          desta correção. Corrija o necessário e reenvie.
        </Alert>
      ) : null}

      <Box
        sx={
          fixarPlanilhaMaterial
            ? {
                flex: 1,
                minHeight: 0,
                display: 'flex',
                flexDirection: 'column',
                overflow: 'hidden',
              }
            : undefined
        }
      >
        {renderContent()}
      </Box>
    </Box>

      {parGrupo ? (
        <ImhDivMaterialGrupoDialog
          grupo={parGrupo}
          clinicaSomenteLeitura={Boolean(clinicaLogada?.nome?.trim())}
          onClose={() => setParGrupo(null)}
          onSave={salvarPares}
        />
      ) : null}

      <ImhDivMaterialLancamentoDialog
        open={Boolean(parDraft)}
        modo={parModo}
        draft={parDraft}
        clinicaSomenteLeitura={Boolean(clinicaLogada?.nome?.trim())}
        anchorLinhaId={parDraft?.imhId ?? parDraft?.divId ?? null}
        telaInteira={user?.perfil === 'CLINICA'}
        onClose={() => setParDraft(null)}
        onSave={salvarPar}
        onAdicionarMaterial={
          user?.perfil === 'CLINICA'
            ? (atual) => {
                if (!parDraft) return
                setParGrupo({
                  drafts: [parDraft],
                  rascunhosAtuais: [atual],
                  inicial: 0,
                  adicionarAoAbrir: true,
                })
                setParDraft(null)
              }
            : undefined
        }
      />

      <PlanilhaApagarModal
        open={Boolean(exclusaoPeriodo)}
        abaNome={exclusaoPeriodo === 'div' ? 'Div. Material' : 'IMH'}
        initialMes={exclusaoPeriodo === 'div' ? divMaterialDataFiltro.mes : imhDataFiltro.mes}
        initialAno={exclusaoPeriodo === 'div' ? divMaterialDataFiltro.ano : imhDataFiltro.ano}
        contar={(opts) =>
          exclusaoPeriodo ? linhasParaApagar(exclusaoPeriodo, opts).length : 0
        }
        onClose={() => setExclusaoPeriodo(null)}
        onConfirm={(opts) => {
          if (exclusaoPeriodo) excluirPeriodo(exclusaoPeriodo, opts)
          setExclusaoPeriodo(null)
        }}
      />

      <PlanilhaExcluirLinhaModal
        open={Boolean(exclusaoLinha)}
        origem={exclusaoLinha?.origem ?? 'imh'}
        temPar={Boolean(exclusaoLinha?.temPar)}
        onCancelar={() => setExclusaoLinha(null)}
        onConfirmar={() => {
          if (!exclusaoLinha) return
          if (exclusaoLinha.origem === 'imh') excluirParImh(exclusaoLinha.linhaId)
          else excluirParDiv(exclusaoLinha.linhaId)
          setExclusaoLinha(null)
        }}
      />

      <input
        ref={importInputRef}
        type="file"
        accept=".xlsx,.ods,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.oasis.opendocument.spreadsheet"
        hidden
        onChange={handleImportFileChange}
      />

      <input
        ref={anexoInputRef}
        type="file"
        accept={PLANILHA_ANEXO_ACCEPT}
        multiple
        hidden
        onChange={handleAnexoFileChange}
      />

      <ConmedEscolherAbaModal
        open={sheetPicker.open}
        sheetNames={sheetPicker.sheets.map((s) => s.nome)}
        fileName={sheetPicker.fileName}
        initialSheetIndex={sheetPicker.initialSheetIndex}
        description={
          sheetPicker.fileName
            ? `O arquivo “${sheetPicker.fileName}” tem várias abas. Escolha a aba MODELO para preencher IMH e Div. Material.`
            : 'O arquivo tem várias abas. Escolha a aba MODELO para preencher IMH e Div. Material.'
        }
        onCancel={() =>
          setSheetPicker({ open: false, fileName: '', sheets: [], initialSheetIndex: 0 })
        }
        onConfirm={handleConfirmSheet}
      />

      <ImhDivMaterialEnvioModal
        open={envioModalOpen}
        imhCount={selectedImhCount}
        divMaterialCount={selectedDivCount}
        anexos={envioAnexos}
        isSubmitting={isEnviando}
        onClose={handleFecharEnvioModal}
        onEnviar={handleEnviarPlanilhas}
        onAdicionarAnexos={() => void handleAdicionarAnexosNoEnvio()}
        onRemoverAnexo={handleRemoverAnexoEnvio}
      />

      {duplicidadeModal}
      <EnvioProgressModal open={envioProgress.open} percent={envioProgress.percent} />
      <EnvioProgressModal
        open={todosLoad.open}
        percent={todosLoad.percent}
        title="Carregando registros"
        subtitle="Aguarde enquanto todos os lançamentos aparecem na planilha."
        statusLoading="Carregando registros…"
        statusDone="Registros carregados."
      />

      <Snackbar
        open={feedback.open}
        autoHideDuration={5000}
        onClose={() => setFeedback((prev) => ({ ...prev, open: false }))}
        anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
      >
        <Alert
          severity={feedback.severity}
          variant="filled"
          onClose={() => setFeedback((prev) => ({ ...prev, open: false }))}
        >
          {feedback.message}
        </Alert>
      </Snackbar>
    </>
  )
}
