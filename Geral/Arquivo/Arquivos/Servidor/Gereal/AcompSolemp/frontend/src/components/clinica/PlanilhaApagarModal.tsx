import {
  Box,
  Button,
  Checkbox,
  Dialog,
  DialogActions,
  DialogContent,
  DialogTitle,
  FormControl,
  FormControlLabel,
  InputLabel,
  MenuItem,
  Select,
  TextField,
  Typography,
} from '@mui/material'
import { useEffect, useMemo, useState } from 'react'
import { ANOS_PLANILHA_DISPONIVEIS } from '@/utils/consumoMaterialTemplate'
import { MESES_FILTRO_OPCOES } from '@/utils/planilhaDataFiltro'

export type PlanilhaApagarConfirmacao = {
  apagarTudo: boolean
  mes: number
  ano: number
}

interface PlanilhaApagarModalProps {
  open: boolean
  abaNome: string
  anosDisponiveis?: number[]
  initialMes?: number
  initialAno?: number
  contar: (opts: PlanilhaApagarConfirmacao) => number
  onClose: () => void
  onConfirm: (opts: PlanilhaApagarConfirmacao) => void
}

/** Exclusão em lote: escolhe tudo ou o período, depois exige a frase exata. */
export function PlanilhaApagarModal({
  open,
  abaNome,
  anosDisponiveis,
  initialMes,
  initialAno,
  contar,
  onClose,
  onConfirm,
}: PlanilhaApagarModalProps) {
  const agora = useMemo(() => new Date(), [])
  const [apagarTudo, setApagarTudo] = useState(false)
  const [mes, setMes] = useState(initialMes ?? agora.getMonth() + 1)
  const [ano, setAno] = useState(initialAno ?? agora.getFullYear())
  const [confirmOpen, setConfirmOpen] = useState(false)
  const [frase, setFrase] = useState('')

  const anos = useMemo(() => {
    const set = new Set<number>([...ANOS_PLANILHA_DISPONIVEIS, agora.getFullYear()])
    for (const item of anosDisponiveis ?? []) set.add(item)
    return [...set].sort((a, b) => b - a)
  }, [anosDisponiveis, agora])

  useEffect(() => {
    if (!open) return
    setApagarTudo(false)
    setMes(initialMes ?? agora.getMonth() + 1)
    setAno(initialAno ?? agora.getFullYear())
    setConfirmOpen(false)
    setFrase('')
  }, [open, initialMes, initialAno, agora])

  const mesLabel = MESES_FILTRO_OPCOES.find((item) => item.value === mes)?.label ?? String(mes)
  const fraseEsperada = apagarTudo ? 'APAGAR TUDO' : 'APAGAR PERÍODO'
  const fraseConfere = frase === fraseEsperada
  const escolha = { apagarTudo, mes, ano }
  const quantidade = contar(escolha)
  const dialogSx = { zIndex: (theme: { zIndex: { modal: number } }) => theme.zIndex.modal + 30 }
  // O modal fica acima da planilha em tela cheia; a lista do Select precisa ficar acima do modal.
  const selectMenuProps = {
    sx: { zIndex: (theme: { zIndex: { modal: number } }) => theme.zIndex.modal + 50 },
  }

  const fecharTudo = () => {
    setConfirmOpen(false)
    setFrase('')
    onClose()
  }

  return (
    <>
      <Dialog open={open && !confirmOpen} onClose={fecharTudo} maxWidth="xs" fullWidth sx={dialogSx}>
        <DialogTitle sx={{ fontWeight: 800 }}>Apagar lançamentos</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            Esta ação remove dados da {abaNome} e da outra aba vinculada (IMH / Div. Material).
            Não é possível desfazer.
          </Typography>

          <FormControlLabel
            control={
              <Checkbox
                checked={apagarTudo}
                onChange={(_, checked) => setApagarTudo(checked)}
                color="error"
              />
            }
            label="Apagar Tudo"
            sx={{ mb: 1.5, '& .MuiFormControlLabel-label': { fontWeight: 700 } }}
          />

          <Box sx={{ display: 'flex', gap: 1.5, flexWrap: 'wrap' }}>
            <FormControl size="small" sx={{ minWidth: 140 }} disabled={apagarTudo}>
              <InputLabel id="apagar-mes-label">Mês</InputLabel>
              <Select
                labelId="apagar-mes-label"
                label="Mês"
                value={mes}
                MenuProps={selectMenuProps}
                onChange={(event) => setMes(Number(event.target.value))}
              >
                {MESES_FILTRO_OPCOES.map((item) => (
                  <MenuItem key={item.value} value={item.value}>
                    {item.label}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
            <FormControl size="small" sx={{ minWidth: 100 }} disabled={apagarTudo}>
              <InputLabel id="apagar-ano-label">Ano</InputLabel>
              <Select
                labelId="apagar-ano-label"
                label="Ano"
                value={ano}
                MenuProps={selectMenuProps}
                onChange={(event) => setAno(Number(event.target.value))}
              >
                {anos.map((item) => (
                  <MenuItem key={item} value={item}>
                    {item}
                  </MenuItem>
                ))}
              </Select>
            </FormControl>
          </Box>

          <Typography variant="caption" color="text.secondary" sx={{ display: 'block', mt: 1.5 }}>
            {apagarTudo
              ? `Todo o conteúdo das abas IMH e Div. Material será apagado (${quantidade} lançamento(s) nesta aba).`
              : `Serão apagados ${quantidade} lançamento(s) de ${mesLabel}/${ano} e os pares na outra aba.`}
          </Typography>
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button onClick={fecharTudo} sx={{ textTransform: 'none' }}>
            Cancelar
          </Button>
          <Button
            color="error"
            variant="contained"
            disabled={quantidade === 0}
            sx={{ textTransform: 'none', fontWeight: 700 }}
            onClick={() => {
              setFrase('')
              setConfirmOpen(true)
            }}
          >
            {apagarTudo ? 'Apagar tudo' : 'Apagar período'}
          </Button>
        </DialogActions>
      </Dialog>

      <Dialog
        open={open && confirmOpen}
        onClose={() => {
          setConfirmOpen(false)
          setFrase('')
        }}
        maxWidth="xs"
        fullWidth
        sx={dialogSx}
      >
        <DialogTitle sx={{ fontWeight: 800 }}>Confirmar exclusão</DialogTitle>
        <DialogContent>
          <Typography variant="body2" color="text.secondary" sx={{ mb: 2 }}>
            {apagarTudo
              ? 'Para apagar todo o conteúdo das abas IMH e Div. Material, escreva exatamente:'
              : `Para apagar os lançamentos de ${mesLabel}/${ano}, escreva exatamente:`}
          </Typography>
          <Typography sx={{ fontWeight: 800, mb: 1.5, letterSpacing: 0.4 }}>
            {fraseEsperada}
          </Typography>
          <TextField
            autoFocus
            fullWidth
            size="small"
            label="Confirmação"
            value={frase}
            onChange={(event) => setFrase(event.target.value)}
            placeholder={fraseEsperada}
          />
        </DialogContent>
        <DialogActions sx={{ px: 3, pb: 2 }}>
          <Button
            onClick={() => {
              setConfirmOpen(false)
              setFrase('')
            }}
            sx={{ textTransform: 'none' }}
          >
            Voltar
          </Button>
          <Button
            color="error"
            variant="contained"
            disabled={!fraseConfere}
            sx={{ textTransform: 'none', fontWeight: 700 }}
            onClick={() => {
              if (!fraseConfere) return
              onConfirm(escolha)
              setConfirmOpen(false)
              setFrase('')
            }}
          >
            {apagarTudo ? 'Apagar tudo' : 'Apagar período'}
          </Button>
        </DialogActions>
      </Dialog>
    </>
  )
}
