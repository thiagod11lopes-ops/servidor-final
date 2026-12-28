import { useLayoutEffect, useState, type RefObject } from 'react'
import type { ListaMedicamentosLinha } from '@/types'
import { LISTA_MEDICAMENTOS_COLUNAS } from '@/utils/listaMedicamentosForm'

const iniciais = [...LISTA_MEDICAMENTOS_COLUNAS.map((col) => col.width as number), 100, 132]
const cache = new Map<string, number>()
let contexto: CanvasRenderingContext2D | null = null

interface Fonte {
  font: string
  spacing: number
  transform: string
}

function lerFonte(el: Element): Fonte {
  const s = getComputedStyle(el)
  return {
    font: `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`,
    spacing: parseFloat(s.letterSpacing) || 0,
    transform: s.textTransform,
  }
}

function medir(texto: string, fonte: Fonte): number {
  const t = fonte.transform === 'uppercase' ? texto.toUpperCase() : texto
  const key = `${fonte.font}|${fonte.spacing}|${t}`
  const salvo = cache.get(key)
  if (salvo !== undefined) return salvo
  let largura = 0
  if (contexto) {
    contexto.font = fonte.font
    largura = contexto.measureText(t).width + Array.from(t).length * fonte.spacing
  } else {
    largura = t.length * 7
  }
  cache.set(key, largura)
  return largura
}

export function useLarguraColunasMedicamentos(
  containerRef: RefObject<HTMLDivElement | null>,
  linhas: ListaMedicamentosLinha[],
  aguardando: boolean,
) {
  const [larguras, setLarguras] = useState<number[]>(iniciais)
  const [fontesVersao, setFontesVersao] = useState(0)

  useLayoutEffect(() => {
    const fonts = document.fonts
    if (!fonts) return
    const atualizar = () => {
      cache.clear()
      setFontesVersao((v) => v + 1)
    }
    fonts.addEventListener('loadingdone', atualizar)
    return () => fonts.removeEventListener('loadingdone', atualizar)
  }, [])

  useLayoutEffect(() => {
    const table = containerRef.current?.querySelector('table')
    if (!table) return
    const headers = Array.from(table.querySelectorAll('thead th'))
    if (headers.length !== iniciais.length) return
    if (!contexto) contexto = document.createElement('canvas').getContext('2d')
    if (cache.size > 10000) cache.clear()

    const modelo = document.createElement('table')
    const corpo = modelo.createTBody()
    const tr = corpo.insertRow()
    tr.className = 'MuiTableRow-root med-linha'
    const celula = tr.insertCell()
    celula.className = 'MuiTableCell-root med-celula'
    const qtd = tr.insertCell()
    qtd.className = 'MuiTableCell-root med-celula med-qtd'
    const aguarda = tr.insertCell()
    aguarda.className = 'MuiTableCell-root med-celula med-ped'
    const aviso = document.createElement('span')
    aviso.className = 'med-aguarda'
    aviso.textContent = 'Aguarda'
    aguarda.appendChild(aviso)

    modelo.setAttribute('aria-hidden', 'true')
    modelo.style.position = 'absolute'
    modelo.style.visibility = 'hidden'
    modelo.style.pointerEvents = 'none'
    table.parentElement?.appendChild(modelo)

    try {
      const fonteCelula = lerFonte(celula)
      const fonteQtd = lerFonte(qtd)
      const fonteAviso = lerFonte(aviso)
      const estiloCelula = getComputedStyle(celula)
      const margem =
        parseFloat(estiloCelula.paddingLeft) +
        parseFloat(estiloCelula.paddingRight) +
        parseFloat(estiloCelula.borderLeftWidth) +
        parseFloat(estiloCelula.borderRightWidth)

      const novas = headers.map((header, index) => {
        const s = getComputedStyle(header)
        const extra =
          parseFloat(s.paddingLeft) +
          parseFloat(s.paddingRight) +
          parseFloat(s.borderLeftWidth) +
          parseFloat(s.borderRightWidth)
        const titulo = medir(header.textContent?.trim() || '', lerFonte(header)) + extra
        const col = LISTA_MEDICAMENTOS_COLUNAS[index]
        let conteudo = 0

        if (col) {
          const fonte = col.key === 'qtd' ? fonteQtd : fonteCelula
          if (linhas.length === 0) conteudo = medir('—', fonte)
          for (const linha of linhas) {
            const raw = String(linha[col.key] ?? '')
            const texto = raw.trim() ? raw : '—'
            for (const parte of texto.split(/\r?\n/)) {
              conteudo = Math.max(conteudo, medir(parte, fonte))
            }
          }
          conteudo += margem
        } else if (index === LISTA_MEDICAMENTOS_COLUNAS.length + 1) {
          // Quatro botões de ação, cada um com ícone de 16 px e margem interna.
          conteudo = 4 * (16 + 2 * 2.8) + margem
        } else {
          conteudo = Math.max(18, aguardando ? medir('Aguarda', fonteAviso) : 0) + 6
        }
        return Math.ceil(Math.max(titulo, conteudo) + 2)
      })

      setLarguras((prev) =>
        prev.length === novas.length && prev.every((w, i) => w === novas[i]) ? prev : novas,
      )
    } finally {
      modelo.remove()
    }
  }, [containerRef, linhas, aguardando, fontesVersao])

  return larguras
}
