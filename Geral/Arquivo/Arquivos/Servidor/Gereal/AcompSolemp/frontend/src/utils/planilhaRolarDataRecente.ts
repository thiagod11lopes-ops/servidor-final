/** Leva a planilha até a última linha, onde fica a data mais recente. */
export function rolarPlanilhaParaDataRecente(scrollRoot: HTMLElement | null) {
  if (!scrollRoot) return
  scrollRoot.scrollTop = scrollRoot.scrollHeight
  const linhas = scrollRoot.querySelectorAll('[data-planilha-linha-id]')
  const ultima = linhas[linhas.length - 1] as HTMLElement | undefined
  ultima?.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'auto' })
}
