import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react'
import { flushSync } from 'react-dom'
import type { ListaMedicamentosLinha } from '@/types'

const ALTURA_ESTIMADA = 36
const MARGEM = 8
const LIMITE_SEM_VIRTUALIZAR = 60

function encontrarIndice(offsets: number[], posicao: number): number {
  let inicio = 0
  let fim = offsets.length - 1
  while (inicio < fim) {
    const meio = (inicio + fim) >>> 1
    if (offsets[meio + 1] <= posicao) inicio = meio + 1
    else fim = meio
  }
  return inicio
}

export function useMedicamentosVirtuais(linhas: ListaMedicamentosLinha[], filtro: unknown) {
  const containerRef = useRef<HTMLDivElement>(null)
  const bodyRef = useRef<HTMLTableSectionElement>(null)
  const alturas = useRef(new Map<string, number>())
  const [versao, setVersao] = useState(0)
  const [imprimindo, setImprimindo] = useState(false)
  const [janela, setJanela] = useState({ inicio: 0, fim: 40 })

  const offsets = useMemo(() => {
    void versao
    const resultado = new Array<number>(linhas.length + 1)
    resultado[0] = 0
    for (let i = 0; i < linhas.length; i += 1) {
      resultado[i + 1] = resultado[i] + (alturas.current.get(linhas[i].id) ?? ALTURA_ESTIMADA)
    }
    return resultado
  }, [linhas, versao])

  const offsetsRef = useRef(offsets)
  offsetsRef.current = offsets
  const totalRef = useRef(linhas.length)
  totalRef.current = linhas.length

  const atualizar = useCallback(() => {
    const container = containerRef.current
    if (!container) return
    const total = totalRef.current
    const pos = offsetsRef.current
    const altura = container.clientHeight || Math.min(window.innerHeight * 0.7, 720)
    const topo = Math.max(0, container.scrollTop)
    const inicio = Math.max(0, encontrarIndice(pos, topo) - MARGEM)
    const fim = Math.min(total, encontrarIndice(pos, topo + altura) + 1 + MARGEM)
    setJanela((prev) =>
      prev.inicio === inicio && prev.fim === fim ? prev : { inicio, fim },
    )
  }, [])

  const filtroAnterior = useRef(filtro)
  useLayoutEffect(() => {
    if (filtroAnterior.current !== filtro) {
      filtroAnterior.current = filtro
      if (containerRef.current) containerRef.current.scrollTop = 0
    }

    const body = bodyRef.current
    if (body) {
      let mudou = false
      for (const row of body.querySelectorAll<HTMLTableRowElement>('tr[data-med-id]')) {
        const id = row.dataset.medId!
        const altura = row.getBoundingClientRect().height
        if (altura <= 0) continue
        const anterior = alturas.current.get(id)
        if (anterior === undefined || Math.abs(anterior - altura) > 0.5) {
          alturas.current.set(id, altura)
          mudou = true
        }
      }
      if (mudou) setVersao((v) => v + 1)
    }
    atualizar()
  })

  useEffect(() => {
    const container = containerRef.current
    if (!container) return
    let frame = 0
    const agendar = () => {
      if (frame) return
      frame = window.requestAnimationFrame(() => {
        frame = 0
        atualizar()
      })
    }
    container.addEventListener('scroll', agendar, { passive: true })
    window.addEventListener('resize', agendar)

    let largura = container.clientWidth
    const observer =
      typeof ResizeObserver !== 'undefined'
        ? new ResizeObserver(() => {
            const novaLargura = container.clientWidth
            if (novaLargura > 0 && Math.abs(novaLargura - largura) > 0.5) {
              largura = novaLargura
              alturas.current.clear()
              setVersao((v) => v + 1)
            } else {
              // Detecta mudanças de fonte ou de tamanho sem depender de novo render.
              const body = bodyRef.current
              let mudou = false
              if (body) {
                for (const row of body.querySelectorAll<HTMLTableRowElement>('tr[data-med-id]')) {
                  const id = row.dataset.medId!
                  const altura = row.getBoundingClientRect().height
                  if (altura > 0 && Math.abs((alturas.current.get(id) ?? 0) - altura) > 0.5) {
                    alturas.current.set(id, altura)
                    mudou = true
                  }
                }
              }
              if (mudou) setVersao((v) => v + 1)
            }
            agendar()
          })
        : null
    observer?.observe(container)
    if (bodyRef.current) observer?.observe(bodyRef.current)

    const antesImprimir = () => flushSync(() => setImprimindo(true))
    const depoisImprimir = () => setImprimindo(false)
    window.addEventListener('beforeprint', antesImprimir)
    window.addEventListener('afterprint', depoisImprimir)

    return () => {
      if (frame) window.cancelAnimationFrame(frame)
      container.removeEventListener('scroll', agendar)
      window.removeEventListener('resize', agendar)
      observer?.disconnect()
      window.removeEventListener('beforeprint', antesImprimir)
      window.removeEventListener('afterprint', depoisImprimir)
    }
  }, [atualizar])

  const virtualizar = !imprimindo && linhas.length > LIMITE_SEM_VIRTUALIZAR
  const inicio = virtualizar ? Math.min(janela.inicio, Math.max(0, linhas.length - 1)) : 0
  const fim = virtualizar ? Math.min(linhas.length, Math.max(inicio, janela.fim)) : linhas.length

  return {
    containerRef,
    bodyRef,
    inicio,
    fim,
    espacoAntes: offsets[inicio] ?? 0,
    espacoDepois: Math.max(0, (offsets[linhas.length] ?? 0) - (offsets[fim] ?? 0)),
  }
}
