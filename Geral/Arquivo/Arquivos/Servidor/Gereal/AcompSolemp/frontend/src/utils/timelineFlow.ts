import type { PedidoComDetalhes, WorkflowEtapa } from '@/types'

/** Etapas retiradas do fluxo — não devem aparecer na timeline */
export const ETAPAS_REMOVIDAS = [
  'DIV_MAT_ASSINATURA_1',
  'DIV_MAT_ASSINATURA_2',
  'DIV_MAT_SDA',
] as const

export const ETAPAS_REMOVIDAS_SET = new Set<string>(ETAPAS_REMOVIDAS)

export function etapaVisivelNaTimeline(etapa: WorkflowEtapa): boolean {
  return etapa.ativo && !ETAPAS_REMOVIDAS_SET.has(etapa.chave)
}

/**
 * Remove etapas duplicadas pela mesma `chave` (ids diferentes).
 * Evita cards em dobro na timeline quando o AppData/nuvem acumulou cópias.
 */
export function dedupeWorkflowEtapasByChave(etapas: WorkflowEtapa[]): WorkflowEtapa[] {
  const byChave = new Map<string, WorkflowEtapa>()
  for (const etapa of etapas) {
    const chave = etapa.chave?.trim()
    if (!chave) continue
    const prev = byChave.get(chave)
    if (!prev) {
      byChave.set(chave, etapa)
      continue
    }
    const prevCanon = prev.id.startsWith('etapa-')
    const nextCanon = etapa.id.startsWith('etapa-')
    if (!prev.ativo && etapa.ativo) {
      byChave.set(chave, etapa)
    } else if (prev.ativo === etapa.ativo && !prevCanon && nextCanon) {
      byChave.set(chave, etapa)
    }
  }
  return [...byChave.values()].sort((a, b) => a.ordem - b.ordem)
}

export function filtrarEtapasParaTimeline(etapas: WorkflowEtapa[]): WorkflowEtapa[] {
  return dedupeWorkflowEtapasByChave(etapas).filter(etapaVisivelNaTimeline)
}

/** Nome exibido no card da timeline (primeira etapa usa o nome da clínica). */
export function resolveEtapaNomeExibicao(
  etapa: WorkflowEtapa,
  pedido: Pick<PedidoComDetalhes, 'clinica'>,
): string {
  if (etapa.chave === 'SOLICITACAO') return pedido.clinica.nome
  return etapa.nome
}

/** Grupos da timeline cujo título de seção não deve aparecer (apenas os cards). */
export const TIMELINE_GRUPOS_TITULO_OCULTO = new Set(['Div. de Material'])

export function tituloGrupoOcultoNaTimeline(grupo: string): boolean {
  return TIMELINE_GRUPOS_TITULO_OCULTO.has(grupo)
}

/** Metadados de agrupamento visual da timeline */
export const TIMELINE_ETAPA_META: Record<
  string,
  { grupo: string | null; divisao: string | null; trilha: string | null }
> = {
  SOLICITACAO: { grupo: null, divisao: null, trilha: null },
  // Esquerda: Auditoria → IMH → Indenizado | Direita: Confecção → Aguardando NE → Empenhado
  DIV_MAT_AUDITORIA: { grupo: 'Div. de Material', divisao: 'Auditoria', trilha: 'auditoria' },
  DIV_MAT_CONTABILIDADE_IMH: {
    grupo: 'Div. de Material',
    divisao: 'Auditoria',
    trilha: 'auditoria',
  },
  DIV_MAT_INDENIZADO: {
    grupo: 'Div. de Material',
    divisao: 'Auditoria',
    trilha: 'auditoria',
  },
  DIV_MAT_CONFECCAO_SOLEMP: {
    grupo: 'Div. de Material',
    divisao: 'Material',
    trilha: 'confeccao',
  },
  DIV_MAT_FINANCAS: {
    grupo: 'Div. de Material',
    divisao: 'Material',
    trilha: 'confeccao',
  },
  DIV_MAT_EMPENHADO: {
    grupo: 'Div. de Material',
    divisao: 'Material',
    trilha: 'confeccao',
  },
}

/** Fluxos paralelos / sequenciais */
export const DIVISAO_1_CHAVES = [
  'DIV_MAT_AUDITORIA',
  'DIV_MAT_CONTABILIDADE_IMH',
  'DIV_MAT_INDENIZADO',
] as const

/** Etapas visíveis para Auditoria e IMH no portal ordenador */
export const ORDENADOR_TRILHA_AUDITORIA_CHAVES = [
  'SOLICITACAO',
  ...DIVISAO_1_CHAVES,
] as const

export function usaTrilhaAuditoriaOrdenador(chavePerfil: string | null | undefined): boolean {
  return chavePerfil === 'DIV_MAT_AUDITORIA' || chavePerfil === 'DIV_MAT_CONTABILIDADE_IMH'
}

export function filtrarEtapasTrilhaAuditoria(etapas: WorkflowEtapa[]): WorkflowEtapa[] {
  const permitidas = new Set<string>(ORDENADOR_TRILHA_AUDITORIA_CHAVES)
  return [...etapas]
    .filter((etapa) => permitidas.has(etapa.chave))
    .sort((a, b) => a.ordem - b.ordem)
}

/** Confecção (Material) → Aguardando NE → Empenhado */
export const DIVISAO_2_CHAVES = [
  'DIV_MAT_CONFECCAO_SOLEMP',
  'DIV_MAT_FINANCAS',
  'DIV_MAT_EMPENHADO',
] as const

export function filtrarEtapasTrilhaConfeccao(etapas: WorkflowEtapa[]): WorkflowEtapa[] {
  const permitidas = new Set<string>(['SOLICITACAO', ...DIVISAO_2_CHAVES])
  return [...etapas]
    .filter((etapa) => permitidas.has(etapa.chave))
    .sort((a, b) => a.ordem - b.ordem)
}

export function usaTrilhaConfeccaoOrdenador(chavePerfil: string | null | undefined): boolean {
  return chavePerfil === 'DIV_MAT_CONFECCAO_SOLEMP'
}

export const DIV_MATERIAL_CHAVES = [...DIVISAO_1_CHAVES, ...DIVISAO_2_CHAVES] as const

/** Ordem visual das colunas na timeline (esquerda → direita). */
export const TIMELINE_TRILHA_ORDER = ['auditoria', 'confeccao'] as const

export function ordenarDivisoesTimeline<T extends { trilha: string }>(divisoes: T[]): T[] {
  const ordem = TIMELINE_TRILHA_ORDER as readonly string[]
  return [...divisoes].sort((a, b) => {
    const ia = ordem.indexOf(a.trilha)
    const ib = ordem.indexOf(b.trilha)
    if (ia < 0 && ib < 0) return 0
    if (ia < 0) return 1
    if (ib < 0) return -1
    return ia - ib
  })
}

export function timelineConnectorVisivel(fromChave: string, toChave: string): boolean {
  return (
    fromChave === 'DIV_MAT_AUDITORIA' && toChave === 'DIV_MAT_CONTABILIDADE_IMH'
  ) || (
    fromChave === 'DIV_MAT_CONTABILIDADE_IMH' && toChave === 'DIV_MAT_INDENIZADO'
  ) || (
    // Auditoria e Confecção são trilhas paralelas (clínica → ambas).
    // Não há conector sequencial Auditoria → Confecção.
    fromChave === 'DIV_MAT_CONFECCAO_SOLEMP' && toChave === 'DIV_MAT_FINANCAS'
  ) || (
    fromChave === 'DIV_MAT_FINANCAS' && toChave === 'DIV_MAT_EMPENHADO'
  )
}

/** Destinos ativados quando a Auditoria encaminha — só a trilha IMH.
 * Confecção de Solemp é paralela (aberta pela clínica) e não depende da Auditoria. */
export function getDestinosEncaminhamentoAuditoria(): string[] {
  return ['DIV_MAT_CONTABILIDADE_IMH']
}

export function getProximaChaveNaDivisao(chaveAtual: string): string | null {
  const trilhas = [DIVISAO_1_CHAVES, DIVISAO_2_CHAVES]
  for (const trilha of trilhas) {
    const index = (trilha as readonly string[]).indexOf(chaveAtual)
    if (index >= 0) return trilha[index + 1] ?? null
  }
  return null
}

export function getEtapaByChave(
  etapas: WorkflowEtapa[],
  chave: string,
): WorkflowEtapa | undefined {
  return etapas.find((e) => e.chave === chave)
}

/** Etapas ignoradas em timelines de medicamento (fluxo direto IMH). */
export const ETAPAS_DISPENSAVEIS_MEDICAMENTO = new Set([
  'DIV_MAT_CONFECCAO_SOLEMP',
  'DIV_MAT_AUDITORIA',
  'DIV_MAT_FINANCAS',
  'DIV_MAT_EMPENHADO',
])

export function isEtapaDispensavelMedicamento(chave: string): boolean {
  return ETAPAS_DISPENSAVEIS_MEDICAMENTO.has(chave)
}

export function isPedidoTimelineMedicamento(
  pedido: Pick<PedidoComDetalhes, 'clinica' | 'etapasHistorico'>,
  etapas: WorkflowEtapa[],
): boolean {
  if (pedido.clinica.tipo === 'medicamento') return true

  const auditoria = getEtapaByChave(etapas, 'DIV_MAT_AUDITORIA')
  const contabilidade = getEtapaByChave(etapas, 'DIV_MAT_CONTABILIDADE_IMH')
  if (!contabilidade) return false

  const temHistoricoContabilidade = pedido.etapasHistorico.some(
    (h) => h.etapaId === contabilidade.id || h.etapaNome === contabilidade.nome,
  )
  const temHistoricoAuditoria = auditoria
    ? pedido.etapasHistorico.some(
        (h) => h.etapaId === auditoria.id || h.etapaNome === auditoria.nome,
      )
    : false

  return temHistoricoContabilidade && !temHistoricoAuditoria
}

export type TimelineBloco =
  | { tipo: 'etapa'; etapa: WorkflowEtapa; index: number }
  | {
      tipo: 'grupo'
      nome: string
      divisoes: {
        nome: string
        trilha: string
        etapas: { etapa: WorkflowEtapa; index: number }[]
      }[]
    }

export function buildTimelineBlocos(etapas: WorkflowEtapa[]): TimelineBloco[] {
  const ordenadas = filtrarEtapasParaTimeline(etapas)
  const blocos: TimelineBloco[] = []
  let grupoAtual: Extract<TimelineBloco, { tipo: 'grupo' }> | null = null
  let trilhaAtual: string | null = null

  ordenadas.forEach((etapa, index) => {
    const meta = TIMELINE_ETAPA_META[etapa.chave] ?? {
      grupo: null,
      divisao: null,
      trilha: null,
    }

    if (!meta.grupo) {
      grupoAtual = null
      trilhaAtual = null
      blocos.push({ tipo: 'etapa', etapa, index })
      return
    }

    if (!grupoAtual || grupoAtual.nome !== meta.grupo) {
      grupoAtual = { tipo: 'grupo', nome: meta.grupo, divisoes: [] }
      blocos.push(grupoAtual)
      trilhaAtual = null
    }

    const trilhaKey = meta.trilha ?? meta.divisao ?? 'geral'
    const divisaoNome = meta.divisao ?? 'Geral'

    if (trilhaAtual !== trilhaKey) {
      grupoAtual.divisoes.push({ nome: divisaoNome, trilha: trilhaKey, etapas: [] })
      trilhaAtual = trilhaKey
    }

    const ultimaDivisao = grupoAtual.divisoes[grupoAtual.divisoes.length - 1]
    ultimaDivisao.etapas.push({ etapa, index })
  })

  return blocos.map((bloco) => {
    if (bloco.tipo !== 'grupo') return bloco
    return { ...bloco, divisoes: ordenarDivisoesTimeline(bloco.divisoes) }
  })
}
