import { memo, useCallback, useMemo, useRef, useState, type ChangeEvent, type MouseEvent } from 'react'
import {
  Alert,
  Box,
  Button,
  IconButton,
  InputAdornment,
  Menu,
  MenuItem,
  Paper,
  Snackbar,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TablePagination,
  TableRow,
  TableSortLabel,
  TextField,
  Tooltip,
} from '@mui/material'
import SearchIcon from '@mui/icons-material/Search'
import AddIcon from '@mui/icons-material/Add'
import DescriptionOutlinedIcon from '@mui/icons-material/DescriptionOutlined'
import RestartAltIcon from '@mui/icons-material/RestartAlt'
import DeleteOutlineIcon from '@mui/icons-material/DeleteOutlined'
import UploadFileOutlinedIcon from '@mui/icons-material/UploadFileOutlined'
import {
  flexRender,
  getCoreRowModel,
  getFilteredRowModel,
  getPaginationRowModel,
  getSortedRowModel,
  useReactTable,
  type ColumnDef,
  type PaginationState,
  type SortingState,
} from '@tanstack/react-table'
import { SpreadsheetEditableCell } from '@/components/clinica/SpreadsheetEditableCell'
import { DivisoriaColuna, useColunasAjustaveis } from '@/components/clinica/ColunasAjustaveis'
import { ConmedEscolherAbaModal } from '@/components/clinica/ConmedEscolherAbaModal'
import {
  ImportarPlanilhaOpcoesModal,
  type ModoImportacaoPlanilha,
} from '@/components/clinica/ImportarPlanilhaOpcoesModal'
import { GerarDocumentoModal } from '@/components/clinica/GerarDocumentoModal'
import { NovoPacientePmeModal } from '@/components/clinica/NovoPacientePmeModal'
import { EXCEL_SHEET } from '@/components/clinica/spreadsheetExcelTheme'
import '@/components/clinica/spreadsheet-excel.css'
import { divisorMedicamentosSx, secaoMedicamentosSx } from '@/components/clinica/ListaMedicamentosFiltros'
import { downloadGerarDocumento } from '@/utils/gerarDocumentoTabela'
import {
  PACIENTES_PME_HEADERS,
  clonePacientesPmeSeed,
  createEmptyPacientePmeRow,
  formatPacientePmeUpper,
  type PacientePmeColunaKey,
  type PacientePmeRow,
} from '@/utils/pacientesPme'
import {
  findPacientesPmeSheetIndex,
  loadPacientesPmeSheetsFromFile,
  mergePacientesPmeImport,
  parsePacientesPmeFromGrid,
} from '@/utils/pacientesPmeImport'
import type { SpreadsheetSheetImport } from '@/utils/consumoMaterialOds'

const ACOES_COL_WIDTH = 72

interface PacientesPmeSpreadsheetProps {
  value: PacientePmeRow[]
  onChange: (next: PacientePmeRow[]) => void
}

function PacientesPmeSpreadsheetInner({ value, onChange }: PacientesPmeSpreadsheetProps) {
  const rows = value
  const rowsRef = useRef(rows)
  rowsRef.current = rows
  const [sorting, setSorting] = useState<SortingState>([])
  const [globalFilter, setGlobalFilter] = useState('')
  const [pagination, setPagination] = useState<PaginationState>({
    pageIndex: 0,
    pageSize: 50,
  })
  const [contextMenu, setContextMenu] = useState<{
    mouseX: number
    mouseY: number
    rowId: string
  } | null>(null)
  const importInputRef = useRef<HTMLInputElement | null>(null)
  const [importing, setImporting] = useState(false)
  const [importOpcoesOpen, setImportOpcoesOpen] = useState(false)
  const modoImportacaoRef = useRef<ModoImportacaoPlanilha>('manter')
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
  const [gerarOpen, setGerarOpen] = useState(false)
  const [novoPacienteOpen, setNovoPacienteOpen] = useState(false)

  const handleCellChange = useCallback(
    (rowId: string, field: string, nextValue: string) => {
      const key = field as PacientePmeColunaKey
      const formatted =
        key === 'nome' || key === 'postoGradTitular' || key === 'vinculo'
          ? formatPacientePmeUpper(nextValue)
          : nextValue.trim()
      onChange(
        rowsRef.current.map((row) => (row.id === rowId ? { ...row, [key]: formatted } : row)),
      )
    },
    [onChange],
  )

  const handleContextMenu = useCallback((event: MouseEvent, rowId: string) => {
    event.preventDefault()
    setContextMenu({ mouseX: event.clientX, mouseY: event.clientY, rowId })
  }, [])

  const handleAddRow = (afterRowId?: string | null) => {
    const empty = createEmptyPacientePmeRow()
    if (!afterRowId) {
      onChange([empty, ...rowsRef.current])
      setPagination((prev) => ({ ...prev, pageIndex: 0 }))
      return
    }
    const idx = rowsRef.current.findIndex((row) => row.id === afterRowId)
    if (idx < 0) {
      onChange([empty, ...rowsRef.current])
      return
    }
    const next = [...rowsRef.current]
    next.splice(idx + 1, 0, empty)
    onChange(next)
  }

  const handleAddPacienteFromModal = (row: PacientePmeRow) => {
    onChange([row, ...rowsRef.current])
    setPagination((prev) => ({ ...prev, pageIndex: 0 }))
    setNovoPacienteOpen(false)
    setFeedback({
      open: true,
      severity: 'success',
      message: `Paciente “${row.nome}” adicionado.`,
    })
  }

  const handleDeleteRow = (rowId: string) => {
    onChange(rowsRef.current.filter((row) => row.id !== rowId))
    setContextMenu(null)
  }

  const handleRestoreSeed = () => {
    onChange(clonePacientesPmeSeed())
    setFeedback({
      open: true,
      severity: 'success',
      message: 'Lista de pacientes restaurada a partir do banco original.',
    })
  }

  const applyImportedSheet = (sheet: SpreadsheetSheetImport) => {
    const parsed = parsePacientesPmeFromGrid(sheet.rows)
    if (parsed.length === 0) {
      setFeedback({
        open: true,
        severity: 'error',
        message:
          'Não foi possível identificar pacientes nessa aba. Verifique as colunas NOME, NIP e VÍNCULO.',
      })
      return
    }
    const atual = rowsRef.current
    const substituir = modoImportacaoRef.current === 'substituir'
    const next = substituir ? parsed : mergePacientesPmeImport(atual, parsed)
    onChange(next)
    if (substituir) {
      setContextMenu(null)
      setPagination((prev) => ({ ...prev, pageIndex: 0 }))
    }
    const adicionados = next.length - atual.length
    const aba = sheet.nome ? ` (aba “${sheet.nome}”)` : ''
    setFeedback({
      open: true,
      severity: 'success',
      message: substituir
        ? `Planilha substituída${aba}: ${next.length} paciente(s).`
        : `Planilha importada${aba}: ${adicionados} paciente(s) adicionado(s), ${parsed.length - adicionados} repetido(s) mantido(s) como estavam.`,
    })
  }

  const handleImportFileChange = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return
    setImporting(true)
    try {
      const sheets = await loadPacientesPmeSheetsFromFile(file)
      if (sheets.length === 0) {
        setFeedback({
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
      const preferred = findPacientesPmeSheetIndex(sheets)
      setSheetPicker({
        open: true,
        fileName: file.name,
        sheets,
        initialSheetIndex: preferred >= 0 ? preferred : 0,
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

  const columns = useMemo<ColumnDef<PacientePmeRow>[]>(
    () => [
      ...PACIENTES_PME_HEADERS.map(
        (header): ColumnDef<PacientePmeRow> => ({
          id: header.key,
          accessorKey: header.key,
          header: header.label,
          size: header.width,
          cell: ({ row, getValue }) => (
            <SpreadsheetEditableCell
              rowId={row.original.id}
              field={header.key}
              value={String(getValue() ?? '')}
              onCellChange={handleCellChange}
              onContextMenu={handleContextMenu}
              quebrarLinha
            />
          ),
        }),
      ),
      {
        id: 'acoes',
        header: 'AÇÕES',
        size: ACOES_COL_WIDTH,
        enableSorting: false,
        cell: ({ row }) => (
          <Tooltip title="Excluir paciente">
            <IconButton
              size="small"
              color="error"
              aria-label={`Excluir paciente ${row.index + 1}`}
              onClick={() => handleDeleteRow(row.original.id)}
              sx={{ p: 0.35 }}
            >
              <DeleteOutlineIcon sx={{ fontSize: 16 }} />
            </IconButton>
          </Tooltip>
        ),
      },
    ],
    [handleCellChange, handleContextMenu],
  )

  const table = useReactTable({
    data: rows,
    columns,
    state: { sorting, globalFilter, pagination },
    onSortingChange: setSorting,
    onGlobalFilterChange: setGlobalFilter,
    onPaginationChange: setPagination,
    getCoreRowModel: getCoreRowModel(),
    getSortedRowModel: getSortedRowModel(),
    getFilteredRowModel: getFilteredRowModel(),
    getPaginationRowModel: getPaginationRowModel(),
    globalFilterFn: (row, _columnId, filterValue) => {
      const q = String(filterValue ?? '')
        .trim()
        .toLowerCase()
      if (!q) return true
      const original = row.original
      return [
        original.nome,
        original.nipUsuario,
        original.nipTitular,
        original.postoGradTitular,
        original.vinculo,
      ]
        .join(' ')
        .toLowerCase()
        .includes(q)
    },
  })

  const largurasAutomaticas = useMemo(() => {
    const ctx = typeof document !== 'undefined' ? document.createElement('canvas').getContext('2d') : null
    return [
      ...PACIENTES_PME_HEADERS.map((header) => {
        if (!ctx) return header.width
        ctx.font = `700 12px ${EXCEL_SHEET.fontFamily}`
        let maior = ctx.measureText(header.label).width + 32
        ctx.font = `400 11px ${EXCEL_SHEET.fontFamily}`
        const vistos = new Set<string>()
        for (const row of rows) {
          const texto = String(row[header.key] ?? '')
          if (vistos.has(texto)) continue
          vistos.add(texto)
          maior = Math.max(maior, ctx.measureText(texto).width + 24)
        }
        return Math.ceil(maior)
      }),
      44,
    ]
  }, [rows])
  const colunasAjustaveis = useColunasAjustaveis('pacientes', largurasAutomaticas)
  const percentuais = colunasAjustaveis.percentuais.map((n) => `${n}%`)

  const cellSx = {
    border: EXCEL_SHEET.border,
    fontFamily: EXCEL_SHEET.fontFamily,
    fontSize: EXCEL_SHEET.fontSize,
    fontWeight: EXCEL_SHEET.fontWeight,
    py: 0.35,
    px: 0.75,
    color: EXCEL_SHEET.text,
    bgcolor: EXCEL_SHEET.cellBg,
  } as const

  const headerSx = {
    ...cellSx,
    bgcolor: EXCEL_SHEET.headerBg,
    fontWeight: 700,
    color: EXCEL_SHEET.mutedText,
  } as const

  return (
    <Paper
      elevation={0}
      className="excel-sheet"
      sx={{
        width: '100%',
        borderRadius: 2,
        overflow: 'hidden',
        border: `1px solid ${EXCEL_SHEET.toolbarBorder}`,
        bgcolor: EXCEL_SHEET.sheetBg,
      }}
    >
      <Box
        className="excel-sheet-toolbar med-barra-unificada"
        role="group"
        aria-label="Barra de pacientes"
        sx={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'space-between',
          gap: 1,
          flexWrap: { xs: 'wrap', md: 'nowrap' },
          minHeight: 48,
          px: 1,
          py: 0.75,
          background: '#d3e2da',
          borderTopLeftRadius: 'inherit',
          borderTopRightRadius: 'inherit',
          borderBottomLeftRadius: 0,
          borderBottomRightRadius: 0,
          borderBottom: '1px solid rgba(63, 107, 86, 0.32)',
          boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.9)',
        }}
      >
        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            flexWrap: 'wrap',
            gap: 0.75,
            minWidth: 0,
            width: { xs: '100%', sm: 'auto' },
          }}
        >
        <Box
          sx={{
            display: 'inline-flex',
            alignItems: 'center',
            gap: 0.75,
            height: 28,
            px: 1,
            color: '#1f4d38',
            fontSize: 13,
            fontWeight: 750,
            letterSpacing: '-0.02em',
            whiteSpace: 'nowrap',
          }}
        >
          Pacientes
          <Box
            component="span"
            aria-label={`${rows.length} pacientes`}
            sx={{
              minWidth: 22,
              height: 19,
              px: 0.7,
              display: 'inline-flex',
              alignItems: 'center',
              justifyContent: 'center',
              borderRadius: '6px',
              bgcolor: '#3f6b56',
              color: '#fff',
              fontSize: 11,
              fontWeight: 700,
              fontVariantNumeric: 'tabular-nums',
            }}
          >
            {rows.length}
          </Box>
        </Box>

        <Box aria-hidden sx={divisorMedicamentosSx} />

        <TextField
          size="small"
          placeholder="Buscar…"
          value={globalFilter}
          onChange={(e) => {
            setGlobalFilter(e.target.value)
            setPagination((prev) => ({ ...prev, pageIndex: 0 }))
          }}
          slotProps={{
            input: {
              startAdornment: (
                <InputAdornment position="start">
                  <SearchIcon sx={{ fontSize: 16, color: '#1f4d38' }} />
                </InputAdornment>
              ),
              sx: {
                height: 28,
                fontSize: 12,
                color: '#1f4d38',
                bgcolor: '#fff',
                borderRadius: '8px',
                boxShadow: '0 1px 3px rgba(15,23,42,0.12)',
                '& fieldset': { borderColor: 'transparent' },
                '&:hover fieldset': { borderColor: 'rgba(63,107,86,0.4)' },
                '&.Mui-focused fieldset': { borderColor: '#3f6b56' },
              },
            },
          }}
          sx={{ width: { xs: '100%', sm: 200 }, maxWidth: { xs: '100%', sm: 240 } }}
        />
        </Box>

        <Box
          sx={{
            display: 'flex',
            alignItems: 'center',
            gap: 0.75,
            ml: 'auto',
            width: { xs: '100%', sm: 'auto' },
            justifyContent: { xs: 'space-between', sm: 'flex-start' },
            borderTop: { xs: '1px solid rgba(63,107,86,0.22)', sm: 'none' },
            pt: { xs: 0.5, sm: 0 },
          }}
        >
        <Button
          size="small"
          variant="contained"
          disableElevation
          startIcon={<AddIcon sx={{ fontSize: 15 }} />}
          onClick={() => setNovoPacienteOpen(true)}
          sx={{
            height: 28,
            minHeight: 28,
            px: 1.25,
            textTransform: 'none',
            fontWeight: 700,
            fontSize: 12,
            borderRadius: '8px',
            whiteSpace: 'nowrap',
            bgcolor: '#fff',
            color: '#1f4d38',
            boxShadow: '0 1px 3px rgba(15,23,42,0.12)',
            '&:hover': { bgcolor: '#3f6b56', color: '#fff' },
          }}
        >
          Novo Paciente
        </Button>
        <Box aria-hidden sx={divisorMedicamentosSx} />
        <Box
          role="group"
          aria-label="Ferramentas da planilha de pacientes"
          sx={{
            ...secaoMedicamentosSx,
            flexWrap: 'nowrap',
            '& .MuiIconButton-root': {
              color: '#1f4d38',
              borderRadius: '8px',
              transition: 'background-color 160ms ease, box-shadow 160ms ease',
            },
            '& .MuiIconButton-root:hover': {
              bgcolor: 'rgba(255,255,255,0.85)',
              color: '#1f4d38',
              boxShadow: '0 1px 3px rgba(31,77,56,0.12)',
            },
          }}
        >
        <Tooltip title={importing ? 'Importando…' : 'Importar planilha'}>
          <span>
            <IconButton
              size="small"
              onClick={() => setImportOpcoesOpen(true)}
              disabled={importing}
              aria-label="Importar planilha"
              sx={{
                width: 28,
                height: 28,
                color: EXCEL_SHEET.mutedText,
                borderRadius: 1.25,
                '&:hover': { bgcolor: 'rgba(15,23,42,0.06)', color: EXCEL_SHEET.text },
              }}
            >
              <UploadFileOutlinedIcon sx={{ fontSize: 18 }} />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title="Gerar documento">
          <span>
            <IconButton
              size="small"
              onClick={() => setGerarOpen(true)}
              disabled={rows.length === 0}
              sx={{
                width: 28,
                height: 28,
                color: EXCEL_SHEET.mutedText,
                borderRadius: 1.25,
                '&:hover': { bgcolor: 'rgba(15,23,42,0.06)', color: EXCEL_SHEET.text },
              }}
            >
              <DescriptionOutlinedIcon sx={{ fontSize: 18 }} />
            </IconButton>
          </span>
        </Tooltip>
        <Tooltip title="Restaurar banco original">
          <IconButton
            size="small"
            onClick={handleRestoreSeed}
            sx={{
              width: 28,
              height: 28,
              color: EXCEL_SHEET.mutedText,
              borderRadius: 1.25,
              '&:hover': { bgcolor: 'rgba(15,23,42,0.06)', color: EXCEL_SHEET.text },
            }}
          >
            <RestartAltIcon sx={{ fontSize: 18 }} />
          </IconButton>
        </Tooltip>
        </Box>
        </Box>
      </Box>

      <input
        ref={importInputRef}
        type="file"
        accept=".xlsx,.ods,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.oasis.opendocument.spreadsheet"
        hidden
        onChange={handleImportFileChange}
      />

      <TableContainer sx={{ width: '100%', maxHeight: 'min(70vh, 720px)', overflowX: 'hidden' }}>
        <Table ref={colunasAjustaveis.tabelaRef} className="tabela-colunas-ajustaveis" size="small" stickyHeader sx={{ width: '100%', tableLayout: 'fixed' }}>
          <colgroup>
            {percentuais.map((largura, index) => (
              <col key={index} style={{ width: largura }} />
            ))}
          </colgroup>
          <TableHead>
            {table.getHeaderGroups().map((headerGroup) => (
              <TableRow key={headerGroup.id}>
                {headerGroup.headers.map((header, index) => (
                  <TableCell
                    key={header.id}
                    sx={{
                      ...headerSx,
                      position: 'sticky',
                      top: 0,
                      zIndex: 2,
                      whiteSpace: 'normal',
                      overflowWrap: 'anywhere',
                      pr: 1.25,
                      '& .MuiTableSortLabel-root': { maxWidth: '100%' },
                    }}
                  >
                    {header.isPlaceholder ? null : header.column.getCanSort() ? (
                      <TableSortLabel
                        active={Boolean(header.column.getIsSorted())}
                        direction={header.column.getIsSorted() || 'asc'}
                        onClick={header.column.getToggleSortingHandler()}
                      >
                        {flexRender(header.column.columnDef.header, header.getContext())}
                      </TableSortLabel>
                    ) : (
                      flexRender(header.column.columnDef.header, header.getContext())
                    )}
                    {index < headerGroup.headers.length - 1 ? (
                      <DivisoriaColuna
                        index={index}
                        label={
                          PACIENTES_PME_HEADERS.find((h) => h.key === header.column.id)?.label ??
                          'AÇÕES'
                        }
                        controle={colunasAjustaveis}
                      />
                    ) : null}
                  </TableCell>
                ))}
              </TableRow>
            ))}
          </TableHead>
          <TableBody>
            {table.getRowModel().rows.length === 0 ? (
              <TableRow>
                <TableCell
                  colSpan={PACIENTES_PME_HEADERS.length + 1}
                  sx={{ ...cellSx, color: EXCEL_SHEET.mutedText, py: 4, textAlign: 'center' }}
                >
                  Nenhum paciente. Importe o banco ODS ou restaure a lista original.
                </TableCell>
              </TableRow>
            ) : (
              table.getRowModel().rows.map((row) => (
                <TableRow
                  key={row.id}
                  hover
                  sx={{ '&:hover td': { bgcolor: EXCEL_SHEET.hoverBg } }}
                >
                  {row.getVisibleCells().map((cell) => (
                    <TableCell
                      key={cell.id}
                      sx={{
                        ...cellSx,
                        ...(cell.column.id === 'acoes' ? { px: 0.25, textAlign: 'center' } : {}),
                        whiteSpace: 'pre-wrap',
                        overflowWrap: 'anywhere',
                      }}
                    >
                      {flexRender(cell.column.columnDef.cell, cell.getContext())}
                    </TableCell>
                  ))}
                </TableRow>
              ))
            )}
          </TableBody>
        </Table>
      </TableContainer>

      <TablePagination
        component="div"
        count={table.getFilteredRowModel().rows.length}
        page={pagination.pageIndex}
        onPageChange={(_, page) => setPagination((prev) => ({ ...prev, pageIndex: page }))}
        rowsPerPage={pagination.pageSize}
        onRowsPerPageChange={(e) =>
          setPagination({ pageIndex: 0, pageSize: Number(e.target.value) })
        }
        rowsPerPageOptions={[25, 50, 100, 200]}
        labelRowsPerPage="Linhas"
        sx={{
          background: '#fff',
          borderTop: `1px solid ${EXCEL_SHEET.toolbarBorder}`,
          '.MuiTablePagination-toolbar': { minHeight: 40 },
        }}
      />

      <Menu
        open={contextMenu !== null}
        onClose={() => setContextMenu(null)}
        anchorReference="anchorPosition"
        anchorPosition={
          contextMenu ? { top: contextMenu.mouseY, left: contextMenu.mouseX } : undefined
        }
      >
        <MenuItem
          onClick={() => {
            handleAddRow(contextMenu?.rowId)
            setContextMenu(null)
          }}
        >
          Inserir linha abaixo
        </MenuItem>
        <MenuItem
          onClick={() => {
            if (contextMenu) handleDeleteRow(contextMenu.rowId)
          }}
        >
          Excluir linha
        </MenuItem>
      </Menu>

      <ImportarPlanilhaOpcoesModal
        open={importOpcoesOpen}
        tipo="pacientes"
        quantidadeAtual={rows.length}
        onCancel={() => setImportOpcoesOpen(false)}
        onConfirm={(modo) => {
          modoImportacaoRef.current = modo
          setImportOpcoesOpen(false)
          importInputRef.current?.click()
        }}
      />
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
        onConfirm={(sheetIndex) => {
          const sheet = sheetPicker.sheets[sheetIndex]
          setSheetPicker({ open: false, fileName: '', sheets: [], initialSheetIndex: 0 })
          if (sheet) applyImportedSheet(sheet)
        }}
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

      <GerarDocumentoModal
        open={gerarOpen}
        disabled={rows.length === 0}
        onClose={() => setGerarOpen(false)}
        onConfirm={async (formato) => {
          await downloadGerarDocumento(
            {
              titulo: 'Banco de dados IMH — Pacientes PME',
              fileBaseName: 'Pacientes-PME',
              headers: PACIENTES_PME_HEADERS.map((h) => h.label),
              columnWidths: PACIENTES_PME_HEADERS.map((h) => h.width),
              rows: rows.map((row) =>
                PACIENTES_PME_HEADERS.map((h) => String(row[h.key] ?? '')),
              ),
            },
            formato,
          )
        }}
      />

      <NovoPacientePmeModal
        open={novoPacienteOpen}
        onClose={() => setNovoPacienteOpen(false)}
        onAdd={handleAddPacienteFromModal}
      />
    </Paper>
  )
}

export const PacientesPmeSpreadsheet = memo(PacientesPmeSpreadsheetInner)
