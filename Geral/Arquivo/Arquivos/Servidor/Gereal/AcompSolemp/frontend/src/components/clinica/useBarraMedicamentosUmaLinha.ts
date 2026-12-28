import { useLayoutEffect, useRef } from 'react'

export function useBarraMedicamentosUmaLinha() {
  const ref = useRef<HTMLDivElement>(null)

  useLayoutEffect(() => {
    const barra = ref.current
    if (!barra) return
    const conteudo = barra.firstElementChild as HTMLElement
    const grupos = Array.from(conteudo.children) as HTMLElement[]
    const desktop = window.matchMedia('(min-width: 900px)')
    let frame = 0

    const ajustar = () => {
      barra.classList.remove('med-barra-uma-linha', 'med-barra-compacta')
      conteudo.style.removeProperty('transform')
      conteudo.style.removeProperty('width')
      conteudo.style.removeProperty('transform-origin')
      if (!desktop.matches || barra.clientWidth === 0) return

      barra.classList.add('med-barra-uma-linha')
      const medir = () => {
        const estilo = getComputedStyle(barra)
        const estiloConteudo = getComputedStyle(conteudo)
        const disponivel =
          barra.clientWidth -
          (parseFloat(estilo.paddingLeft) || 0) -
          (parseFloat(estilo.paddingRight) || 0)
        const itens = barra.classList.contains('barra-planilha-compartilhada')
          ? conteudo.querySelector<HTMLElement>('.barra-planilha-itens')
          : null
        if (itens) {
          itens.style.setProperty('min-width', '0', 'important')
          const natural = itens.getBoundingClientRect().width
          itens.style.removeProperty('min-width')
          const disponivelExato =
            barra.getBoundingClientRect().width -
            (parseFloat(estilo.borderLeftWidth) || 0) -
            (parseFloat(estilo.borderRightWidth) || 0) -
            (parseFloat(estilo.paddingLeft) || 0) -
            (parseFloat(estilo.paddingRight) || 0)
          return { disponivel: disponivelExato, necessario: natural }
        }
        const necessario =
          grupos.reduce((soma, grupo) => soma + grupo.getBoundingClientRect().width, 0) +
          (parseFloat(estiloConteudo.columnGap) || 0)
        return { disponivel, necessario }
      }

      let { disponivel, necessario } = medir()
      if (necessario > disponivel) {
        barra.classList.add('med-barra-compacta')
        ;({ disponivel, necessario } = medir())
      }
      if (necessario > disponivel && disponivel > 0) {
        const escala = Math.max(0.1, (disponivel - 1) / necessario)
        conteudo.style.width = `${disponivel / escala}px`
        conteudo.style.transformOrigin = 'left center'
        conteudo.style.transform = `scale(${escala})`
      }
    }

    const agendar = () => {
      cancelAnimationFrame(frame)
      frame = requestAnimationFrame(ajustar)
    }

    ajustar()
    let larguraAnterior = barra.clientWidth
    const resize = new ResizeObserver(() => {
      if (barra.clientWidth !== larguraAnterior) {
        larguraAnterior = barra.clientWidth
        ajustar()
      }
    })
    resize.observe(barra)
    const mutation = new MutationObserver(agendar)
    mutation.observe(barra, {
      childList: true,
      subtree: true,
      characterData: true,
      attributes: true,
      attributeFilter: ['aria-pressed'],
    })
    desktop.addEventListener('change', ajustar)
    document.fonts?.addEventListener('loadingdone', agendar)

    return () => {
      cancelAnimationFrame(frame)
      resize.disconnect()
      mutation.disconnect()
      desktop.removeEventListener('change', ajustar)
      document.fonts?.removeEventListener('loadingdone', agendar)
    }
  }, [])

  return ref
}
