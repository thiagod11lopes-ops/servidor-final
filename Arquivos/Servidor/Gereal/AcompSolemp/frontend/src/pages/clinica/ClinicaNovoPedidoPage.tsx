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
import SendIcon from '@mui/icons-material/Send'
import UploadFileOutlinedIcon from '@mui/icons-material/UploadFileOutlined'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
} from 'react'
import { Navigate, useLocation, useSearchParams } from 'react-router-dom'
import { stripDemoRouteBase } from '@/utils/portalPaths'
import { subscribeAppDataChanged, subscribeDemoAppDataChanged } from '@/mocks/seed'
import { useClinicaAuth } from '@/contexts/AuthContext'
import { usePageTitle } from '@/contexts/PageTitleContext'
import { usePortalPaths } from '@/contexts/DemoRouteContext'
import { useClinicas, useEmpresas } from '@/hooks/useCadastros'
import {
  useAdicionarFluxoParalelo,
  useCreateClinicaPedido,
  useClinicaPedidos,
} from '@/hooks/useClinicaPedidos'
import { usePlanilhaDuplicidade } from '@/hooks/usePlanilhaDuplicidade'
import { useEnvioProgress } from '@/hooks/useEnvioProgress'
import { EnvioProgressModal } from '@/components/common/EnvioProgressModal'
import { ConmedEscolherAbaModal } from '@/components/clinica/ConmedEscolherAbaModal'
import { DivMaterialForm } from '@/components/clinica/DivMaterialForm'
import { ImhAbaForm } from '@/components/clinica/ImhAbaForm'
import { ImhDivMaterialEnvioModal } from '@/components/clinica/ImhDivMaterialEnvioModal'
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
  dataPertenceAoMes,
  findPedidoParaMesmasLinhas,
  getMesModeloFromParts,
} from '@/utils/consumoMaterialTemplate'
import {
  buildDivMaterialLinhas,
  divMaterialLinhasToPedidoInput,
  type DivMaterialLinha,
} from '@/utils/divMaterialForm'
import {
  createDefaultPlanilhaDataFiltro,
  ensureFiltroMostraAlgumaLinha,
  normalizePlanilhaDataFiltro,
  normalizePlanilhaFiltrosPersistidos,
  type PlanilhaDataFiltro,
  type PlanilhaFiltrosPersistidos,
} from '@/utils/planilhaDataFiltro'
import { EMPTY_LISTA_MATERIAIS_FORM } from '@/utils/listaMateriaisForm'
import {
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
  const { navigatePortal, mapPath } = usePortalPaths()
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
    isPlanilhasRoute ? 'Planilhas' : 'Enviar',
    clinicaLogada?.nome
      ? isPlanilhasRoute
        ? `${clinicaLogada.nome} — planilhas da clínica`
        : `${clinicaLogada.nome} — edite e envie as planilhas da clínica`
      : isPlanilhasRoute
        ? 'Planilhas da clínica'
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
    createDefaultPlanilhaDataFiltro(),
  )
  const [divMaterialDataFiltro, setDivMaterialDataFiltro] = useState<PlanilhaDataFiltro>(() =>
    createDefaultPlanilhaDataFiltro(),
  )
  const [buscaDivMaterial, setBuscaDivMaterial] = useState('')
  const [envioAnexos, setEnvioAnexos] = useState<File[]>([])
  const [envioModalOpen, setEnvioModalOpen] = useState(false)
  const [isEnviando, setIsEnviando] = useState(false)
  const [apagarOpen, setApagarOpen] = useState(false)
  const [apagarAbaNome, setApagarAbaNome] = useState('IMH')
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
          snapshotDiv.length >= rebuiltDiv.length ? snapshotDiv : rebuiltDiv
        const filtrosRaw = normalizePlanilhaFiltrosPersistidos(state.planilhaFiltros)
        const imhFiltro = ensureFiltroMostraAlgumaLinha(
          { ...(filtrosRaw.imh ?? createDefaultPlanilhaDataFiltro()), mostrarTodos: true },
          imhToUse.linhas.map((l) => l.data),
          imhToUse.linhas.length,
        )
        const divFiltro = ensureFiltroMostraAlgumaLinha(
          {
            ...(filtrosRaw.divMaterial ?? createDefaultPlanilhaDataFiltro()),
            mostrarTodos: true,
          },
          nextDiv.map((l) => l.dataProcedimento),
          nextDiv.length,
        )
        setImhDataFiltro(imhFiltro)
        setDivMaterialDataFiltro(divFiltro)
        setImhForm(imhToUse)
        setDivMaterialLinhas(nextDiv)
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
              planilhaFiltros: { imh: imhFiltro, divMaterial: divFiltro },
            },
            planilhasModo,
          )
        }
      } else {
        const filtros = normalizePlanilhaFiltrosPersistidos(state.planilhaFiltros)
        setImhDataFiltro(filtros.imh ?? createDefaultPlanilhaDataFiltro())
        setDivMaterialDataFiltro(filtros.divMaterial ?? createDefaultPlanilhaDataFiltro())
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
        const nextDiv = snap.length >= rebuilt.length ? snap : rebuilt
        setDivMaterialLinhas((prev) =>
          nextDiv.length >= prev.length || prev.length === 0 ? nextDiv : prev,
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
    const unsubDemo = subscribeDemoAppDataChanged(syncFlagsFromStore)
    const unsubApp = subscribeAppDataChanged(syncFlagsFromStore)
    return () => {
      unsubDemo()
      unsubApp()
    }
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
        const stored = clinicaPlanilhasLivresService.getStoredExtras(id)
        const storedImh = stored.imhMedicamento
        clinicaPlanilhasLivresService.saveState(
          id,
          {
            abas: patch.abas ?? abasRef.current,
            abaAtivaId:
              patch.abaAtivaId !== undefined ? patch.abaAtivaId : abaAtivaIdRef.current,
            conmedComrj: patch.conmed ?? conmedFormRef.current,
            consumoMaterialConsignado: patch.consumo ?? consumoRowsRef.current,
            imh: patch.imh ?? imhFormRef.current,
            imhMedicamento: patch.imhMedicamento ?? {
              ...imhMedicamentoFormRef.current,
              finalizedImhIds:
                storedImh?.finalizedImhIds ?? imhMedicamentoFormRef.current.finalizedImhIds,
              devolvidosImhIds:
                storedImh?.devolvidosImhIds ?? imhMedicamentoFormRef.current.devolvidosImhIds,
            },
            listaMedicamentos: patch.listaMedicamentos ?? listaMedicamentosFormRef.current,
            pacientesPme: patch.pacientesPme ?? pacientesPmeRowsRef.current,
            listaMateriais: stored.listaMateriais ?? EMPTY_LISTA_MATERIAIS_FORM,
            divMaterialLinhas:
              patch.divMaterialLinhas ?? divMaterialLinhasRef.current,
            finalizedDivMaterialIds:
              patch.finalizedDivMaterialIds ?? [...finalizedDivMaterialIdsRef.current],
            devolvidosDivMaterialIds:
              patch.devolvidosDivMaterialIds ?? [...devolvidosDivMaterialIdsRef.current],
            planilhaFiltros: patch.planilhaFiltros ?? {
              imh: imhDataFiltroRef.current,
              divMaterial: divMaterialDataFiltroRef.current,
            },
          },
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

  const handleImhDataFiltroChange = useCallback(
    (next: PlanilhaDataFiltro) => {
      const normalized = normalizePlanilhaDataFiltro(next)
      setImhDataFiltro(normalized)
      persist({
        planilhaFiltros: {
          imh: normalized,
          divMaterial: divMaterialDataFiltroRef.current,
        },
      })
    },
    [persist],
  )

  const handleDivMaterialDataFiltroChange = useCallback(
    (next: PlanilhaDataFiltro) => {
      const normalized = normalizePlanilhaDataFiltro(next)
      setDivMaterialDataFiltro(normalized)
      persist({
        planilhaFiltros: {
          imh: imhDataFiltroRef.current,
          divMaterial: normalized,
        },
      })
    },
    [persist],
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

  const selectedImhCount = useMemo(() => {
    const finalized = new Set(imhForm.finalizedImhIds ?? [])
    const linhas = idsCorrigir
      ? imhForm.linhas.filter((l) => idsCorrigir.has(l.id))
      : imhForm.linhas
    return linhas.filter(
      (l) => selectedImhIds.has(l.id) && !finalized.has(l.id) && linhaHasContent(l),
    ).length
  }, [imhForm, selectedImhIds, idsCorrigir])

  const selectedDivCount = useMemo(() => {
    const linhas = idsCorrigir
      ? divMaterialLinhas.filter((l) => idsCorrigir.has(l.id))
      : divMaterialLinhas
    return linhas.filter(
      (l) => selectedDivMaterialIds.has(l.id) && !finalizedDivMaterialIds.has(l.id),
    ).length
  }, [divMaterialLinhas, selectedDivMaterialIds, finalizedDivMaterialIds, idsCorrigir])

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

      setConmedForm(nextConmed)
      setConsumoRows(nextConsumo)
      setImhForm(nextImh)
      setDivMaterialLinhas(nextDiv)
      setSelectedImhIds(new Set())
      setSelectedDivMaterialIds(new Set())

      // Import: mostra todos os lançamentos (não esconde por mês atual).
      const filtroTodos: PlanilhaDataFiltro = {
        ...createDefaultPlanilhaDataFiltro(),
        mostrarTodos: true,
      }
      setImhDataFiltro(filtroTodos)
      setDivMaterialDataFiltro(filtroTodos)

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
              planilhaFiltros: { imh: filtroTodos, divMaterial: filtroTodos },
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

  const handleRequestClear = (abaNome: string) => {
    setApagarAbaNome(abaNome)
    setApagarOpen(true)
  }

  const handleConfirmApagar = (opts: PlanilhaApagarConfirmacao) => {
    if (opts.apagarTudo) {
      const nextImh = EMPTY_IMH_ABA_FORM
      setConmedForm(EMPTY_CONMED_COMRJ_FORM)
      setConsumoRows([])
      setImhForm(nextImh)
      setSelectedImhIds(new Set())
      setSelectedDivMaterialIds(new Set())
      setFinalizedDivMaterialIds(new Set())
      setDivMaterialLinhas([])
      persist(
        {
          conmed: EMPTY_CONMED_COMRJ_FORM,
          consumo: [],
          imh: nextImh,
          divMaterialLinhas: [],
          finalizedDivMaterialIds: [],
        },
        { allowEmptyOverwrite: true },
      )
      setApagarOpen(false)
      setFeedback({
        open: true,
        severity: 'success',
        message: 'Todo o conteúdo das abas IMH e Div. Material foi apagado.',
      })
      return
    }

    const mesModelo = getMesModeloFromParts(opts.mes, opts.ano)
    const nextConmed: ConmedComrjFormData = {
      ...conmedFormRef.current,
      pacientes: (conmedFormRef.current.pacientes ?? []).filter(
        (p) => !dataPertenceAoMes(p.data, mesModelo),
      ),
    }
    const nextConsumo = consumoRowsRef.current.filter(
      (row) => !dataPertenceAoMes(row.data, mesModelo),
    )
    const manuaisForaPeriodo = imhFormRef.current.linhas.filter(
      (linha) =>
        !linha.id.startsWith('imh-auto-') && !dataPertenceAoMes(linha.data, mesModelo),
    )
    const baseImh: ImhAbaFormData = {
      ...imhFormRef.current,
      linhas: manuaisForaPeriodo,
    }
    const nextImh = syncImhAbaFromFontes(baseImh, {
      conmed: nextConmed,
      consumoRows: nextConsumo,
    })
    const nextDiv = buildDivMaterialLinhas({
      consumoRows: nextConsumo,
      conmed: nextConmed,
      empresas,
    })
    const keptDivIds = new Set(nextDiv.map((l) => l.id))
    const nextFinalizedDiv = [...finalizedDivMaterialIdsRef.current].filter((id) =>
      keptDivIds.has(id),
    )

    setConmedForm(nextConmed)
    setConsumoRows(nextConsumo)
    setImhForm(nextImh)
    setDivMaterialLinhas(nextDiv)
    setFinalizedDivMaterialIds(new Set(nextFinalizedDiv))
    setSelectedImhIds((prev) => {
      const next = new Set(prev)
      for (const id of prev) {
        if (!nextImh.linhas.some((l) => l.id === id)) next.delete(id)
      }
      return next
    })
    setSelectedDivMaterialIds((prev) => {
      const next = new Set(prev)
      for (const id of prev) {
        if (!keptDivIds.has(id)) next.delete(id)
      }
      return next
    })
    persist({
      conmed: nextConmed,
      consumo: nextConsumo,
      imh: nextImh,
      finalizedDivMaterialIds: nextFinalizedDiv,
    })
    setApagarOpen(false)
    const mesNome =
      [
        'Janeiro',
        'Fevereiro',
        'Março',
        'Abril',
        'Maio',
        'Junho',
        'Julho',
        'Agosto',
        'Setembro',
        'Outubro',
        'Novembro',
        'Dezembro',
      ][opts.mes - 1] ?? String(opts.mes)
    setFeedback({
      open: true,
      severity: 'success',
      message: `Lançamentos de ${mesNome}/${opts.ano} removidos de IMH e Div. Material.`,
    })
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
    if (abaId !== DIV_MATERIAL_ABA_ID) setBuscaDivMaterial('')
    persist({ abaAtivaId: abaId })

    // Troca de aba: recoloca grades do sticky/backup (nunca some sem exclusão manual).
    if (!clinicaId || isMedicamento) return
    const local = clinicaPlanilhasLivresService.getState(clinicaId, planilhasModo)
    const storedImh = local.imh ?? EMPTY_IMH_ABA_FORM
    if ((storedImh.linhas?.length ?? 0) > (imhFormRef.current.linhas?.length ?? 0)) {
      setImhForm(storedImh)
      setImhDataFiltro((prev) =>
        ensureFiltroMostraAlgumaLinha(
          { ...prev, mostrarTodos: true },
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
    const nextDiv = snap.length >= rebuilt.length ? snap : rebuilt
    if (nextDiv.length > divMaterialLinhasRef.current.length) {
      setDivMaterialLinhas(nextDiv)
      setConmedForm(conmed)
      setDivMaterialDataFiltro((prev) =>
        ensureFiltroMostraAlgumaLinha(
          { ...prev, mostrarTodos: true },
          nextDiv.map((l) => l.dataProcedimento),
          nextDiv.length,
        ),
      )
    }
  }

  // Hidrata linhas ausentes a partir do snapshot enviado e pré-seleciona para reenvio.
  useEffect(() => {
    if (!corrigirPedidoId || !idsCorrigir) return
    if (corrigirHydratedRef.current === corrigirPedidoId) return
    corrigirHydratedRef.current = corrigirPedidoId

    const planilha = planilhaCorrigir
    if (isMedicamento) {
      const existing = new Set(imhMedicamentoFormRef.current.linhas.map((l) => l.id))
      const fromSnap = (planilha?.imhMedicamentoLinhas ?? []).filter(
        (l) => idsCorrigir.has(l.id) && !existing.has(l.id),
      )
      if (fromSnap.length > 0) {
        const next: ImhMedicamentoFormData = {
          ...imhMedicamentoFormRef.current,
          linhas: [...imhMedicamentoFormRef.current.linhas, ...fromSnap],
        }
        setImhMedicamentoForm(next)
        persist({ imhMedicamento: next })
      }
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

    if (fromImhSnap.length > 0) {
      const nextImh: ImhAbaFormData = {
        ...imhFormRef.current,
        linhas: sortImhLinhasByData([...imhFormRef.current.linhas, ...fromImhSnap]),
      }
      setImhForm(nextImh)
      persist({ imh: nextImh })
    }

    const existingDiv = new Set(divMaterialLinhasRef.current.map((l) => l.id))
    const fromDivSnap = (planilha?.divMaterialLinhas ?? []).filter(
      (l) => idsCorrigir.has(l.id) && !existingDiv.has(l.id),
    )
    if (fromDivSnap.length > 0) {
      setDivMaterialLinhas([...divMaterialLinhasRef.current, ...fromDivSnap])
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
  }, [corrigirPedidoId, idsCorrigir, isMedicamento, persist, planilhaCorrigir])

  useEffect(() => {
    if (!abaCorrigir) return
    const ids = new Set([
      ...fixedPlanilhas.map((f) => f.id),
      ...abasRef.current.map((a) => a.id),
    ])
    if (!ids.has(abaCorrigir)) return
    setAbaAtivaId(abaCorrigir)
    persist({ abaAtivaId: abaCorrigir })
  }, [abaCorrigir, fixedPlanilhas, persist, corrigirPedidoId])

  const imhFormVisivel = useMemo(() => {
    if (!idsCorrigir) return imhForm
    return {
      ...imhForm,
      linhas: sortImhLinhasByData(imhForm.linhas.filter((l) => idsCorrigir.has(l.id))),
    }
  }, [imhForm, idsCorrigir])

  const imhMedicamentoFormVisivel = useMemo(() => {
    if (!idsCorrigir) return imhMedicamentoForm
    return {
      ...imhMedicamentoForm,
      linhas: imhMedicamentoForm.linhas.filter((l) => idsCorrigir.has(l.id)),
    }
  }, [imhMedicamentoForm, idsCorrigir])

  const divMaterialLinhasVisiveis = useMemo(() => {
    if (!idsCorrigir) return divMaterialLinhas
    return divMaterialLinhas.filter((l) => idsCorrigir.has(l.id))
  }, [divMaterialLinhas, idsCorrigir])

  const handleImhChangeCorrigir = useCallback(
    (next: ImhAbaFormData) => {
      if (!idsCorrigir) {
        handleImhChange(next)
        return
      }
      const merged: ImhAbaFormData = {
        ...next,
        linhas: sortImhLinhasByData(
          mergeLinhasCorrigir(imhFormRef.current.linhas, next.linhas, idsCorrigir),
        ),
        finalizedImhIds: next.finalizedImhIds ?? imhFormRef.current.finalizedImhIds,
        devolvidosImhIds: next.devolvidosImhIds ?? imhFormRef.current.devolvidosImhIds,
      }
      handleImhChange(merged)
    },
    [handleImhChange, idsCorrigir],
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
      const merged = idsCorrigir
        ? mergeLinhasCorrigir(divMaterialLinhasRef.current, next, idsCorrigir)
        : next
      handleDivMaterialChange(merged)
    },
    [handleDivMaterialChange, idsCorrigir],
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
      setFeedback({
        open: true,
        severity: 'success',
        message: `${partes.join(' · ')}.`,
      })

      // A tela responde na hora; o envio ao servidor (um único upload com tudo: pedido,
      // linhas marcadas, comentário e anexos) segue em segundo plano com novas tentativas.
      void import('@/data/persistence/supabaseSync')
        .then(({ flushSupabaseAppDataSyncWithRetry }) => flushSupabaseAppDataSyncWithRetry())
        .then((ok) => {
          if (ok) return
          setFeedback({
            open: true,
            severity: 'error',
            message:
              'Pedido criado, mas o servidor não confirmou o envio. Mantenha esta aba aberta — o sistema continua tentando.',
          })
        })
        .catch((error) => {
          console.error('[AcompOPMS] Falha ao sincronizar planilha/anexos:', error)
        })

      envioConcluido = true
      await envioProgress.finish()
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
          onRequestClear={modoCorrigir ? undefined : () => handleRequestClear('IMH')}
          dataFiltro={
            modoCorrigir ? { ...imhDataFiltro, mostrarTodos: true } : imhDataFiltro
          }
          onDataFiltroChange={handleImhDataFiltroChange}
          clinicaNomePadrao={clinicaLogada?.nome ?? ''}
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
          onRequestClear={
            modoCorrigir ? undefined : () => handleRequestClear('Div. Material')
          }
          dataFiltro={
            modoCorrigir
              ? { ...divMaterialDataFiltro, mostrarTodos: true }
              : divMaterialDataFiltro
          }
          onDataFiltroChange={handleDivMaterialDataFiltroChange}
          buscaGeral={buscaDivMaterial}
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
        sx={(theme) => ({
          mb: 1.5,
          position: 'sticky',
          top: { xs: 56, sm: 64 },
          zIndex: theme.zIndex.appBar - 1,
        })}
      >
        {mostrarTituloImh ? (
          <Box
            sx={(theme) => ({
              px: { xs: 1.5, sm: 2 },
              py: { xs: 1.5, sm: 1.75 },
              borderRadius: 2,
              border: `1px solid ${alpha(theme.palette.primary.main, 0.14)}`,
              bgcolor: theme.palette.background.paper,
              backgroundImage: `
                linear-gradient(
                  120deg,
                  ${alpha(theme.palette.primary.main, 0.1)} 0%,
                  ${alpha(theme.palette.primary.main, 0.03)} 42%,
                  ${alpha(theme.palette.background.paper, 0.95)} 100%
                )
              `,
              boxShadow: `0 8px 24px ${alpha(theme.palette.common.black, 0.04)}`,
            })}
          >
            <Typography
              component="h2"
              sx={{
                m: 0,
                fontWeight: 800,
                fontSize: { xs: '1.15rem', sm: '1.35rem' },
                letterSpacing: '-0.03em',
                lineHeight: 1.2,
                color: 'text.primary',
              }}
            >
              Dados Destinados ao IMH
            </Typography>
            <Typography
              variant="body2"
              color="text.secondary"
              sx={{ mt: 0.4, fontSize: '0.82rem', letterSpacing: '-0.01em' }}
            >
              Preencha e envie os lançamentos da planilha IMH.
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
              display: 'flex',
              alignItems: 'center',
              gap: 1,
              flexWrap: 'wrap',
              boxShadow: `0 1px 0 ${theme.palette.divider}`,
            })}
          >
            {!isMedicamento && !modoCorrigir ? (
              <Button
                size="small"
                variant="outlined"
                startIcon={<UploadFileOutlinedIcon sx={{ fontSize: 16 }} />}
                onClick={handleImportClick}
                disabled={importing || isEnviando}
                sx={{
                  ml: 0.5,
                  my: 0.5,
                  flexShrink: 0,
                  textTransform: 'none',
                  fontWeight: 700,
                  fontSize: '0.8rem',
                  whiteSpace: 'nowrap',
                }}
              >
                {importing ? 'Importando…' : 'Importar Planilha'}
              </Button>
            ) : null}
            <Tabs
              value={tabValue}
              onChange={(_, value: string) => handleChangeAba(value)}
              variant="scrollable"
              scrollButtons="auto"
              sx={{
                flex: 1,
                minHeight: 42,
                minWidth: 0,
                '& .MuiTab-root': {
                  minHeight: 42,
                  textTransform: 'none',
                  fontWeight: 600,
                  fontSize: '0.85rem',
                  px: 1.5,
                },
              }}
            >
              {tabsSource.map((aba) => (
                <Tab key={aba.id} value={aba.id} label={aba.nome} />
              ))}
            </Tabs>
            {!isMedicamento ? (
              <Box
                sx={{
                  display: 'flex',
                  alignItems: 'center',
                  gap: 1,
                  flexShrink: 0,
                  mr: 1,
                  my: 0.5,
                }}
              >
                {abaAtivaId === DIV_MATERIAL_ABA_ID ? (
                  <PlanilhaBuscaField
                    value={buscaDivMaterial}
                    onCommit={setBuscaDivMaterial}
                    sx={{
                      minWidth: { xs: 160, sm: 220 },
                      maxWidth: 280,
                      flex: 1,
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
                    textTransform: 'none',
                    fontWeight: 700,
                    fontSize: '0.8rem',
                    whiteSpace: 'nowrap',
                    borderRadius: '11px',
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

      {modoCorrigir && idsCorrigir ? (
        <Alert severity="warning" sx={{ mb: 1.5 }}>
          Corrigindo planilha devolvida — exibindo apenas as {idsCorrigir.size} linha(s)
          enviadas neste pedido. Corrija o necessário e reenvie.
        </Alert>
      ) : null}

      {renderContent()}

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

      <PlanilhaApagarModal
        open={apagarOpen}
        abaNome={apagarAbaNome}
        onClose={() => setApagarOpen(false)}
        onConfirm={handleConfirmApagar}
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
