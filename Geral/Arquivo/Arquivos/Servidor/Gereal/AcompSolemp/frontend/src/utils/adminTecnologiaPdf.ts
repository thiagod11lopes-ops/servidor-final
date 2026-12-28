import type { AdminDocAba } from '@/data/adminTecnologiaConteudo'

function escapeHtml(text: string): string {
  return text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
}

function blocoHtml(aba: AdminDocAba): string {
  return aba.blocos
    .map((bloco) => {
      const paragrafos = (bloco.paragrafos ?? [])
        .map((texto) => `<p>${escapeHtml(texto)}</p>`)
        .join('')
      const itens = bloco.itens?.length
        ? `<ul>${bloco.itens.map((item) => `<li>${escapeHtml(item)}</li>`).join('')}</ul>`
        : ''
      const tabela = bloco.tabela
        ? `<table>
            <thead><tr>${bloco.tabela.colunas.map((coluna) => `<th>${escapeHtml(coluna)}</th>`).join('')}</tr></thead>
            <tbody>
              ${bloco.tabela.linhas
                .map((linha) => `<tr>${linha.map((celula) => `<td>${escapeHtml(celula)}</td>`).join('')}</tr>`)
                .join('')}
            </tbody>
          </table>`
        : ''
      return `<section><h2>${escapeHtml(bloco.titulo)}</h2>${paragrafos}${itens}${tabela}</section>`
    })
    .join('')
}

function markup(aba: AdminDocAba, geradoEm: string): string {
  return `
    <style>
      .doc { width: 794px; padding: 36px 40px 44px; background: #fff; color: #1d1d1f; font-family: Arial, sans-serif; }
      .kicker { margin: 0; color: #5c6b64; font-size: 11px; letter-spacing: 0.08em; text-transform: uppercase; }
      h1 { margin: 6px 0 4px; font-size: 24px; }
      .resumo { margin: 0 0 18px; color: #4b5563; font-size: 13px; }
      section { margin: 0 0 16px; padding: 12px 14px; border: 1px solid #e5e7eb; border-radius: 8px; }
      h2 { margin: 0 0 8px; font-size: 15px; }
      p, li, td, th { font-size: 12px; line-height: 1.45; }
      p { margin: 0 0 8px; }
      ul { margin: 0; padding-left: 18px; }
      li { margin: 0 0 4px; }
      table { width: 100%; border-collapse: collapse; margin-top: 8px; }
      th, td { border: 1px solid #e5e7eb; padding: 6px 7px; text-align: left; vertical-align: top; }
      th { background: #f5f5f7; }
      .rodape { margin-top: 18px; color: #6b7280; font-size: 11px; }
    </style>
    <div class="doc">
      <p class="kicker">AcompOPMS · Tecnologia e funcionalidade</p>
      <h1>${escapeHtml(aba.label)}</h1>
      <p class="resumo">${escapeHtml(aba.resumo)}</p>
      ${blocoHtml(aba)}
      <p class="rodape">Gerado em ${escapeHtml(geradoEm)} · uso interno</p>
    </div>
  `
}

export async function downloadAdminTecnologiaAbaPdf(aba: AdminDocAba): Promise<void> {
  const [{ jsPDF }, html2canvasModule] = await Promise.all([import('jspdf'), import('html2canvas')])
  const html2canvas = html2canvasModule.default
  const geradoEm = new Date().toLocaleString('pt-BR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })

  const host = document.createElement('div')
  host.style.cssText = 'position:fixed;left:-16000px;top:0;opacity:1;pointer-events:none;z-index:-1;'
  document.body.appendChild(host)
  host.innerHTML = markup(aba, geradoEm)

  try {
    await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()))
    const pageEl = host.querySelector('.doc') as HTMLElement | null
    if (!pageEl) throw new Error('Não foi possível montar o PDF desta aba.')

    const canvas = await html2canvas(pageEl, {
      backgroundColor: '#ffffff',
      scale: 2,
      useCORS: true,
      logging: false,
      width: 794,
      windowWidth: 794,
    })

    const pdf = new jsPDF({ orientation: 'portrait', unit: 'mm', format: 'a4', compress: true })
    const pageWidthMm = 210
    const pageHeightMm = 297
    const marginMm = 8
    const usableWidthMm = pageWidthMm - marginMm * 2
    const usableHeightMm = pageHeightMm - marginMm * 2
    const imgWidthMm = usableWidthMm
    const pxPerMm = canvas.width / imgWidthMm
    const sliceHeightPx = Math.floor(usableHeightMm * pxPerMm)

    let offsetY = 0
    let page = 0
    while (offsetY < canvas.height) {
      const sliceH = Math.min(sliceHeightPx, canvas.height - offsetY)
      const sliceCanvas = document.createElement('canvas')
      sliceCanvas.width = canvas.width
      sliceCanvas.height = sliceH
      const ctx = sliceCanvas.getContext('2d')
      if (!ctx) break
      ctx.fillStyle = '#ffffff'
      ctx.fillRect(0, 0, sliceCanvas.width, sliceCanvas.height)
      ctx.drawImage(canvas, 0, offsetY, canvas.width, sliceH, 0, 0, canvas.width, sliceH)
      if (page > 0) pdf.addPage()
      pdf.addImage(
        sliceCanvas.toDataURL('image/png'),
        'PNG',
        marginMm,
        marginMm,
        imgWidthMm,
        sliceH / pxPerMm,
      )
      offsetY += sliceH
      page += 1
    }

    const slug = aba.id.replace(/[^a-z0-9-]/gi, '')
    pdf.save(`AcompOPMS-Tecnologia-${slug}.pdf`)
  } finally {
    host.remove()
  }
}
