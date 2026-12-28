import { useMemo, useState } from 'react'
import {
  Box,
  Button,
  Chip,
  Tooltip,
  Typography,
} from '@mui/material'
import DescriptionIcon from '@mui/icons-material/Description'
import type { ColumnDef } from '@tanstack/react-table'
import type { ProcessoArquivado } from '@/types'
import { DataTable } from '@/components/common/DataTable'
import { AuditoriaPlanilhaModal } from '@/components/ordenador/AuditoriaPlanilhaModal'
import { pedidoPlanilhaEnvioService } from '@/services/pedidoPlanilhaEnvioService'
import { formatCurrency, formatDateTime } from '@/utils/format'
import { usePedidoIndenizacaoImh } from '@/components/pedido/PedidoValorIndenizado'
import { etapaExibeValorIndenizar } from '@/utils/pedidoIndenizacaoImh'
import { loadAppData, peekAppDataCache } from '@/mocks/seed'

interface ProcessosArquivadosTableProps {
  processos: ProcessoArquivado[]
  emptyMessage?: string
  showSetor?: boolean
  showEmpenho?: boolean
  showNotaFiscal?: boolean
  showValorIndenizado?: boolean
  onAbrirTimeline?: (processo: ProcessoArquivado) => void
}

function ValorIndenizadoArquivoCell({
  pedidoId,
  etapaChave,
}: {
  pedidoId: string
  etapaChave: string
}) {
  const indenizacao = usePedidoIndenizacaoImh(undefined, pedidoId)
  if (!etapaExibeValorIndenizar(etapaChave) || !indenizacao) {
    return (
      <Typography variant="body2" color="text.secondary">
        —
      </Typography>
    )
  }
  const texto = [indenizacao.percentual, formatCurrency(indenizacao.valor)]
    .filter(Boolean)
    .join(' · ')
  return <Chip label={texto} size="small" color="primary" variant="outlined" sx={{ fontWeight: 600 }} />
}

export function ProcessosArquivadosTable({
  processos,
  emptyMessage = 'Nenhum processo arquivado ainda.',
  showSetor = false,
  showEmpenho = true,
  showNotaFiscal = false,
  showValorIndenizado = false,
  onAbrirTimeline,
}: ProcessosArquivadosTableProps) {
  const [planilhaOpen, setPlanilhaOpen] = useState(false)
  const [processoSelecionado, setProcessoSelecionado] = useState<ProcessoArquivado | null>(null)

  const planilhaSelecionada = processoSelecionado
    ? pedidoPlanilhaEnvioService.getForPedido(processoSelecionado.pedidoId)
    : null
  const documentosPedido = useMemo(() => {
    if (!processoSelecionado) {
      return { solempNumero: null as string | null, notaFiscalNumero: null as string | null }
    }
    const data = peekAppDataCache() ?? loadAppData()
    const solemp = data.solemp.find((s) => s.pedidoId === processoSelecionado.pedidoId)
    const nota = data.notasFiscais.find((n) => n.pedidoId === processoSelecionado.pedidoId)
    return {
      solempNumero: solemp?.numero?.trim() || null,
      notaFiscalNumero: nota?.numero?.trim() || null,
    }
  }, [processoSelecionado])

  const podeAbrirPlanilha = (processo: ProcessoArquivado) =>
    processo.etapaChave === 'DIV_MAT_AUDITORIA' ||
    processo.etapaChave === 'DIV_MAT_CONTABILIDADE_IMH' ||
    processo.etapaChave === 'DIV_MAT_CONFECCAO_SOLEMP' ||
    processo.etapaChave === 'DIV_MAT_FINANCAS' ||
    processo.etapaChave === 'DIV_MAT_EMPENHADO'

  const colunas = useMemo<ColumnDef<ProcessoArquivado>[]>(() => {
    const base: ColumnDef<ProcessoArquivado>[] = [
      {
        accessorKey: 'arquivoNome',
        header: 'Arquivo',
        cell: ({ row }) => (
          <Box sx={{ display: 'flex', alignItems: 'center', gap: 0.5 }}>
            <DescriptionIcon fontSize="small" color="action" />
            <Typography variant="body2" sx={{ fontWeight: 600 }}>
              {row.original.arquivoNome}
            </Typography>
          </Box>
        ),
      },
      { accessorKey: 'pedidoNumero', header: 'Processo' },
      { accessorKey: 'clinicaNome', header: 'Clínica' },
    ]

    if (showSetor) {
      base.push({ accessorKey: 'etapaNome', header: 'Setor' })
    }

    if (showEmpenho) {
      base.push({
        accessorKey: 'empenhoNumero',
        header: 'Nº Empenho',
        cell: ({ row }) => {
          const valor = row.original.empenhoNumero?.trim()
          return valor ? (
            <Chip label={valor} size="small" color="warning" variant="outlined" sx={{ fontWeight: 600 }} />
          ) : (
            <Typography variant="body2" color="text.secondary">
              —
            </Typography>
          )
        },
      })
    }

    if (showNotaFiscal) {
      base.push({
        accessorKey: 'notaFiscalNumero',
        header: 'Nº Nota Fiscal',
        cell: ({ row }) => {
          const valor = row.original.notaFiscalNumero?.trim()
          return valor ? (
            <Chip label={valor} size="small" color="info" variant="outlined" sx={{ fontWeight: 600 }} />
          ) : (
            <Typography variant="body2" color="text.secondary">
              —
            </Typography>
          )
        },
      })
    }

    base.push({
      accessorKey: 'valor',
      header: 'Valor',
      cell: ({ getValue }) => formatCurrency(getValue<number>()),
    })

    if (showValorIndenizado) {
      base.push({
        id: 'valorIndenizado',
        header: 'Valor indenizado',
        cell: ({ row }) => (
          <ValorIndenizadoArquivoCell
            pedidoId={row.original.pedidoId}
            etapaChave={row.original.etapaChave}
          />
        ),
      })
    }

    base.push(
      {
        accessorKey: 'concluidoEm',
        header: 'Arquivado em',
        cell: ({ getValue }) => formatDateTime(getValue<string>()),
      },
      {
        accessorKey: 'concluidoPorNome',
        header: 'Por',
      },
      {
        id: 'acoes',
        header: 'Ações',
        cell: ({ row }) => (
          <Box sx={{ display: 'flex', gap: 0.75, flexWrap: 'wrap' }}>
            {onAbrirTimeline ? (
              <Button
                size="small"
                variant="contained"
                onClick={() => onAbrirTimeline(row.original)}
              >
                Ver timeline
              </Button>
            ) : null}
            {podeAbrirPlanilha(row.original) ? (
              <Tooltip title="Abrir planilha arquivada">
                <Button
                  size="small"
                  variant="outlined"
                  onClick={() => {
                    setProcessoSelecionado(row.original)
                    setPlanilhaOpen(true)
                  }}
                >
                  Ver planilha
                </Button>
              </Tooltip>
            ) : onAbrirTimeline ? null : (
              <Chip label={row.original.arquivoNome} size="small" variant="outlined" />
            )}
          </Box>
        ),
      },
    )

    return base
  }, [showSetor, showEmpenho, showNotaFiscal, showValorIndenizado, onAbrirTimeline])

  return (
    <>
      <DataTable data={processos} columns={colunas} emptyMessage={emptyMessage} />

      <AuditoriaPlanilhaModal
        open={planilhaOpen}
        pedidoNumero={processoSelecionado?.pedidoNumero ?? ''}
        planilha={planilhaSelecionada}
        preferFormato={
          processoSelecionado?.etapaChave === 'DIV_MAT_AUDITORIA' ||
          processoSelecionado?.etapaChave === 'DIV_MAT_CONTABILIDADE_IMH'
            ? 'imh'
            : planilhaSelecionada?.divMaterialLinhas?.length
              ? 'divMaterial'
              : processoSelecionado?.etapaChave === 'DIV_MAT_CONFECCAO_SOLEMP' ||
                  processoSelecionado?.etapaChave === 'DIV_MAT_FINANCAS' ||
                  processoSelecionado?.etapaChave === 'DIV_MAT_EMPENHADO'
                ? 'controleSolemp'
                : 'imh'
        }
        title={
          processoSelecionado
            ? `${processoSelecionado.arquivoNome} — ${processoSelecionado.pedidoNumero}`
            : undefined
        }
        solempNumero={documentosPedido.solempNumero}
        notaFiscalNumero={documentosPedido.notaFiscalNumero}
        onClose={() => {
          setPlanilhaOpen(false)
          setProcessoSelecionado(null)
        }}
      />
    </>
  )
}
