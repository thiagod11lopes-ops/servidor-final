import { TextField, Typography } from '@mui/material'
import { useEffect, useMemo, useState } from 'react'
import { EnvioFluxoDialog } from '@/components/common/EnvioFluxoDialog'
import { formatEmpenhoNe } from '@/utils/empenho'
import { parseSolempNumero } from '@/utils/solemp'

interface EmpenhoEnvioModalProps {
  open: boolean
  onClose: () => void
  onEnviar: (dados: {
    notaFiscalNumero: string
    empenhoNumero: string
    observacoes: string
  }) => void
  loading?: boolean
  pedidoNumero?: string
  solempNumero?: string | null
}

/** Modal ao Enviar Planilha em Aguardando NE: NF; empenho = parte da SOLEMP. */
export function EmpenhoEnvioModal({
  open,
  onClose,
  onEnviar,
  loading = false,
  pedidoNumero,
  solempNumero,
}: EmpenhoEnvioModalProps) {
  const [notaFiscalNumero, setNotaFiscalNumero] = useState('')
  const [observacoes, setObservacoes] = useState('')
  const [erroNota, setErroNota] = useState('')

  const empenhoDoSolemp = useMemo(() => {
    if (!solempNumero?.trim()) return null
    const parsed = parseSolempNumero(solempNumero.trim())
    if (!parsed?.sequencial) return null
    return formatEmpenhoNe(parsed.sequencial)
  }, [solempNumero])

  useEffect(() => {
    if (open) {
      setNotaFiscalNumero('')
      setObservacoes('')
      setErroNota('')
    }
  }, [open])

  const handleEnviar = () => {
    setErroNota('')
    const nf = notaFiscalNumero.trim()
    if (!nf) {
      setErroNota('Informe o número da nota fiscal')
      return
    }
    if (!empenhoDoSolemp) {
      setErroNota('SOLEMP sem empenho válido (número da SOLEMP incompleto)')
      return
    }
    onEnviar({
      notaFiscalNumero: nf,
      empenhoNumero: empenhoDoSolemp,
      observacoes: observacoes.trim(),
    })
  }

  const chips = [
    ...(pedidoNumero ? [{ label: pedidoNumero, color: 'primary' as const }] : []),
    ...(solempNumero ? [{ label: solempNumero, color: 'info' as const }] : []),
    { label: 'Aguardando NE', color: 'warning' as const },
  ]

  return (
    <EnvioFluxoDialog
      open={open}
      title="Enviar planilha"
      onClose={onClose}
      onSubmit={handleEnviar}
      loading={loading}
      chips={chips}
    >
      <Typography variant="body2" color="text.secondary" sx={{ mb: 1.5 }}>
        Informe o número da nota fiscal e, se quiser, observações.
      </Typography>
      <TextField
        fullWidth
        size="small"
        required
        label="Número da nota fiscal"
        value={notaFiscalNumero}
        onChange={(e) => {
          setNotaFiscalNumero(e.target.value)
          setErroNota('')
        }}
        placeholder="Ex.: 123456"
        disabled={loading}
        error={Boolean(erroNota)}
        helperText={erroNota || ' '}
        sx={{ mb: 1.5 }}
      />
      <TextField
        fullWidth
        size="small"
        label="Comentários"
        value={observacoes}
        onChange={(e) => setObservacoes(e.target.value)}
        placeholder="Opcional — aparece na aba lateral da timeline com o seu nome"
        disabled={loading}
        multiline
        minRows={2}
      />
    </EnvioFluxoDialog>
  )
}
