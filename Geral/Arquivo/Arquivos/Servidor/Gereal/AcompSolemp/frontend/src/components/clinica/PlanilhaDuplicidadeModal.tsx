import WarningAmberRoundedIcon from '@mui/icons-material/WarningAmberRounded'
import {
  Alert,
  Box,
  Button,
  Chip,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  Paper,
  Stack,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableRow,
  Typography,
} from '@mui/material'
import { PLANILHA_TIPO_LABEL, type LinhaRepetida } from '@/utils/planilhaDuplicidade'

interface PlanilhaDuplicidadeModalProps {
  open: boolean
  linhas: LinhaRepetida[]
  onCancelar: () => void
  onConfirmar: () => void
}

function formatarData(iso?: string): string {
  if (!iso) return '—'
  const data = new Date(iso)
  return Number.isNaN(data.getTime()) ? '—' : data.toLocaleDateString('pt-BR')
}

/** Aviso de linhas já enviadas antes (mesma clínica): cancelar ou enviar mesmo assim. */
export function PlanilhaDuplicidadeModal({
  open,
  linhas,
  onCancelar,
  onConfirmar,
}: PlanilhaDuplicidadeModalProps) {
  return (
    <Dialog open={open} onClose={onCancelar} fullWidth maxWidth="md" scroll="paper">
      <DialogTitle sx={{ display: 'flex', alignItems: 'center', gap: 1 }}>
        <WarningAmberRoundedIcon color="warning" />
        Dados repetidos encontrados
      </DialogTitle>
      <DialogContent dividers>
        <Alert severity="warning" sx={{ mb: 2 }}>
          {linhas.length === 1
            ? '1 linha selecionada já foi enviada antes por esta clínica.'
            : `${linhas.length} linhas selecionadas já foram enviadas antes por esta clínica.`}{' '}
          Todos os dados da linha (data, NIP, valores…) são idênticos aos de um envio anterior.
        </Alert>

        <Stack spacing={2}>
          {linhas.map((linha, index) => (
            <Paper key={`${linha.tipo}-${linha.rowId}-${index}`} variant="outlined" sx={{ p: 1.5 }}>
              <Box sx={{ display: 'flex', alignItems: 'center', flexWrap: 'wrap', gap: 1.5, mb: 1 }}>
                <Chip size="small" color="warning" label={PLANILHA_TIPO_LABEL[linha.tipo]} />
                {linha.resumo.map((item) => (
                  <Typography key={item.rotulo} variant="body2">
                    <strong>{item.rotulo}:</strong> {item.valor}
                  </Typography>
                ))}
              </Box>
              <Box sx={{ overflowX: 'auto' }}>
                <Table size="small">
                  <TableHead>
                    <TableRow>
                      <TableCell>PED</TableCell>
                      <TableCell>Situação</TableCell>
                      <TableCell>Onde está / arquivado</TableCell>
                      <TableCell>Enviado em</TableCell>
                    </TableRow>
                  </TableHead>
                  <TableBody>
                    {linha.ocorrencias.map((ocorrencia) => (
                      <TableRow key={ocorrencia.pedidoId}>
                        <TableCell sx={{ fontWeight: 700, whiteSpace: 'nowrap' }}>
                          {ocorrencia.pedidoNumero}
                        </TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>{ocorrencia.situacao}</TableCell>
                        <TableCell>{ocorrencia.local}</TableCell>
                        <TableCell sx={{ whiteSpace: 'nowrap' }}>
                          {formatarData(ocorrencia.enviadoEm)}
                        </TableCell>
                      </TableRow>
                    ))}
                  </TableBody>
                </Table>
              </Box>
            </Paper>
          ))}
        </Stack>
      </DialogContent>
      <DialogActions sx={{ px: 3, py: 2 }}>
        <Button onClick={onCancelar} autoFocus>
          Cancelar
        </Button>
        <Button onClick={onConfirmar} variant="contained" color="warning">
          Enviar mesmo assim
        </Button>
      </DialogActions>
    </Dialog>
  )
}
