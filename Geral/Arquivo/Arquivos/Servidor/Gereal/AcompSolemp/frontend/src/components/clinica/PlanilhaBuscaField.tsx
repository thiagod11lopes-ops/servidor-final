import SearchIcon from '@mui/icons-material/Search'
import { InputAdornment, TextField, type TextFieldProps } from '@mui/material'
import { useEffect, useRef, useState } from 'react'

interface PlanilhaBuscaFieldProps {
  /** Valor já confirmado (com debounce) mantido pelo pai. Mudanças externas (ex.: limpar) refletem aqui. */
  value: string
  onCommit: (next: string) => void
  placeholder?: string
  debounceMs?: number
  sx?: TextFieldProps['sx']
}

/**
 * Campo de busca com estado próprio: digitar re-renderiza só o campo; o pai (e a planilha
 * grande) só recebe o valor depois de uma pausa de `debounceMs`.
 */
export function PlanilhaBuscaField({
  value,
  onCommit,
  placeholder = 'Buscar na planilha…',
  debounceMs = 250,
  sx,
}: PlanilhaBuscaFieldProps) {
  const [text, setText] = useState(value)
  const lastCommittedRef = useRef(value)
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null)
  const onCommitRef = useRef(onCommit)
  onCommitRef.current = onCommit

  // Valor alterado de fora (ex.: trocar de aba limpa a busca).
  useEffect(() => {
    if (value !== lastCommittedRef.current) {
      lastCommittedRef.current = value
      setText(value)
    }
  }, [value])

  useEffect(
    () => () => {
      if (timerRef.current) clearTimeout(timerRef.current)
    },
    [],
  )

  const handleChange = (next: string) => {
    setText(next)
    if (timerRef.current) clearTimeout(timerRef.current)
    timerRef.current = setTimeout(() => {
      timerRef.current = null
      lastCommittedRef.current = next
      onCommitRef.current(next)
    }, debounceMs)
  }

  return (
    <TextField
      size="small"
      placeholder={placeholder}
      value={text}
      onChange={(e) => handleChange(e.target.value)}
      slotProps={{
        input: {
          startAdornment: (
            <InputAdornment position="start">
              <SearchIcon fontSize="small" />
            </InputAdornment>
          ),
          sx: { bgcolor: '#fff', fontSize: '0.8rem', height: 32 },
        },
      }}
      sx={sx}
    />
  )
}
