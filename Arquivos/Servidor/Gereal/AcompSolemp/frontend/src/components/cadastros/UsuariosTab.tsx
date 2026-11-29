import { useMemo } from 'react'
import { Alert, Box, CircularProgress, Paper, Typography } from '@mui/material'
import type { ColumnDef } from '@tanstack/react-table'
import { useQuery } from '@tanstack/react-query'
import { DataTable } from '@/components/common/DataTable'
import {
  fetchUsuariosHnmdLoginOptions,
  formatFuncoesHnmd,
  type UsuarioHnmdPublico,
} from '@/services/usuariosHnmdService'

interface RegistroCadastro {
  id: string
  /** Nome do setor/clínica cadastrado no servidor */
  setor: string
  responsavel: string
  ativo: boolean
}

function formatResponsavelHnmd(row: UsuarioHnmdPublico): string {
  const nome = (row.nomeGuerra || row.nome || '').trim() || '—'
  const posto = (row.postoGraduacao || '').trim()
  if (posto && nome !== '—') return `${posto} ${nome}`
  return nome
}

function formatSetorHnmd(row: UsuarioHnmdPublico): string {
  const setorNome = row.setorNome.trim()
  const isClinica = row.funcoes.includes('CLINICA')
  if (isClinica && setorNome) return setorNome
  if (setorNome) return setorNome
  if (row.isGestor) return 'Gestor'
  const funcoes = formatFuncoesHnmd(row.funcoes)
  return funcoes || row.codigo || '—'
}

function buildRegistrosDoServidor(rows: UsuarioHnmdPublico[]): RegistroCadastro[] {
  return rows.map((row) => ({
    id: row.id || row.codigo,
    setor: formatSetorHnmd(row),
    responsavel: formatResponsavelHnmd(row),
    ativo: row.hasPassword || row.isGestor,
  }))
}

export function UsuariosTab() {
  const {
    data: rows = [],
    isPending,
    isFetching,
    error,
  } = useQuery({
    queryKey: ['usuarios-hnmd'],
    queryFn: () => fetchUsuariosHnmdLoginOptions(),
    staleTime: 30_000,
    refetchOnMount: false,
    refetchOnWindowFocus: false,
  })

  const registros = useMemo(() => buildRegistrosDoServidor(rows), [rows])
  const showSpinner = isPending && rows.length === 0

  const colunas = useMemo<ColumnDef<RegistroCadastro>[]>(
    () => [
      { accessorKey: 'setor', header: 'Setor' },
      {
        accessorKey: 'responsavel',
        header: 'Responsável',
        cell: ({ row }) => row.original.responsavel,
      },
      {
        accessorKey: 'ativo',
        header: 'Status',
        cell: ({ getValue }) => (getValue<boolean>() ? 'Ativo' : 'Aguardando senha'),
      },
    ],
    [],
  )

  return (
    <Box>
      {error ? (
        <Alert severity="error" sx={{ mb: 2 }}>
          {error instanceof Error ? error.message : 'Falha ao carregar cadastros do servidor.'}
        </Alert>
      ) : null}

      <Alert severity="info" sx={{ mb: 2 }}>
        Os cadastros exibidos são os setores registrados no Dashboard do servidor. Inclusões e
        exclusões são feitas lá (Cadastro).
      </Alert>

      <Paper sx={{ p: 2, borderRadius: 3 }}>
        <Typography variant="h6" sx={{ fontWeight: 700, mb: 2, px: 1 }}>
          Cadastrado(s){isFetching && !showSpinner ? '…' : ''}
        </Typography>
        {showSpinner ? (
          <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
            <CircularProgress size={28} />
          </Box>
        ) : (
          <DataTable
            data={registros}
            columns={colunas}
            emptyMessage="Nenhum setor cadastrado no servidor."
          />
        )}
      </Paper>
    </Box>
  )
}
