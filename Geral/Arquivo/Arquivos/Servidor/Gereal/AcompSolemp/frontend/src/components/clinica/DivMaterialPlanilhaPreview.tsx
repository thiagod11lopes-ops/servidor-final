import {
  DeleteOutlined as DeleteIcon,
  DescriptionOutlined as GerarDocIcon,
  EditOutlined as EditIcon,
  UploadFileOutlined as UploadFileIcon,
  Add as AddIcon,
} from '@mui/icons-material'
import {
  PlanilhaBoldToggle,
  usePlanilhaBoldPreference,
} from '@/components/clinica/PlanilhaBoldToggle'
import {
  Autocomplete,
  Box,
  Button,
  Checkbox,
  Chip,
  IconButton,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Tooltip,
  Typography,
} from '@mui/material'
import {
  useCallback,
  useDeferredValue,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { GerarDocumentoModal } from '@/components/clinica/GerarDocumentoModal'
import { PlanilhaDataFiltros } from '@/components/clinica/PlanilhaDataFiltros'
import { PlanilhaDesmarcarEnviadoModal } from '@/components/clinica/PlanilhaDesmarcarEnviadoModal'
import {
  PlanilhaExpandButton,
  PlanilhaFullscreenDialog,
  usePlanilhaExpand,
} from '@/components/clinica/PlanilhaExpandControls'
import { PlanilhaFitWidth } from '@/components/clinica/PlanilhaFitWidth'
import {
  PlanilhaActionsButtons,
  PlanilhaExpandedCellContent,
  planilhaActionsCellSx,
  usePlanilhaColunaHover,
} from '@/components/clinica/planilhaColunaHover'
import { PLANILHA_MODERNA } from '@/components/clinica/planilhaModernaTheme'
import { EXCEL_SHEET } from '@/components/clinica/spreadsheetExcelTheme'
import {
  DIV_MATERIAL_COLUNAS,
  sortDivMaterialLinhas,
  type DivMaterialLinha,
} from '@/utils/divMaterialForm'
import { downloadGerarDocumento } from '@/utils/gerarDocumentoTabela'
import { formatValorBrasileiro, parseValorBrasileiro } from '@/utils/consumoMaterialOds'
import { labelSolempExibicao } from '@/utils/solemp'
import {
  linhaPassaNoFiltroData,
  type PlanilhaDataFiltro,
} from '@/utils/planilhaDataFiltro'
import { rolarPlanilhaParaDataRecente } from '@/utils/planilhaRolarDataRecente'
import { wrapTextGramatical } from '@/utils/textWrapGramatical'
import '@/components/clinica/spreadsheet-excel.css'
import { BarraPlanilhaUnificada } from '@/components/clinica/BarraPlanilhaUnificada'

/** Colunas que quebram linha após N caracteres (limites de palavra). */
const DIV_MAT_WRAP_COL_KEYS = new Set(['descricaoMaterial', 'nomePaciente'])
/** Descrição do material: largura mínima e quebra a partir de 55 caracteres. */
const DIV_MAT_DESCRICAO_MIN_CHARS = 55
const DIV_MAT_WRAP_MAX_CHARS: Record<string, number> = {
  descricaoMaterial: DIV_MAT_DESCRICAO_MIN_CHARS,
  nomePaciente: 50,
}

function formatDivMatCellText(colKey: string, raw: string): string {
  const base = dash(raw)
  if (base === '—' || !DIV_MAT_WRAP_COL_KEYS.has(colKey)) return base
  return wrapTextGramatical(base, DIV_MAT_WRAP_MAX_CHARS[colKey] ?? 50)
}

const FORNECEDOR_TODOS = '__todos__'
/** Linhas renderizadas por vez (o restante entra ao rolar ou em "Mostrar mais"). */
const DIV_MAT_PAGE_SIZE = 100

interface DivMaterialPlanilhaPreviewProps {
  linhas: DivMaterialLinha[]
  editingLinhaId?: string | null
  selectedIds?: Set<string>
  onSelectedIdsChange?: (next: Set<string>) => void
  finalizedIds?: Set<string>
  /** Remove IDs da lista de já enviados (após confirmação no modal). */
  onRevertFinalizadoIds?: (ids: string[]) => void
  /** Linhas devolvidas (checkbox laranja) liberadas para reenvio. */
  devolvidosIds?: Set<string>
  importing?: boolean
  onImportClick?: () => void
  onAdicionarLinha?: () => void
  onEditLinha?: (linhaId: string) => void
  onDeleteLinha?: (linhaId: string) => void
  onExcluirPeriodo?: () => void
  dataFiltro: PlanilhaDataFiltro
  onDataFiltroChange: (next: PlanilhaDataFiltro) => void
  /** Busca geral nas células (controlada pelo pai, ao lado de Enviar planilha). */
  buscaGeral?: string
  /** Rótulo do cabeçalho da coluna de checklist (padrão: DM). */
  selecaoRotulo?: string
  /** Notifica o pai quando a planilha entra/sai do modo expandido. */
  onExpandedChange?: (expanded: boolean) => void
  /** Ao abrir Enviar, rola até a data mais recente. Muda o valor para repetir. */
  ancoraDataRecente?: string
  /** Visual limpo em Enviar e Planilhas. A auditoria mantém a grade Excel. */
  visualModerno?: boolean
  /** Ocupa a altura restante; só a tabela rola. */
  preencherAltura?: boolean
  /** Exibe a soma de toda a coluna Valor Total na planilha recebida. */
  mostrarValorTotal?: boolean
  /** Número da SOLEMP — exibido ao lado do valor total quando a Solemp já foi confeccionada. */
  solempNumero?: string | null
  /** Número da nota fiscal — exibido ao lado do valor total quando informado. */
  notaFiscalNumero?: string | null
}

function dash(value: string): string {
  const trimmed = value.trim()
  return trimmed || '—'
}

function fornecedoresDisponiveis(linhas: DivMaterialLinha[]): string[] {
  const set = new Set<string>()
  for (const linha of linhas) {
    const nome = linha.fornecedor.trim()
    if (nome) set.add(nome)
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'pt-BR'))
}

function linhaContemBusca(linha: DivMaterialLinha, query: string): boolean {
  const q = query.trim().toLowerCase()
  if (!q) return true
  return DIV_MATERIAL_COLUNAS.some((col) =>
    String(linha[col.key] ?? '')
      .toLowerCase()
      .includes(q),
  )
}

/** Destaca trechos da busca em negrito (case-insensitive). */
function highlightBusca(text: string, query: string): ReactNode {
  const q = query.trim()
  if (!q || text === '—') return text
  const lower = text.toLowerCase()
  const qLower = q.toLowerCase()
  const parts: ReactNode[] = []
  let start = 0
  let idx = lower.indexOf(qLower, start)
  let key = 0
  while (idx !== -1) {
    if (idx > start) parts.push(text.slice(start, idx))
    parts.push(
      <Box
        component="strong"
        key={`m-${key++}`}
        sx={{ fontWeight: 800, color: 'inherit' }}
      >
        {text.slice(idx, idx + q.length)}
      </Box>,
    )
    start = idx + q.length
    idx = lower.indexOf(qLower, start)
  }
  if (start < text.length) parts.push(text.slice(start))
  return parts.length > 0 ? <>{parts}</> : text
}

const excelCellSx = {
  border: EXCEL_SHEET.border,
  fontFamily: EXCEL_SHEET.fontFamily,
  fontSize: EXCEL_SHEET.fontSize,
  fontWeight: EXCEL_SHEET.fontWeight,
  py: 0.75,
  px: 1,
  color: EXCEL_SHEET.text,
  bgcolor: EXCEL_SHEET.cellBg,
  textAlign: 'center' as const,
  verticalAlign: 'middle' as const,
  whiteSpace: 'nowrap' as const,
} as const

/** Viewport: no máximo 12 linhas de dados + cabeçalho (rolagem vertical/horizontal na base). */
const DIV_MAT_VISIBLE_BODY_ROWS = 12
const DIV_MAT_HEADER_HEIGHT_PX = 44
const DIV_MAT_ROW_HEIGHT_PX = 40
const DIV_MAT_GRID_PAD_PX = 24
const DIV_MAT_VIEWPORT_MAX_HEIGHT_PX =
  DIV_MAT_HEADER_HEIGHT_PX +
  DIV_MAT_VISIBLE_BODY_ROWS * DIV_MAT_ROW_HEIGHT_PX +
  DIV_MAT_GRID_PAD_PX

const excelHeaderSx = {
  ...excelCellSx,
  bgcolor: EXCEL_SHEET.headerBg,
  fontWeight: EXCEL_SHEET.fontWeightBold,
  color: EXCEL_SHEET.mutedText,
  position: 'sticky' as const,
  top: 0,
  zIndex: 4,
  // Fundo opaco para o corpo não aparecer por baixo na rolagem.
  backgroundClip: 'padding-box',
  boxShadow: `inset 0 -1px 0 ${EXCEL_SHEET.borderColor}`,
} as const

const finalizedCheckboxSx = {
  color: EXCEL_SHEET.finalizedCheck,
  '&.Mui-checked': { color: EXCEL_SHEET.finalizedCheck },
  opacity: 0.55,
} as const

const devolvidoCheckboxSx = {
  color: EXCEL_SHEET.devolvidoCheck,
  '&.Mui-checked': { color: EXCEL_SHEET.devolvidoCheck },
} as const

const selectedCheckboxSx = {
  color: EXCEL_SHEET.selectedCheck,
  '&.Mui-checked': { color: EXCEL_SHEET.selectedCheck },
} as const

export function DivMaterialPlanilhaPreview({
  linhas,
  editingLinhaId = null,
  selectedIds,
  onSelectedIdsChange,
  finalizedIds,
  onRevertFinalizadoIds,
  devolvidosIds,
  importing = false,
  onImportClick,
  onAdicionarLinha,
  onEditLinha,
  onDeleteLinha,
  onExcluirPeriodo,
  dataFiltro,
  onDataFiltroChange,
  buscaGeral = '',
  selecaoRotulo = 'DM',
  onExpandedChange,
  ancoraDataRecente,
  visualModerno = false,
  preencherAltura = false,
  mostrarValorTotal = false,
  solempNumero = null,
  notaFiscalNumero = null,
}: DivMaterialPlanilhaPreviewProps) {
  const solempExibicao = labelSolempExibicao(solempNumero)
  const valorTotalGeral = useMemo(
    () =>
      mostrarValorTotal
        ? linhas.reduce(
            (soma, linha) =>
              soma + Math.round(parseValorBrasileiro(String(linha.valorTotal ?? '')) * 100),
            0,
          ) / 100
        : 0,
    [linhas, mostrarValorTotal],
  )
  const cellSx = visualModerno ? PLANILHA_MODERNA.cellSx : excelCellSx
  const headerSx = visualModerno ? PLANILHA_MODERNA.headerSx : excelHeaderSx
  const selectBg = visualModerno ? PLANILHA_MODERNA.selectBg : EXCEL_SHEET.selectHeaderBg
  const hoverBg = visualModerno ? PLANILHA_MODERNA.hoverBg : EXCEL_SHEET.hoverBg
  const frameBorder = visualModerno ? PLANILHA_MODERNA.border : EXCEL_SHEET.border
  const sheetLine = visualModerno ? `1px solid ${PLANILHA_MODERNA.headerLine}` : EXCEL_SHEET.border
  const viewportMaxHeight = visualModerno
    ? PLANILHA_MODERNA.headerHeightPx +
      DIV_MAT_VISIBLE_BODY_ROWS * PLANILHA_MODERNA.rowHeightPx +
      DIV_MAT_GRID_PAD_PX
    : DIV_MAT_VIEWPORT_MAX_HEIGHT_PX
  const [gerarOpen, setGerarOpen] = useState(false)
  const [pendingRevertIds, setPendingRevertIds] = useState<string[] | null>(null)
  const [filtroFornecedor, setFiltroFornecedor] = useState(FORNECEDOR_TODOS)
  const { boldEnabled, toggleBold } = usePlanilhaBoldPreference()
  const { expanded, setExpanded } = usePlanilhaExpand()
  const tableRef = useRef<HTMLTableElement | null>(null)
  const scrollContainerRef = useRef<HTMLDivElement | null>(null)

  useEffect(() => {
    onExpandedChange?.(expanded)
  }, [expanded, onExpandedChange])

  const datas = useMemo(() => linhas.map((l) => l.dataProcedimento), [linhas])
  const fornecedoresOptions = useMemo(() => fornecedoresDisponiveis(linhas), [linhas])
  const filtroFornecedorAtivo = useMemo(
    () =>
      filtroFornecedor === FORNECEDOR_TODOS ||
      fornecedoresOptions.includes(filtroFornecedor)
        ? filtroFornecedor
        : FORNECEDOR_TODOS,
    [filtroFornecedor, fornecedoresOptions],
  )
  // Busca adiada: a digitação (campo do pai) tem prioridade e a grade filtra em segundo plano.
  const buscaTrim = useDeferredValue(buscaGeral).trim()
  const linhasFiltradas = useMemo(
    () =>
      sortDivMaterialLinhas(linhas).filter((linha) => {
        if (!linhaPassaNoFiltroData(linha.dataProcedimento, dataFiltro)) return false
        if (
          filtroFornecedorAtivo !== FORNECEDOR_TODOS &&
          linha.fornecedor.trim() !== filtroFornecedorAtivo
        ) {
          return false
        }
        if (!linhaContemBusca(linha, buscaTrim)) return false
        return true
      }),
    [linhas, dataFiltro, filtroFornecedorAtivo, buscaTrim],
  )
  /** Em edição: linha ativa sobe para o topo (ordem só visual). */
  const linhasExibidas = useMemo(() => {
    if (!editingLinhaId) return linhasFiltradas
    const ativa = linhasFiltradas.find((l) => l.id === editingLinhaId)
    if (!ativa) return linhasFiltradas
    return [ativa, ...linhasFiltradas.filter((l) => l.id !== editingLinhaId)]
  }, [linhasFiltradas, editingLinhaId])

  // Paginação incremental: só `visibleCount` linhas são montadas (a planilha grande não trava).
  const filtroKey = `${buscaTrim}|${filtroFornecedorAtivo}|${JSON.stringify(dataFiltro)}`
  const [pagina, setPagina] = useState({ key: filtroKey, count: DIV_MAT_PAGE_SIZE })
  const visibleCount = pagina.key === filtroKey ? pagina.count : DIV_MAT_PAGE_SIZE
  const linhasVisiveis = useMemo(
    () => (linhasExibidas.length > visibleCount ? linhasExibidas.slice(0, visibleCount) : linhasExibidas),
    [linhasExibidas, visibleCount],
  )
  const restantes = linhasExibidas.length - linhasVisiveis.length
  const mostrarMais = useCallback(
    () => setPagina({ key: filtroKey, count: visibleCount + DIV_MAT_PAGE_SIZE }),
    [filtroKey, visibleCount],
  )
  const sentinelRef = useRef<HTMLTableRowElement | null>(null)
  useEffect(() => {
    const el = sentinelRef.current
    if (!el || restantes <= 0 || typeof IntersectionObserver === 'undefined') return
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) mostrarMais()
      },
      { root: scrollContainerRef.current, rootMargin: '240px' },
    )
    observer.observe(el)
    return () => observer.disconnect()
  }, [restantes, mostrarMais])

  useEffect(() => {
    if (!expanded || !editingLinhaId) return
    const scrollRoot = scrollContainerRef.current
    if (!scrollRoot) return
    const run = () => {
      scrollRoot.scrollTo({ top: 0, behavior: 'smooth' })
      const row = scrollRoot.querySelector(
        `[data-planilha-linha-id="${editingLinhaId}"]`,
      ) as HTMLElement | null
      row?.scrollIntoView({ block: 'start', behavior: 'smooth', inline: 'nearest' })
    }
    // Aguarda reordenação + padding do modal dockado
    requestAnimationFrame(() => requestAnimationFrame(run))
    const t = window.setTimeout(run, 80)
    return () => window.clearTimeout(t)
  }, [expanded, editingLinhaId, linhasExibidas])

  const ancoraFeitaRef = useRef<string | null>(null)
  useEffect(() => {
    if (!ancoraDataRecente || editingLinhaId || linhasFiltradas.length === 0) return
    if (ancoraFeitaRef.current === ancoraDataRecente) return
    const run = () => {
      rolarPlanilhaParaDataRecente(scrollContainerRef.current)
      ancoraFeitaRef.current = ancoraDataRecente
    }
    requestAnimationFrame(() => requestAnimationFrame(run))
    const t = window.setTimeout(run, 120)
    return () => window.clearTimeout(t)
  }, [ancoraDataRecente, editingLinhaId, linhasFiltradas.length])

  const cellTextsByKey = useMemo(() => {
    const map: Record<string, string[]> = {}
    for (const col of DIV_MATERIAL_COLUNAS) {
      map[col.key] = linhasExibidas.map((linha) =>
        formatDivMatCellText(col.key, String(linha[col.key] ?? '')),
      )
    }
    return map
  }, [linhasExibidas])

  const selectionEnabled = Boolean(onSelectedIdsChange)
  /** Editar e excluir só depois de Editar planilha. */
  const editEnabled = Boolean(expanded && onEditLinha)
  const deleteEnabled = Boolean(expanded && onDeleteLinha)
  const actionsEnabled = editEnabled || deleteEnabled
  const isEditingMode = Boolean(editingLinhaId)
  const cellFontSize = expanded
    ? '10px'
    : visualModerno
      ? PLANILHA_MODERNA.cellSx.fontSize
      : EXCEL_SHEET.fontSize
  const cellFontWeight =
    expanded && boldEnabled ? EXCEL_SHEET.fontWeightBold : EXCEL_SHEET.fontWeight
  const {
    resolveColWidth,
    resolveColMinWidth,
    isColHovered,
    colHoverHandlers,
    selectionWidth,
    actionsWidth,
  } = usePlanilhaColunaHover(DIV_MATERIAL_COLUNAS, {
    selectionEnabled,
    actionsEnabled,
    descricaoKey: 'descricaoMaterial',
    minCharsByKey: { descricaoMaterial: DIV_MAT_DESCRICAO_MIN_CHARS },
    cellTextsByKey,
    tableRef,
    fontSizePx: expanded ? 10 : 11,
    fontWeight: cellFontWeight,
  })
  const selection = selectedIds ?? new Set<string>()
  const finalized = finalizedIds ?? new Set<string>()
  const devolvidos = devolvidosIds ?? new Set<string>()
  const selecionaveis = linhasFiltradas.filter((l) => !finalized.has(l.id))
  const allSelected =
    selecionaveis.length > 0 && selecionaveis.every((l) => selection.has(l.id))
  const someSelected = selecionaveis.some((l) => selection.has(l.id))
  const visible = linhas.length > 0
  const colCount =
    DIV_MATERIAL_COLUNAS.length + (selectionEnabled ? 1 : 0) + (actionsEnabled ? 1 : 0)
  const dimmedSx = {
    opacity: 0.28,
    transition: 'opacity 160ms ease',
    pointerEvents: 'none' as const,
  }

  const toggleAll = (checked: boolean) => {
    if (!onSelectedIdsChange) return
    const next = new Set(selection)
    for (const linha of selecionaveis) {
      if (checked) next.add(linha.id)
      else next.delete(linha.id)
    }
    onSelectedIdsChange(next)
  }

  const confirmRevertFinalizado = () => {
    if (!pendingRevertIds?.length) {
      setPendingRevertIds(null)
      return
    }
    onRevertFinalizadoIds?.(pendingRevertIds)
    if (onSelectedIdsChange) {
      const next = new Set(selection)
      for (const id of pendingRevertIds) next.delete(id)
      onSelectedIdsChange(next)
    }
    setPendingRevertIds(null)
  }

  const toggleOne = (linhaId: string, checked: boolean) => {
    if (!onSelectedIdsChange) return
    if (finalized.has(linhaId)) {
      if (checked) return
      if (!onRevertFinalizadoIds) return
      setPendingRevertIds([linhaId])
      return
    }
    const next = new Set(selection)
    if (checked) next.add(linhaId)
    else next.delete(linhaId)
    onSelectedIdsChange(next)
  }

  const sheet = (
      <Paper
        elevation={0}
        className={expanded ? 'excel-sheet excel-sheet-expanded' : 'excel-sheet'}
        sx={{
          borderRadius: expanded ? 0 : 2,
          overflow: 'hidden',
          border: `1px solid ${EXCEL_SHEET.toolbarBorder}`,
          boxShadow:
            expanded || !visible
              ? 'none'
              : '0 12px 40px rgba(15, 23, 42, 0.08), 0 2px 8px rgba(15, 23, 42, 0.04)',
          bgcolor: EXCEL_SHEET.sheetBg,
          ...(expanded || preencherAltura
            ? {
                flex: 1,
                height: '100%',
                width: '100%',
                maxWidth: '100%',
                minHeight: 0,
                minWidth: 0,
                display: 'flex',
                flexDirection: 'column',
                boxSizing: 'border-box',
              }
            : {}),
        }}
      >
        <BarraPlanilhaUnificada titulo="Div. Material" sx={{ position: 'sticky', top: 0, zIndex: 6, ...(isEditingMode ? dimmedSx : { transition: 'opacity 160ms ease' }) }}>
          <Chip
            size="small"
            variant="outlined"
            label={`${linhasFiltradas.length} registro(s)`}
            sx={{ height: 22, fontWeight: 600 }}
          />
          {mostrarValorTotal && solempExibicao ? (
            <Chip
              size="small"
              variant="outlined"
              label={solempExibicao}
              title="Número da SOLEMP"
              sx={{ height: 22, fontWeight: 600 }}
            />
          ) : null}
          {mostrarValorTotal && notaFiscalNumero?.trim() ? (
            <Chip
              size="small"
              variant="outlined"
              label={`NF ${notaFiscalNumero.trim()}`}
              title="Número da nota fiscal"
              sx={{ height: 22, fontWeight: 600 }}
            />
          ) : null}
          {mostrarValorTotal ? (
            <Chip
              size="small"
              variant="outlined"
              label={`Valor Total da Solemp ${formatValorBrasileiro(valorTotalGeral)}`}
              title="Soma de toda a coluna Valor Total da planilha recebida"
              sx={{ height: 22, fontWeight: 700 }}
            />
          ) : null}
          {selectionEnabled && selection.size > 0 ? (
            <Chip
              size="small"
              variant="outlined"
              label={`${selection.size} marcado(s)`}
              sx={{ height: 22, fontWeight: 600, borderColor: EXCEL_SHEET.selectedCheck }}
            />
          ) : null}

          <PlanilhaDataFiltros
            idPrefix="div-mat-prev"
            value={dataFiltro}
            onChange={onDataFiltroChange}
            datas={datas}
          />

          <Autocomplete
            size="small"
            sx={{ minWidth: 140, maxWidth: 220 }}
            options={[FORNECEDOR_TODOS, ...fornecedoresOptions]}
            value={filtroFornecedorAtivo}
            onChange={(_, next) => {
              setFiltroFornecedor(next ?? FORNECEDOR_TODOS)
            }}
            getOptionLabel={(option) =>
              option === FORNECEDOR_TODOS ? 'Todos' : option
            }
            isOptionEqualToValue={(option, selected) => option === selected}
            renderInput={(params) => (
              <TextField
                {...params}
                label="Fornecedor"
                placeholder="Todos"
                sx={{
                  '& .MuiInputBase-root': { height: 28, fontSize: '0.75rem' },
                  '& .MuiInputLabel-root': { fontSize: '0.75rem' },
                }}
              />
            )}
          />

          {expanded ? (
            <PlanilhaBoldToggle enabled={boldEnabled} onToggle={toggleBold} />
          ) : null}

          {onImportClick ? (
            <Button
              size="small"
              variant="outlined"
              startIcon={<UploadFileIcon sx={{ fontSize: 16 }} />}
              onClick={onImportClick}
              disabled={importing}
              sx={{
                ml: 0.5,
                height: 28,
                textTransform: 'none',
                fontWeight: 700,
                fontSize: 12,
                borderColor: EXCEL_SHEET.selectedCheck,
                color: EXCEL_SHEET.selectedCheck,
                bgcolor: '#fff',
                '&:hover': {
                  borderColor: EXCEL_SHEET.selectedCheck,
                  bgcolor: '#e8f5e9',
                },
              }}
            >
              {importing ? 'Importando…' : 'Importar planilha'}
            </Button>
          ) : null}
          {onAdicionarLinha ? (
            <Button
              size="small"
              variant="contained"
              startIcon={<AddIcon sx={{ fontSize: 16 }} />}
              onClick={onAdicionarLinha}
              sx={{
                ml: 0.5,
                height: 28,
                textTransform: 'none',
                fontWeight: 700,
                fontSize: 12,
              }}
            >
              Adicionar lançamento
            </Button>
          ) : null}
          <Tooltip title="Gerar documento">
            <span>
              <IconButton
                size="small"
                aria-label="Gerar documento"
                onClick={() => setGerarOpen(true)}
                disabled={linhasFiltradas.length === 0}
                sx={{
                  ml: 0.5,
                  width: 28,
                  height: 28,
                  borderRadius: 1.25,
                  color: EXCEL_SHEET.mutedText,
                  '&:hover': { bgcolor: 'rgba(15,23,42,0.06)', color: EXCEL_SHEET.text },
                }}
              >
                <GerarDocIcon sx={{ fontSize: 18 }} />
              </IconButton>
            </span>
          </Tooltip>

          <Box
            sx={{
              ml: 'auto',
              display: 'flex',
              alignItems: 'center',
              gap: 0.25,
              flexShrink: 0,
            }}
          >
            <PlanilhaExpandButton
              expanded={expanded}
              onToggle={() => setExpanded((v) => !v)}
              labelExpand={onEditLinha ? 'Editar Planilha Div. Material' : 'Expandir Planilha'}
              somenteLeitura={!onEditLinha}
              labelCollapse="Recolher planilha Div. Material"
            />
            {expanded && onExcluirPeriodo ? (
              <IconButton
                size="small"
                color="error"
                aria-label="Apagar lançamentos Div. Material do período"
                disabled={linhas.length === 0}
                onClick={onExcluirPeriodo}
              >
                <DeleteIcon fontSize="small" />
              </IconButton>
            ) : null}
          </Box>
        </BarraPlanilhaUnificada>

        {!visible ? (
          <Box sx={{ px: 2.5, py: 4, textAlign: 'center', opacity: 0.55, flex: 1 }}>
            <Typography variant="body2" color="text.secondary">
              Importe o MODELO ou adicione lançamentos no formulário à esquerda para ver a planilha.
            </Typography>
          </Box>
        ) : (
          <Box
            className={visualModerno ? 'excel-sheet-grid planilha-moderna' : 'excel-sheet-grid'}
            sx={{
              p: expanded ? 0 : 1.5,
              borderTop: sheetLine,
              width: '100%',
              maxWidth: '100%',
              minWidth: 0,
              // Em Enviar/Planilhas a área restante rola; em tela cheia usa toda a página.
              maxHeight: expanded || preencherAltura ? 'none' : viewportMaxHeight,
              flex: expanded || preencherAltura ? 1 : undefined,
              minHeight: 0,
              // Rolagem só no PlanilhaFitWidth (âncora do sticky header).
              overflow: 'hidden',
              display: 'flex',
              flexDirection: 'column',
              boxSizing: 'border-box',
            }}
          >
            <PlanilhaFitWidth
              enabled
              fillHeight
              cellFontSize={cellFontSize}
              cellFontWeight={cellFontWeight}
              nowrapBody
              scrollRef={scrollContainerRef}
              bottomPad={expanded && editingLinhaId ? '70vh' : undefined}
              remountKey={`${linhasFiltradas.length}-${selectionEnabled ? 1 : 0}-${actionsEnabled ? 1 : 0}`}
            >
            <Box
              sx={{
                width: '100%',
                maxWidth: '100%',
                minWidth: 0,
                border: frameBorder,
                borderRadius: expanded ? 0 : visualModerno ? 2 : 1,
                bgcolor: EXCEL_SHEET.sheetBg,
                boxSizing: 'border-box',
              }}
            >
              <Table
                ref={tableRef}
                size="small"
                stickyHeader
                sx={{
                  width: '100%',
                  maxWidth: '100%',
                  minWidth: 0,
                  tableLayout: 'fixed',
                  borderCollapse: 'separate',
                  borderSpacing: 0,
                  '& .MuiTableCell-root': {
                    boxSizing: 'border-box',
                    minWidth: '0 !important',
                    px: visualModerno ? 1 : 0.5,
                    py: visualModerno ? 1 : 0.5,
                    fontSize: cellFontSize,
                    fontWeight: cellFontWeight,
                    ...(visualModerno
                      ? { fontFamily: PLANILHA_MODERNA.fontFamily }
                      : null),
                  },
                  '& thead .MuiTableCell-root': {
                    whiteSpace: 'normal',
                    wordBreak: 'break-word',
                    overflowWrap: 'anywhere',
                    position: 'sticky',
                    top: 0,
                    zIndex: 4,
                    ...(visualModerno
                      ? {
                          py: 1.25,
                          fontWeight: 700,
                          letterSpacing: '0.04em',
                          color: PLANILHA_MODERNA.headerText,
                          bgcolor: PLANILHA_MODERNA.headerBg,
                        }
                      : null),
                  },
                  '& tbody .MuiTableCell-root:not(.excel-planilha-actions-col):not(.excel-planilha-wrap-col)':
                    {
                      whiteSpace: 'nowrap',
                      wordBreak: 'normal',
                      overflowWrap: 'normal',
                      textOverflow: 'ellipsis',
                    },
                }}
              >
                <TableHead sx={isEditingMode ? dimmedSx : undefined}>
                  <TableRow>
                    {selectionEnabled ? (
                      <TableCell
                        sx={{
                          ...headerSx,
                          bgcolor: visualModerno ? PLANILHA_MODERNA.headerBg : selectBg,
                          width: selectionWidth,
                          minWidth: 0,
                          textAlign: 'center',
                          px: 0.5,
                          whiteSpace: 'normal',
                        }}
                      >
                        <Box
                          sx={{
                            display: 'flex',
                            flexDirection: 'column',
                            alignItems: 'center',
                            gap: 0.25,
                          }}
                        >
                          <Typography
                            component="span"
                            sx={{
                              fontWeight: 700,
                              lineHeight: 1,
                              fontSize: '10px',
                              color: visualModerno ? PLANILHA_MODERNA.headerText : EXCEL_SHEET.text,
                              letterSpacing: 0.4,
                            }}
                          >
                            {selecaoRotulo}
                          </Typography>
                          <Checkbox
                            size="small"
                            checked={allSelected}
                            indeterminate={someSelected && !allSelected}
                            disabled={selecionaveis.length === 0}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(_, checked) => toggleAll(checked)}
                            sx={{ p: 0, ...selectedCheckboxSx }}
                          />
                        </Box>
                      </TableCell>
                    ) : null}
                    {DIV_MATERIAL_COLUNAS.map((col) => {
                      const colWidth = resolveColWidth(col.key)
                      const colMinWidth = resolveColMinWidth(col.key)
                      return (
                        <TableCell
                          key={col.key}
                          data-col-key={col.key}
                          sx={{
                            ...headerSx,
                            width: colWidth,
                            minWidth: colMinWidth || 0,
                            fontSize: cellFontSize,
                            whiteSpace: 'normal',
                            lineHeight: 1.2,
                            transition: 'width 160ms ease',
                          }}
                        >
                          {col.label}
                        </TableCell>
                      )
                    })}
                    {actionsEnabled ? (
                      <TableCell
                        className="excel-planilha-actions-col"
                        sx={{
                          ...headerSx,
                          ...planilhaActionsCellSx,
                          width: actionsWidth,
                          fontSize: cellFontSize,
                        }}
                      >
                        AÇÕES
                      </TableCell>
                    ) : null}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {linhasExibidas.length === 0 ? (
                    <TableRow>
                      <TableCell colSpan={colCount} sx={{ ...cellSx, color: EXCEL_SHEET.mutedText }}>
                        {buscaTrim || filtroFornecedorAtivo !== FORNECEDOR_TODOS
                          ? 'Nenhum registro corresponde aos filtros aplicados.'
                          : 'Nenhum registro no período filtrado.'}
                      </TableCell>
                    </TableRow>
                  ) : (
                    linhasVisiveis.map((linha, index) => {
                      const editing = editingLinhaId === linha.id
                      const finalizado = finalized.has(linha.id)
                      const devolvido = !finalizado && devolvidos.has(linha.id)
                      const checked = finalizado || selection.has(linha.id)
                      return (
                        <TableRow
                          key={linha.id}
                          data-planilha-linha-id={linha.id}
                          sx={{
                            bgcolor: editing
                              ? EXCEL_SHEET.editingBg
                              : selection.has(linha.id)
                                ? visualModerno
                                  ? PLANILHA_MODERNA.selectedBg
                                  : EXCEL_SHEET.selectedBg
                                : undefined,
                            position: editing ? 'relative' : undefined,
                            zIndex: editing ? 5 : undefined,
                            isolation: editing ? 'isolate' : undefined,
                            outline: editing ? `2px solid ${EXCEL_SHEET.selectedCheck}` : undefined,
                            outlineOffset: editing ? -2 : undefined,
                            boxShadow: editing
                              ? `0 0 0 1px ${EXCEL_SHEET.selectedCheck}, 0 4px 16px rgba(15,23,42,0.18)`
                              : undefined,
                            opacity: editing ? 1 : isEditingMode ? 0.22 : 1,
                            filter: editing ? 'none' : isEditingMode ? 'saturate(0.35)' : undefined,
                            transition: 'opacity 160ms ease, filter 160ms ease',
                            pointerEvents: isEditingMode && !editing ? 'none' : undefined,
                            '& > .MuiTableCell-root': editing
                              ? {
                                  bgcolor: `${EXCEL_SHEET.editingBg} !important`,
                                  opacity: '1 !important',
                                }
                              : undefined,
                            '&:hover > .MuiTableCell-root': {
                              bgcolor: editing ? EXCEL_SHEET.editingBg : hoverBg,
                            },
                          }}
                        >
                          {selectionEnabled ? (
                            <TableCell
                              sx={{
                                ...cellSx,
                                bgcolor: editing
                                  ? EXCEL_SHEET.editingBg
                                  : selectBg,
                                textAlign: 'center',
                                px: 0.5,
                                width: selectionWidth,
                                minWidth: 0,
                              }}
                            >
                              <Checkbox
                                size="small"
                                className={
                                  finalizado
                                    ? 'excel-checkbox-finalizado'
                                    : devolvido
                                      ? 'excel-checkbox-devolvido'
                                      : undefined
                                }
                                checked={checked}
                                disabled={finalizado && !onRevertFinalizadoIds}
                                onClick={(e) => e.stopPropagation()}
                                onChange={(_, nextChecked) => toggleOne(linha.id, nextChecked)}
                                sx={{
                                  p: 0,
                                  ...(finalizado
                                    ? finalizedCheckboxSx
                                    : devolvido
                                      ? devolvidoCheckboxSx
                                      : selectedCheckboxSx),
                                }}
                              />
                            </TableCell>
                          ) : null}
                          {DIV_MATERIAL_COLUNAS.map((col) => {
                            const isDescricao = col.key === 'descricaoMaterial'
                            const allowWrap = DIV_MAT_WRAP_COL_KEYS.has(col.key)
                            const colWidth = resolveColWidth(col.key)
                            const colMinWidth = resolveColMinWidth(col.key)
                            const text = formatDivMatCellText(
                              col.key,
                              String(linha[col.key] ?? ''),
                            )
                            const hovered = isColHovered(col.key)
                            return (
                              <TableCell
                                key={col.key}
                                data-col-key={col.key}
                                className={allowWrap ? 'excel-planilha-wrap-col' : undefined}
                                {...colHoverHandlers(col.key)}
                                sx={{
                                  ...cellSx,
                                  width: colWidth,
                                  minWidth: colMinWidth || (hovered ? colWidth : 0),
                                  fontSize: cellFontSize,
                                  fontWeight: cellFontWeight,
                                  verticalAlign: 'middle',
                                  textAlign: isDescricao || allowWrap ? 'left' : 'center',
                                  transition: 'width 160ms ease',
                                  cursor: 'pointer',
                                  userSelect: 'none',
                                  overflow: 'hidden',
                                  ...(allowWrap
                                    ? {
                                        whiteSpace: 'pre-line',
                                        wordBreak: 'normal',
                                        overflowWrap: 'normal',
                                        textOverflow: 'clip',
                                      }
                                    : {
                                        whiteSpace: 'nowrap',
                                        wordBreak: 'normal',
                                        overflowWrap: 'normal',
                                        textOverflow: hovered ? 'clip' : 'ellipsis',
                                      }),
                                }}
                              >
                                <PlanilhaExpandedCellContent
                                  showFull={hovered}
                                  allowWrap={allowWrap}
                                >
                                  {buscaTrim ? highlightBusca(text, buscaTrim) : text}
                                </PlanilhaExpandedCellContent>
                              </TableCell>
                            )
                          })}
                          {actionsEnabled ? (
                            <TableCell
                              className="excel-planilha-actions-col"
                              sx={{
                                ...cellSx,
                                ...planilhaActionsCellSx,
                                width: actionsWidth,
                                fontSize: cellFontSize,
                                fontWeight: cellFontWeight,
                                position: 'relative',
                                zIndex: 3,
                                pointerEvents: 'auto',
                              }}
                            >
                              <PlanilhaActionsButtons>
                                {editEnabled ? (
                                  <IconButton
                                    size="small"
                                    aria-label={`Editar linha Div. Material ${index + 1}`}
                                    onClick={(event) => {
                                      event.stopPropagation()
                                      onEditLinha?.(linha.id)
                                    }}
                                    sx={{ p: 0.25, pointerEvents: 'auto' }}
                                  >
                                    <EditIcon sx={{ fontSize: 16 }} />
                                  </IconButton>
                                ) : null}
                                {deleteEnabled ? (
                                  <IconButton
                                    size="small"
                                    color="error"
                                    aria-label={`Excluir linha Div. Material ${index + 1}`}
                                    onClick={(event) => {
                                      event.stopPropagation()
                                      onDeleteLinha?.(linha.id)
                                    }}
                                    sx={{ p: 0.25, pointerEvents: 'auto' }}
                                  >
                                    <DeleteIcon sx={{ fontSize: 16 }} />
                                  </IconButton>
                                ) : null}
                              </PlanilhaActionsButtons>
                            </TableCell>
                          ) : null}
                        </TableRow>
                      )
                    })
                  )}
                  {restantes > 0 ? (
                    <TableRow ref={sentinelRef}>
                      <TableCell colSpan={colCount} sx={{ ...cellSx, py: 1 }}>
                        <Button size="small" onClick={mostrarMais} sx={{ textTransform: 'none' }}>
                          {`Exibindo ${linhasVisiveis.length} de ${linhasExibidas.length} — mostrar mais ${Math.min(restantes, DIV_MAT_PAGE_SIZE)}`}
                        </Button>
                      </TableCell>
                    </TableRow>
                  ) : null}
                </TableBody>
              </Table>
            </Box>
            </PlanilhaFitWidth>
          </Box>
        )}
      </Paper>
  )

  return (
    <Box
      sx={{
        opacity: visible ? 1 : 0.92,
        transform: expanded ? 'none' : visible ? 'translateY(0)' : 'translateY(4px)',
        transition: expanded ? undefined : 'opacity 280ms ease, transform 280ms ease',
        ...(preencherAltura && !expanded
          ? {
              flex: 1,
              minHeight: 0,
              height: '100%',
              display: 'flex',
              flexDirection: 'column',
            }
          : null),
      }}
    >
      {expanded ? (
        <PlanilhaFullscreenDialog open onClose={() => setExpanded(false)}>
          {sheet}
        </PlanilhaFullscreenDialog>
      ) : (
        sheet
      )}

      <GerarDocumentoModal
        open={gerarOpen}
        disabled={linhasFiltradas.length === 0}
        onClose={() => setGerarOpen(false)}
        onConfirm={async (formato) => {
          await downloadGerarDocumento(
            {
              titulo: 'Divisão de Material',
              fileBaseName: 'Div-Material',
              headers: DIV_MATERIAL_COLUNAS.map((c) => c.label),
              columnWidths: DIV_MATERIAL_COLUNAS.map((c) => c.width),
              rows: linhasFiltradas.map((linha) =>
                DIV_MATERIAL_COLUNAS.map((c) => String(linha[c.key] ?? '').trim()),
              ),
            },
            formato,
          )
        }}
      />

      <PlanilhaDesmarcarEnviadoModal
        open={Boolean(pendingRevertIds?.length)}
        onClose={() => setPendingRevertIds(null)}
        onConfirm={confirmRevertFinalizado}
      />
    </Box>
  )
}
