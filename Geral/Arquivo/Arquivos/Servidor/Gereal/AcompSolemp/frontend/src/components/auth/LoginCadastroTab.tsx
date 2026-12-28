import { useEffect, useState } from 'react'
import {
  Alert,
  Box,
  CircularProgress,
  Table,
  TableBody,
  TableCell,
  TableContainer,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material'
import {
  fetchUsuariosHnmdExcetoGestor,
  formatFuncoesHnmd,
  type UsuarioHnmdPublico,
} from '@/services/usuariosHnmdService'

/**
 * Aba Cadastro no login do gestor — só visualização (sem Novo cadastro).
 * Colunas: Setor (HNMD-…), Responsável, Nome do setor, Funções.
 */
export function LoginCadastroTab() {
  const [rows, setRows] = useState<UsuarioHnmdPublico[]>([])
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  useEffect(() => {
    let cancelled = false
    const load = async () => {
      setLoading(true)
      setError('')
      try {
        const data = await fetchUsuariosHnmdExcetoGestor()
        if (!cancelled) setRows(data)
      } catch (e) {
        if (!cancelled) {
          setRows([])
          setError(e instanceof Error ? e.message : 'Falha ao carregar cadastros')
        }
      } finally {
        if (!cancelled) setLoading(false)
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [])

  if (loading) {
    return (
      <Box sx={{ display: 'flex', justifyContent: 'center', py: 4 }}>
        <CircularProgress size={28} />
      </Box>
    )
  }

  if (error) {
    return (
      <Alert severity="warning" sx={{ mt: 1 }}>
        {error}
      </Alert>
    )
  }

  if (rows.length === 0) {
    return (
      <Typography variant="body2" color="text.secondary" sx={{ py: 3, textAlign: 'center' }}>
        Nenhum setor cadastrado no servidor. Inclua usuários no Dashboard (exceto o gestor).
      </Typography>
    )
  }

  return (
    <TableContainer sx={{ maxHeight: 360, mt: 0.5 }}>
      <Table stickyHeader size="small" aria-label="Cadastros do servidor (somente leitura)">
        <TableHead>
          <TableRow>
            <TableCell sx={{ fontWeight: 700 }}>Setor</TableCell>
            <TableCell sx={{ fontWeight: 700 }}>Responsável</TableCell>
            <TableCell sx={{ fontWeight: 700 }}>Nome do setor</TableCell>
            <TableCell sx={{ fontWeight: 700 }}>Funções</TableCell>
          </TableRow>
        </TableHead>
        <TableBody>
          {rows.map((row) => (
            <TableRow key={row.id || row.codigo} hover>
              <TableCell sx={{ fontFamily: 'monospace', whiteSpace: 'nowrap' }}>
                {row.codigo}
              </TableCell>
              <TableCell>{row.nome || '—'}</TableCell>
              <TableCell>{row.setorNome || '—'}</TableCell>
              <TableCell>{formatFuncoesHnmd(row.funcoes) || '—'}</TableCell>
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </TableContainer>
  )
}
