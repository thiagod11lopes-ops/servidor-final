import type { PedidoPlanilhaEnvioState } from '@/types'
import { linhaImhMedicamentoHasContent } from '@/utils/imhMedicamentoForm'

export type PlanilhaChecklistTipo = 'auditoria' | 'indenizacao'

export const PLANILHA_CHECKLIST_INFO: Record<
  PlanilhaChecklistTipo,
  {
    /** Texto do botão na timeline. */
    botao: string
    /** Rótulo curto no cabeçalho da coluna de checkbox. */
    coluna: string
    /** participio para mensagens ("auditada(s)"). */
    participio: string
    titulo: string
  }
> = {
  auditoria: { botao: 'Auditar', coluna: 'AUD', participio: 'auditada', titulo: 'Auditoria' },
  indenizacao: {
    botao: 'Indenizar',
    coluna: 'IND',
    participio: 'indenizada',
    titulo: 'Indenização',
  },
}

export type PlanilhaChecklistFormato = 'imhMedicamento' | 'imhAba' | 'divMaterial'

/** Qual grade o setor vê (mesma regra do AuditoriaPlanilhaModal) e quais linhas entram no checklist. */
export function linhasDoChecklist(
  planilha: PedidoPlanilhaEnvioState | null | undefined,
  preferFormato?: 'imh' | 'controleSolemp' | 'divMaterial',
): { formato: PlanilhaChecklistFormato; ids: string[] } | null {
  if (!planilha) return null

  const pme = planilha.imhMedicamentoLinhas ?? []
  if (planilha.formato === 'imhMedicamento' || pme.length > 0) {
    return {
      formato: 'imhMedicamento',
      ids: pme.filter((l) => linhaImhMedicamentoHasContent(l)).map((l) => l.id),
    }
  }

  const imhAba = planilha.imhAbaLinhas ?? []
  if (imhAba.length > 0 && preferFormato !== 'divMaterial' && preferFormato !== 'controleSolemp') {
    return { formato: 'imhAba', ids: imhAba.map((l) => l.id) }
  }

  const div = planilha.divMaterialLinhas ?? []
  if (div.length > 0 && preferFormato !== 'imh') {
    return { formato: 'divMaterial', ids: div.map((l) => l.id) }
  }

  return null
}

export function idsMarcados(
  planilha: PedidoPlanilhaEnvioState | null | undefined,
  tipo: PlanilhaChecklistTipo,
): string[] {
  return (tipo === 'auditoria' ? planilha?.auditadasLinhaIds : planilha?.indenizadasLinhaIds) ?? []
}

/** Quantas linhas do snapshot ainda não foram marcadas no checklist. */
export function contarLinhasPendentes(
  planilha: PedidoPlanilhaEnvioState | null | undefined,
  tipo: PlanilhaChecklistTipo,
  preferFormato?: 'imh' | 'controleSolemp' | 'divMaterial',
): { total: number; pendentes: number } {
  const info = linhasDoChecklist(planilha, preferFormato)
  if (!info) return { total: 0, pendentes: 0 }
  const marcados = new Set(idsMarcados(planilha, tipo))
  return {
    total: info.ids.length,
    pendentes: info.ids.filter((id) => !marcados.has(id)).length,
  }
}
