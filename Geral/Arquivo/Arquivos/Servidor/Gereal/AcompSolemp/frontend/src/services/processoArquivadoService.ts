import { delay, loadAppData } from '@/mocks/seed'
import type { AppData, ProcessoArquivado } from '@/types'

function comNotaFiscal(item: ProcessoArquivado, data: AppData): ProcessoArquivado {
  if (item.notaFiscalNumero?.trim()) return item
  const numero = data.notasFiscais.find((nota) => nota.pedidoId === item.pedidoId)?.numero?.trim()
  return numero ? { ...item, notaFiscalNumero: numero } : item
}

export const processoArquivadoService = {
  async listByEtapaChave(etapaChave: string): Promise<ProcessoArquivado[]> {
    await delay(null)
    const data = loadAppData()
    return (data.processosArquivados ?? [])
      .filter((item) => item.etapaChave === etapaChave)
      .map((item) => comNotaFiscal(item, data))
      .sort((a, b) => new Date(b.concluidoEm).getTime() - new Date(a.concluidoEm).getTime())
  },

  async listByEtapaChaves(etapaChaves: string[]): Promise<ProcessoArquivado[]> {
    await delay(null)
    const data = loadAppData()
    const set = new Set(etapaChaves)
    return (data.processosArquivados ?? [])
      .filter((item) => set.has(item.etapaChave))
      .map((item) => comNotaFiscal(item, data))
      .sort((a, b) => new Date(b.concluidoEm).getTime() - new Date(a.concluidoEm).getTime())
  },

  async listAll(): Promise<ProcessoArquivado[]> {
    await delay(null)
    const data = loadAppData()
    return [...(data.processosArquivados ?? [])]
      .map((item) => comNotaFiscal(item, data))
      .sort((a, b) => new Date(b.concluidoEm).getTime() - new Date(a.concluidoEm).getTime())
  },

  async getByPedidoAndEtapa(
    pedidoId: string,
    etapaChave: string,
  ): Promise<ProcessoArquivado | null> {
    await delay(null)
    const data = loadAppData()
    const item = data.processosArquivados?.find(
      (arquivo) => arquivo.pedidoId === pedidoId && arquivo.etapaChave === etapaChave,
    )
    return item ? comNotaFiscal(item, data) : null
  },
}
