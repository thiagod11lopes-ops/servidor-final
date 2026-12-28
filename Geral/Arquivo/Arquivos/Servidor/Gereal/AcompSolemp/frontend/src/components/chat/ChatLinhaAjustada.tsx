import { Box } from '@mui/material'
import { useLayoutEffect, useRef, useState } from 'react'
import { abreviarLinhaSetorChat, ajustarLinhaChat } from '@/utils/chatNomeCurto'

interface ChatLinhaAjustadaProps {
  setor: string
  mensagem?: string
  fontSize: string
}

function medirComFonte(fonte: string): (texto: string) => number {
  const canvas = document.createElement('canvas')
  const ctx = canvas.getContext('2d')
  return (texto: string) => {
    if (!ctx) return texto.length * 7
    ctx.font = fonte
    return ctx.measureText(texto).width
  }
}

/** Uma linha: setor abreviado e, se houver, a última mensagem. Sem reticências. */
export function ChatLinhaAjustada({ setor, mensagem = '', fontSize }: ChatLinhaAjustadaProps) {
  const ref = useRef<HTMLSpanElement | null>(null)
  const [texto, setTexto] = useState(() => {
    const base = abreviarLinhaSetorChat(setor, 1)
    return mensagem ? `${base} · ${mensagem}` : base
  })

  useLayoutEffect(() => {
    const el = ref.current
    if (!el) return

    const ajustar = () => {
      const largura = el.clientWidth
      const fonte = getComputedStyle(el).font
      setTexto(ajustarLinhaChat(setor, mensagem, largura, medirComFonte(fonte)))
    }

    ajustar()
    const observer = new ResizeObserver(ajustar)
    observer.observe(el)
    return () => observer.disconnect()
  }, [setor, mensagem, fontSize])

  return (
    <Box
      component="span"
      ref={ref}
      sx={{
        display: 'block',
        width: '100%',
        minWidth: 0,
        overflow: 'hidden',
        whiteSpace: 'nowrap',
        textOverflow: 'clip',
        fontSize,
        lineHeight: 1.35,
        color: 'text.secondary',
      }}
    >
      {texto}
    </Box>
  )
}
