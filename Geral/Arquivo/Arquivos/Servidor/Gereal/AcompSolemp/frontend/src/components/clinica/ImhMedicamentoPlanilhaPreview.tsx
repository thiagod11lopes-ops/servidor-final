import { memo, useEffect, useMemo, useRef, useState } from 'react'
import {
  Add as AddIcon,
  DeleteOutlined as DeleteIcon,
  DescriptionOutlined as GerarDocIcon,
  EditOutlined as EditIcon,
  MenuBookOutlined as MenuBookIcon,
  Send as SendIcon,
  UploadFileOutlined as UploadFileIcon,
} from '@mui/icons-material'
import {
  Box,
  Button,
  Checkbox,
  Chip,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Paper,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Tooltip,
  Typography,
} from '@mui/material'
import type { ImhMedicamentoFormData, ImhMedicamentoLinha, ListaMedicamentosFormData } from '@/types'
import { EXCEL_SHEET } from '@/components/clinica/spreadsheetExcelTheme'
import { PLANILHA_MODERNA } from '@/components/clinica/planilhaModernaTheme'
import {
  PlanilhaExpandButton,
  PlanilhaFullscreenDialog,
  usePlanilhaExpand,
} from '@/components/clinica/PlanilhaExpandControls'
import {
  PlanilhaBoldToggle,
  usePlanilhaBoldPreference,
} from '@/components/clinica/PlanilhaBoldToggle'
import { PlanilhaFitWidth } from '@/components/clinica/PlanilhaFitWidth'
import {
  PlanilhaActionsButtons,
  planilhaActionsCellSx,
} from '@/components/clinica/planilhaColunaHover'
import { GerarDocumentoModal } from '@/components/clinica/GerarDocumentoModal'
import { PlanilhaDesmarcarEnviadoModal } from '@/components/clinica/PlanilhaDesmarcarEnviadoModal'
import {
  calcImhMedicamentoTotalGeral,
  imhMedicamentoHasPreviewContent,
  linhaImhMedicamentoHasContent,
} from '@/utils/imhMedicamentoForm'
import {
  chaveEstoqueImhLinha,
  getImhMedicamentoColunasEnvio,
  getImhMedicamentoColunasExibicao,
  resumoEstoqueImhColunas,
  valorCelulaImhExibicao,
  type ImhEstoqueResumoColunas,
} from '@/utils/imhMedicamentoEstoqueColunas'
import { downloadGerarDocumento } from '@/utils/gerarDocumentoTabela'
import { formatValorBrasileiro } from '@/utils/consumoMaterialOds'
import '@/components/clinica/spreadsheet-excel.css'
import { BarraPlanilhaUnificada } from '@/components/clinica/BarraPlanilhaUnificada'

interface ImhMedicamentoPlanilhaPreviewProps {
  value: ImhMedicamentoFormData
  editingLinhaId?: string | null
  importing?: boolean
  isEnviando?: boolean
  mesReferencia?: string
  emptyHint?: string
  selectedImhIds?: Set<string>
  onSelectedImhIdsChange?: (next: Set<string>) => void
  /** Remove IDs da lista de já enviados (após confirmação no modal). */
  onRevertFinalizadoIds?: (ids: string[]) => void
  onImportClick?: () => void
  onEnviarImh?: () => void
  onEditLinha?: (linhaId: string) => void
  onDeleteLinha?: (linhaId: string) => void
  /** Visualização sem checklist, envio, importação ou ações. */
  readOnly?: boolean
  /** Em readOnly: mostra só a coluna de checklist (Auditar / Indenizar) com este rótulo. */
  checklistRotulo?: string
  listaMedicamentos?: ListaMedicamentosFormData
  /** Todas as linhas IMH (sem filtro de dia) para totais mensais de saída. */
  todasLinhasImh?: ImhMedicamentoLinha[]
  filtroMes?: number
  filtroAno?: number
  filtroDia?: number
  diasOptions?: number[]
  anosOptions?: number[]
  mesesOpcoes?: ReadonlyArray<{ value: number; label: string }>
  onFiltroDiaChange?: (dia: number) => void
  onFiltroMesChange?: (mes: number) => void
  onFiltroAnoChange?: (ano: number) => void
  onAdicionarLinha?: () => void
  adicionarDisabled?: boolean
  onExplicacaoClick?: () => void
  preencherAltura?: boolean
  onExpandedChange?: (expanded: boolean) => void
}

function dash(value: string): string {
  const trimmed = value.trim()
  return trimmed || '—'
}

const cellSx = {
  border: EXCEL_SHEET.border,
  fontFamily: EXCEL_SHEET.fontFamily,
  fontSize: EXCEL_SHEET.fontSize,
  fontWeight: EXCEL_SHEET.fontWeight,
  py: 0.75,
  px: 1,
  color: EXCEL_SHEET.text,
  bgcolor: EXCEL_SHEET.cellBg,
  verticalAlign: 'middle' as const,
  whiteSpace: 'nowrap' as const,
} as const

const headerSx = PLANILHA_MODERNA.headerSx

const finalizedCheckboxSx = {
  color: EXCEL_SHEET.finalizedCheck,
  '&.Mui-checked': { color: EXCEL_SHEET.finalizedCheck },
  '&.Mui-disabled': { color: EXCEL_SHEET.finalizedCheck },
} as const

const devolvidoCheckboxSx = {
  color: EXCEL_SHEET.devolvidoCheck,
  '&.Mui-checked': { color: EXCEL_SHEET.devolvidoCheck },
} as const

const selectedCheckboxSx = {
  color: EXCEL_SHEET.selectedCheck,
  '&.Mui-checked': { color: EXCEL_SHEET.selectedCheck },
} as const

function ImhMedicamentoPlanilhaPreviewInner({
  value,
  editingLinhaId = null,
  importing = false,
  isEnviando = false,
  mesReferencia,
  emptyHint,
  selectedImhIds,
  onSelectedImhIdsChange,
  onRevertFinalizadoIds,
  onImportClick,
  onEnviarImh,
  onEditLinha,
  onDeleteLinha,
  readOnly = false,
  checklistRotulo,
  listaMedicamentos,
  todasLinhasImh,
  filtroMes,
  filtroAno,
  filtroDia = 0,
  diasOptions = [],
  anosOptions = [],
  mesesOpcoes = [],
  onFiltroDiaChange,
  onFiltroMesChange,
  onFiltroAnoChange,
  onAdicionarLinha,
  adicionarDisabled = false,
  onExplicacaoClick,
  preencherAltura = false,
  onExpandedChange,
}: ImhMedicamentoPlanilhaPreviewProps) {
  const [gerarOpen, setGerarOpen] = useState(false)
  const [pendingRevertIds, setPendingRevertIds] = useState<string[] | null>(null)
  const { boldEnabled, toggleBold } = usePlanilhaBoldPreference()
  const { expanded, setExpanded } = usePlanilhaExpand()
  const scrollContainerRef = useRef<HTMLDivElement | null>(null)
  const visible = imhMedicamentoHasPreviewContent(value)
  const total = calcImhMedicamentoTotalGeral(value)
  /** Mesma tipografia da IMH clínica: 10px expandida para caber todas as colunas no zoom ~90%. */
  const cellFontSize = expanded ? '10px' : EXCEL_SHEET.fontSize
  const headerFontSize = expanded ? '10px' : PLANILHA_MODERNA.cellSx.fontSize
  const cellFontWeight =
    expanded && boldEnabled ? EXCEL_SHEET.fontWeightBold : EXCEL_SHEET.fontWeight

  useEffect(() => {
    onExpandedChange?.(expanded)
  }, [expanded, onExpandedChange])
  const finalizedIds = useMemo(
    () => new Set(value.finalizedImhIds ?? []),
    [value.finalizedImhIds],
  )
  const devolvidosIds = useMemo(
    () => new Set(value.devolvidosImhIds ?? []),
    [value.devolvidosImhIds],
  )
  const selection = selectedImhIds ?? new Set<string>()
  const mesEstoque = filtroMes && filtroMes >= 1 && filtroMes <= 12 ? filtroMes : new Date().getMonth() + 1
  const anoEstoque = filtroAno && filtroAno > 2000 ? filtroAno : new Date().getFullYear()
  const colunas = useMemo(
    () => (readOnly ? getImhMedicamentoColunasEnvio() : getImhMedicamentoColunasExibicao(mesEstoque)),
    [readOnly, mesEstoque],
  )
  const linhasEstoqueBase = todasLinhasImh ?? value.linhas
  const resumoPorChave = useMemo(() => {
    const map = new Map<string, ImhEstoqueResumoColunas>()
    for (const linha of value.linhas) {
      const chave = chaveEstoqueImhLinha(linha)
      if (map.has(chave)) continue
      map.set(
        chave,
        resumoEstoqueImhColunas(linha, listaMedicamentos, linhasEstoqueBase, mesEstoque, anoEstoque),
      )
    }
    return map
  }, [value.linhas, listaMedicamentos, linhasEstoqueBase, mesEstoque, anoEstoque])
  const checklistReadOnly = Boolean(readOnly && onSelectedImhIdsChange)
  const showSelectionColumn = !readOnly || checklistReadOnly
  const colCount = colunas.length + (readOnly ? (checklistReadOnly ? 1 : 0) : 2)
  /** Editar só na planilha expandida; excluir permanece nos dois modos. */
  const editEnabled = Boolean(!readOnly && expanded && onEditLinha)
  const deleteEnabled = Boolean(!readOnly && onDeleteLinha)
  const actionsEnabled = editEnabled || deleteEnabled
  const isEditingMode = Boolean(editingLinhaId)
  const dimmedSx = {
    opacity: 0.22,
    filter: 'saturate(0.35)',
    pointerEvents: 'none' as const,
    transition: 'opacity 160ms ease, filter 160ms ease',
  }

  /** Em edição: linha ativa sobe para o topo (ordem só visual). */
  const linhasExibidas = useMemo(() => {
    if (!editingLinhaId) return value.linhas
    const ativa = value.linhas.find((l) => l.id === editingLinhaId)
    if (!ativa) return value.linhas
    return [ativa, ...value.linhas.filter((l) => l.id !== editingLinhaId)]
  }, [value.linhas, editingLinhaId])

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
    requestAnimationFrame(() => requestAnimationFrame(run))
    const t = window.setTimeout(run, 80)
    return () => window.clearTimeout(t)
  }, [expanded, editingLinhaId, linhasExibidas])

  const selecionaveis = useMemo(
    () =>
      value.linhas.filter(
        (linha) => linhaImhMedicamentoHasContent(linha) && !finalizedIds.has(linha.id),
      ),
    [value.linhas, finalizedIds],
  )

  const selectedCount = useMemo(
    () => selecionaveis.filter((linha) => selection.has(linha.id)).length,
    [selecionaveis, selection],
  )

  const allSelected =
    selecionaveis.length > 0 && selecionaveis.every((linha) => selection.has(linha.id))
  const someSelected = selecionaveis.some((linha) => selection.has(linha.id))

  const confirmRevertFinalizado = () => {
    if (!pendingRevertIds?.length) {
      setPendingRevertIds(null)
      return
    }
    onRevertFinalizadoIds?.(pendingRevertIds)
    if (onSelectedImhIdsChange) {
      const next = new Set(selection)
      for (const id of pendingRevertIds) next.delete(id)
      onSelectedImhIdsChange(next)
    }
    setPendingRevertIds(null)
  }

  const toggleRow = (linha: ImhMedicamentoLinha, checked: boolean) => {
    if (!onSelectedImhIdsChange) return
    if (finalizedIds.has(linha.id)) {
      if (checked) return
      if (!onRevertFinalizadoIds) return
      setPendingRevertIds([linha.id])
      return
    }
    const next = new Set(selection)
    if (checked) next.add(linha.id)
    else next.delete(linha.id)
    onSelectedImhIdsChange(next)
  }

  const toggleAll = (checked: boolean) => {
    if (!onSelectedImhIdsChange) return
    const next = new Set(selection)
    for (const linha of selecionaveis) {
      if (checked) next.add(linha.id)
      else next.delete(linha.id)
    }
    for (const id of finalizedIds) next.delete(id)
    onSelectedImhIdsChange(next)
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
            : null),
        }}
      >
        <BarraPlanilhaUnificada titulo="IMH Medicamento" sx={{ position: 'sticky', top: 0, zIndex: 6, ...(isEditingMode ? dimmedSx : { transition: 'opacity 160ms ease' }) }}>
          <Chip
            size="small"
            variant="outlined"
            label={`${value.linhas.length} lançamento(s)`}
            sx={{ height: 22, fontWeight: 600 }}
          />
          {!readOnly && selectedCount > 0 ? (
            <Chip
              size="small"
              variant="outlined"
              label={`${selectedCount} marcado(s)`}
              sx={{ height: 22, fontWeight: 600, borderColor: EXCEL_SHEET.selectedCheck }}
            />
          ) : null}
          {total > 0 ? (
            <Chip
              size="small"
              variant="outlined"
              label={`VALOR TOTAL ${formatValorBrasileiro(total)}`}
              sx={{ height: 22, fontWeight: 600 }}
            />
          ) : null}
          {mesReferencia === 'linhas devolvidas para correção' ? (
            <Chip
              size="small"
              variant="outlined"
              label={mesReferencia}
              sx={{ height: 22, fontWeight: 600 }}
            />
          ) : null}
          {!readOnly && onFiltroDiaChange && onFiltroMesChange && onFiltroAnoChange ? (
            <>
              <FormControl size="small" sx={{ minWidth: 72 }}>
                <InputLabel id="imh-med-filtro-dia-label" sx={{ fontSize: '0.75rem' }}>Dia</InputLabel>
                <Select
                  labelId="imh-med-filtro-dia-label"
                  label="Dia"
                  value={filtroDia}
                  onChange={(e) => onFiltroDiaChange(Number(e.target.value))}
                  sx={{ height: 28, fontSize: '0.75rem' }}
                >
                  <MenuItem value={0}>Todos</MenuItem>
                  {diasOptions.map((dia) => (
                    <MenuItem key={dia} value={dia}>
                      {String(dia).padStart(2, '0')}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
              <FormControl size="small" sx={{ minWidth: 108 }}>
                <InputLabel id="imh-med-filtro-mes-label" sx={{ fontSize: '0.75rem' }}>Mês</InputLabel>
                <Select
                  labelId="imh-med-filtro-mes-label"
                  label="Mês"
                  value={filtroMes ?? ''}
                  onChange={(e) => onFiltroMesChange(Number(e.target.value))}
                  sx={{ height: 28, fontSize: '0.75rem' }}
                >
                  {mesesOpcoes.map((mes) => (
                    <MenuItem key={mes.value} value={mes.value}>
                      {mes.label}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
              <FormControl size="small" sx={{ minWidth: 78 }}>
                <InputLabel id="imh-med-filtro-ano-label" sx={{ fontSize: '0.75rem' }}>Ano</InputLabel>
                <Select
                  labelId="imh-med-filtro-ano-label"
                  label="Ano"
                  value={filtroAno ?? ''}
                  onChange={(e) => onFiltroAnoChange(Number(e.target.value))}
                  sx={{ height: 28, fontSize: '0.75rem' }}
                >
                  {anosOptions.map((ano) => (
                    <MenuItem key={ano} value={ano}>
                      {ano}
                    </MenuItem>
                  ))}
                </Select>
              </FormControl>
            </>
          ) : null}
          {expanded ? (
            <PlanilhaBoldToggle enabled={boldEnabled} onToggle={toggleBold} />
          ) : null}
          {!readOnly && onExplicacaoClick ? (
            <Tooltip title="Explicação Detalhada">
              <span>
                <IconButton
                  size="small"
                  aria-label="Explicação Detalhada"
                  onClick={onExplicacaoClick}
                  sx={{
                    ml: 0.5,
                    width: 28,
                    height: 28,
                    borderRadius: 1.25,
                    color: EXCEL_SHEET.mutedText,
                    '&:hover': { bgcolor: 'rgba(15,23,42,0.06)', color: EXCEL_SHEET.text },
                  }}
                >
                  <MenuBookIcon sx={{ fontSize: 18 }} />
                </IconButton>
              </span>
            </Tooltip>
          ) : null}
          <Tooltip title="Gerar documento">
            <span>
              <IconButton
                size="small"
                aria-label="Gerar documento"
                onClick={() => setGerarOpen(true)}
                disabled={!visible || value.linhas.length === 0}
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
          {!readOnly && onImportClick ? (
            <Tooltip title={importing ? 'Importando…' : 'Importar planilha'}>
              <span>
                <IconButton
                  size="small"
                  aria-label="Importar planilha"
                  onClick={onImportClick}
                  disabled={importing || isEnviando}
                  sx={{
                    ml: 0.5,
                    width: 28,
                    height: 28,
                    borderRadius: 1.25,
                    color: EXCEL_SHEET.mutedText,
                    '&:hover': { bgcolor: 'rgba(15,23,42,0.06)', color: EXCEL_SHEET.text },
                  }}
                >
                  <UploadFileIcon sx={{ fontSize: 18 }} />
                </IconButton>
              </span>
            </Tooltip>
          ) : null}
          {!readOnly && onAdicionarLinha ? (
            <Button
              size="small"
              variant="contained"
              startIcon={<AddIcon sx={{ fontSize: 16 }} />}
              onClick={onAdicionarLinha}
              disabled={adicionarDisabled}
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
          {!readOnly && onEnviarImh ? (
            <Button
              size="small"
              variant="contained"
              startIcon={<SendIcon sx={{ fontSize: 16 }} />}
              onClick={onEnviarImh}
              disabled={isEnviando || selectedCount === 0}
              sx={{
                ml: 0.5,
                height: 28,
                textTransform: 'none',
                fontWeight: 700,
                fontSize: 12,
              }}
            >
              {isEnviando
                ? 'Enviando para IMH...'
                : selectedCount > 1
                  ? `Enviar para IMH (${selectedCount})`
                  : 'Enviar para IMH'}
            </Button>
          ) : null}
          {!readOnly ? (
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
                labelExpand={!readOnly && onEditLinha ? 'Editar Planilha IMH medicamento' : 'Expandir Planilha'}
                somenteLeitura={readOnly || !onEditLinha}
                labelCollapse="Recolher planilha IMH medicamento"
              />
            </Box>
          ) : null}
        </BarraPlanilhaUnificada>

        {!visible ? (
          <Box sx={{ px: 2, py: 3, flex: expanded ? 1 : undefined }}>
            <Typography variant="body2" color="text.secondary">
              {emptyHint ??
                'Use Adicionar lançamento ou Importar planilha para ver a grade ao vivo.'}
            </Typography>
          </Box>
        ) : (
          <Box
            className="excel-sheet-grid"
            sx={{
              p: expanded ? 0 : 1.5,
              borderTop: EXCEL_SHEET.border,
              width: '100%',
              maxWidth: '100%',
              minWidth: 0,
              maxHeight: expanded || preencherAltura ? 'none' : readOnly ? 'none' : 'min(70vh, 720px)',
              flex: expanded || preencherAltura ? 1 : undefined,
              minHeight: 0,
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
              remountKey={`${colunas.length}-${linhasExibidas.length}-${actionsEnabled ? 1 : 0}-${expanded ? 1 : 0}`}
            >
            <Box
              sx={{
                width: '100%',
                maxWidth: '100%',
                minWidth: 0,
                border: EXCEL_SHEET.border,
                borderRadius: expanded ? 0 : 1,
                bgcolor: EXCEL_SHEET.sheetBg,
                boxSizing: 'border-box',
              }}
            >
              <Table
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
                    px: 0.5,
                    py: 0.5,
                    fontSize: cellFontSize,
                    fontWeight: cellFontWeight,
                  },
                  '& thead .MuiTableCell-root': {
                    whiteSpace: 'normal',
                    wordBreak: 'break-word',
                    overflowWrap: 'anywhere',
                    position: 'sticky',
                    top: 0,
                    zIndex: 4,
                    py: 1.25,
                    px: 1,
                    fontFamily: PLANILHA_MODERNA.fontFamily,
                    fontSize: headerFontSize,
                    fontWeight: 700,
                    letterSpacing: '0.04em',
                    color: PLANILHA_MODERNA.headerText,
                    bgcolor: PLANILHA_MODERNA.headerBg,
                    border: 'none',
                    borderBottom: `1px solid ${PLANILHA_MODERNA.headerLine}`,
                    borderRight: '1px solid #c3d1ca',
                    boxShadow: '0 1px 0 #dbe3ec, 0 8px 16px rgba(15, 23, 42, 0.04)',
                  },
                  '& thead .MuiTableCell-root:last-child': {
                    borderRight: 'none',
                  },
                }}
              >
                <TableHead sx={isEditingMode ? dimmedSx : undefined}>
                  <TableRow>
                    {showSelectionColumn ? (
                      <TableCell
                        sx={{
                          ...headerSx,
                          bgcolor: PLANILHA_MODERNA.headerBg,
                          width: 44,
                          minWidth: 0,
                          textAlign: 'center',
                          px: 0.5,
                          fontSize: headerFontSize,
                          fontWeight: 700,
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
                              color: PLANILHA_MODERNA.headerText,
                              letterSpacing: 0.4,
                            }}
                          >
                            {checklistRotulo ?? 'IMH'}
                          </Typography>
                          <Checkbox
                            size="small"
                            checked={allSelected}
                            indeterminate={someSelected && !allSelected}
                            disabled={selecionaveis.length === 0 || isEnviando}
                            onClick={(e) => e.stopPropagation()}
                            onChange={(_, checked) => toggleAll(checked)}
                            sx={{ p: 0, ...selectedCheckboxSx }}
                          />
                        </Box>
                      </TableCell>
                    ) : null}
                    {colunas.map((col) => (
                      <TableCell
                        key={col.key}
                        data-col-key={col.key}
                        className={
                          col.key === 'nome' || col.key === 'itemPme'
                            ? 'excel-planilha-wrap-col'
                            : undefined
                        }
                        sx={{
                          ...headerSx,
                          minWidth: 0,
                          fontSize: headerFontSize,
                          fontWeight: 700,
                        }}
                      >
                        {col.label}
                      </TableCell>
                    ))}
                    {actionsEnabled ? (
                      <TableCell
                        className="excel-planilha-actions-col"
                        sx={{
                          ...headerSx,
                          ...planilhaActionsCellSx,
                          width: 76,
                          textAlign: 'center',
                          fontSize: headerFontSize,
                          fontWeight: 700,
                        }}
                      >
                        Ações
                      </TableCell>
                    ) : null}
                  </TableRow>
                </TableHead>
                <TableBody>
                  {linhasExibidas.map((linha, index) => {
                    const editing = editingLinhaId === linha.id
                    const finalizado = finalizedIds.has(linha.id)
                    const devolvido = !finalizado && devolvidosIds.has(linha.id)
                    const checked = finalizado || selection.has(linha.id)
                    return (
                      <TableRow
                        key={linha.id}
                        data-planilha-linha-id={linha.id}
                        sx={{
                          bgcolor: editing
                            ? EXCEL_SHEET.editingBg
                            : selection.has(linha.id)
                              ? EXCEL_SHEET.selectedBg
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
                            bgcolor: editing ? EXCEL_SHEET.editingBg : EXCEL_SHEET.hoverBg,
                          },
                        }}
                      >
                        {showSelectionColumn ? (
                          <TableCell
                            sx={{
                              ...cellSx,
                              bgcolor: editing
                                ? EXCEL_SHEET.editingBg
                                : EXCEL_SHEET.selectHeaderBg,
                              textAlign: 'center',
                              px: 0.5,
                              width: 44,
                              minWidth: 0,
                              fontSize: cellFontSize,
                              fontWeight: cellFontWeight,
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
                              disabled={isEnviando || (finalizado && !onRevertFinalizadoIds)}
                              onChange={(_, nextChecked) => toggleRow(linha, nextChecked)}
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
                        {colunas.map((col) => {
                          const allowWrap = col.key === 'nome' || col.key === 'itemPme'
                          return (
                          <TableCell
                            key={col.key}
                            data-col-key={col.key}
                            className={allowWrap ? 'excel-planilha-wrap-col' : undefined}
                            sx={{
                              ...cellSx,
                              minWidth: 0,
                              fontSize: cellFontSize,
                              fontWeight: cellFontWeight,
                              ...(allowWrap
                                ? {
                                    whiteSpace: 'pre-line',
                                    wordBreak: 'normal',
                                    overflowWrap: 'normal',
                                    textOverflow: 'clip',
                                  }
                                : null),
                            }}
                          >
                            {dash(
                              valorCelulaImhExibicao(
                                col,
                                linha,
                                resumoPorChave.get(chaveEstoqueImhLinha(linha)),
                              ),
                            )}
                          </TableCell>
                          )
                        })}
                        {actionsEnabled ? (
                          <TableCell
                            className="excel-planilha-actions-col"
                            sx={{
                              ...cellSx,
                              ...planilhaActionsCellSx,
                              textAlign: 'center',
                              fontSize: cellFontSize,
                              fontWeight: cellFontWeight,
                            }}
                          >
                            <PlanilhaActionsButtons>
                              {editEnabled ? (
                                <IconButton
                                  size="small"
                                  aria-label={`Editar linha PME ${index + 1}`}
                                  onClick={() => onEditLinha?.(linha.id)}
                                  disabled={isEnviando}
                                  sx={{ p: 0.25 }}
                                >
                                  <EditIcon sx={{ fontSize: 16 }} />
                                </IconButton>
                              ) : null}
                              {deleteEnabled ? (
                                <IconButton
                                  size="small"
                                  color="error"
                                  aria-label={`Excluir linha PME ${index + 1}`}
                                  onClick={() => onDeleteLinha?.(linha.id)}
                                  disabled={isEnviando}
                                  sx={{ p: 0.25 }}
                                >
                                  <DeleteIcon sx={{ fontSize: 16 }} />
                                </IconButton>
                              ) : null}
                            </PlanilhaActionsButtons>
                          </TableCell>
                        ) : null}
                      </TableRow>
                    )
                  })}
                  {linhasExibidas.length === 0 ? (
                    <TableRow>
                      <TableCell
                        colSpan={colCount}
                        sx={{
                          ...cellSx,
                          color: EXCEL_SHEET.mutedText,
                          fontSize: cellFontSize,
                          fontWeight: cellFontWeight,
                        }}
                      >
                        Nenhum lançamento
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
        disabled={value.linhas.length === 0}
        onClose={() => setGerarOpen(false)}
        onConfirm={async (formato) => {
          await downloadGerarDocumento(
            {
              titulo: mesReferencia
                ? `Modelo IHM — PME (${mesReferencia})`
                : 'Modelo IHM — PME',
              fileBaseName: 'IMH-Medicamento',
              headers: colunas.map((c) => c.label),
              columnWidths: colunas.map((c) => c.width),
              rows: value.linhas.map((linha) =>
                colunas.map((c) =>
                  valorCelulaImhExibicao(
                    c,
                    linha,
                    resumoPorChave.get(chaveEstoqueImhLinha(linha)),
                  ),
                ),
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

export const ImhMedicamentoPlanilhaPreview = memo(ImhMedicamentoPlanilhaPreviewInner)
