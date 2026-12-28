import { useEffect, useState, type RefObject } from 'react'
import { Tooltip } from '@mui/material'

/** Uma única dica atende todas as linhas da tabela. */
export function DicaCompartilhadaTabela({
  containerRef,
}: {
  containerRef: RefObject<HTMLDivElement | null>
}) {
  const [dica, setDica] = useState<{ el: HTMLElement; texto: string } | null>(null)

  useEffect(() => {
    const container = containerRef.current
    if (!container) return

    let atual: HTMLElement | null = null
    let toque: ReturnType<typeof setTimeout> | null = null

    const fechar = () => {
      if (toque) clearTimeout(toque)
      toque = null
      atual = null
      setDica(null)
    }

    const abrir = (target: EventTarget | null) => {
      const el =
        target instanceof Element
          ? target.closest<HTMLElement>('[data-dica]')
          : null
      if (!el || !container.contains(el)) {
        if (atual) fechar()
        return
      }
      const texto = el.dataset.dica ?? ''
      if (!texto) {
        fechar()
        return
      }
      atual = el
      setDica((prev) => (prev?.el === el && prev.texto === texto ? prev : { el, texto }))
    }

    const entrar = (event: MouseEvent) => abrir(event.target)
    const sair = (event: MouseEvent) => {
      if (!atual) return
      const destino = event.relatedTarget
      if (destino instanceof Node && atual.contains(destino)) return
      // Permite mover o ponteiro para a própria dica.
      if (destino instanceof Element && destino.closest('[role="tooltip"]')) return
      fechar()
    }
    const focar = (event: FocusEvent) => {
      if (event.target instanceof HTMLElement && event.target.matches(':focus-visible')) {
        abrir(event.target)
      }
    }
    const tecla = (event: KeyboardEvent) => {
      if (event.key === 'Escape') fechar()
    }
    const iniciarToque = (event: TouchEvent) => {
      const target = event.target
      if (toque) clearTimeout(toque)
      toque = setTimeout(() => {
        toque = null
        abrir(target)
      }, 700)
    }
    const terminarToque = () => {
      if (toque) {
        clearTimeout(toque)
        toque = null
      } else if (atual) {
        fechar()
      }
    }

    container.addEventListener('mouseover', entrar)
    container.addEventListener('mouseout', sair)
    container.addEventListener('focusin', focar)
    container.addEventListener('focusout', fechar)
    container.addEventListener('click', fechar)
    container.addEventListener('scroll', fechar, { passive: true })
    container.addEventListener('touchstart', iniciarToque, { passive: true })
    container.addEventListener('touchend', terminarToque, { passive: true })
    container.addEventListener('touchcancel', fechar, { passive: true })
    document.addEventListener('keydown', tecla)

    return () => {
      if (toque) clearTimeout(toque)
      container.removeEventListener('mouseover', entrar)
      container.removeEventListener('mouseout', sair)
      container.removeEventListener('focusin', focar)
      container.removeEventListener('focusout', fechar)
      container.removeEventListener('click', fechar)
      container.removeEventListener('scroll', fechar)
      container.removeEventListener('touchstart', iniciarToque)
      container.removeEventListener('touchend', terminarToque)
      container.removeEventListener('touchcancel', fechar)
      document.removeEventListener('keydown', tecla)
    }
  }, [containerRef])

  return (
    <Tooltip
      open={Boolean(dica)}
      title={dica?.texto ?? ''}
      disableHoverListener
      disableFocusListener
      disableTouchListener
      slotProps={{ popper: dica ? { anchorEl: dica.el } : undefined }}
    >
      <span aria-hidden="true" style={{ position: 'fixed', width: 0, height: 0, pointerEvents: 'none' }} />
    </Tooltip>
  )
}
