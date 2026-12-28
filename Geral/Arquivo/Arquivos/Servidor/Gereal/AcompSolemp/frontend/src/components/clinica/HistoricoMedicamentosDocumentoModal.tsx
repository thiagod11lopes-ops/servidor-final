import { useEffect, useState } from 'react'
import {
  Alert,
  Box,
  Button,
  CircularProgress,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Typography,
} from '@mui/material'
import type { ListaMedicamentoHistoricoItem } from '@/utils/listaMedicamentosForm'
import {
  categoriaHistoricoMedicamento,
  LISTA_MED_HISTORICO_CATEGORIAS,
} from '@/utils/listaMedicamentosForm'
import type { GerarDocumentoTabela, PdfTabelaPreparado } from '@/utils/gerarDocumentoTabela'

function texto(value: string | null | undefined): string {
  return value?.trim() || '—'
}

function dataRegistro(createdAt: string): string {
  if (!createdAt) return ''
  const d = new Date(createdAt)
  if (Number.isNaN(d.getTime())) return ''
  const p = (n: number) => String(n).padStart(2, '0')
  return `${p(d.getDate())}/${p(d.getMonth() + 1)}/${d.getFullYear()} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

function montarTabela(
  items: ListaMedicamentoHistoricoItem[],
  total: number,
  filtrado: boolean,
): GerarDocumentoTabela {
  return {
    titulo: filtrado
      ? `Histórico de movimentações de medicamentos — filtrado (${items.length} de ${total})`
      : 'Histórico de movimentações de medicamentos',
    fileBaseName: 'Historico-movimentacoes-medicamentos',
    headers: [
      'Data',
      'Tipo',
      'QTD',
      'Medicamento',
      'NEB',
      'Lote / Validade',
      'UF',
      'Origem / Destino',
      'Responsável',
      'Estoque −/+',
      'Autorização negativa',
    ],
    columnWidths: [125, 105, 48, 150, 75, 90, 48, 190, 140, 70, 85],
    preservarQuebrasLinha: true,
    fonteMinimaPdf: 10,
    rows: items.map((item) => {
      const categoria = categoriaHistoricoMedicamento(item)
      const exclusao = categoria === 'exclusao' || categoria === 'exclusao_importacao'
      const registro = dataRegistro(item.createdAt)
      return [
        [texto(item.data), registro ? `Registrado em\n${registro}` : ''].filter(Boolean).join('\n'),
        LISTA_MED_HISTORICO_CATEGORIAS[categoria],
        exclusao
          ? texto(item.estoqueAntes ?? item.qtd)
          : `${item.tipo === 'entrada' ? '+' : '−'}${texto(item.qtd)}`,
        [texto(item.medicamento), item.medicamentoExcluido ? 'Excluído' : '']
          .filter(Boolean)
          .join('\n'),
        texto(item.neb),
        [texto(item.lote), texto(item.validade)].join('\n'),
        texto(item.uf),
        [
          texto(item.origemDestino),
          item.motivoAjuste ? `Motivo: ${item.motivoAjuste}` : '',
        ]
          .filter(Boolean)
          .join('\n'),
        `${texto(item.responsavel)}\nUsuário conectado: ${item.usuarioNome?.trim() || 'Não registrado'}`,
        item.estoqueAntes != null || item.estoqueDepois != null
          ? `${texto(item.estoqueAntes)} → ${texto(item.estoqueDepois)}`
          : '—',
        item.autorizouNegativo ? texto(item.motivoNegativo || 'Autorizado') : '—',
      ]
    }),
  }
}

interface Props {
  items: ListaMedicamentoHistoricoItem[]
  total: number
  filtrado: boolean
  onClose: () => void
}

export function HistoricoMedicamentosDocumentoModal({ items, total, filtrado, onClose }: Props) {
  const [preparado, setPreparado] = useState<PdfTabelaPreparado | null>(null)
  const [erro, setErro] = useState('')
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    let cancelado = false
    setPreparado(null)
    setErro('')
    void (async () => {
      try {
        const { prepararTabelaPdf } = await import('@/utils/gerarDocumentoTabela')
        const resultado = await prepararTabelaPdf(montarTabela(items, total, filtrado))
        if (!cancelado) setPreparado(resultado)
      } catch (err) {
        if (!cancelado) {
          setErro(err instanceof Error ? err.message : 'Falha ao calcular as folhas do documento.')
        }
      }
    })()
    return () => {
      cancelado = true
    }
  }, [items, total, filtrado])

  const gerar = async () => {
    if (!preparado || busy) return
    setBusy(true)
    setErro('')
    try {
      const { downloadTabelaAsPdf } = await import('@/utils/gerarDocumentoTabela')
      await downloadTabelaAsPdf(preparado.table, preparado)
      onClose()
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Falha ao gerar o documento.')
    } finally {
      setBusy(false)
    }
  }

  const folhas = preparado?.paginas.length ?? 0

  return (
    <Dialog open onClose={busy ? undefined : onClose} maxWidth="xs" fullWidth>
      <DialogTitle sx={{ fontWeight: 700 }}>Gerar documento do histórico</DialogTitle>
      <DialogContent dividers>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
          {filtrado
            ? `O documento incluirá ${items.length} de ${total} registro(s), conforme os filtros aplicados.`
            : `O documento incluirá ${items.length} registro(s) do histórico.`}
        </Typography>
        {!preparado && !erro ? (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 1.5 }}>
            <CircularProgress size={20} />
            <Typography variant="body2">Calculando a quantidade de folhas…</Typography>
          </Box>
        ) : null}
        {preparado ? (
          <Box
            role="status"
            sx={{
              p: 2,
              borderRadius: 2,
              bgcolor: '#d3e2da',
              color: '#1f4d38',
              textAlign: 'center',
            }}
          >
            <Typography variant="h5" sx={{ fontWeight: 800 }}>
              {folhas} {folhas === 1 ? 'folha' : 'folhas'}
            </Typography>
            <Typography variant="body2">PDF em A4 paisagem</Typography>
          </Box>
        ) : null}
        {erro ? (
          <Alert severity="error" sx={{ mt: 1.5 }}>
            {erro}
          </Alert>
        ) : null}
      </DialogContent>
      <DialogActions sx={{ px: 2.5, py: 1.5 }}>
        <Button onClick={onClose} disabled={busy} sx={{ textTransform: 'none' }}>
          Cancelar
        </Button>
        <Button
          variant="contained"
          onClick={() => void gerar()}
          disabled={!preparado || busy}
          sx={{ textTransform: 'none' }}
        >
          {busy ? 'Gerando…' : 'Gerar PDF'}
        </Button>
      </DialogActions>
    </Dialog>
  )
}
