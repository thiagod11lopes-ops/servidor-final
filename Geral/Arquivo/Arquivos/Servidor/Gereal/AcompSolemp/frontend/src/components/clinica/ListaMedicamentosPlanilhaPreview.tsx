import { memo, useLayoutEffect, useMemo, useRef, useState } from 'react'
import {
  Add as AddIcon,
  DeleteOutlined as DeleteIcon,
  DescriptionOutlined as GerarDocIcon,
  EditOutlined as EditIcon,
  HelpOutlineOutlined as HelpIcon,
  HistoryOutlined as HistoricoIcon,
  SwapVert as MovimentarIcon,
  UploadFileOutlined as UploadFileIcon,
} from '@mui/icons-material'
import {
  Box,
  Button,
  Checkbox,
  Chip,
  IconButton,
  Paper,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Tooltip,
} from '@mui/material'
import type { ListaMedicamentosFormData, ListaMedicamentosLinha } from '@/types'
import { EXCEL_SHEET } from '@/components/clinica/spreadsheetExcelTheme'
import { GerarDocumentoModal } from '@/components/clinica/GerarDocumentoModal'
import { ListaMedicamentoHistoricoMovimentacoesModal } from '@/components/clinica/ListaMedicamentoHistoricoMovimentacoesModal'
import {
  ESTADO_PEDIDO_MEDICAMENTO_VAZIO,
  chaveMedicamentoPedido,
  estadosPedidoMedicamentos,
  pedidoMedicamentoMarcado,
  type EstadoPedidoMedicamento,
} from '@/utils/listaMedicamentosPedidos'
import {
  LISTA_MEDICAMENTOS_COLUNAS,
  countListaMedEstoque,
  countListaMedValidade,
  filterListaMedicamentosByToolbarFiltro,
  getListaMedEstoqueStatus,
  getListaMedValidadeStatus,
  listaMedicamentosHasPreviewContent,
  type ListaMedToolbarFiltro,
} from '@/utils/listaMedicamentosForm'
import { downloadGerarDocumento } from '@/utils/gerarDocumentoTabela'
import { useMedicamentosVirtuais } from '@/components/clinica/useMedicamentosVirtuais'
import { useBarraMedicamentosUmaLinha } from '@/components/clinica/useBarraMedicamentosUmaLinha'
import { useLarguraColunasMedicamentos } from '@/components/clinica/useLarguraColunasMedicamentos'
import { DivisoriaColuna, useColunasAjustaveis } from '@/components/clinica/ColunasAjustaveis'
import { ListaMedicamentosFiltros, divisorMedicamentosSx, secaoMedicamentosSx } from '@/components/clinica/ListaMedicamentosFiltros'
import { DicaCompartilhadaTabela } from '@/components/clinica/DicaCompartilhadaTabela'
import '@/components/clinica/spreadsheet-excel.css'

interface ListaMedicamentosPlanilhaPreviewProps {
  value: ListaMedicamentosFormData
  editingLinhaId?: string | null
  importing?: boolean
  onImportClick?: () => void
  /** Abre o modal de cadastro/entrada de medicamento. */
  onEntradaClick?: () => void
  onExplicacaoClick?: () => void
  onEditLinha?: (linhaId: string) => void
  onDeleteLinha?: (linhaId: string) => void
  onMovimentarLinha?: (linhaId: string) => void
  onTogglePedido?: (linhaId: string, marcado: boolean) => void
  onFazerPedidosClick?: () => void
}

function dash(value: string): string {
  const trimmed = value.trim()
  return trimmed || '—'
}

const iconBtnSx = {
  width: 28,
  height: 28,
  color: EXCEL_SHEET.mutedText,
  borderRadius: 1.25,
  '&:hover': { bgcolor: 'rgba(15,23,42,0.06)', color: EXCEL_SHEET.text },
} as const

const cellSx = {
  border: EXCEL_SHEET.border,
  fontFamily: EXCEL_SHEET.fontFamily,
  fontSize: EXCEL_SHEET.fontSize,
  fontWeight: EXCEL_SHEET.fontWeight,
  py: 0.35,
  px: 0.75,
  color: EXCEL_SHEET.text,
  bgcolor: EXCEL_SHEET.cellBg,
  verticalAlign: 'middle' as const,
  whiteSpace: 'nowrap' as const,
} as const

const headerSx = {
  ...cellSx,
  bgcolor: EXCEL_SHEET.headerBg,
  fontWeight: 700,
  color: EXCEL_SHEET.mutedText,
} as const

interface AcoesLinhaMedicamento {
  onEditLinha: (id: string) => void
  onDeleteLinha: (id: string) => void
  onMovimentarLinha: (id: string) => void
  onTogglePedido: (id: string, marcado: boolean) => void
  onHistorico: (id: string) => void
}

interface LinhaMedicamentoProps {
  linha: ListaMedicamentosLinha
  index: number
  editing: boolean
  mostrarStatus: boolean
  estadoPedido: EstadoPedidoMedicamento
  acoes: AcoesLinhaMedicamento
}

const LinhaMedicamento = memo(function LinhaMedicamento({
  linha,
  index,
  editing,
  mostrarStatus,
  estadoPedido,
  acoes,
}: LinhaMedicamentoProps) {
  const {
    noPedido,
    pedidoTravado,
    pedidoMarcado,
    aguardaReposicao,
    texto: textoPedido,
  } = estadoPedido
  const statusEstoque = getListaMedEstoqueStatus(linha)
  const statusValidade = getListaMedValidadeStatus(linha)
  const alertaEstoque =
    mostrarStatus && statusEstoque === 'zerado'
      ? ' med-alerta-vermelho'
      : mostrarStatus && statusEstoque === 'baixo'
        ? ' med-alerta-laranja'
        : ''
  const alertaValidade =
    mostrarStatus && statusValidade === 'vencido'
      ? ' med-alerta-vermelho'
      : mostrarStatus && statusValidade === 'proximo'
        ? ' med-alerta-laranja'
        : ''
  return (
    <tr
      className={'MuiTableRow-root med-linha' + (editing ? ' med-linha-edicao' : '')}
      data-med-id={linha.id}
      aria-rowindex={index + 2}
    >
      {LISTA_MEDICAMENTOS_COLUNAS.map((col) => (
        <td
          key={col.key}
          className={
            'MuiTableCell-root med-celula' +
            (col.key === 'medicamento'
              ? ' med-nome'
              : col.key === 'qtd'
                ? ' med-qtd' + alertaEstoque
                : col.key === 'validade'
                  ? alertaValidade
                  : '')
          }
        >
          {dash(String(linha[col.key] ?? ''))}
        </td>
      ))}
      <td className="MuiTableCell-root med-celula med-ped">
        <div className="med-ped-conteudo" data-dica={textoPedido}>
          {aguardaReposicao ? (
            <span className="med-aguarda">Aguarda</span>
          ) : (
            <Checkbox
              size="small"
              checked={noPedido || pedidoMarcado}
              disabled={pedidoTravado}
              onChange={(e) => acoes.onTogglePedido(linha.id, e.target.checked)}
              className="med-ped-checkbox"
              slotProps={{
                input: {
                  'aria-label': `Incluir ${linha.medicamento || 'medicamento'} no pedido`,
                },
              }}
            />
          )}
        </div>
      </td>
      <td className="MuiTableCell-root med-celula med-acoes">
        <IconButton
          size="small"
          color="primary"
          aria-label={`Movimentar medicamento ${index + 1}`}
          data-dica="Movimentar estoque"
          onClick={() => acoes.onMovimentarLinha(linha.id)}
          className="med-acao med-acao-movimentar"
        >
          <MovimentarIcon className="med-acao-icone" />
        </IconButton>
        <IconButton
          size="small"
          aria-label={`Histórico de movimentações ${index + 1}`}
          data-dica="Histórico de movimentações"
          onClick={() => acoes.onHistorico(linha.id)}
          className="med-acao med-acao-historico"
        >
          <HistoricoIcon className="med-acao-icone" />
        </IconButton>
        <IconButton
          size="small"
          aria-label={`Editar medicamento ${index + 1}`}
          onClick={() => acoes.onEditLinha(linha.id)}
          className="med-acao"
        >
          <EditIcon className="med-acao-icone" />
        </IconButton>
        <IconButton
          size="small"
          color="error"
          aria-label={`Excluir medicamento ${index + 1}`}
          onClick={() => acoes.onDeleteLinha(linha.id)}
          className="med-acao"
        >
          <DeleteIcon className="med-acao-icone" />
        </IconButton>
      </td>
    </tr>
  )
}, (prev, next) => {
  if (
    prev.index !== next.index ||
    prev.editing !== next.editing ||
    prev.mostrarStatus !== next.mostrarStatus ||
    prev.acoes !== next.acoes
  ) return false
  const a = prev.estadoPedido
  const b = next.estadoPedido
  if (
    a.noPedido !== b.noPedido ||
    a.pedidoTravado !== b.pedidoTravado ||
    a.pedidoMarcado !== b.pedidoMarcado ||
    a.aguardaReposicao !== b.aguardaReposicao ||
    a.texto !== b.texto
  ) return false
  if (prev.linha === next.linha) return true
  return (
    prev.linha.id === next.linha.id &&
    prev.linha.estoqueBaixo === next.linha.estoqueBaixo &&
    prev.linha.avisoValidadeDias === next.linha.avisoValidadeDias &&
    LISTA_MEDICAMENTOS_COLUNAS.every((col) => prev.linha[col.key] === next.linha[col.key])
  )
})

function ListaMedicamentosPlanilhaPreviewInterna({
  value,
  editingLinhaId = null,
  importing = false,
  onImportClick,
  onEntradaClick,
  onExplicacaoClick,
  onEditLinha,
  onDeleteLinha,
  onMovimentarLinha,
  onTogglePedido,
  onFazerPedidosClick,
}: ListaMedicamentosPlanilhaPreviewProps) {
  const barraRef = useBarraMedicamentosUmaLinha()
  const [filtro, setFiltro] = useState<ListaMedToolbarFiltro>({ tipo: 'todos' })
  const [mostrarStatus, setMostrarStatus] = useState(false)
  const [gerarOpen, setGerarOpen] = useState(false)
  const [historicoOpen, setHistoricoOpen] = useState(false)
  const [historicoSeed, setHistoricoSeed] = useState<ListaMedicamentosLinha | null>(null)
  const visible = listaMedicamentosHasPreviewContent(value)
  const contagemEstoque = useMemo(() => countListaMedEstoque(value), [value])
  const contagemValidade = useMemo(() => countListaMedValidade(value), [value])
  const estadosPedido = useMemo(() => estadosPedidoMedicamentos(value), [value])
  const pedidosMarcados = useMemo(() => {
    let total = 0
    for (const estado of estadosPedido.values()) {
      if (pedidoMedicamentoMarcado(estado)) total += 1
    }
    return total
  }, [estadosPedido])
  const linhasVisiveis = useMemo(() => {
    if (filtro.tipo === 'pedidos') {
      return value.linhas.filter((linha) => {
        const estado = estadosPedido.get(chaveMedicamentoPedido(linha.medicamento))
        return Boolean(estado && pedidoMedicamentoMarcado(estado))
      })
    }
    return filterListaMedicamentosByToolbarFiltro(value, filtro)
  }, [value, filtro, estadosPedido])
  const aguardandoReposicao = useMemo(() => {
    let total = 0
    for (const estado of estadosPedido.values()) {
      if (estado.aguardaReposicao) total += 1
    }
    return total
  }, [estadosPedido])
  const colCount = LISTA_MEDICAMENTOS_COLUNAS.length + 2
  const { containerRef, bodyRef, inicio, fim, espacoAntes, espacoDepois } =
    useMedicamentosVirtuais(linhasVisiveis, filtro)
  const larguras = useLarguraColunasMedicamentos(
    containerRef,
    value.linhas,
    aguardandoReposicao > 0,
  )
  const colunasAjustaveis = useColunasAjustaveis('medicamentos', larguras)
  const percentuais = colunasAjustaveis.percentuais.map((n) => `${n}%`)

  const propsAtuais = useRef({ value, onEditLinha, onDeleteLinha, onMovimentarLinha, onTogglePedido })
  useLayoutEffect(() => {
    propsAtuais.current = { value, onEditLinha, onDeleteLinha, onMovimentarLinha, onTogglePedido }
  })
  const acoesLinha = useMemo<AcoesLinhaMedicamento>(
    () => ({
      onEditLinha: (id) => propsAtuais.current.onEditLinha?.(id),
      onDeleteLinha: (id) => propsAtuais.current.onDeleteLinha?.(id),
      onMovimentarLinha: (id) => propsAtuais.current.onMovimentarLinha?.(id),
      onTogglePedido: (id, marcado) => propsAtuais.current.onTogglePedido?.(id, marcado),
      onHistorico: (id) => {
        const linha = propsAtuais.current.value.linhas.find((item) => item.id === id)
        if (!linha) return
        setHistoricoSeed(linha)
        setHistoricoOpen(true)
      },
    }),
    [],
  )

  return (
    <Box sx={{ width: '100%' }}>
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
          ref={barraRef}
          className="excel-sheet-toolbar med-barra-unificada"
          role="group"
          aria-label="Barra de medicamentos"
          sx={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 1,
            flexWrap: 'wrap',
            minHeight: 48,
            px: 1,
            py: 0.75,
            background: 'linear-gradient(90deg, rgba(85, 139, 113, 0.24) 0%, rgba(85, 139, 113, 0.16) 100%)',
            borderTopLeftRadius: 'inherit',
            borderTopRightRadius: 'inherit',
            borderBottomLeftRadius: 0,
            borderBottomRightRadius: 0,
            borderBottom: '1px solid rgba(63, 107, 86, 0.32)',
            boxShadow: 'inset 0 1px 0 rgba(255, 255, 255, 0.9)',
            '& > [role="group"]': { maxWidth: '100%' },
          }}
        >
          <Box
            className="med-barra-conteudo"
            sx={{
              display: { xs: 'contents', sm: 'flex' },
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 1,
              width: '100%',
              minWidth: 0,
            }}
          >
          <Box
            sx={{
              display: { xs: 'contents', sm: 'flex' },
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: { xs: 0.25, sm: 0.75 },
              minWidth: 0,
              width: { xs: '100%', sm: 'auto' },
              maxWidth: '100%',
            }}
          >
            <ListaMedicamentosFiltros
              total={value.linhas.length}
              mostrarStatus={mostrarStatus}
              onMostrarStatusChange={setMostrarStatus}
              filtro={filtro}
              onFiltroChange={setFiltro}
              contagens={{
                baixo: contagemEstoque.baixo,
                zerado: contagemEstoque.zerado,
                vencido: contagemValidade.vencido,
                proximo: contagemValidade.proximo,
                pedidos: pedidosMarcados,
              }}
            />
          {aguardandoReposicao > 0 ? (
            <>
              <Box aria-hidden sx={divisorMedicamentosSx} />
              <Chip
                size="small"
                label={aguardandoReposicao + ' aguarda pedido'}
                sx={{
                  height: 26,
                  fontWeight: 650,
                  fontSize: 11,
                  borderRadius: '8px',
                  bgcolor: 'rgba(255,255,255,0.72)',
                  color: '#1f4d38',
                  border: '1px solid rgba(63,107,86,0.2)',
                }}
              />
            </>
          ) : null}
          </Box>

          <Box
            sx={{
              display: { xs: 'contents', sm: 'flex' },
              alignItems: 'center',
              flexWrap: 'wrap',
              gap: 0.75,
              ml: { xs: 0, xl: 'auto' },
              width: { xs: '100%', sm: 'auto' },
              justifyContent: { xs: 'space-between', sm: 'flex-start' },
              borderTop: { xs: '1px solid rgba(63,107,86,0.22)', sm: 'none' },
              pt: { xs: 0.5, sm: 0 },
              maxWidth: '100%',
            }}
          >
            <Box
              role="group"
              aria-label="Ações de medicamentos"
              sx={{
                ...secaoMedicamentosSx,
                order: { xs: 2, sm: 0 },
                width: { xs: '100%', sm: 'auto' },
                borderTop: { xs: '1px solid rgba(63,107,86,0.22)', sm: 'none' },
                pt: { xs: 0.75, sm: '3px' },
                '& > button': { flex: { xs: 1, sm: 'initial' } },
              }}
            >
              <Button
                size="small"
                variant="contained"
                disableElevation
                onClick={onFazerPedidosClick}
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
                Fazer Pedidos
              </Button>
              {onEntradaClick ? (
                <>
                  <Box aria-hidden sx={divisorMedicamentosSx} />
                  <Button
                    size="small"
                    variant="contained"
                    disableElevation
                    startIcon={<AddIcon sx={{ fontSize: 15 }} />}
                    onClick={onEntradaClick}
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
                    Medicamento
                  </Button>
                </>
              ) : null}
            </Box>
            <Box aria-hidden sx={divisorMedicamentosSx} />
            <Box
              role="group"
              aria-label="Ferramentas da planilha de medicamentos"
              sx={{
                ...secaoMedicamentosSx,
                order: { xs: 1, sm: 0 },
                ml: { xs: 'auto', sm: 0 },
                '& .MuiIconButton-root': {
                  color: '#1f4d38',
                  borderRadius: '8px',
                  transition: 'background-color 160ms ease, box-shadow 160ms ease',
                },
                '& .MuiIconButton-root:hover': {
                  bgcolor: 'rgba(255,255,255,0.85)',
                  boxShadow: '0 1px 3px rgba(31,77,56,0.12)',
                },
              }}
            >
              {onImportClick ? (
                <Tooltip title={importing ? 'Importando…' : 'Importar planilha'}>
                  <span>
                    <IconButton
                      size="small"
                      onClick={onImportClick}
                      disabled={importing}
                      sx={iconBtnSx}
                    >
                      <UploadFileIcon sx={{ fontSize: 18 }} />
                    </IconButton>
                  </span>
                </Tooltip>
              ) : null}
              <Tooltip title="Histórico de movimentações">
                <IconButton
                  size="small"
                  onClick={() => {
                    setHistoricoSeed(null)
                    setHistoricoOpen(true)
                  }}
                  sx={iconBtnSx}
                >
                  <HistoricoIcon sx={{ fontSize: 18 }} />
                </IconButton>
              </Tooltip>
              <Tooltip title="Gerar documento">
                <span>
                  <IconButton
                    size="small"
                    onClick={() => setGerarOpen(true)}
                    disabled={!visible || value.linhas.length === 0}
                    sx={iconBtnSx}
                  >
                    <GerarDocIcon sx={{ fontSize: 18 }} />
                  </IconButton>
                </span>
              </Tooltip>
              {onExplicacaoClick ? (
                <Tooltip title="Ajuda">
                  <IconButton size="small" onClick={onExplicacaoClick} sx={iconBtnSx}>
                    <HelpIcon sx={{ fontSize: 18 }} />
                  </IconButton>
                </Tooltip>
              ) : null}
            </Box>
          </Box>
          </Box>
        </Box>

        <TableContainer ref={containerRef} sx={{ width: '100%', maxHeight: 'min(70vh, 720px)', overflowX: 'hidden' }}>
          <Table
            ref={colunasAjustaveis.tabelaRef}
            className="tabela-colunas-ajustaveis"
            size="small"
            stickyHeader
            aria-rowcount={linhasVisiveis.length + 1}
            sx={{
              width: '100%',
              tableLayout: 'fixed',
              '& .MuiTableHead-root .MuiTableCell-root': {
                whiteSpace: 'normal',
                overflowWrap: 'anywhere',
                pr: 1.25,
              },
            }}
          >
            <colgroup>
              {percentuais.map((largura, index) => (
                <col key={index} style={{ width: largura }} />
              ))}
            </colgroup>
            <TableHead>
              <TableRow>
                {LISTA_MEDICAMENTOS_COLUNAS.map((col, index) => (
                  <TableCell
                    key={col.key}
                    sx={{
                      ...headerSx,
                      position: 'sticky',
                      top: 0,
                      zIndex: 2,
                    }}
                  >
                    {col.label}
                    <DivisoriaColuna index={index} label={col.label} controle={colunasAjustaveis} />
                  </TableCell>
                ))}
                <TableCell
                  sx={{
                    ...headerSx,
                    textAlign: 'center',
                    px: 0.25,
                    position: 'sticky',
                    top: 0,
                    zIndex: 2,
                  }}
                >
                  <Tooltip title="Marque para incluir o medicamento no pedido. A caixa confirma o clique. Aguarda aparece quando o pedido já foi gerado e o estoque ainda não chegou ao necessário.">
                    <span>Pedidos Necessários</span>
                  </Tooltip>
                  <DivisoriaColuna
                    index={LISTA_MEDICAMENTOS_COLUNAS.length}
                    label="Pedidos Necessários"
                    controle={colunasAjustaveis}
                  />
                </TableCell>
                <TableCell
                  sx={{
                    ...headerSx,
                    textAlign: 'center',
                    position: 'sticky',
                    top: 0,
                    zIndex: 2,
                  }}
                >
                  AÇÕES
                </TableCell>
              </TableRow>
            </TableHead>
            <TableBody ref={bodyRef}>
              {!visible || linhasVisiveis.length === 0 ? (
                <TableRow>
                  <TableCell
                    colSpan={colCount}
                    sx={{ ...cellSx, color: EXCEL_SHEET.mutedText, py: 4, textAlign: 'center' }}
                  >
                    {!visible
                      ? 'Adicione medicamentos — ou importe a planilha de preços — para ver a lista ao vivo.'
                      : filtro.tipo === 'todos'
                        ? 'Nenhum medicamento'
                        : 'Nenhum medicamento neste filtro'}
                  </TableCell>
                </TableRow>
              ) : (
                <>
                  {espacoAntes > 0 ? (
                    <tr aria-hidden="true" className="med-espaco">
                      <td colSpan={colCount} style={{ height: espacoAntes }} />
                    </tr>
                  ) : null}
                  {linhasVisiveis.slice(inicio, fim).map((linha, offset) => (
                    <LinhaMedicamento
                      key={linha.id}
                      linha={linha}
                      index={inicio + offset}
                      editing={editingLinhaId === linha.id}
                      mostrarStatus={mostrarStatus}
                      estadoPedido={
                        estadosPedido.get(chaveMedicamentoPedido(linha.medicamento)) ??
                        ESTADO_PEDIDO_MEDICAMENTO_VAZIO
                      }
                      acoes={acoesLinha}
                    />
                  ))}
                  {espacoDepois > 0 ? (
                    <tr aria-hidden="true" className="med-espaco">
                      <td colSpan={colCount} style={{ height: espacoDepois }} />
                    </tr>
                  ) : null}
                </>
              )}
            </TableBody>
          </Table>
        </TableContainer>
        <DicaCompartilhadaTabela containerRef={containerRef} />
      </Paper>

      <GerarDocumentoModal
        open={gerarOpen}
        disabled={value.linhas.length === 0}
        onClose={() => setGerarOpen(false)}
        onConfirm={async (formato) => {
          await downloadGerarDocumento(
            {
              titulo: 'Lista de medicamentos com preços',
              fileBaseName: 'Lista-Medicamentos',
              headers: LISTA_MEDICAMENTOS_COLUNAS.map((c) => c.label),
              columnWidths: LISTA_MEDICAMENTOS_COLUNAS.map((c) => c.width),
              rows: value.linhas.map((linha) =>
                LISTA_MEDICAMENTOS_COLUNAS.map((c) => String(linha[c.key] ?? '')),
              ),
            },
            formato,
          )
        }}
      />

      <ListaMedicamentoHistoricoMovimentacoesModal
        open={historicoOpen}
        value={value}
        seedLinha={historicoSeed}
        onClose={() => {
          setHistoricoOpen(false)
          setHistoricoSeed(null)
        }}
      />
    </Box>
  )
}

const ListaMedicamentosPlanilhaPreviewMemo = memo(ListaMedicamentosPlanilhaPreviewInterna)

/** Mantém os callbacks estáveis para a tabela só renderizar quando seus dados mudarem. */
export function ListaMedicamentosPlanilhaPreview(props: ListaMedicamentosPlanilhaPreviewProps) {
  const latest = useRef(props)
  useLayoutEffect(() => {
    latest.current = props
  })
  const callbacks = useMemo(
    () => ({
      onImportClick: () => latest.current.onImportClick?.(),
      onEntradaClick: () => latest.current.onEntradaClick?.(),
      onExplicacaoClick: () => latest.current.onExplicacaoClick?.(),
      onEditLinha: (id: string) => latest.current.onEditLinha?.(id),
      onDeleteLinha: (id: string) => latest.current.onDeleteLinha?.(id),
      onMovimentarLinha: (id: string) => latest.current.onMovimentarLinha?.(id),
      onTogglePedido: (id: string, marcado: boolean) =>
        latest.current.onTogglePedido?.(id, marcado),
      onFazerPedidosClick: () => latest.current.onFazerPedidosClick?.(),
    }),
    [],
  )
  return (
    <ListaMedicamentosPlanilhaPreviewMemo
      value={props.value}
      editingLinhaId={props.editingLinhaId}
      importing={props.importing}
      onImportClick={props.onImportClick ? callbacks.onImportClick : undefined}
      onEntradaClick={props.onEntradaClick ? callbacks.onEntradaClick : undefined}
      onExplicacaoClick={props.onExplicacaoClick ? callbacks.onExplicacaoClick : undefined}
      onEditLinha={callbacks.onEditLinha}
      onDeleteLinha={callbacks.onDeleteLinha}
      onMovimentarLinha={callbacks.onMovimentarLinha}
      onTogglePedido={callbacks.onTogglePedido}
      onFazerPedidosClick={callbacks.onFazerPedidosClick}
    />
  )
}
