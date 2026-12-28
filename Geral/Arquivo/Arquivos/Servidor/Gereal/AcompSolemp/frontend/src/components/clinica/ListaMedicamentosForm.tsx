import { useEffect, useRef, useState } from 'react'
import { Add as AddIcon, Close as CloseIcon } from '@mui/icons-material'
import {
  Alert,
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  IconButton,
  Snackbar,
  TextField,
  Typography,
} from '@mui/material'
import type { ListaMedicamentosFormData, ListaMedicamentosLinha } from '@/types'
import { ConmedEscolherAbaModal } from '@/components/clinica/ConmedEscolherAbaModal'
import { ListaMedicamentoMovimentacaoModal } from '@/components/clinica/ListaMedicamentoMovimentacaoModal'
import { ListaMedicamentoFazerPedidosModal } from '@/components/clinica/ListaMedicamentoFazerPedidosModal'
import { fecharPedidosMedicamentoRepostos } from '@/utils/listaMedicamentosPedidos'
import { ListaMedicamentosPlanilhaPreview } from '@/components/clinica/ListaMedicamentosPlanilhaPreview'
import { MedicamentoAbasExplicacaoModal } from '@/components/clinica/MedicamentoAbasExplicacaoModal'
import {
  aplicarMovimentacaoListaMedicamentos,
  createEmptyListaMedicamentosLinha,
  formatListaMedAvisoValidadeDias,
  formatListaMedNeb,
  formatListaMedNome,
  formatListaMedPreco,
  formatListaMedQtd,
  formatListaMedUf,
  formatListaMedLote,
  formatListaMedValidade,
  linhaListaMedicamentosHasContent,
  normalizeListaMedicamentosForm,
  normalizarLinhasEditadasListaMedicamentos,
  withNormalizedListaMedicamentosLinha,
} from '@/utils/listaMedicamentosForm'
import {
  findListaMedicamentosSheetIndex,
  loadListaMedicamentosSheetsFromFile,
  mergeListaMedicamentosImport,
  parseListaMedicamentosFromGrid,
  substituirListaMedicamentosImport,
} from '@/utils/listaMedicamentosImport'
import {
  ImportarPlanilhaOpcoesModal,
  type ModoImportacaoPlanilha,
} from '@/components/clinica/ImportarPlanilhaOpcoesModal'
import type { SpreadsheetSheetImport } from '@/utils/consumoMaterialOds'
import { useUsuarioRegistroEstoque } from '@/contexts/AuthContext'
import {
  arquivarHistoricoMedicamentos,
  quantidadeMedicamentoAlterada,
  registrarAjusteMedicamento,
  registrarCadastroMedicamento,
  registrarExclusaoMedicamento,
} from '@/utils/listaMedicamentosHistorico'

interface ListaMedicamentosFormProps {
  value: ListaMedicamentosFormData
  onChange: (next: ListaMedicamentosFormData) => void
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

function cloneLinha(linha: ListaMedicamentosLinha): ListaMedicamentosLinha {
  return { ...linha }
}

export function ListaMedicamentosForm({ value, onChange }: ListaMedicamentosFormProps) {
  const usuarioRegistro = useUsuarioRegistroEstoque()
  const [linhaDraft, setLinhaDraft] = useState<ListaMedicamentosLinha>(() =>
    createEmptyListaMedicamentosLinha(),
  )
  const [editingLinhaId, setEditingLinhaId] = useState<string | null>(null)
  const [entradaModalOpen, setEntradaModalOpen] = useState(false)
  const [motivoAjuste, setMotivoAjuste] = useState('')
  const [erroMotivoAjuste, setErroMotivoAjuste] = useState(false)
  const motivoAjusteRef = useRef<HTMLTextAreaElement | null>(null)
  const linhaEmEdicao = editingLinhaId
    ? value.linhas.find((linha) => linha.id === editingLinhaId)
    : undefined
  const exigeMotivoAjuste = Boolean(
    linhaEmEdicao && quantidadeMedicamentoAlterada(linhaEmEdicao, linhaDraft),
  )
  const importInputRef = useRef<HTMLInputElement | null>(null)
  const [importing, setImporting] = useState(false)
  const [importOpcoesOpen, setImportOpcoesOpen] = useState(false)
  const modoImportacaoRef = useRef<ModoImportacaoPlanilha>('manter')
  const valueRef = useRef(value)
  valueRef.current = value
  const [explicacaoOpen, setExplicacaoOpen] = useState(false)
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
  const [movimentacaoLinhaId, setMovimentacaoLinhaId] = useState<string | null>(null)
  const [fazerPedidosOpen, setFazerPedidosOpen] = useState(false)

  const movimentacaoLinha =
    value.linhas.find((l) => l.id === movimentacaoLinhaId) ?? null

  useEffect(() => {
    const next = fecharPedidosMedicamentoRepostos(value)
    if (next !== value) onChange(next)
  }, [value, onChange])

  const applyImportedSheet = (sheet: SpreadsheetSheetImport) => {
    const parsed = normalizeListaMedicamentosForm(parseListaMedicamentosFromGrid(sheet.rows))
    if (parsed.linhas.length === 0) {
      setImportFeedback({
        open: true,
        severity: 'error',
        message:
          'Não foi possível identificar a lista de medicamentos nessa aba. Verifique se há as colunas NEB, Medicamento, UF e Preço.',
      })
      return
    }
    const atual = valueRef.current
    const substituir = modoImportacaoRef.current === 'substituir'
    const next = substituir
      ? substituirListaMedicamentosImport(atual, parsed, { usuario: usuarioRegistro })
      : mergeListaMedicamentosImport(atual, parsed, { usuario: usuarioRegistro })
    onChange(next)
    if (substituir) {
      setMovimentacaoLinhaId(null)
      if (editingLinhaId) {
        setEditingLinhaId(null)
        setEntradaModalOpen(false)
        setLinhaDraft(createEmptyListaMedicamentosLinha())
      }
    }
    const adicionados = next.linhas.length - atual.linhas.length
    const aba = sheet.nome ? ` (aba “${sheet.nome}”)` : ''
    setImportFeedback({
      open: true,
      severity: 'success',
      message: substituir
        ? `Planilha substituída${aba}: ${next.linhas.length} medicamento(s).`
        : `Planilha importada${aba}: ${adicionados} medicamento(s) adicionado(s), ${parsed.linhas.length - adicionados} repetido(s) mantido(s) como estavam.`,
    })
  }

  const handleImportClick = () => {
    setImportOpcoesOpen(true)
  }

  const handleImportFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setImporting(true)
    try {
      const sheets = await loadListaMedicamentosSheetsFromFile(file)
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
      const preferred = findListaMedicamentosSheetIndex(sheets)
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

  const persistLinhas = (linhas: ListaMedicamentosLinha[]) => {
    const proximas = normalizarLinhasEditadasListaMedicamentos(linhas, value.linhas)
    let historicoExcluidos = value.historicoExcluidos
    const ids = new Set(proximas.map((linha) => linha.id))
    const removidas = value.linhas.filter((linha) => !ids.has(linha.id))
    if (removidas.length) {
      historicoExcluidos = arquivarHistoricoMedicamentos(
        historicoExcluidos,
        removidas.map((linha) => registrarExclusaoMedicamento(linha, 'exclusao', usuarioRegistro)),
      )
    }
    onChange({
      ...value,
      linhas: proximas,
      ...(historicoExcluidos ? { historicoExcluidos } : {}),
    })
  }

  const updateDraft = (patch: Partial<Omit<ListaMedicamentosLinha, 'id'>>) => {
    setLinhaDraft((prev) => withNormalizedListaMedicamentosLinha({ ...prev, ...patch }))
  }

  const limparMotivoAjuste = () => {
    setMotivoAjuste('')
    setErroMotivoAjuste(false)
  }

  const resetLinhaForm = () => {
    limparMotivoAjuste()
    setLinhaDraft(createEmptyListaMedicamentosLinha())
    setEditingLinhaId(null)
    setEntradaModalOpen(false)
  }

  const openEntradaNovo = () => {
    limparMotivoAjuste()
    setEditingLinhaId(null)
    setLinhaDraft(createEmptyListaMedicamentosLinha())
    setEntradaModalOpen(true)
  }

  const handleAdicionarLinha = () => {
    const ready = withNormalizedListaMedicamentosLinha(linhaDraft)
    if (editingLinhaId) {
      const atual = value.linhas.find((l) => l.id === editingLinhaId)
      if (atual && quantidadeMedicamentoAlterada(atual, ready) && !motivoAjuste.trim()) {
        setErroMotivoAjuste(true)
        motivoAjusteRef.current?.focus()
        return
      }
      const nomeKey = ready.medicamento.trim().toUpperCase()
      persistLinhas(
        value.linhas.map((l) => {
          if (l.id === editingLinhaId) {
            return registrarAjusteMedicamento(
              l,
              { ...ready, id: editingLinhaId, movimentacoes: l.movimentacoes },
              usuarioRegistro,
              'Edição do medicamento',
              motivoAjuste,
            )
          }
          if (nomeKey && l.medicamento.trim().toUpperCase() === nomeKey) {
            return { ...l, estoqueNecessario: ready.estoqueNecessario }
          }
          return l
        }),
      )
      resetLinhaForm()
      return
    }
    if (!linhaListaMedicamentosHasContent(ready) || !ready.medicamento.trim()) {
      if (!ready.medicamento.trim()) {
        setImportFeedback({
          open: true,
          severity: 'error',
          message: 'Informe o nome do medicamento.',
        })
      }
      return
    }
    const nomeKey = ready.medicamento.trim().toUpperCase()
    persistLinhas([
      ...value.linhas.map((linha) =>
        nomeKey && linha.medicamento.trim().toUpperCase() === nomeKey
          ? { ...linha, estoqueNecessario: ready.estoqueNecessario || linha.estoqueNecessario }
          : linha,
      ),
      registrarCadastroMedicamento(ready, 'cadastro', usuarioRegistro),
    ])
    resetLinhaForm()
  }

  const handleEditLinha = (id: string) => {
    const found = value.linhas.find((l) => l.id === id)
    if (!found) return
    limparMotivoAjuste()
    setEditingLinhaId(id)
    const necessario =
      (found.estoqueNecessario ?? '').trim() ||
      value.linhas.find(
        (linha) =>
          linha.medicamento.trim().toUpperCase() === found.medicamento.trim().toUpperCase() &&
          (linha.estoqueNecessario ?? '').trim(),
      )?.estoqueNecessario ||
      ''
    setLinhaDraft(cloneLinha({ ...found, estoqueNecessario: necessario }))
    setEntradaModalOpen(true)
  }

  const handleDeleteLinha = (id: string) => {
    persistLinhas(value.linhas.filter((l) => l.id !== id))
    if (editingLinhaId === id) resetLinhaForm()
  }

  const handleCancelLinha = () => {
    resetLinhaForm()
  }

  const handleMovimentarLinha = (id: string) => {
    setMovimentacaoLinhaId(id)
  }

  const handleConfirmarMovimentacao = (payload: {
    tipo: 'entrada' | 'saida'
    qtd: string
    data: string
    origemDestino: string
    responsavel: string
    motivoNegativo?: string
  }) => {
    if (!movimentacaoLinhaId) return
    const next = aplicarMovimentacaoListaMedicamentos(value, movimentacaoLinhaId, {
      tipo: payload.tipo,
      qtdRaw: payload.qtd,
      data: payload.data,
      origemDestino: payload.origemDestino,
      responsavel: payload.responsavel,
      usuario: usuarioRegistro,
      motivoNegativo: payload.motivoNegativo,
    })
    if (next === value) {
      setImportFeedback({
        open: true,
        severity: 'error',
        message:
          'Saída bloqueada: estoque ficaria negativo sem motivo de autorização válido.',
      })
      return
    }
    onChange(next)
    setMovimentacaoLinhaId(null)
    setImportFeedback({
      open: true,
      severity: 'success',
      message:
        payload.tipo === 'entrada'
          ? `Entrada de ${payload.qtd} em ${payload.data} registrada.`
          : payload.motivoNegativo
            ? `Saída de ${payload.qtd} com estoque negativo autorizada.`
            : `Saída de ${payload.qtd} em ${payload.data} registrada.`,
    })
  }

  return (
    <Box sx={{ width: '100%', minWidth: 0 }}>
      <input
        ref={importInputRef}
        type="file"
        accept=".xlsx,.ods,application/vnd.openxmlformats-officedocument.spreadsheetml.sheet,application/vnd.oasis.opendocument.spreadsheet"
        hidden
        onChange={handleImportFileChange}
      />
      <ListaMedicamentosPlanilhaPreview
        value={value}
        editingLinhaId={editingLinhaId}
        importing={importing}
        onImportClick={handleImportClick}
        onEntradaClick={openEntradaNovo}
        onExplicacaoClick={() => setExplicacaoOpen(true)}
        onEditLinha={handleEditLinha}
        onDeleteLinha={handleDeleteLinha}
        onMovimentarLinha={handleMovimentarLinha}
        onTogglePedido={(linhaId, marcado) => {
          const alvo = value.linhas.find((linha) => linha.id === linhaId)
          const nomeKey = alvo?.medicamento.trim().toUpperCase() ?? ''
          onChange({
            ...value,
            linhas: value.linhas.map((linha) =>
              nomeKey && linha.medicamento.trim().toUpperCase() === nomeKey
                ? { ...linha, pedidoMarcado: marcado }
                : linha,
            ),
          })
        }}
        onFazerPedidosClick={() => setFazerPedidosOpen(true)}
      />

      <ListaMedicamentoFazerPedidosModal
        open={fazerPedidosOpen}
        value={value}
        onClose={() => setFazerPedidosOpen(false)}
        onPedidoRealizado={(pedido) => {
          onChange({
            ...value,
            linhas: value.linhas.map((linha) => ({ ...linha, pedidoMarcado: false })),
            pedidosRealizados: [pedido, ...(value.pedidosRealizados ?? [])],
            pedidosAbertos: [
              ...new Set([
                ...(value.pedidosAbertos ?? []),
                ...pedido.linhas.map((linha) => linha.linhaId),
              ]),
            ],
          })
        }}
        onExcluirPedido={(pedidoId) => {
          const pedidosRealizados = (value.pedidosRealizados ?? []).filter(
            (pedido) => pedido.id !== pedidoId,
          )
          const aindaPedidos = new Set(
            pedidosRealizados.flatMap((pedido) => pedido.linhas.map((linha) => linha.linhaId)),
          )
          onChange({
            ...value,
            pedidosRealizados,
            pedidosAbertos: (value.pedidosAbertos ?? []).filter((key) => aindaPedidos.has(key)),
          })
        }}
      />

      <Dialog
        open={entradaModalOpen}
        onClose={handleCancelLinha}
        maxWidth="sm"
        fullWidth
        scroll="paper"
      >
        <DialogTitle sx={{ pr: 6, fontWeight: 800 }}>
          {editingLinhaId ? 'Editar medicamento' : 'Entrada de Medicamento'}
          <IconButton
            aria-label="Fechar"
            onClick={handleCancelLinha}
            size="small"
            sx={{ position: 'absolute', right: 8, top: 8 }}
          >
            <CloseIcon fontSize="small" />
          </IconButton>
        </DialogTitle>
        <DialogContent dividers>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
            Cada lote do mesmo medicamento deve ser uma linha (LOTE, VALIDADE e QTD próprios).
          </Typography>
          <Box
            sx={{
              display: 'grid',
              gap: 1.25,
              gridTemplateColumns: { xs: '1fr', sm: '1fr 1fr' },
            }}
          >
            <TextField
              label="Medicamento"
              value={linhaDraft.medicamento}
              onChange={(e) => updateDraft({ medicamento: formatListaMedNome(e.target.value) })}
              size="small"
              fullWidth
              multiline
              minRows={2}
              autoFocus
              sx={multilineFieldSx}
            />
            <TextField
              label="NEB"
              value={linhaDraft.neb}
              onChange={(e) => updateDraft({ neb: formatListaMedNeb(e.target.value) })}
              placeholder="BR3268550"
              size="small"
              fullWidth
              sx={compactFieldSx}
            />
            <TextField
              label="UF"
              value={linhaDraft.uf}
              onChange={(e) => updateDraft({ uf: formatListaMedUf(e.target.value) })}
              placeholder="SE"
              size="small"
              fullWidth
              sx={compactFieldSx}
            />
            <TextField
              label="LOTE"
              value={linhaDraft.lote}
              onChange={(e) => updateDraft({ lote: formatListaMedLote(e.target.value) })}
              placeholder="Lote"
              size="small"
              fullWidth
              sx={compactFieldSx}
            />
            <TextField
              label="VALIDADE"
              value={linhaDraft.validade}
              onChange={(e) => updateDraft({ validade: formatListaMedValidade(e.target.value) })}
              placeholder="dd/mm/aaaa"
              size="small"
              fullWidth
              sx={compactFieldSx}
            />
            <TextField
              label="QTD"
              value={linhaDraft.qtd}
              onChange={(e) => {
                updateDraft({ qtd: formatListaMedQtd(e.target.value) })
                setErroMotivoAjuste(false)
              }}
              placeholder="0"
              size="small"
              fullWidth
              sx={compactFieldSx}
            />
            <TextField
              label="Estoque necessário"
              value={linhaDraft.estoqueNecessario ?? ''}
              onChange={(e) =>
                updateDraft({ estoqueNecessario: formatListaMedQtd(e.target.value) })
              }
              placeholder="Ex.: 100"
              size="small"
              fullWidth
              sx={compactFieldSx}
            />
            <TextField
              label="Aviso validade (dias)"
              value={linhaDraft.avisoValidadeDias}
              onChange={(e) =>
                updateDraft({
                  avisoValidadeDias: formatListaMedAvisoValidadeDias(e.target.value),
                })
              }
              placeholder="Ex.: 30"
              size="small"
              fullWidth
              sx={compactFieldSx}
            />
            <TextField
              label="Estoque Baixo"
              value={linhaDraft.estoqueBaixo}
              onChange={(e) => updateDraft({ estoqueBaixo: formatListaMedQtd(e.target.value) })}
              placeholder="Limiar de alerta"
              size="small"
              fullWidth
              sx={compactFieldSx}
            />
            <TextField
              label="Preço referência 2026"
              value={linhaDraft.precoReferencia}
              onChange={(e) => updateDraft({ precoReferencia: e.target.value })}
              onBlur={() =>
                updateDraft({
                  precoReferencia: formatListaMedPreco(linhaDraft.precoReferencia),
                })
              }
              placeholder="R$ 0,00"
              size="small"
              fullWidth
              sx={{ ...compactFieldSx, gridColumn: { sm: '1 / -1' } }}
            />
            {exigeMotivoAjuste ? (
              <TextField
                label="Motivo do ajuste de quantidade"
                value={motivoAjuste}
                onChange={(e) => {
                  setMotivoAjuste(e.target.value)
                  if (e.target.value.trim()) setErroMotivoAjuste(false)
                }}
                required
                error={erroMotivoAjuste}
                helperText={
                  erroMotivoAjuste
                    ? 'Informe o motivo da alteração da quantidade.'
                    : `A quantidade será alterada de ${linhaEmEdicao?.qtd || '0'} para ${linhaDraft.qtd || '0'}.`
                }
                placeholder="Ex.: erro de digitação ou contagem de inventário"
                size="small"
                fullWidth
                multiline
                minRows={2}
                inputRef={motivoAjusteRef}
                slotProps={{ htmlInput: { maxLength: 500 } }}
                sx={multilineFieldSx}
              />
            ) : null}
          </Box>
        </DialogContent>
        <DialogActions sx={{ px: 2.5, py: 1.5 }}>
          <Button onClick={handleCancelLinha} sx={{ textTransform: 'none' }}>
            Cancelar
          </Button>
          <Button
            variant="contained"
            startIcon={<AddIcon />}
            onClick={handleAdicionarLinha}
            sx={{ textTransform: 'none', fontWeight: 700 }}
          >
            {editingLinhaId ? 'Salvar medicamento' : 'Adicionar medicamento'}
          </Button>
        </DialogActions>
      </Dialog>

      <ListaMedicamentoMovimentacaoModal
        open={Boolean(movimentacaoLinha)}
        linha={movimentacaoLinha}
        onClose={() => setMovimentacaoLinhaId(null)}
        onConfirm={handleConfirmarMovimentacao}
      />
      <ImportarPlanilhaOpcoesModal
        open={importOpcoesOpen}
        tipo="medicamentos"
        quantidadeAtual={value.linhas.length}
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
            ? `O arquivo “${sheetPicker.fileName}” tem várias abas. Escolha qual aba deseja importar (ex.: Planilha1).`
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
    </Box>
  )
}
