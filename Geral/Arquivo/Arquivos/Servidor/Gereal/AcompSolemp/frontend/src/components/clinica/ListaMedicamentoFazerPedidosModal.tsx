import { useEffect, useMemo, useRef, useState } from 'react'
import {
  Box,
  Button,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  TextField,
  Typography,
} from '@mui/material'
import type {
  ListaMedicamentoPedidoLinha,
  ListaMedicamentoPedidoRealizado,
  ListaMedicamentosFormData,
} from '@/types'
import { formatListaMedQtd } from '@/utils/listaMedicamentosForm'
import {
  linhasPedidoMedicamentoAtual,
  medicamentosMarcadosForaDoPedido,
  medicamentosPedidoAguardandoReposicao,
  medicamentosSemEstoqueNecessario,
  proximoNumeroPedidoMedicamento,
  totalGeralPedidoMedicamento,
} from '@/utils/listaMedicamentosPedidos'
import { downloadGerarDocumento } from '@/utils/gerarDocumentoTabela'

interface ListaMedicamentoFazerPedidosModalProps {
  open: boolean
  value: ListaMedicamentosFormData
  onClose: () => void
  onPedidoRealizado: (pedido: ListaMedicamentoPedidoRealizado) => void
  onExcluirPedido: (pedidoId: string) => void
}

function formatarDataPedido(iso: string): string {
  const data = new Date(iso)
  if (Number.isNaN(data.getTime())) return iso
  return data.toLocaleString('pt-BR')
}

async function gerarPdfPedido(
  linhas: ListaMedicamentoPedidoLinha[],
  fileBaseName: string,
  meta: { numero: string; criadoEm: string; totalGeral: string },
) {
  await downloadGerarDocumento(
    {
      titulo: `Pedido de medicamentos ${meta.numero} — ${formatarDataPedido(meta.criadoEm)}`,
      fileBaseName,
      headers: [
        'Medicamento',
        'UF',
        'Preço unitário',
        'QTD atual',
        'Necessário',
        'Quantidade a pedir',
        'Total',
      ],
      columnWidths: [250, 56, 110, 80, 90, 120, 110],
      rows: [
        ...linhas.map((linha) => [
          linha.medicamento,
          linha.uf || '—',
          linha.precoUnitario || '—',
          linha.estoqueAtual || '—',
          linha.estoqueNecessario || '—',
          linha.quantidadePedir || '—',
          linha.total || '—',
        ]),
        ['Total geral', '', '', '', '', '', meta.totalGeral || '—'],
      ],
    },
    'pdf',
  )
}

function TabelaPedido({
  linhas,
  editavel,
  onQuantidadeChange,
}: {
  linhas: ListaMedicamentoPedidoLinha[]
  editavel: boolean
  onQuantidadeChange?: (linhaId: string, quantidade: string) => void
}) {
  if (linhas.length === 0) {
    return (
      <Typography variant="body2" color="text.secondary">
        Nenhum medicamento no pedido atual. O item entra quando o Estoque necessário está
        preenchido, o estoque válido está abaixo dessa meta e o medicamento foi marcado em Pedidos Necessários ou
        chegou ao Estoque Baixo. Lotes vencidos ficam de fora da soma. Pedido já gerado espera a
        reposição.
      </Typography>
    )
  }
  return (
    <Table size="small">
      <TableHead>
        <TableRow>
          <TableCell>Medicamento</TableCell>
          <TableCell>UF</TableCell>
          <TableCell>Preço unitário</TableCell>
          <TableCell>QTD atual</TableCell>
          <TableCell>Necessário</TableCell>
          <TableCell>Quantidade a pedir</TableCell>
          <TableCell>Total</TableCell>
        </TableRow>
      </TableHead>
      <TableBody>
        {linhas.map((linha) => (
          <TableRow key={linha.linhaId}>
            <TableCell>{linha.medicamento}</TableCell>
            <TableCell>{linha.uf || '—'}</TableCell>
            <TableCell>{linha.precoUnitario || '—'}</TableCell>
            <TableCell>{linha.estoqueAtual || '—'}</TableCell>
            <TableCell>{linha.estoqueNecessario || '—'}</TableCell>
            <TableCell sx={{ width: 150 }}>
              {editavel ? (
                <TextField
                  size="small"
                  value={linha.quantidadePedir}
                  onChange={(e) =>
                    onQuantidadeChange?.(linha.linhaId, formatListaMedQtd(e.target.value))
                  }
                  fullWidth
                />
              ) : (
                linha.quantidadePedir || '—'
              )}
            </TableCell>
            <TableCell>{linha.total || '—'}</TableCell>
          </TableRow>
        ))}
      </TableBody>
    </Table>
  )
}

export function ListaMedicamentoFazerPedidosModal({
  open,
  value,
  onClose,
  onPedidoRealizado,
  onExcluirPedido,
}: ListaMedicamentoFazerPedidosModalProps) {
  const [quantidades, setQuantidades] = useState<Record<string, string>>({})
  const [pedidoAbertoId, setPedidoAbertoId] = useState<string | null>(null)
  const [pedidoParaExcluirId, setPedidoParaExcluirId] = useState<string | null>(null)
  const [gerando, setGerando] = useState(false)
  const [erro, setErro] = useState('')
  const [confirmacao, setConfirmacao] = useState('')

  useEffect(() => {
    if (!open) return
    setQuantidades({})
    setPedidoAbertoId(null)
    setPedidoParaExcluirId(null)
    setErro('')
    setConfirmacao('')
  }, [open])

  // Mantém o último conteúdo durante a animação de fechamento, sem recalcular.
  const dadosRef = useRef<{
    linhasAtuais: ListaMedicamentoPedidoLinha[]
    realizados: ListaMedicamentoPedidoRealizado[]
    semEstoqueNecessario: string[]
    aguardandoReposicao: string[]
    marcadosFora: ReturnType<typeof medicamentosMarcadosForaDoPedido>
  }>({
    linhasAtuais: [],
    realizados: [],
    semEstoqueNecessario: [],
    aguardandoReposicao: [],
    marcadosFora: [],
  })
  const dados = useMemo(() => {
    if (open) {
      dadosRef.current = {
        linhasAtuais: linhasPedidoMedicamentoAtual(value, quantidades),
        realizados: value.pedidosRealizados ?? [],
        semEstoqueNecessario: medicamentosSemEstoqueNecessario(value),
        aguardandoReposicao: medicamentosPedidoAguardandoReposicao(value),
        marcadosFora: medicamentosMarcadosForaDoPedido(value),
      }
    }
    return dadosRef.current
  }, [open, value, quantidades])
  const { linhasAtuais, realizados, semEstoqueNecessario, aguardandoReposicao, marcadosFora } = dados
  const pedidoAberto = realizados.find((item) => item.id === pedidoAbertoId) ?? null
  const pedidoParaExcluir = realizados.find((item) => item.id === pedidoParaExcluirId) ?? null

  const gerarPedidoAtual = async () => {
    if (linhasAtuais.length === 0) return
    if (linhasAtuais.some((linha) => !linha.quantidadePedir.trim())) {
      setErro('Informe a quantidade a pedir de todos os medicamentos.')
      return
    }
    setGerando(true)
    setErro('')
    try {
      const criadoEm = new Date().toISOString()
      const numero = proximoNumeroPedidoMedicamento(value)
      const totalGeral = totalGeralPedidoMedicamento(linhasAtuais)
      await gerarPdfPedido(linhasAtuais, 'Pedido-Medicamentos', { numero, criadoEm, totalGeral })
      onPedidoRealizado({
        id: `pedido-med-${Date.now()}`,
        numero,
        criadoEm,
        totalGeral,
        linhas: linhasAtuais,
      })
      setConfirmacao(
        `${numero} gerado. Os medicamentos deste pedido ficam em Aguarda até o estoque chegar ao necessário.`,
      )
    } catch (err) {
      setErro(err instanceof Error ? err.message : 'Não foi possível gerar o PDF.')
    } finally {
      setGerando(false)
    }
  }

  return (
    <Dialog open={open} onClose={onClose} maxWidth="lg" fullWidth>
      <DialogTitle sx={{ fontWeight: 800 }}>Fazer Pedidos</DialogTitle>
      <DialogContent dividers>
        <Typography sx={{ fontWeight: 800, mb: 1 }}>Pedido atual</Typography>
        <Typography variant="body2" color="text.secondary" sx={{ mb: 1 }}>
          A quantidade sugerida é o Estoque necessário menos o estoque válido. Lotes vencidos não
          entram nessa soma. Você pode ajustar a quantidade antes de gerar o PDF.
        </Typography>
        {semEstoqueNecessario.length > 0 ? (
          <Typography color="warning.main" variant="body2" sx={{ mb: 1, fontWeight: 700 }}>
            Preencha o Estoque necessário destes medicamentos: {semEstoqueNecessario.join(', ')}.
          </Typography>
        ) : null}
        {marcadosFora.length > 0 ? (
          <Typography color="warning.main" variant="body2" sx={{ mb: 1, fontWeight: 700 }}>
            Marcados em Pedidos Necessários e ainda fora do pedido:{' '}
            {marcadosFora.map((item) => `${item.medicamento} (${item.motivo})`).join(' ')}
          </Typography>
        ) : null}
        {aguardandoReposicao.length > 0 ? (
          <Typography variant="body2" sx={{ mb: 1, fontWeight: 700, color: '#0d47a1' }}>
            Aguardando reposição: {aguardandoReposicao.join(', ')}.
          </Typography>
        ) : null}
        {confirmacao ? (
          <Typography color="success.main" variant="body2" sx={{ mb: 1, fontWeight: 700 }}>
            {confirmacao}
          </Typography>
        ) : null}
        <TabelaPedido
          linhas={linhasAtuais}
          editavel
          onQuantidadeChange={(linhaId, quantidade) =>
            setQuantidades((prev) => ({ ...prev, [linhaId]: quantidade }))
          }
        />
        {erro ? (
          <Typography color="error" variant="body2" sx={{ mt: 1 }}>
            {erro}
          </Typography>
        ) : null}
        <Box sx={{ mt: 1.5, display: 'flex', justifyContent: 'flex-end' }}>
          <Button
            variant="contained"
            disabled={gerando || linhasAtuais.length === 0}
            onClick={() => void gerarPedidoAtual()}
            sx={{ textTransform: 'none' }}
          >
            {gerando ? 'Gerando…' : 'Gerar documento PDF'}
          </Button>
        </Box>

        <Typography sx={{ fontWeight: 800, mt: 2.5, mb: 1 }}>Pedidos realizados</Typography>
        {realizados.length === 0 ? (
          <Typography variant="body2" color="text.secondary">
            Nenhum pedido realizado.
          </Typography>
        ) : (
          <Box sx={{ display: 'grid', gap: 0.75 }}>
            {realizados.map((pedido) => (
              <Box key={pedido.id} sx={{ display: 'flex', alignItems: 'center', gap: 0.75 }}>
                <Button
                  variant={pedido.id === pedidoAbertoId ? 'contained' : 'outlined'}
                  onClick={() => setPedidoAbertoId(pedido.id)}
                  sx={{ flex: 1, justifyContent: 'flex-start', textTransform: 'none' }}
                >
                  {pedido.numero ? `${pedido.numero} · ` : ''}
                  {formatarDataPedido(pedido.criadoEm)} · {pedido.linhas.length} item(ns)
                </Button>
                <Button
                  color="error"
                  variant="outlined"
                  onClick={() => setPedidoParaExcluirId(pedido.id)}
                  sx={{ textTransform: 'none', flexShrink: 0 }}
                >
                  Excluir
                </Button>
              </Box>
            ))}
          </Box>
        )}
        {pedidoAberto ? (
          <Box sx={{ mt: 1.5 }}>
            <TabelaPedido linhas={pedidoAberto.linhas} editavel={false} />
            <Box sx={{ mt: 1.5, display: 'flex', justifyContent: 'flex-end' }}>
              <Button
                variant="outlined"
                onClick={() =>
                  void gerarPdfPedido(pedidoAberto.linhas, 'Pedido-Medicamentos', {
                    numero: pedidoAberto.numero || 'PED',
                    criadoEm: pedidoAberto.criadoEm,
                    totalGeral:
                      pedidoAberto.totalGeral || totalGeralPedidoMedicamento(pedidoAberto.linhas),
                  }).catch((err) =>
                    setErro(err instanceof Error ? err.message : 'Não foi possível gerar o PDF.'),
                  )
                }
                sx={{ textTransform: 'none' }}
              >
                Gerar documento novamente
              </Button>
            </Box>
          </Box>
        ) : null}
      </DialogContent>
      <DialogActions>
        <Button onClick={onClose} sx={{ textTransform: 'none' }}>
          Fechar
        </Button>
      </DialogActions>
      <Dialog
        open={Boolean(pedidoParaExcluir)}
        onClose={() => setPedidoParaExcluirId(null)}
        maxWidth="xs"
        fullWidth
        sx={{ zIndex: (theme) => theme.zIndex.modal + 40 }}
      >
        <DialogTitle sx={{ fontWeight: 800 }}>Excluir pedido</DialogTitle>
        <DialogContent>
          <Typography variant="body2">
            {pedidoParaExcluir
              ? `O pedido ${pedidoParaExcluir.numero ? `${pedidoParaExcluir.numero} de ` : ''}${formatarDataPedido(pedidoParaExcluir.criadoEm)} será excluído. Se o estoque ainda estiver abaixo do necessário, o medicamento pode voltar ao pedido atual.`
              : 'Este pedido realizado será excluído.'}
          </Typography>
        </DialogContent>
        <DialogActions>
          <Button onClick={() => setPedidoParaExcluirId(null)} sx={{ textTransform: 'none' }}>
            Cancelar
          </Button>
          <Button
            color="error"
            variant="contained"
            onClick={() => {
              if (!pedidoParaExcluirId) return
              onExcluirPedido(pedidoParaExcluirId)
              if (pedidoAbertoId === pedidoParaExcluirId) setPedidoAbertoId(null)
              setPedidoParaExcluirId(null)
            }}
            sx={{ textTransform: 'none' }}
          >
            Excluir
          </Button>
        </DialogActions>
      </Dialog>
    </Dialog>
  )
}
