import { useEffect, useMemo, useRef, useState } from 'react'
import { Close as CloseIcon, DescriptionOutlined as DescriptionIcon } from '@mui/icons-material'
import { HistoricoMedicamentosDocumentoModal } from '@/components/clinica/HistoricoMedicamentosDocumentoModal'
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  IconButton,
  InputLabel,
  MenuItem,
  Select,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material'
import type { ListaMedicamentosFormData, ListaMedicamentosLinha } from '@/types'
import {
  categoriaHistoricoMedicamento,
  EMPTY_LISTA_MED_HISTORICO_FILTROS,
  LISTA_MED_HISTORICO_CATEGORIAS,
  filtrarHistoricoMovimentacoesListaMedicamentos,
  type ListaMedicamentoHistoricoCategoria,
  formatListaMedValidade,
  listarHistoricoMovimentacoesListaMedicamentos,
  type ListaMedicamentoHistoricoFiltros,
} from '@/utils/listaMedicamentosForm'

interface ListaMedicamentoHistoricoMovimentacoesModalProps {
  open: boolean
  value: ListaMedicamentosFormData
  seedLinha?: ListaMedicamentosLinha | null
  onClose: () => void
}

const CORES_CATEGORIAS: Record<ListaMedicamentoHistoricoCategoria, { bgcolor: string; color: string }> = {
  cadastro: { bgcolor: '#dbeafe', color: '#1e40af' },
  importacao: { bgcolor: '#e0e7ff', color: '#3730a3' },
  entrada: { bgcolor: '#dcfce7', color: '#166534' },
  saida: { bgcolor: '#ffedd5', color: '#9a3412' },
  imh_baixa: { bgcolor: '#fef3c7', color: '#92400e' },
  imh_devolucao: { bgcolor: '#ccfbf1', color: '#115e59' },
  ajuste: { bgcolor: '#f3e8ff', color: '#6b21a8' },
  exclusao: { bgcolor: '#fee2e2', color: '#991b1b' },
  exclusao_importacao: { bgcolor: '#fee2e2', color: '#991b1b' },
}

function dash(value: string): string {
  const t = value.trim()
  return t || '—'
}

function partesRegistro(createdAt: string): { data: string; hora: string } | null {
  if (!createdAt) return null
  const d = new Date(createdAt)
  if (Number.isNaN(d.getTime())) return null
  const p = (n: number) => String(n).padStart(2, '0')
  return {
    data: `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()}`,
    hora: `${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`,
  }
}

export function ListaMedicamentoHistoricoMovimentacoesModal({
  open,
  value,
  seedLinha = null,
  onClose,
}: ListaMedicamentoHistoricoMovimentacoesModalProps) {
  const [filtros, setFiltros] = useState<ListaMedicamentoHistoricoFiltros>(
    EMPTY_LISTA_MED_HISTORICO_FILTROS,
  )
  const [situacao, setSituacao] = useState('')
  const [documentoOpen, setDocumentoOpen] = useState(false)

  useEffect(() => {
    if (!open) {
      setDocumentoOpen(false)
      return
    }
    setSituacao('')
    if (seedLinha) {
      setFiltros({
        ...EMPTY_LISTA_MED_HISTORICO_FILTROS,
        medicamento: seedLinha.medicamento.trim(),
        neb: seedLinha.neb.trim(),
        lote: seedLinha.lote.trim(),
        validade: seedLinha.validade.trim(),
        uf: seedLinha.uf.trim(),
      })
      return
    }
    setFiltros(EMPTY_LISTA_MED_HISTORICO_FILTROS)
  }, [open, seedLinha?.id])

  // Mantém o último conteúdo durante a animação de fechamento, sem recalcular.
  const todosRef = useRef<ReturnType<typeof listarHistoricoMovimentacoesListaMedicamentos>>([])
  const filtradosRef = useRef<ReturnType<typeof filtrarHistoricoMovimentacoesListaMedicamentos>>([])
  const todos = useMemo(() => {
    if (open) todosRef.current = listarHistoricoMovimentacoesListaMedicamentos(value)
    return todosRef.current
  }, [open, value])
  const filtrados = useMemo(() => {
    if (open) {
      const resultado = filtrarHistoricoMovimentacoesListaMedicamentos(todos, filtros)
      filtradosRef.current = situacao
        ? resultado.filter((item) =>
            situacao === 'excluidos' ? item.medicamentoExcluido : !item.medicamentoExcluido,
          )
        : resultado
    }
    return filtradosRef.current
  }, [open, todos, filtros, situacao])

  const filtrosAtivos = Boolean(situacao) || Object.values(filtros).some((v) => String(v).trim())

  const patchFiltro = (key: keyof ListaMedicamentoHistoricoFiltros, raw: string) => {
    if (key === 'tipo') {
      const tipo = (
        ['entrada', 'saida', 'cadastro', 'importacao', 'imh_baixa', 'imh_devolucao', 'ajuste', 'exclusao', 'exclusao_importacao'] as const
      ).find((opcao) => opcao === raw) ?? ''
      setFiltros((prev) => ({ ...prev, tipo }))
      return
    }
    const next =
      key === 'data' || key === 'validade' ? formatListaMedValidade(raw) : raw
    setFiltros((prev) => ({ ...prev, [key]: next }))
  }

  return (
    <Dialog open={open} onClose={onClose} fullScreen>
      <DialogTitle sx={{ pr: 6, fontWeight: 700 }}>
        Histórico de movimentações
        <IconButton
          aria-label="Fechar"
          onClick={onClose}
          size="small"
          sx={{ position: 'absolute', right: 8, top: 8 }}
        >
          <CloseIcon fontSize="small" />
        </IconButton>
      </DialogTitle>

      <DialogContent
        dividers
        sx={{ display: 'flex', flexDirection: 'column', gap: 1.5, minHeight: 0 }}
      >
        <Box sx={{ display: 'flex', gap: 1, flexWrap: 'wrap', alignItems: 'center' }}>
          <Typography variant="body2" color="text.secondary">
            {filtrados.length} de {todos.length} registro(s)
          </Typography>
          {filtrosAtivos ? (
            <Button
              size="small"
              onClick={() => {
                setFiltros(EMPTY_LISTA_MED_HISTORICO_FILTROS)
                setSituacao('')
              }}
              sx={{ textTransform: 'none' }}
            >
              Limpar filtros
            </Button>
          ) : null}
          <Button
            size="small"
            variant="contained"
            disableElevation
            startIcon={<DescriptionIcon />}
            disabled={filtrados.length === 0}
            onClick={() => setDocumentoOpen(true)}
            sx={{
              ml: 'auto',
              textTransform: 'none',
              fontWeight: 700,
              bgcolor: '#558B71',
              '&:hover': { bgcolor: '#3F6B56' },
            }}
          >
            Gerar documento
          </Button>
        </Box>

        <Box
          sx={{
            display: 'grid',
            flexShrink: 0,
            gridTemplateColumns: {
              xs: '1fr',
              sm: 'repeat(2, minmax(0, 1fr))',
              md: 'repeat(3, minmax(0, 1fr))',
              lg: 'repeat(4, minmax(0, 1fr))',
              xl: 'repeat(6, minmax(0, 1fr))',
            },
            gap: 1.25,
          }}
        >
          <FormControl size="small" fullWidth>
            <InputLabel id="lista-med-hist-tipo-label">Tipo</InputLabel>
            <Select
              labelId="lista-med-hist-tipo-label"
              label="Tipo"
              value={filtros.tipo}
              onChange={(e) => patchFiltro('tipo', String(e.target.value))}
            >
              <MenuItem value="">Todos</MenuItem>
              {Object.entries(LISTA_MED_HISTORICO_CATEGORIAS).map(([categoria, label]) => (
                <MenuItem key={categoria} value={categoria}>
                  {label}
                </MenuItem>
              ))}
            </Select>
          </FormControl>
          {(
            [
              { key: 'buscaPaciente', label: 'Paciente', placeholder: 'Nome ou NIP' },
              { key: 'paciente', label: 'Origem / Destino', placeholder: 'Origem ou destino' },
              { key: 'data', label: 'Data', placeholder: 'dd/mm/aaaa' },
              { key: 'medicamento', label: 'Medicamento', placeholder: 'Nome' },
              { key: 'neb', label: 'NEB', placeholder: 'NEB' },
              { key: 'lote', label: 'LOTE', placeholder: 'Lote' },
              { key: 'validade', label: 'VALIDADE', placeholder: 'dd/mm/aaaa' },
              { key: 'uf', label: 'UF', placeholder: 'UF' },
            ] as const
          ).map((field) => (
            <TextField
              key={field.key}
              size="small"
              label={field.label}
              value={filtros[field.key] ?? ''}
              placeholder={field.placeholder}
              onChange={(e) => patchFiltro(field.key, e.target.value)}
              fullWidth
              slotProps={
                field.key === 'data' || field.key === 'validade'
                  ? { htmlInput: { inputMode: 'numeric', maxLength: 10 } }
                  : undefined
              }
            />
          ))}
          {value.historicoExcluidos?.length ? (
            <FormControl size="small" fullWidth>
              <InputLabel id="lista-med-hist-situacao-label">Situação do medicamento</InputLabel>
              <Select
                labelId="lista-med-hist-situacao-label"
                label="Situação do medicamento"
                value={situacao}
                onChange={(e) => setSituacao(String(e.target.value))}
              >
                <MenuItem value="">Todos</MenuItem>
                <MenuItem value="ativos">Na planilha</MenuItem>
                <MenuItem value="excluidos">Excluídos da planilha</MenuItem>
              </Select>
            </FormControl>
          ) : null}
        </Box>

        <Box
          sx={{
            overflow: 'auto',
            flex: { xs: '0 0 auto', md: '1 1 0' },
            minHeight: { xs: 0, md: 240 },
            maxHeight: { xs: '70vh', md: 'none' },
          }}
        >
          {filtrados.length === 0 ? (
            <Typography color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
              {todos.length === 0
                ? 'Nenhuma movimentação registrada ainda.'
                : 'Nenhum registro corresponde aos filtros.'}
            </Typography>
          ) : (
            <Table size="small" stickyHeader>
              <TableHead>
                <TableRow>
                  {[
                    'Data',
                    'Tipo',
                    'QTD',
                    'Medicamento',
                    'NEB',
                    'LOTE',
                    'VALIDADE',
                    'UF',
                    'Origem / Destino',
                    'Responsável',
                    'Estoque −/+',
                    'Autorização negativa',
                  ].map((label) => (
                    <TableCell key={label} sx={{ fontWeight: 700, whiteSpace: 'normal' }}>
                      {label}
                    </TableCell>
                  ))}
                </TableRow>
              </TableHead>
              <TableBody>
                {filtrados.map((item) => {
                  const entrada = item.tipo === 'entrada'
                  const registro = partesRegistro(item.createdAt)
                  const exclusao =
                    item.origemTipo === 'exclusao' || item.origemTipo === 'exclusao_importacao'
                  const saldoTrail =
                    item.estoqueAntes != null || item.estoqueDepois != null
                      ? `${dash(item.estoqueAntes ?? '')} → ${dash(item.estoqueDepois ?? '')}`
                      : '—'
                  return (
                    <TableRow key={`${item.linhaId}-${item.movId}`} hover>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>
                        {dash(item.data)}
                        {registro ? (
                          <Typography component="div" variant="caption" color="text.secondary">
                            Registrado em
                            <br />
                            {registro.data} {registro.hora}
                          </Typography>
                        ) : null}
                      </TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>
                        <Box
                          component="span"
                          sx={{
                            ...CORES_CATEGORIAS[categoriaHistoricoMedicamento(item)],
                            display: 'inline-block',
                            px: 0.9,
                            py: 0.25,
                            borderRadius: '6px',
                            fontSize: 12,
                            fontWeight: 600,
                            lineHeight: 1.4,
                          }}
                        >
                          {LISTA_MED_HISTORICO_CATEGORIAS[categoriaHistoricoMedicamento(item)]}
                        </Box>
                      </TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>
                        {exclusao
                          ? dash(item.estoqueAntes ?? item.qtd)
                          : `${entrada ? '+' : '−'}${dash(item.qtd)}`}
                      </TableCell>
                      <TableCell>
                        {dash(item.medicamento)}
                        {item.medicamentoExcluido ? (
                          <Typography
                            component="div"
                            variant="caption"
                            sx={{ color: 'text.secondary', fontWeight: 600 }}
                          >
                            Excluído
                          </Typography>
                        ) : null}
                      </TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{dash(item.neb)}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{dash(item.lote)}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{dash(item.validade)}</TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{dash(item.uf)}</TableCell>
                      <TableCell sx={{ minWidth: 220 }}>
                        {dash(item.origemDestino)}
                        {item.motivoAjuste ? (
                          <Typography
                            component="div"
                            variant="caption"
                            color="text.secondary"
                            sx={{ whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' }}
                          >
                            Motivo: {item.motivoAjuste}
                          </Typography>
                        ) : null}
                      </TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>
                        {dash(item.responsavel)}
                        <Typography component="div" variant="caption" color="text.secondary">
                          Usuário conectado: {item.usuarioNome?.trim() || 'Não registrado'}
                        </Typography>
                      </TableCell>
                      <TableCell sx={{ whiteSpace: 'nowrap' }}>{saldoTrail}</TableCell>
                      <TableCell>
                        {item.autorizouNegativo
                          ? dash(item.motivoNegativo ?? 'Autorizado')
                          : '—'}
                      </TableCell>
                    </TableRow>
                  )
                })}
              </TableBody>
            </Table>
          )}
        </Box>
      </DialogContent>

      <DialogActions sx={{ px: 2.5, py: 1.5 }}>
        <Button variant="contained" onClick={onClose} sx={{ textTransform: 'none' }}>
          Fechar
        </Button>
      </DialogActions>
      {open && documentoOpen ? (
        <HistoricoMedicamentosDocumentoModal
          items={filtrados}
          total={todos.length}
          filtrado={filtrosAtivos}
          onClose={() => setDocumentoOpen(false)}
        />
      ) : null}
    </Dialog>
  )
}
