import { useState } from 'react'
import {
  Alert,
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControlLabel,
  Typography,
} from '@mui/material'

export type ModoImportacaoPlanilha = 'manter' | 'substituir'

interface ImportarPlanilhaOpcoesModalProps {
  open: boolean
  tipo: 'medicamentos' | 'pacientes'
  quantidadeAtual: number
  onCancel: () => void
  onConfirm: (modo: ModoImportacaoPlanilha) => void
}

export function ImportarPlanilhaOpcoesModal({
  open,
  tipo,
  quantidadeAtual,
  onCancel,
  onConfirm,
}: ImportarPlanilhaOpcoesModalProps) {
  const [modo, setModo] = useState<ModoImportacaoPlanilha>('manter')
  const [estavaAberto, setEstavaAberto] = useState(open)

  if (open !== estavaAberto) {
    setEstavaAberto(open)
    if (open) setModo('manter')
  }

  const opcoes: { value: ModoImportacaoPlanilha; label: string; descricao: string }[] = [
    {
      value: 'manter',
      label: 'Importar e manter o que existe',
      descricao:
        tipo === 'medicamentos'
          ? 'Mantém os medicamentos atuais e adiciona somente os novos. Se o NEB e o nome já existirem, o registro atual permanece sem alteração.'
          : 'Mantém os pacientes atuais e adiciona somente os novos. Se o NIP e o nome já existirem, o registro atual permanece sem alteração.',
    },
    {
      value: 'substituir',
      label: 'Importar e substituir',
      descricao: `Remove os ${quantidadeAtual} ${tipo === 'medicamentos' ? 'registro(s) de medicamentos' : 'paciente(s)'} da planilha atual e coloca no lugar os dados do arquivo importado.`,
    },
  ]

  return (
    <Dialog
      open={open}
      onClose={onCancel}
      fullWidth
      maxWidth="sm"
      slotProps={{ paper: { sx: { m: { xs: 1.5, sm: 4 }, width: { xs: 'calc(100% - 24px)', sm: '100%' } } } }}
    >
      <DialogTitle sx={{ fontWeight: 800 }}>
        Importar planilha de {tipo}
      </DialogTitle>
      <DialogContent sx={{ display: 'grid', gap: 1.5 }}>
        <Typography variant="body2" color="text.secondary">
          Marque como deseja importar a planilha.
        </Typography>
        {opcoes.map((opcao) => {
          const selecionada = modo === opcao.value
          return (
            <Box
              key={opcao.value}
              sx={{
                border: 1,
                borderColor: selecionada
                  ? opcao.value === 'substituir'
                    ? 'warning.main'
                    : 'primary.main'
                  : 'divider',
                borderRadius: 1.5,
                px: 1,
                py: 0.75,
              }}
            >
              <FormControlLabel
                sx={{ m: 0, width: '100%' }}
                control={
                  <Checkbox
                    checked={selecionada}
                    color={opcao.value === 'substituir' ? 'warning' : 'primary'}
                    onChange={() => setModo(opcao.value)}
                  />
                }
                label={<Typography sx={{ fontWeight: 700 }}>{opcao.label}</Typography>}
              />
              <Typography variant="body2" color="text.secondary" sx={{ pl: 5, pr: 1, mt: 0.5 }}>
                {opcao.descricao}
              </Typography>
            </Box>
          )
        })}
        {modo === 'substituir' && tipo === 'medicamentos' ? (
          <Alert severity="warning">
            Os medicamentos que também estiverem no arquivo manterão o histórico de movimentações
            e o Estoque necessário. Os medicamentos ausentes do arquivo serão removidos da planilha,
            mas seu histórico continuará disponível para consulta. Os pedidos já registrados serão mantidos.
          </Alert>
        ) : null}
        {modo === 'substituir' && tipo === 'pacientes' ? (
          <Alert severity="warning">
            Os pacientes que não estiverem no arquivo serão removidos da planilha de pacientes.
          </Alert>
        ) : null}
      </DialogContent>
      <DialogActions sx={{ px: { xs: 2, sm: 3 }, pb: 2 }}>
        <Button onClick={onCancel}>Cancelar</Button>
        <Button
          sx={{ whiteSpace: 'nowrap' }}
          variant="contained"
          color={modo === 'substituir' ? 'warning' : 'primary'}
          onClick={() => onConfirm(modo)}
        >
          Escolher arquivo
        </Button>
      </DialogActions>
    </Dialog>
  )
}
