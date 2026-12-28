import { useMemo, useState } from 'react'
import { useLocation } from 'react-router-dom'
import { Box, Tab, Tabs, Typography } from '@mui/material'
import ArchiveIcon from '@mui/icons-material/Archive'
import type { ProcessoArquivado } from '@/types'
import { ProcessosArquivadosTable } from '@/components/workflow/ProcessosArquivadosTable'
import { usePortalPaths } from '@/contexts/DemoRouteContext'
import { pathTimelinesDoPortal, type AbaArquivadosSetor } from '@/utils/setorNav'
import { etapaArquivoMostraEmpenho } from '@/utils/processoArquivamento'
import { etapaExibeValorIndenizar } from '@/utils/pedidoIndenizacaoImh'

function maisRecentesPrimeiro(processos: ProcessoArquivado[]): ProcessoArquivado[] {
  return [...processos].sort(
    (a, b) => new Date(b.concluidoEm).getTime() - new Date(a.concluidoEm).getTime(),
  )
}

export function ArquivadosSetorConteudo({
  abas,
  processos,
  emptyMessage,
}: {
  abas: AbaArquivadosSetor[]
  processos: ProcessoArquivado[]
  emptyMessage: string
}) {
  const { navigatePortal } = usePortalPaths()
  const location = useLocation()
  const timelinesPath = pathTimelinesDoPortal(location.pathname)
  const [aba, setAba] = useState(0)
  const variasAbas = abas.length > 1
  const abaAtual = variasAbas ? abas[Math.min(aba, abas.length - 1)] : abas[0]
  const visiveis = useMemo(() => {
    const base = abaAtual
      ? processos.filter((processo) => processo.etapaChave === abaAtual.etapa)
      : processos
    return maisRecentesPrimeiro(base)
  }, [abaAtual, processos])

  return (
    <>
      {variasAbas ? (
        <Tabs
          value={Math.min(aba, abas.length - 1)}
          onChange={(_, value: number) => setAba(value)}
          variant="scrollable"
          scrollButtons="auto"
          sx={{ mb: 2 }}
        >
          {abas.map((item) => {
            const total = processos.filter((processo) => processo.etapaChave === item.etapa).length
            return <Tab key={item.etapa} label={`${item.label} (${total})`} />
          })}
        </Tabs>
      ) : null}

      {visiveis.length === 0 ? (
        <Box sx={{ textAlign: 'center', py: 4 }}>
          <ArchiveIcon sx={{ fontSize: 48, color: 'text.disabled', mb: 1 }} />
          <Typography color="text.secondary">{emptyMessage}</Typography>
        </Box>
      ) : (
        <ProcessosArquivadosTable
          key={abaAtual?.etapa ?? 'unico'}
          processos={visiveis}
          emptyMessage={emptyMessage}
          showEmpenho={etapaArquivoMostraEmpenho(abaAtual?.etapa)}
          showNotaFiscal={abaAtual?.etapa === 'DIV_MAT_EMPENHADO'}
          showValorIndenizado={etapaExibeValorIndenizar(abaAtual?.etapa)}
          onAbrirTimeline={(processo) =>
            navigatePortal(
              `${timelinesPath}/${processo.pedidoId}?etapa=${encodeURIComponent(processo.etapaChave)}`,
            )
          }
        />
      )}
    </>
  )
}
