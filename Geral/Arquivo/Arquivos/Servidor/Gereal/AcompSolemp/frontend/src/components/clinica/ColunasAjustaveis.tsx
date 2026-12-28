import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
} from 'react'
import { Box } from '@mui/material'

function ler(chave: string, quantidade: number): number[] | null {
  try {
    const valor: unknown = JSON.parse(localStorage.getItem(chave) ?? 'null')
    if (
      Array.isArray(valor) &&
      valor.length === quantidade &&
      valor.every((n) => typeof n === 'number' && Number.isFinite(n) && n > 0)
    ) {
      return valor
    }
  } catch {
    // Usa a largura automática quando o armazenamento não estiver disponível.
  }
  return null
}

const MINIMOS: Record<string, (quantidade: number) => number[]> = {
  medicamentos: (n) => Array.from({ length: n }, (_, i) => (i === n - 1 ? 38 : 28)),
  pacientes: (n) => Array.from({ length: n }, (_, i) => (i === n - 1 ? 36 : 32)),
}

function aplicarMinimos(percentuais: number[], nome: string, largura: number): number[] {
  if (!largura || !MINIMOS[nome]) return percentuais
  let minimos = MINIMOS[nome](percentuais.length).map((n) => (n / largura) * 100)
  const somaMinimos = minimos.reduce((a, b) => a + b, 0)
  if (somaMinimos >= 100) minimos = minimos.map((n) => (n / somaMinimos) * 100)
  if (percentuais.every((n, i) => n >= minimos[i])) return percentuais

  const fixas = new Set<number>()
  let resultado = [...percentuais]
  for (let tentativa = 0; tentativa < percentuais.length; tentativa++) {
    resultado.forEach((n, i) => {
      if (n < minimos[i] - 0.0001) fixas.add(i)
    })
    let reservado = 0
    let restante = 0
    percentuais.forEach((n, i) => {
      if (fixas.has(i)) reservado += minimos[i]
      else restante += n
    })
    resultado = percentuais.map((n, i) =>
      fixas.has(i) ? minimos[i] : restante > 0 ? (n / restante) * (100 - reservado) : 0,
    )
    if (resultado.every((n, i) => n >= minimos[i] - 0.0001)) break
  }
  return resultado
}

export function useColunasAjustaveis(nome: string, automaticas: number[]) {
  const chave =
    nome === 'medicamentos'
      ? 'acompopms:largura-colunas:medicamentos:v2'
      : `acompopms:largura-colunas:${nome}`
  const quantidade = automaticas.length
  const [manuais, setManuais] = useState<number[] | null>(() => {
    const salvo = ler(chave, quantidade)
    if (salvo || nome !== 'medicamentos') return salvo
    const anterior = ler('acompopms:largura-colunas:medicamentos', quantidade)
    if (!anterior || anterior.length < 2) return null
    const migrado = [...anterior]
    const n = migrado.length
    ;[migrado[n - 2], migrado[n - 1]] = [migrado[n - 1], migrado[n - 2]]
    return migrado
  })
  const [larguraTabela, setLarguraTabela] = useState(0)
  const tabelaRef = useCallback((node: HTMLTableElement | null) => {
    if (!node) return
    const medir = () => setLarguraTabela(node.getBoundingClientRect().width)
    medir()
    const observer = new ResizeObserver(medir)
    observer.observe(node)
    return () => observer.disconnect()
  }, [])
  const atuais = useMemo(() => {
    const base = manuais && manuais.length === quantidade ? manuais : automaticas
    const total = base.reduce((soma, n) => soma + n, 0)
    return aplicarMinimos(
      base.map((n) => (n / total) * 100),
      nome,
      larguraTabela,
    )
  }, [manuais, automaticas, quantidade, nome, larguraTabela])
  const atuaisRef = useRef(atuais)
  atuaisRef.current = atuais

  const salvar = (valor: number[] | null) => {
    setManuais(valor)
    try {
      if (valor) localStorage.setItem(chave, JSON.stringify(valor))
      else localStorage.removeItem(chave)
      if (nome === 'medicamentos') {
        localStorage.removeItem('acompopms:largura-colunas:medicamentos')
      }
    } catch {
      // Mantém o ajuste durante o uso da tela.
    }
  }

  return { percentuais: atuais, atuaisRef, setManuais, salvar, tabelaRef, nome }
}

type Controle = ReturnType<typeof useColunasAjustaveis>

interface DivisoriaProps {
  index: number
  label: string
  controle: Controle
}

export function DivisoriaColuna({ index, label, controle }: DivisoriaProps) {
  const arraste = useRef<{
    pointerId: number
    x: number
    larguraTabela: number
    iniciais: number[]
    finais: number[]
    cursor: string
    selecao: string
  } | null>(null)

  useEffect(() => {
    return () => {
      const d = arraste.current
      if (d) {
        document.body.style.cursor = d.cursor
        document.body.style.userSelect = d.selecao
      }
    }
  }, [])

  const ajustar = (iniciais: number[], deltaPx: number, larguraTabela: number) => {
    const soma = iniciais[index] + iniciais[index + 1]
    const minimos = MINIMOS[controle.nome]?.(iniciais.length)
    let minimoEsquerda = ((minimos?.[index] ?? 28) / larguraTabela) * 100
    let minimoDireita = ((minimos?.[index + 1] ?? 28) / larguraTabela) * 100
    if (minimoEsquerda + minimoDireita > soma) {
      minimoEsquerda = (soma * minimoEsquerda) / (minimoEsquerda + minimoDireita)
      minimoDireita = soma - minimoEsquerda
    }
    const esquerda = Math.max(
      minimoEsquerda,
      Math.min(soma - minimoDireita, iniciais[index] + (deltaPx / larguraTabela) * 100),
    )
    const novas = [...iniciais]
    novas[index] = esquerda
    novas[index + 1] = soma - esquerda
    return novas
  }

  const iniciar = (e: PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return
    const table = e.currentTarget.closest('table')
    if (!table) return
    e.preventDefault()
    e.stopPropagation()
    const larguraTabela = table.getBoundingClientRect().width
    if (larguraTabela <= 0) return
    const iniciais = [...controle.atuaisRef.current]
    arraste.current = {
      pointerId: e.pointerId,
      x: e.clientX,
      larguraTabela,
      iniciais,
      finais: iniciais,
      cursor: document.body.style.cursor,
      selecao: document.body.style.userSelect,
    }
    document.body.style.cursor = 'col-resize'
    document.body.style.userSelect = 'none'
    e.currentTarget.setPointerCapture(e.pointerId)
  }

  const mover = (e: PointerEvent<HTMLDivElement>) => {
    const d = arraste.current
    if (!d || d.pointerId !== e.pointerId) return
    const delta = e.clientX - d.x
    if (delta === 0 && d.finais === d.iniciais) return
    d.finais = ajustar(d.iniciais, delta, d.larguraTabela)
    controle.setManuais(d.finais)
  }

  const terminar = (e: PointerEvent<HTMLDivElement>) => {
    const d = arraste.current
    if (!d || d.pointerId !== e.pointerId) return
    arraste.current = null
    document.body.style.cursor = d.cursor
    document.body.style.userSelect = d.selecao
    if (d.finais !== d.iniciais) controle.salvar(d.finais)
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId)
    }
  }

  const teclado = (e: KeyboardEvent<HTMLDivElement>) => {
    if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return
    e.preventDefault()
    e.stopPropagation()
    const largura = e.currentTarget.closest('table')?.getBoundingClientRect().width ?? 0
    if (!largura) return
    controle.salvar(
      ajustar(controle.atuaisRef.current, e.key === 'ArrowLeft' ? -10 : 10, largura),
    )
  }

  return (
    <Box
      role="separator"
      aria-orientation="vertical"
      aria-label={`Ajustar largura da coluna ${label}`}
      title="Arraste para ajustar a largura. Dois cliques restauram a largura automática."
      tabIndex={0}
      onPointerDown={iniciar}
      onPointerMove={mover}
      onPointerUp={terminar}
      onPointerCancel={terminar}
      onLostPointerCapture={terminar}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => {
        e.preventDefault()
        e.stopPropagation()
        controle.salvar(null)
      }}
      onKeyDown={teclado}
      sx={{
        position: 'absolute',
        top: 0,
        right: 0,
        bottom: 0,
        width: 9,
        cursor: 'col-resize',
        touchAction: 'none',
        userSelect: 'none',
        zIndex: 3,
        '&::after': {
          content: '""',
          position: 'absolute',
          top: '20%',
          bottom: '20%',
          right: 1,
          width: '2px',
          borderRadius: 1,
          bgcolor: 'rgba(63,107,86,0.35)',
          transition: 'background-color 120ms ease',
        },
        '&:hover::after, &:focus-visible::after, &:active::after': {
          top: 0,
          bottom: 0,
          width: '3px',
          bgcolor: '#3f6b56',
        },
        '&:focus-visible': { outline: 'none' },
      }}
    />
  )
}
