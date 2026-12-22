import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Add as AddIcon, MenuBookOutlined as MenuBookIcon } from '@mui/icons-material'
import {
  Alert,
  Autocomplete,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  InputLabel,
  MenuItem,
  Select,
  Snackbar,
  TextField,
  Typography,
} from '@mui/material'
import type {
  ImhMedicamentoFormData,
  ImhMedicamentoLinha,
  ListaMedicamentosFormData,
  ListaMedicamentosLinha,
} from '@/types'
import { ConmedEscolherAbaModal } from '@/components/clinica/ConmedEscolherAbaModal'
import { ImhMedicamentoPlanilhaPreview } from '@/components/clinica/ImhMedicamentoPlanilhaPreview'
import {
  PlanilhaEditSection,
  PlanilhaLinhaEditDialog,
  planilhaEditAutocompleteSlotProps,
  planilhaEditFieldSx,
  planilhaEditSelectSlotProps,
} from '@/components/clinica/PlanilhaLinhaEditDialog'
import { MedicamentoAbasExplicacaoModal } from '@/components/clinica/MedicamentoAbasExplicacaoModal'
import { useClinicaAuth } from '@/contexts/AuthContext'
import { usePortalPaths } from '@/contexts/DemoRouteContext'
import { useClinicas } from '@/hooks/useCadastros'
import { useCreateClinicaPedido, useClinicaPedidos, useReabrirFluxoImh } from '@/hooks/useClinicaPedidos'
import { usePlanilhaDuplicidade } from '@/hooks/usePlanilhaDuplicidade'
import { useEnvioProgress } from '@/hooks/useEnvioProgress'
import { EnvioProgressModal } from '@/components/common/EnvioProgressModal'
import { pedidoPlanilhaEnvioService } from '@/services/pedidoPlanilhaEnvioService'
import {
  createEmptyImhMedicamentoLinha,
  formatImhMedData,
  formatImhMedMoeda,
  formatImhMedNip,
  formatImhMedQtd,
  formatImhMedUppercase,
  imhMedicamentoLinhasToPedidoInput,
  linhaImhMedicamentoHasContent,
  markImhMedicamentoLinhasFinalized,
  normalizeImhMedicamentoForm,
  isPctIndenizarManualPorVinculo,
  pctIndenizarFromVinculo,
  withRecalculatedImhMedicamentoLinha,
} from '@/utils/imhMedicamentoForm'
import {
  findImhMedicamentoSheetIndex,
  loadImhMedicamentoSheetsFromFile,
  mergeImhMedicamentoImport,
  parseImhMedicamentoFromGrid,
} from '@/utils/imhMedicamentoImport'
import type { SpreadsheetSheetImport } from '@/utils/consumoMaterialOds'
import {
  ANOS_PLANILHA_DISPONIVEIS,
  createPedidoLoteId,
  dataPertenceAoMes,
  findPedidoParaMesmasLinhas,
  getMesModeloFromParts,
  type MesConsumoModelo,
} from '@/utils/consumoMaterialTemplate'
import {
  formatPrecoReferenciaMedicamento,
  getMedicamentosPrecosCatalog,
} from '@/utils/medicamentosPrecos'
import {
  ensurePacientePmeFromLancamento,
  findPacientePmeByNome,
  formatPacientePmeUpper,
  normalizePacienteNipKey,
  pacienteNipsIguais,
  PACIENTES_PME_POSTOS_GRAD,
  PACIENTES_PME_VINCULOS,
  resolvePacientePmeFromNip,
  searchPacientesPmeByNome,
  type PacientePmeNipMatch,
  type PacientePmeRow,
} from '@/utils/pacientesPme'
import {
  baixarEstoqueListaMedicamentos,
  devolverEstoqueListaMedicamentos,
  findListaMedicamentoByNome,
  findListaMedicamentoByNomeELote,
  getListaMedValidadeStatus,
  mapaFefoIdPorMedicamento,
  motivoEstoqueNegativoValido,
  parseListaMedQtdNumber,
  previewBaixaEstoqueListaMedicamentos,
  resolveListaMedicamentoEstoque,
  sortListaMedicamentosFefo,
  suggestListaMedicamentoFefo,
  type AutorizacaoEstoqueNegativo,
} from '@/utils/listaMedicamentosForm'

interface ImhMedicamentoFormProps {
  value: ImhMedicamentoFormData
  onChange: (next: ImhMedicamentoFormData) => void
  pacientes?: PacientePmeRow[]
  onPacientesChange?: (next: PacientePmeRow[]) => void
  listaMedicamentos?: ListaMedicamentosFormData
  onListaMedicamentosChange?: (next: ListaMedicamentosFormData) => void
  /** Pedido devolvido sendo corrigido (reenvio no mesmo pedido). */
  corrigirPedidoId?: string | null
  /** Quando definido, a grade já vem filtrada; pré-seleciona e reabre o pedido. */
  corrigirLinhaIds?: Set<string> | null
}

const NIP_NAO_ENCONTRADO = 'NIP NÃO ENCONTRADO NO SISTEMA'
const MEDICAMENTO_SEM_LOTE = 'Medicamento sem lote definido'
const MEDICAMENTO_LOTE_VENCIDO =
  'Lote vencido — FEFO recomenda priorizar outro lote com validade mais próxima.'
const MEDICAMENTO_LOTE_FEFO =
  'Lote sugerido por FEFO (validade mais próxima com estoque).'

const MESES_OPCOES = [
  { value: 1, label: 'Janeiro' },
  { value: 2, label: 'Fevereiro' },
  { value: 3, label: 'Março' },
  { value: 4, label: 'Abril' },
  { value: 5, label: 'Maio' },
  { value: 6, label: 'Junho' },
  { value: 7, label: 'Julho' },
  { value: 8, label: 'Agosto' },
  { value: 9, label: 'Setembro' },
  { value: 10, label: 'Outubro' },
  { value: 11, label: 'Novembro' },
  { value: 12, label: 'Dezembro' },
] as const

function diasNoMes(mes: number, ano: number): number {
  return new Date(ano, mes, 0).getDate()
}

function dataPertenceAoDia(
  data: string,
  dia: number,
  mesModelo: MesConsumoModelo,
): boolean {
  if (!dataPertenceAoMes(data, mesModelo)) return false
  if (dia <= 0) return true
  const match = data.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/)
  if (!match) return false
  return parseInt(match[1], 10) === dia
}

function anosDisponiveisImh(linhas: ImhMedicamentoLinha[]): number[] {
  const anos = new Set<number>(ANOS_PLANILHA_DISPONIVEIS)
  anos.add(new Date().getFullYear())
  for (const linha of linhas) {
    const match = linha.data.trim().match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/)
    if (!match) continue
    const yearRaw = match[3]
    const year = yearRaw.length === 2 ? 2000 + parseInt(yearRaw, 10) : parseInt(yearRaw, 10)
    if (Number.isFinite(year)) anos.add(year)
  }
  return [...anos].sort((a, b) => b - a)
}

function matchToDraftPatch(
  match: PacientePmeNipMatch,
  nipDigitado: string,
): Partial<Omit<ImhMedicamentoLinha, 'id' | 'total'>> {
  const nipFmt = formatImhMedNip(nipDigitado)
  const { row, isTitular } = match
  const nipUsuario = formatImhMedNip(row.nipUsuario) || nipFmt
  const vinculoPlanilha = formatImhMedUppercase(row.vinculo)
  const pctIndenizar = pctIndenizarFromVinculo(vinculoPlanilha) ?? ''

  if (isTitular) {
    return {
      nip: nipUsuario,
      nome: formatImhMedUppercase(row.nome),
      nipTitular: nipUsuario,
      postoGrad: formatImhMedUppercase(row.postoGradTitular),
      vinculo: vinculoPlanilha,
      pctIndenizar,
    }
  }

  return {
    nip: nipUsuario,
    nome: formatImhMedUppercase(row.nome),
    nipTitular: formatImhMedNip(row.nipTitular),
    postoGrad: formatImhMedUppercase(row.postoGradTitular),
    vinculo: vinculoPlanilha,
    pctIndenizar,
  }
}

/** Preenchimento ao escolher paciente pelo nome (sempre linha de NIP DO USUÁRIO). */
function pacienteUsuarioToDraftPatch(
  paciente: PacientePmeRow,
): Partial<Omit<ImhMedicamentoLinha, 'id' | 'total'>> {
  return matchToDraftPatch(
    {
      row: paciente,
      isTitular: pacienteNipsIguais(paciente),
    },
    paciente.nipUsuario,
  )
}

const compactFieldSx = {
  '& .MuiInputBase-root': { fontSize: '0.78rem' },
  '& .MuiInputBase-input': { fontSize: '0.78rem', py: 0.65 },
  '& .MuiInputLabel-root': { fontSize: '0.78rem' },
} as const

const multilineFieldSx = {
  ...compactFieldSx,
  gridColumn: '1 / -1',
  '& .MuiInputBase-root': {
    fontSize: '0.78rem',
    alignItems: 'flex-start',
  },
  '& .MuiInputBase-input': {
    fontSize: '0.78rem',
    lineHeight: 1.35,
    whiteSpace: 'pre-wrap',
    overflowWrap: 'anywhere',
    wordBreak: 'break-word',
  },
} as const

function cloneLinha(linha: ImhMedicamentoLinha): ImhMedicamentoLinha {
  return { ...linha }
}

export function ImhMedicamentoForm({
  value,
  onChange,
  pacientes = [],
  onPacientesChange,
  listaMedicamentos,
  onListaMedicamentosChange,
  corrigirPedidoId = null,
  corrigirLinhaIds = null,
}: ImhMedicamentoFormProps) {
  const { navigatePortal } = usePortalPaths()
  const { user } = useClinicaAuth()
  const clinicaId = user?.clinicaId ?? ''
  const { data: clinicas = [] } = useClinicas()
  const { data: pedidos = [] } = useClinicaPedidos()
  const createPedido = useCreateClinicaPedido()
  const reabrirImh = useReabrirFluxoImh()
  const { confirmarEnvio: confirmarEnvioSemRepeticao, duplicidadeModal } = usePlanilhaDuplicidade()
  const envioProgress = useEnvioProgress()
  const clinicaLogada = clinicas.find((c) => c.id === clinicaId)
  const catalog = useMemo(() => getMedicamentosPrecosCatalog(), [])
  /** Select do ITEM (PME): apenas medicamentos cadastrados na aba Lista de Medicamentos. */
  const medicamentoOptions = useMemo((): ListaMedicamentosLinha[] => {
    return (listaMedicamentos?.linhas ?? []).filter((l) => l.medicamento.trim())
  }, [listaMedicamentos])
  /** Fallback de preço quando a Lista ainda não tem o item. */
  const precoFallbackOptions = useMemo((): ListaMedicamentosLinha[] => {
    if (medicamentoOptions.length > 0) return medicamentoOptions
    return catalog.map((row) => ({
      id: row.id,
      neb: row.neb,
      medicamento: row.medicamento,
      lote: '',
      validade: '',
      uf: row.uf,
      qtd: '',
      estoqueBaixo: '',
      avisoValidadeDias: '',
      precoReferencia: row.precoReferencia,
    }))
  }, [medicamentoOptions, catalog])

  const precoTabelaDaLinha = (linha: Pick<ImhMedicamentoLinha, 'itemPme' | 'lote' | 'listaMedicamentoId'>) => {
    const form = listaMedicamentos?.linhas?.some((item) => item.medicamento.trim())
      ? listaMedicamentos
      : { linhas: precoFallbackOptions }
    const row =
      resolveListaMedicamentoEstoque(form, linha.itemPme, linha.lote, linha.listaMedicamentoId) ??
      findListaMedicamentoByNome(linha.itemPme, form)
    const preco = row?.precoReferencia?.trim() ?? ''
    return preco ? formatPrecoReferenciaMedicamento(preco) || preco : ''
  }

  const recalcLinha = (linha: ImhMedicamentoLinha) =>
    withRecalculatedImhMedicamentoLinha(linha, precoTabelaDaLinha(linha))

  const [linhaDraft, setLinhaDraft] = useState<ImhMedicamentoLinha>(() =>
    createEmptyImhMedicamentoLinha(),
  )
  const [itemPmeInput, setItemPmeInput] = useState('')
  const [nomeInput, setNomeInput] = useState('')
  const [editingLinhaId, setEditingLinhaId] = useState<string | null>(null)
  const [sheetExpanded, setSheetExpanded] = useState(false)
  const [isAdding, setIsAdding] = useState(false)
  const linhaSnapshotRef = useRef<ImhMedicamentoLinha | null>(null)
  const linhaFormRef = useRef<HTMLDivElement | null>(null)
  const importInputRef = useRef<HTMLInputElement | null>(null)
  const nipAlertTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const [nipNaoCadastrado, setNipNaoCadastrado] = useState(false)
  const [importing, setImporting] = useState(false)
  const [isEnviando, setIsEnviando] = useState(false)
  const [explicacaoOpen, setExplicacaoOpen] = useState(false)
  const [dataAvisoOpen, setDataAvisoOpen] = useState(false)
  const [dataError, setDataError] = useState(false)
  const [loteSemDefinir, setLoteSemDefinir] = useState(false)
  const [loteAviso, setLoteAviso] = useState<string | null>(null)
  const [estoqueInsuficiente, setEstoqueInsuficiente] = useState<{
    open: boolean
    modo: 'add' | 'edit'
    linha: ImhMedicamentoLinha | null
    medicamento: string
    lote: string
    estoqueAtual: number
    qtdBaixa: number
    estoqueApos: number
  }>({
    open: false,
    modo: 'add',
    linha: null,
    medicamento: '',
    lote: '',
    estoqueAtual: 0,
    qtdBaixa: 0,
    estoqueApos: 0,
  })
  const [selectedImhIds, setSelectedImhIds] = useState<Set<string>>(() => new Set())
  const [sheetPicker, setSheetPicker] = useState<{
    open: boolean
    fileName: string
    sheets: SpreadsheetSheetImport[]
    initialSheetIndex: number
  }>({ open: false, fileName: '', sheets: [], initialSheetIndex: 0 })
  const [importFeedback, setImportFeedback] = useState<{
    open: boolean
    severity: 'success' | 'error'
    message: string
  }>({ open: false, severity: 'success', message: '' })
  /** Ao montar (abrir a aba IMH), sempre inicia no mês/ano vigentes. */
  const [filtroMes, setFiltroMes] = useState(() => new Date().getMonth() + 1)
  const [filtroAno, setFiltroAno] = useState(() => new Date().getFullYear())
  const [filtroDia, setFiltroDia] = useState(0)

  const mesFiltro = useMemo(
    () => getMesModeloFromParts(filtroMes, filtroAno),
    [filtroMes, filtroAno],
  )
  const diasOptions = useMemo(
    () => Array.from({ length: diasNoMes(filtroMes, filtroAno) }, (_, i) => i + 1),
    [filtroMes, filtroAno],
  )
  const anosOptions = useMemo(() => anosDisponiveisImh(value.linhas), [value.linhas])
  const linhasFiltradas = useMemo(() => {
    if (corrigirLinhaIds && corrigirLinhaIds.size > 0) {
      return value.linhas.filter((linha) => corrigirLinhaIds.has(linha.id))
    }
    return value.linhas.filter((linha) =>
      dataPertenceAoDia(linha.data, filtroDia, mesFiltro),
    )
  }, [value.linhas, filtroDia, mesFiltro, corrigirLinhaIds])
  const valueFiltrado = useMemo(
    () => ({ ...value, linhas: linhasFiltradas }),
    [value, linhasFiltradas],
  )
  const mesReferenciaLabel = useMemo(() => {
    if (corrigirLinhaIds && corrigirLinhaIds.size > 0) {
      return 'linhas devolvidas para correção'
    }
    const mesNome = MESES_OPCOES.find((m) => m.value === filtroMes)?.label ?? String(filtroMes)
    if (filtroDia > 0) return `${String(filtroDia).padStart(2, '0')}/${mesNome}/${filtroAno}`
    return `${mesNome}/${filtroAno}`
  }, [filtroDia, filtroMes, filtroAno, corrigirLinhaIds])
  const emptyHint =
    value.linhas.length > 0 && linhasFiltradas.length === 0
      ? `Nenhum lançamento em ${mesReferenciaLabel}. Altere o dia/mês/ano ou use Adicionar lançamento / Importar.`
      : 'Use Adicionar lançamento, Importar planilha ou expanda a planilha e clique em Editar.'

  useEffect(() => {
    if (!corrigirLinhaIds || corrigirLinhaIds.size === 0) return
    setSelectedImhIds(new Set([...corrigirLinhaIds].filter((id) =>
      value.linhas.some((l) => l.id === id),
    )))
  }, [corrigirPedidoId, corrigirLinhaIds, value.linhas])

  const handleFiltroMesChange = (mes: number) => {
    setFiltroMes(mes)
    const maxDia = diasNoMes(mes, filtroAno)
    if (filtroDia > maxDia) setFiltroDia(0)
  }

  const handleFiltroAnoChange = (ano: number) => {
    setFiltroAno(ano)
    const maxDia = diasNoMes(filtroMes, ano)
    if (filtroDia > maxDia) setFiltroDia(0)
  }

  useEffect(
    () => () => {
      if (nipAlertTimerRef.current) clearTimeout(nipAlertTimerRef.current)
    },
    [],
  )

  const showNipNaoCadastrado = () => {
    setNipNaoCadastrado(true)
    if (nipAlertTimerRef.current) clearTimeout(nipAlertTimerRef.current)
    nipAlertTimerRef.current = setTimeout(() => {
      setNipNaoCadastrado(false)
      nipAlertTimerRef.current = null
    }, 5000)
  }

  const postoGradOptions = useMemo(() => {
    const set = new Set<string>([...PACIENTES_PME_POSTOS_GRAD])
    const atual = linhaDraft.postoGrad.trim()
    if (atual) set.add(atual)
    return [...set]
  }, [linhaDraft.postoGrad])

  const vinculoOptions = useMemo(() => {
    const set = new Set<string>([...PACIENTES_PME_VINCULOS])
    const atual = linhaDraft.vinculo.trim()
    if (atual) set.add(atual)
    return [...set]
  }, [linhaDraft.vinculo])

  const pctIndenizarManual = isPctIndenizarManualPorVinculo(linhaDraft.vinculo)

  const selectedPacienteNome = findPacientePmeByNome(linhaDraft.nome, pacientes) ?? null

  const applyImportedSheet = (sheet: SpreadsheetSheetImport) => {
    const parsed = normalizeImhMedicamentoForm(parseImhMedicamentoFromGrid(sheet.rows))
    if (parsed.linhas.length === 0) {
      setImportFeedback({
        open: true,
        severity: 'error',
        message:
          'Não foi possível identificar dados do Modelo IHM — PME nessa aba. Verifique o layout.',
      })
      return
    }
    onChange(mergeImhMedicamentoImport(value, parsed))
    setImportFeedback({
      open: true,
      severity: 'success',
      message: `Planilha importada${sheet.nome ? ` (aba “${sheet.nome}”)` : ''}: ${parsed.linhas.length} lançamento(s).`,
    })
  }

  const handleImportClick = () => {
    importInputRef.current?.click()
  }

  const handleImportFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setImporting(true)
    try {
      const sheets = await loadImhMedicamentoSheetsFromFile(file)
      if (sheets.length === 0) {
        setImportFeedback({
          open: true,
          severity: 'error',
          message: 'O arquivo não contém abas legíveis.',
        })
        return
      }
      if (sheets.length === 1) {
        applyImportedSheet(sheets[0])
        return
      }
      const preferred = findImhMedicamentoSheetIndex(sheets)
      setSheetPicker({
        open: true,
        fileName: file.name,
        sheets,
        initialSheetIndex: preferred >= 0 ? preferred : 0,
      })
    } catch (err) {
      setImportFeedback({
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
    if (sheet) applyImportedSheet(sheet)
  }

  /** Persiste a lista; não recalcula todas as linhas (já vêm prontas do Salvar). */
  const persistLinhas = (linhas: ImhMedicamentoLinha[]) => {
    const nextLinhas = linhas.filter((l) => linhaImhMedicamentoHasContent(l))
    const ids = new Set(nextLinhas.map((l) => l.id))
    onChange({
      linhas: nextLinhas,
      finalizedImhIds: (value.finalizedImhIds ?? []).filter((id) => ids.has(id)),
      devolvidosImhIds: (value.devolvidosImhIds ?? []).filter((id) => ids.has(id)),
    })
  }

  const handleEnviarImh = async () => {
    const clinicaNome = clinicaLogada?.nome ?? ''
    if (!clinicaNome || !clinicaId) {
      setImportFeedback({
        open: true,
        severity: 'error',
        message: 'Não foi possível identificar a clínica logada para o envio.',
      })
      return
    }

    const finalized = new Set(value.finalizedImhIds ?? [])
    const selecionadas = value.linhas.filter(
      (linha) =>
        selectedImhIds.has(linha.id) &&
        !finalized.has(linha.id) &&
        linhaImhMedicamentoHasContent(linha),
    )
    if (selecionadas.length === 0) {
      setImportFeedback({
        open: true,
        severity: 'error',
        message: 'Selecione ao menos um lançamento na coluna IMH para enviar.',
      })
      return
    }

    // Linhas idênticas a envios anteriores desta clínica: avisa (Cancelar / Enviar mesmo assim).
    const seguirComEnvio = await confirmarEnvioSemRepeticao({
      clinicaId,
      ignorarPedidoId: corrigirPedidoId,
      imhMedicamento: selecionadas,
    })
    if (!seguirComEnvio) return

    setIsEnviando(true)
    envioProgress.start()
    let envioConcluido = false
    try {
      const ids = selecionadas.map((l) => l.id)
      let pedidoId: string

      if (corrigirPedidoId && pedidos.some((p) => p.id === corrigirPedidoId)) {
        pedidoId = corrigirPedidoId
        await reabrirImh.mutateAsync({ pedidoId })
      } else {
        const pedidoExistente = findPedidoParaMesmasLinhas(pedidos, ids, clinicaId)
        if (pedidoExistente) {
          pedidoId = pedidoExistente.id
          await reabrirImh.mutateAsync({ pedidoId })
        } else {
          pedidoId = createPedidoLoteId()
          await createPedido.mutateAsync({
            ...imhMedicamentoLinhasToPedidoInput(selecionadas, clinicaNome),
            id: pedidoId,
            fluxo: 'imh',
          })
        }
      }
      pedidoPlanilhaEnvioService.saveImhMedicamentoForPedido(pedidoId, selecionadas)

      onChange(markImhMedicamentoLinhasFinalized(value, ids))
      setSelectedImhIds((prev) => {
        const next = new Set(prev)
        for (const id of ids) next.delete(id)
        return next
      })
      setImportFeedback({
        open: true,
        severity: 'success',
        message: `${selecionadas.length} lançamento(s) enviados para IMH.`,
      })
      envioConcluido = true
      await envioProgress.finish()
      navigatePortal(`/clinica/timeline/${pedidoId}`)
    } catch {
      envioProgress.fail()
      setImportFeedback({
        open: true,
        severity: 'error',
        message: 'Erro ao enviar lançamentos para IMH. Tente novamente.',
      })
    } finally {
      if (!envioConcluido) envioProgress.fail()
      setIsEnviando(false)
    }
  }

  /** Só atualiza o rascunho local; a planilha só muda no Salvar/Adicionar. */
  const syncDraftToList = (nextDraft: ImhMedicamentoLinha) => {
    const ready = recalcLinha(nextDraft)
    setLinhaDraft(ready)
    setNomeInput(ready.nome)
  }

  const updateDraft = (patch: Partial<Omit<ImhMedicamentoLinha, 'id' | 'total'>>) => {
    const nextPatch =
      patch.vinculo !== undefined
        ? {
            ...patch,
            pctIndenizar: pctIndenizarFromVinculo(patch.vinculo) ?? '',
          }
        : patch
    syncDraftToList({ ...linhaDraft, ...nextPatch })
  }

  const applyPacienteSelection = (paciente: PacientePmeRow | null) => {
    if (!paciente) return
    setNipNaoCadastrado(false)
    if (nipAlertTimerRef.current) {
      clearTimeout(nipAlertTimerRef.current)
      nipAlertTimerRef.current = null
    }
    syncDraftToList({
      ...linhaDraft,
      ...pacienteUsuarioToDraftPatch(paciente),
    })
  }

  const applyNipMatch = (match: PacientePmeNipMatch, nipDigitado: string) => {
    setNipNaoCadastrado(false)
    if (nipAlertTimerRef.current) {
      clearTimeout(nipAlertTimerRef.current)
      nipAlertTimerRef.current = null
    }
    syncDraftToList({
      ...linhaDraft,
      ...matchToDraftPatch(match, nipDigitado),
    })
  }

  const tryFillFromNip = (nipRaw: string, { alertIfMissing }: { alertIfMissing: boolean }) => {
    const digits = normalizePacienteNipKey(nipRaw)
    if (!digits) return
    const match = resolvePacientePmeFromNip(nipRaw, pacientes)
    if (match) {
      applyNipMatch(match, nipRaw)
      return
    }
    if (alertIfMissing && digits.length >= 6) {
      showNipNaoCadastrado()
    }
  }

  const tryFillFromNome = (nomeRaw: string) => {
    const found = findPacientePmeByNome(nomeRaw, pacientes)
    if (found) applyPacienteSelection(found)
  }

  const applyMedicamentoSelection = (row: ListaMedicamentosLinha | null) => {
    if (!row) {
      updateDraft({
        itemPme: '',
        lote: '',
        validade: '',
        listaMedicamentoId: undefined,
      })
      setItemPmeInput('')
      setLoteSemDefinir(false)
      setLoteAviso(null)
      return
    }
    const unitario = formatPrecoReferenciaMedicamento(row.precoReferencia)
    const lote = formatImhMedUppercase(row.lote)
    const validade = formatImhMedData(row.validade)
    const semLote = !lote.trim()
    const vencido = getListaMedValidadeStatus(row) === 'vencido'
    const fefoSugerido = suggestListaMedicamentoFefo(row.medicamento, listaMedicamentos)
    const isFefo = Boolean(fefoSugerido && fefoSugerido.id === row.id)
    const aviso = semLote
      ? MEDICAMENTO_SEM_LOTE
      : vencido
        ? MEDICAMENTO_LOTE_VENCIDO
        : isFefo
          ? MEDICAMENTO_LOTE_FEFO
          : fefoSugerido && fefoSugerido.id !== row.id
            ? `Há lote FEFO preferencial: ${fefoSugerido.lote.trim() || 's/lote'} (val. ${fefoSugerido.validade.trim() || '—'}).`
            : null
    updateDraft({
      itemPme: formatImhMedUppercase(row.medicamento),
      lote,
      validade,
      listaMedicamentoId: row.id,
      valorUnitario: unitario,
      unidadeFornecimento:
        linhaDraft.unidadeFornecimento.trim() || formatImhMedUppercase(row.uf),
      qtd: linhaDraft.qtd.trim() || '1',
    })
    setItemPmeInput(row.medicamento)
    setLoteSemDefinir(Boolean(semLote))
    setLoteAviso(aviso)
  }

  const withListaEstoqueMeta = (linha: ImhMedicamentoLinha): ImhMedicamentoLinha => {
    let resolved = resolveListaMedicamentoEstoque(
      listaMedicamentos,
      linha.itemPme,
      linha.lote,
      linha.listaMedicamentoId,
    )
    // Sem lote/id: aplica FEFO automaticamente na baixa.
    if (!resolved && linha.itemPme.trim()) {
      resolved = suggestListaMedicamentoFefo(linha.itemPme, listaMedicamentos, {
        qtdMinima: parseListaMedQtdNumber(linha.qtd || '0'),
      })
    }
    if (!resolved) {
      return {
        ...linha,
        estoqueQtdMovida: linha.qtd,
      }
    }
    return {
      ...linha,
      listaMedicamentoId: resolved.id,
      lote: linha.lote.trim() || formatImhMedUppercase(resolved.lote),
      validade: linha.validade.trim() || formatImhMedData(resolved.validade),
      estoqueQtdMovida: linha.qtd,
    }
  }

  const resetLinhaForm = () => {
    setLinhaDraft(createEmptyImhMedicamentoLinha())
    setItemPmeInput('')
    setNomeInput('')
    setEditingLinhaId(null)
    setDataError(false)
    setLoteSemDefinir(false)
    setLoteAviso(null)
    linhaSnapshotRef.current = null
    setIsAdding(false)
  }

  const syncPacienteFromLancamento = (linha: ImhMedicamentoLinha) => {
    if (!onPacientesChange) return
    if (!normalizePacienteNipKey(linha.nip)) return
    const next = ensurePacientePmeFromLancamento(pacientes, {
      nip: linha.nip,
      nome: linha.nome,
      nipTitular: linha.nipTitular,
      postoGrad: linha.postoGrad,
      vinculo: linha.vinculo,
    })
    if (next === pacientes) return
    onPacientesChange(next)
    setNipNaoCadastrado(false)
    if (nipAlertTimerRef.current) {
      clearTimeout(nipAlertTimerRef.current)
      nipAlertTimerRef.current = null
    }
  }

  const qtdMovidaEstoque = (linha: ImhMedicamentoLinha) =>
    (linha.estoqueQtdMovida?.trim() || linha.qtd).trim()

  const metaEstoqueImh = (linha: ImhMedicamentoLinha) => {
    const nip = linha.nip?.trim()
    const refParts = [
      linha.id ? `IMH:${linha.id}` : null,
      nip ? `NIP ${nip}` : null,
      linha.nome?.trim() ? linha.nome.trim() : null,
    ].filter(Boolean)
    return {
      responsavel: user?.nome?.trim() || 'Usuário Medicamento',
      usuarioId: user?.id ?? null,
      data: linha.data,
      referencia: refParts.join(' · ') || null,
    }
  }

  const baixarEstoqueDoLancamento = (
    linha: ImhMedicamentoLinha,
    autorizacaoNegativo?: AutorizacaoEstoqueNegativo,
  ) => {
    if (!listaMedicamentos || !onListaMedicamentosChange) return
    if (!linha.itemPme.trim() && !linha.listaMedicamentoId?.trim()) return
    const next = baixarEstoqueListaMedicamentos(
      listaMedicamentos,
      linha.itemPme,
      linha.lote,
      qtdMovidaEstoque(linha),
      linha.listaMedicamentoId,
      {
        ...metaEstoqueImh(linha),
        ...(autorizacaoNegativo ? { autorizacaoNegativo } : {}),
      },
    )
    if (next === listaMedicamentos) return
    onListaMedicamentosChange(next)
  }

  const devolverEstoqueDoLancamento = (linha: ImhMedicamentoLinha) => {
    if (!listaMedicamentos || !onListaMedicamentosChange) return
    if (!linha.itemPme.trim() && !linha.listaMedicamentoId?.trim()) return
    const next = devolverEstoqueListaMedicamentos(
      listaMedicamentos,
      linha.itemPme,
      linha.lote,
      qtdMovidaEstoque(linha),
      linha.listaMedicamentoId,
      metaEstoqueImh(linha),
    )
    if (next === listaMedicamentos) return
    onListaMedicamentosChange(next)
  }

  /** Simula devolução do lançamento anterior e prevê a nova baixa (edição). */
  const previewBaixaAposDevolverLancamento = (
    snapshot: ImhMedicamentoLinha,
    ready: ImhMedicamentoLinha,
  ) => {
    const formAposDevolver =
      listaMedicamentos &&
      devolverEstoqueListaMedicamentos(
        listaMedicamentos,
        snapshot.itemPme,
        snapshot.lote,
        qtdMovidaEstoque(snapshot),
        snapshot.listaMedicamentoId,
        metaEstoqueImh(snapshot),
      )
    return previewBaixaEstoqueListaMedicamentos(
      formAposDevolver || listaMedicamentos,
      ready.itemPme,
      ready.lote,
      ready.qtd,
      ready.listaMedicamentoId,
    )
  }

  const confirmarAdicaoComBaixa = (
    ready: ImhMedicamentoLinha,
    autorizacaoNegativo?: AutorizacaoEstoqueNegativo,
  ) => {
    const readyMeta = withListaEstoqueMeta(ready)
    persistLinhas([...value.linhas, readyMeta])
    syncPacienteFromLancamento(readyMeta)
    baixarEstoqueDoLancamento(readyMeta, autorizacaoNegativo)
    resetLinhaForm()
  }

  const confirmarEdicaoComAjusteEstoque = (
    ready: ImhMedicamentoLinha,
    autorizacaoNegativo?: AutorizacaoEstoqueNegativo,
  ) => {
    if (!editingLinhaId) return
    const snapshot = linhaSnapshotRef.current
    const readyMeta = withListaEstoqueMeta({ ...ready, id: editingLinhaId })
    if (listaMedicamentos && onListaMedicamentosChange && snapshot) {
      let next = devolverEstoqueListaMedicamentos(
        listaMedicamentos,
        snapshot.itemPme,
        snapshot.lote,
        qtdMovidaEstoque(snapshot),
        snapshot.listaMedicamentoId,
        metaEstoqueImh(snapshot),
      )
      next = baixarEstoqueListaMedicamentos(
        next,
        readyMeta.itemPme,
        readyMeta.lote,
        qtdMovidaEstoque(readyMeta),
        readyMeta.listaMedicamentoId,
        {
          ...metaEstoqueImh(readyMeta),
          ...(autorizacaoNegativo ? { autorizacaoNegativo } : {}),
        },
      )
      if (next !== listaMedicamentos) onListaMedicamentosChange(next)
    }
    persistLinhas(
      value.linhas.map((l) => (l.id === editingLinhaId ? readyMeta : l)),
    )
    syncPacienteFromLancamento(readyMeta)
    resetLinhaForm()
  }

  const handleAdicionarLinha = () => {
    const readyBase = recalcLinha(linhaDraft)
    const ready = withListaEstoqueMeta(readyBase)
    if (!ready.data.trim()) {
      setDataError(true)
      setDataAvisoOpen(true)
      return
    }
    setDataError(false)
    if (editingLinhaId) {
      const snapshot = linhaSnapshotRef.current
      if (snapshot) {
        const preview = previewBaixaAposDevolverLancamento(snapshot, ready)
        if (preview?.encontrado && preview.insuficiente) {
          setEstoqueInsuficiente({
            open: true,
            modo: 'edit',
            linha: ready,
            medicamento: preview.medicamento,
            lote: preview.lote,
            estoqueAtual: preview.estoqueAtual,
            qtdBaixa: preview.qtdBaixa,
            estoqueApos: preview.estoqueApos,
          })
          return
        }
      }
      confirmarEdicaoComAjusteEstoque(ready)
      return
    }
    if (!linhaImhMedicamentoHasContent(ready)) {
      resetLinhaForm()
      return
    }

    const preview = previewBaixaEstoqueListaMedicamentos(
      listaMedicamentos,
      ready.itemPme,
      ready.lote,
      ready.qtd,
      ready.listaMedicamentoId,
    )
    if (preview?.encontrado && preview.insuficiente) {
      setEstoqueInsuficiente({
        open: true,
        modo: 'add',
        linha: ready,
        medicamento: preview.medicamento,
        lote: preview.lote,
        estoqueAtual: preview.estoqueAtual,
        qtdBaixa: preview.qtdBaixa,
        estoqueApos: preview.estoqueApos,
      })
      return
    }

    confirmarAdicaoComBaixa(ready)
  }

  const handleConfirmarEstoqueInsuficiente = (motivoNegativo: string) => {
    if (!motivoEstoqueNegativoValido(motivoNegativo)) return
    const pending = estoqueInsuficiente.linha
    const modo = estoqueInsuficiente.modo
    const autorizacao: AutorizacaoEstoqueNegativo = { motivo: motivoNegativo.trim() }
    setEstoqueInsuficiente((prev) => ({ ...prev, open: false, linha: null }))
    if (!pending) return
    if (modo === 'edit') {
      confirmarEdicaoComAjusteEstoque(pending, autorizacao)
      return
    }
    confirmarAdicaoComBaixa(pending, autorizacao)
  }

  const handleCancelarEstoqueInsuficiente = () => {
    setEstoqueInsuficiente((prev) => ({ ...prev, open: false, linha: null }))
  }

  const handleEditLinha = (id: string) => {
    const found = value.linhas.find((l) => l.id === id)
    if (!found) return
    setIsAdding(false)
    linhaSnapshotRef.current = cloneLinha(found)
    setEditingLinhaId(id)
    setLinhaDraft(cloneLinha(found))
    setItemPmeInput(found.itemPme)
    setNomeInput(found.nome)
    setLoteSemDefinir(Boolean(found.itemPme.trim()) && !found.lote.trim())
    setLoteAviso(
      found.itemPme.trim() && !found.lote.trim() ? MEDICAMENTO_SEM_LOTE : null,
    )
    if (!sheetExpanded) {
      requestAnimationFrame(() => {
        linhaFormRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' })
      })
    }
  }

  const handleDeleteLinha = (id: string) => {
    const removida = value.linhas.find((l) => l.id === id)
    persistLinhas(value.linhas.filter((l) => l.id !== id))
    if (removida) devolverEstoqueDoLancamento(removida)
    if (editingLinhaId === id) resetLinhaForm()
  }

  const handleCancelLinha = () => {
    // Rascunho nunca foi persistido durante a digitação — basta descartar o formulário.
    resetLinhaForm()
  }

  const handleNovoLancamento = () => {
    resetLinhaForm()
    setLinhaDraft(createEmptyImhMedicamentoLinha())
    setItemPmeInput('')
    setNomeInput('')
    setIsAdding(true)
  }

  const selectedMedicamento =
    findListaMedicamentoByNomeELote(linhaDraft.itemPme, linhaDraft.lote, {
      linhas: medicamentoOptions,
    }) ??
    (linhaDraft.lote.trim()
      ? null
      : findListaMedicamentoByNome(linhaDraft.itemPme, { linhas: medicamentoOptions }))

  /** Mantém callbacks estáveis para o memo da planilha não re-renderizar a cada tecla no modal. */
  const previewActionsRef = useRef({
    onRevertFinalizadoIds: (_ids: string[]) => {},
    onImportClick: () => {},
    onEnviarImh: () => {},
    onEditLinha: (_id: string) => {},
    onDeleteLinha: (_id: string) => {},
  })
  previewActionsRef.current = {
    onRevertFinalizadoIds: (ids) => {
      const remove = new Set(ids)
      onChange({
        ...value,
        finalizedImhIds: (value.finalizedImhIds ?? []).filter((id) => !remove.has(id)),
      })
    },
    onImportClick: handleImportClick,
    onEnviarImh: () => {
      void handleEnviarImh()
    },
    onEditLinha: handleEditLinha,
    onDeleteLinha: handleDeleteLinha,
  }
  const onRevertFinalizadoIdsStable = useCallback((ids: string[]) => {
    previewActionsRef.current.onRevertFinalizadoIds(ids)
  }, [])
  const onImportClickStable = useCallback(() => {
    previewActionsRef.current.onImportClick()
  }, [])
  const onEnviarImhStable = useCallback(() => {
    previewActionsRef.current.onEnviarImh()
  }, [])
  const onEditLinhaStable = useCallback((id: string) => {
    previewActionsRef.current.onEditLinha(id)
  }, [])
  const onDeleteLinhaStable = useCallback((id: string) => {
    previewActionsRef.current.onDeleteLinha(id)
  }, [])

  const filterPacientesByNome = useCallback(
    (options: PacientePmeRow[], state: { inputValue: string }) =>
      searchPacientesPmeByNome(state.inputValue, options, 40),
    [],
  )

  const filterMedicamentos = useCallback(
    (options: ListaMedicamentosLinha[], state: { inputValue: string }) => {
      const q = state.inputValue.trim().toLowerCase()
      if (!q) return []
      const startsWith: ListaMedicamentosLinha[] = []
      const includes: ListaMedicamentosLinha[] = []
      for (const opt of options) {
        const nome = opt.medicamento.toLowerCase()
        if (nome.startsWith(q)) {
          startsWith.push(opt)
          continue
        }
        if (
          nome.includes(q) ||
          opt.neb.toLowerCase().includes(q) ||
          opt.lote.toLowerCase().includes(q)
        ) {
          includes.push(opt)
        }
      }
      // Dentro do resultado, prioriza FEFO (validade mais próxima com estoque).
      return sortListaMedicamentosFefo([...startsWith, ...includes]).slice(0, 40)
    },
    [],
  )

  const fefoIdPorMedicamento = useMemo(
    () => mapaFefoIdPorMedicamento(medicamentoOptions),
    [medicamentoOptions],
  )

  return (
    <Box sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minWidth: 0 }}>
      <Box
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 1,
          flexWrap: 'wrap',
        }}
      >
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
          <Button
            size="small"
            variant="contained"
            startIcon={<AddIcon />}
            onClick={handleNovoLancamento}
            disabled={isEnviando || Boolean(editingLinhaId) || isAdding}
            sx={{ textTransform: 'none', fontWeight: 700 }}
          >
            Adicionar lançamento
          </Button>
          <Button
            size="small"
            variant="outlined"
            startIcon={<MenuBookIcon sx={{ fontSize: 16 }} />}
            onClick={() => setExplicacaoOpen(true)}
            sx={{ textTransform: 'none', fontWeight: 800, fontSize: 12, borderRadius: 2 }}
          >
            Explicação Detalhada
          </Button>
        </Box>
        <Box sx={{ display: 'flex', gap: 1, alignItems: 'center', flexWrap: 'wrap' }}>
          <FormControl size="small" sx={{ minWidth: 88 }}>
            <InputLabel id="imh-med-filtro-dia-label">Dia</InputLabel>
            <Select
              labelId="imh-med-filtro-dia-label"
              label="Dia"
              value={filtroDia}
              onChange={(e) => setFiltroDia(Number(e.target.value))}
            >
              <MenuItem value={0}>Todos</MenuItem>
              {diasOptions.map((dia) => (
                <MenuItem key={dia} value={dia}>
                  {String(dia).padStart(2, '0')}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <FormControl size="small" sx={{ minWidth: 130 }}>
            <InputLabel id="imh-med-filtro-mes-label">Mês</InputLabel>
            <Select
              labelId="imh-med-filtro-mes-label"
              label="Mês"
              value={filtroMes}
              onChange={(e) => handleFiltroMesChange(Number(e.target.value))}
            >
              {MESES_OPCOES.map((mes) => (
                <MenuItem key={mes.value} value={mes.value}>
                  {mes.label}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          <FormControl size="small" sx={{ minWidth: 96 }}>
            <InputLabel id="imh-med-filtro-ano-label">Ano</InputLabel>
            <Select
              labelId="imh-med-filtro-ano-label"
              label="Ano"
              value={filtroAno}
              onChange={(e) => handleFiltroAnoChange(Number(e.target.value))}
            >
              {anosOptions.map((ano) => (
                <MenuItem key={ano} value={ano}>
                  {ano}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
        </Box>
      </Box>

      {loteAviso ? (
        <Alert
          severity={
            loteAviso === MEDICAMENTO_LOTE_VENCIDO
              ? 'error'
              : loteAviso === MEDICAMENTO_LOTE_FEFO
                ? 'info'
                : 'warning'
          }
          variant="filled"
          sx={{ fontWeight: 800, letterSpacing: 0.3 }}
          onClose={() => {
            setLoteSemDefinir(false)
            setLoteAviso(null)
          }}
        >
          {loteAviso}
        </Alert>
      ) : null}
      {nipNaoCadastrado ? (
        <Alert
          severity="warning"
          variant="filled"
          sx={{ fontWeight: 800, letterSpacing: 0.3 }}
          onClose={() => setNipNaoCadastrado(false)}
        >
          {NIP_NAO_ENCONTRADO}
        </Alert>
      ) : null}

      <input
        ref={importInputRef}
        type="file"
        accept=".xlsx,.ods,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.oasis.opendocument.spreadsheet"
        hidden
        onChange={handleImportFileChange}
      />
      <ImhMedicamentoPlanilhaPreview
        value={valueFiltrado}
        editingLinhaId={editingLinhaId}
        importing={importing}
        isEnviando={isEnviando}
        mesReferencia={mesReferenciaLabel}
        emptyHint={emptyHint}
        selectedImhIds={selectedImhIds}
        onSelectedImhIdsChange={setSelectedImhIds}
        onRevertFinalizadoIds={onRevertFinalizadoIdsStable}
        onImportClick={onImportClickStable}
        onEnviarImh={onEnviarImhStable}
        onEditLinha={onEditLinhaStable}
        onDeleteLinha={onDeleteLinhaStable}
        listaMedicamentos={listaMedicamentos}
        todasLinhasImh={value.linhas}
        filtroMes={filtroMes}
        filtroAno={filtroAno}
        onExpandedChange={setSheetExpanded}
      />
      <PlanilhaLinhaEditDialog
          open={Boolean(editingLinhaId) || isAdding}
          title={isAdding ? 'Novo lançamento IMH' : 'Editar IMH medicamento'}
          badge="PME"
          onClose={handleCancelLinha}
          onSave={handleAdicionarLinha}
          saveLabel={isAdding ? 'Adicionar lançamento' : 'Salvar lançamento'}
          anchorLinhaId={editingLinhaId}
        >
          <Box ref={linhaFormRef} sx={{ display: 'grid', gap: 1.25 }}>
            <PlanilhaEditSection title="Lançamento" columns={2}>

          <Box
            sx={{
              mt: 0.5,
              display: 'grid',
              gap: 0.85,
              gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
            }}
          >
            <TextField
              label="DATA"
              value={linhaDraft.data}
              onChange={(e) => {
                const data = formatImhMedData(e.target.value)
                if (data.trim()) setDataError(false)
                updateDraft({ data })
              }}
              placeholder="dd/mm/aa"
              size="small"
              required
              error={dataError}
              helperText={dataError ? 'Campo obrigatório' : undefined}
              fullWidth
              sx={planilhaEditFieldSx}
            />
            <TextField
              label="NIP"
              value={linhaDraft.nip}
              onChange={(e) => {
                const nip = formatImhMedNip(e.target.value)
                updateDraft({ nip })
                if (normalizePacienteNipKey(nip).length >= 8) {
                  tryFillFromNip(nip, { alertIfMissing: true })
                }
              }}
              onBlur={(e) =>
                tryFillFromNip(formatImhMedNip(e.target.value), { alertIfMissing: true })
              }
              placeholder="00.0000.00"
              size="small"
              fullWidth
              sx={planilhaEditFieldSx}
            />
            <Autocomplete
              options={pacientes}
              value={selectedPacienteNome}
              inputValue={nomeInput}
              onInputChange={(_, next, reason) => {
                setNomeInput(next)
                if (reason === 'input' || reason === 'clear') {
                  updateDraft({ nome: formatImhMedUppercase(next) })
                }
              }}
              onChange={(_, option) => {
                if (typeof option === 'string') {
                  const nome = formatImhMedUppercase(option)
                  updateDraft({ nome })
                  setNomeInput(nome)
                  tryFillFromNome(nome)
                  return
                }
                if (option) applyPacienteSelection(option)
              }}
              getOptionLabel={(option) =>
                typeof option === 'string' ? option : option.nome
              }
              isOptionEqualToValue={(a, b) => {
                if (typeof a === 'string' || typeof b === 'string') {
                  return (
                    formatPacientePmeUpper(typeof a === 'string' ? a : a.nome) ===
                    formatPacientePmeUpper(typeof b === 'string' ? b : b.nome)
                  )
                }
                return a.id === b.id
              }}
              filterOptions={filterPacientesByNome}
              openOnFocus={false}
              freeSolo
              onBlur={() => tryFillFromNome(nomeInput || linhaDraft.nome)}
              renderOption={(props, option) => (
                <li {...props} key={option.id}>
                  <Box sx={{ py: 0.25 }}>
                    <Typography variant="body2">{option.nome}</Typography>
                    <Typography variant="caption" color="text.secondary">
                      NIP {option.nipUsuario}
                      {option.postoGradTitular ? ` · ${option.postoGradTitular}` : ''}
                      {option.vinculo ? ` · ${option.vinculo}` : ''}
                    </Typography>
                  </Box>
                </li>
              )}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="NOME"
                  size="small"
                  fullWidth
                  placeholder="Busque o paciente pelo nome"
                  sx={planilhaEditFieldSx}
                />
              )}
              noOptionsText="Nenhum paciente na planilha Pacientes"
              slotProps={planilhaEditAutocompleteSlotProps}
              sx={{ gridColumn: { sm: '1 / -1' } }}
            />
            <Autocomplete
              options={medicamentoOptions}
              value={selectedMedicamento}
              inputValue={itemPmeInput}
              onInputChange={(_, next, reason) => {
                if (reason === 'input' || reason === 'clear') {
                  setItemPmeInput(next)
                  if (!next.trim()) {
                    updateDraft({
                      itemPme: '',
                      lote: '',
                      validade: '',
                      listaMedicamentoId: undefined,
                    })
                    setLoteSemDefinir(false)
                    setLoteAviso(null)
                  }
                }
              }}
              onChange={(_, option) => {
                applyMedicamentoSelection(option)
              }}
              getOptionLabel={(option) =>
                typeof option === 'string' ? option : option.medicamento
              }
              isOptionEqualToValue={(a, b) => a.id === b.id}
              filterOptions={filterMedicamentos}
              autoHighlight
              openOnFocus={false}
              selectOnFocus
              clearOnBlur={false}
              handleHomeEndKeys
              renderOption={(props, option) => {
                const isFefo =
                  fefoIdPorMedicamento.get(option.medicamento.trim().toUpperCase()) ===
                  option.id
                const vencido = getListaMedValidadeStatus(option) === 'vencido'
                return (
                  <li {...props} key={option.id}>
                    <Box
                      sx={{
                        py: 0.25,
                        display: 'flex',
                        alignItems: 'flex-start',
                        justifyContent: 'space-between',
                        gap: 1,
                        width: '100%',
                      }}
                    >
                      <Box sx={{ minWidth: 0 }}>
                        <Typography variant="body2">{option.medicamento}</Typography>
                        <Typography variant="caption" color="text.secondary">
                          {[
                            option.lote.trim() ? `Lote ${option.lote.trim()}` : null,
                            option.validade.trim() ? `Val. ${option.validade.trim()}` : null,
                            option.qtd.trim() ? `QTD ${option.qtd.trim()}` : null,
                            option.neb.trim() || null,
                            option.uf.trim() || null,
                            option.precoReferencia.trim()
                              ? formatPrecoReferenciaMedicamento(option.precoReferencia)
                              : null,
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </Typography>
                      </Box>
                      <Box sx={{ display: 'flex', gap: 0.5, flexShrink: 0 }}>
                        {isFefo ? (
                          <Chip
                            label="FEFO"
                            size="small"
                            color="success"
                            sx={{ height: 20, fontWeight: 800, fontSize: '0.65rem' }}
                          />
                        ) : null}
                        {vencido ? (
                          <Chip
                            label="Vencido"
                            size="small"
                            color="error"
                            sx={{ height: 20, fontWeight: 700, fontSize: '0.65rem' }}
                          />
                        ) : null}
                      </Box>
                    </Box>
                  </li>
                )
              }}
              renderInput={(params) => (
                <TextField
                  {...params}
                  label="ITEM (PME) — DESCRIÇÃO DO MEDICAMENTO"
                  size="small"
                  fullWidth
                  placeholder="Digite a 1ª letra para buscar na Lista de Medicamentos"
                  helperText={
                    medicamentoOptions.length === 0
                      ? 'Cadastre medicamentos na aba Planilhas → Lista de Medicamentos'
                      : 'Lotes ordenados por FEFO (validade mais próxima com estoque).'
                  }
                  sx={multilineFieldSx}
                />
              )}
              noOptionsText={
                itemPmeInput.trim()
                  ? 'Nenhum medicamento correspondente na Lista de Medicamentos'
                  : 'Digite para buscar na Lista de Medicamentos'
              }
              slotProps={planilhaEditAutocompleteSlotProps}
              sx={{ gridColumn: '1 / -1' }}
            />
            <TextField
              label="LOTE"
              value={linhaDraft.lote}
              onChange={(e) => {
                const lote = formatImhMedUppercase(e.target.value)
                updateDraft({ lote })
                if (lote.trim()) {
                  setLoteSemDefinir(false)
                  setLoteAviso(null)
                }
              }}
              size="small"
              fullWidth
              error={loteSemDefinir}
              sx={{
                ...compactFieldSx,
                ...(loteSemDefinir
                  ? {
                      '@keyframes loteCampoBlink': {
                        '0%, 100%': { backgroundColor: '#fff' },
                        '50%': { backgroundColor: '#ffcdd2' },
                      },
                      '& .MuiInputBase-root': {
                        fontSize: '0.78rem',
                        animation: 'loteCampoBlink 0.85s ease-in-out infinite',
                      },
                    }
                  : null),
              }}
            />
            <TextField
              label="VALIDADE"
              value={linhaDraft.validade}
              onChange={(e) => updateDraft({ validade: formatImhMedData(e.target.value) })}
              placeholder="dd/mm/aaaa"
              size="small"
              fullWidth
              sx={planilhaEditFieldSx}
            />
            <TextField
              label="QTD"
              value={linhaDraft.qtd}
              onChange={(e) => updateDraft({ qtd: formatImhMedQtd(e.target.value) })}
              size="small"
              fullWidth
              sx={planilhaEditFieldSx}
            />
            <TextField
              label="VALOR UNITÁRIO"
              value={linhaDraft.valorUnitario}
              onChange={(e) => updateDraft({ valorUnitario: formatImhMedMoeda(e.target.value) })}
              size="small"
              fullWidth
              sx={planilhaEditFieldSx}
            />
            <TextField
              label="TOTAL"
              value={linhaDraft.total}
              size="small"
              fullWidth
              slotProps={{ input: { readOnly: true } }}
              sx={planilhaEditFieldSx}
            />
            <TextField
              label="NIP TITULAR"
              value={linhaDraft.nipTitular}
              onChange={(e) => updateDraft({ nipTitular: formatImhMedNip(e.target.value) })}
              placeholder="00.0000.00"
              size="small"
              fullWidth
              sx={planilhaEditFieldSx}
            />
            <TextField
              select
              label="POSTO/GRAD"
              value={linhaDraft.postoGrad || ''}
              onChange={(e) => updateDraft({ postoGrad: formatImhMedUppercase(e.target.value) })}
              size="small"
              fullWidth
              slotProps={planilhaEditSelectSlotProps}
              sx={planilhaEditFieldSx}
            >
              <MenuItem value="">
                <em>Selecione</em>
              </MenuItem>
              {postoGradOptions.map((item) => (
                <MenuItem key={item} value={item}>
                  {item}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              select
              label="VÍNCULO"
              value={linhaDraft.vinculo || ''}
              onChange={(e) => updateDraft({ vinculo: formatImhMedUppercase(e.target.value) })}
              size="small"
              fullWidth
              slotProps={planilhaEditSelectSlotProps}
              sx={planilhaEditFieldSx}
            >
              <MenuItem value="">
                <em>Selecione</em>
              </MenuItem>
              {vinculoOptions.map((item) => (
                <MenuItem key={item} value={item}>
                  {item}
                </MenuItem>
              ))}
            </TextField>
            <TextField
              label="% A INDENIZAR"
              value={linhaDraft.pctIndenizar}
              onChange={(e) => updateDraft({ pctIndenizar: e.target.value })}
              placeholder={pctIndenizarManual ? 'Ex.: 20%' : undefined}
              helperText={
                pctIndenizarManual
                  ? 'Vínculo OUTRO: informe o % manualmente'
                  : 'Preenchido automaticamente pelo vínculo'
              }
              size="small"
              fullWidth
              slotProps={{
                input: { readOnly: !pctIndenizarManual },
              }}
              sx={planilhaEditFieldSx}
            />
            <TextField
              label="VALOR A INDENIZAR"
              value={linhaDraft.valorIndenizar}
              size="small"
              fullWidth
              slotProps={{ input: { readOnly: true } }}
              sx={planilhaEditFieldSx}
            />
            <TextField
              label="UNIDADE DE FORNECIMENTO"
              value={linhaDraft.unidadeFornecimento}
              onChange={(e) =>
                updateDraft({ unidadeFornecimento: formatImhMedUppercase(e.target.value) })
              }
              size="small"
              fullWidth
              sx={planilhaEditFieldSx}
            />
          </Box>
            </PlanilhaEditSection>
          </Box>
        </PlanilhaLinhaEditDialog>

        <ConmedEscolherAbaModal
          open={sheetPicker.open}
          sheetNames={sheetPicker.sheets.map((s) => s.nome)}
          fileName={sheetPicker.fileName}
          initialSheetIndex={sheetPicker.initialSheetIndex}
          description={
            sheetPicker.fileName
              ? `O arquivo “${sheetPicker.fileName}” tem várias abas. Escolha qual aba deseja importar.`
              : 'O arquivo tem várias abas. Escolha qual aba deseja importar.'
          }
          onCancel={() =>
            setSheetPicker({ open: false, fileName: '', sheets: [], initialSheetIndex: 0 })
          }
          onConfirm={handleConfirmSheet}
        />
        <MedicamentoAbasExplicacaoModal
          open={explicacaoOpen}
          onClose={() => setExplicacaoOpen(false)}
        />
        <ImhDataObrigatoriaModal
          open={dataAvisoOpen}
          onClose={() => setDataAvisoOpen(false)}
        />
        <ImhEstoqueInsuficienteModal
          open={estoqueInsuficiente.open}
          medicamento={estoqueInsuficiente.medicamento}
          lote={estoqueInsuficiente.lote}
          estoqueAtual={estoqueInsuficiente.estoqueAtual}
          qtdBaixa={estoqueInsuficiente.qtdBaixa}
          estoqueApos={estoqueInsuficiente.estoqueApos}
          onCancel={handleCancelarEstoqueInsuficiente}
          onConfirm={handleConfirmarEstoqueInsuficiente}
        />
        <Snackbar
          open={importFeedback.open}
          autoHideDuration={5000}
          onClose={() => setImportFeedback((prev) => ({ ...prev, open: false }))}
          anchorOrigin={{ vertical: 'bottom', horizontal: 'center' }}
        >
          <Alert
            severity={importFeedback.severity}
            variant="filled"
            onClose={() => setImportFeedback((prev) => ({ ...prev, open: false }))}
          >
            {importFeedback.message}
          </Alert>
        </Snackbar>

        {duplicidadeModal}
        <EnvioProgressModal open={envioProgress.open} percent={envioProgress.percent} />
    </Box>
  )
}

function ImhDataObrigatoriaModal({
  open,
  onClose,
}: {
  open: boolean
  onClose: () => void
}) {
  return (
    <Dialog open={open} onClose={onClose} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ fontWeight: 700 }}>Data obrigatória</DialogTitle>
      <DialogContent>
        <Typography variant="body2" color="text.secondary">
          Preencha o campo DATA para adicionar ou salvar o lançamento no Modelo IHM — PME.
        </Typography>
      </DialogContent>
      <DialogActions sx={{ px: 2.5, pb: 2 }}>
        <Button variant="contained" onClick={onClose} sx={{ textTransform: 'none' }}>
          Entendi
        </Button>
      </DialogActions>
    </Dialog>
  )
}

function formatEstoqueNumero(n: number): string {
  return Number.isInteger(n) ? String(n) : String(n).replace('.', ',')
}

function ImhEstoqueInsuficienteModal({
  open,
  medicamento,
  lote,
  estoqueAtual,
  qtdBaixa,
  estoqueApos,
  onCancel,
  onConfirm,
}: {
  open: boolean
  medicamento: string
  lote: string
  estoqueAtual: number
  qtdBaixa: number
  estoqueApos: number
  onCancel: () => void
  onConfirm: (motivoNegativo: string) => void
}) {
  const [motivo, setMotivo] = useState('')
  const [erroMotivo, setErroMotivo] = useState('')

  useEffect(() => {
    if (!open) return
    setMotivo('')
    setErroMotivo('')
  }, [open])

  const handleConfirm = () => {
    if (!motivoEstoqueNegativoValido(motivo)) {
      setErroMotivo('Informe o motivo da autorização (mínimo 5 caracteres).')
      return
    }
    onConfirm(motivo.trim())
  }

  return (
    <Dialog open={open} onClose={onCancel} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ fontWeight: 700 }}>Estoque insuficiente</DialogTitle>
      <DialogContent sx={{ display: 'grid', gap: 1.25 }}>
        <Typography variant="body2" color="text.secondary">
          A quantidade lançada é maior que o estoque disponível. Para continuar, autorize o estoque
          negativo com motivo — o lançamento IMH e a baixa ficam registrados com o seu nome.
        </Typography>
        <Box>
          <Typography variant="subtitle2" sx={{ fontWeight: 700 }}>
            {medicamento || '—'}
          </Typography>
          {lote ? (
            <Typography variant="body2" color="text.secondary">
              Lote {lote}
            </Typography>
          ) : null}
        </Box>
        <Typography variant="body2">
          Estoque: {formatEstoqueNumero(estoqueAtual)} · Lançado:{' '}
          {formatEstoqueNumero(qtdBaixa)} · Após: {formatEstoqueNumero(estoqueApos)}
        </Typography>
        <TextField
          label="Motivo da autorização"
          value={motivo}
          onChange={(e) => {
            setMotivo(e.target.value)
            setErroMotivo('')
          }}
          fullWidth
          size="small"
          multiline
          minRows={2}
          placeholder="Ex.: dispensação emergencial autorizada pelo plantão"
          error={Boolean(erroMotivo)}
          helperText={erroMotivo || 'Obrigatório para estoque negativo (mín. 5 caracteres).'}
        />
      </DialogContent>
      <DialogActions sx={{ px: 2.5, pb: 2 }}>
        <Button onClick={onCancel} sx={{ textTransform: 'none' }}>
          Cancelar
        </Button>
        <Button
          variant="contained"
          color="error"
          onClick={handleConfirm}
          sx={{ textTransform: 'none' }}
        >
          Autorizar estoque negativo
        </Button>
      </DialogActions>
    </Dialog>
  )
}
