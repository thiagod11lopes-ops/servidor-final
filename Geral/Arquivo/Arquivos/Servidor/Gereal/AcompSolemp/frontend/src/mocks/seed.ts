import {
  ALERTA_VENCIMENTO_PADRAO_DIAS,
  PRAZO_CORRECAO_PADRAO_DIAS,
  type AppData,
  type ArquivoAnexo,
  type ChatMessage,
  type Pedido,
  type PedidoPlanilhaEnvioState,
  type User,
  type UserRole,
  type WorkflowEtapa,
} from '@/types'
import { syncPagamentoPendenteNotifications } from '@/utils/workflowAdvance'
import { restaurarEtapasPedidoConcluido } from '@/utils/pedidoConcluidoSync'
import { syncPrazoCorrecaoNotifications } from '@/utils/prazoCorrecao'
import { syncPrazoEtapaNotifications } from '@/utils/prazoEtapaAlertas'
import { asStringArray } from '@/utils/format'
import {
  STORAGE_KEYS,
  cancelPendingCloudCache,
  getCloudCacheClearGeneration,
  storageGet,
  storageRemove,
  storageRemoveAndWait,
  storageReloadKey,
  storageSetAndWait,
} from '@/storage/indexedDb'
import {
  isDemoDataSession,
  isCloudAppDataSync,
  usesIndexedDbAppData,
} from '@/config/dataSource'
import { normalizeUserPerfis } from '@/utils/userPerfis'
import {
  archiveActivePedidosAsFinalized,
  purgeOrphanPedidoSideData,
  removePedidosFromAppData,
} from '@/utils/pedidoCleanup'
import {
  aplicarExclusoesIndividuais,
  liberarPlanilhaLivre,
  linhasLiberadasDaClinica,
} from '@/utils/exclusaoIndividual'
import { dedupeWorkflowEtapasByChave, ETAPAS_REMOVIDAS_SET } from '@/utils/timelineFlow'
import { env } from '@/config/env'
import { isMarinhaEmail } from '@/utils/email'
import {
  clearAllPlanilhasLivresBackups,
  readAllPlanilhasLivresBackups,
  readPlanilhasLivresBackup,
} from '@/utils/planilhasLivresBackup'
import { pickNewestPlanilhasState } from '@/utils/planilhasLivresVersion'
import { clearAllPlanilhaDrafts } from '@/utils/planilhaDraftStorage'
import {
  invalidateSupabaseAppDataSyncGeneration,
  scheduleSupabaseAppDataSync,
} from '@/data/persistence/supabaseSync'

const APPLIED_SYSTEM_WIPE_KEY = 'acompopms:applied-system-wipe-id'
const APPLIED_SYSTEM_RESTORE_KEY = 'acompopms:applied-system-restore-id'

function readLocalKey(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeLocalKey(key: string, value: string): void {
  try {
    localStorage.setItem(key, value)
  } catch {
    /* private mode */
  }
}

/** Quão "cheio" está o AppData — usado para não sobrescrever restore com cache vazio. */
export function appDataSubstanceScore(data: AppData | null | undefined): number {
  if (!data) return 0
  const planilhas = Object.keys(data.planilhasLivres ?? {}).length
  const consumo = Object.keys(data.consumoPlanilha ?? {}).length
  return (
    (data.pedidos?.length ?? 0) * 20 +
    (data.usuarios?.length ?? 0) * 4 +
    (data.clinicas?.length ?? 0) * 6 +
    (data.empresas?.length ?? 0) * 3 +
    (data.materiais?.length ?? 0) +
    (data.workflowEtapas?.length ?? 0) * 2 +
    planilhas * 15 +
    consumo * 8 +
    (data.chatMensagens?.length ?? 0)
  )
}

export function isHollowAppData(data: AppData | null | undefined): boolean {
  return appDataSubstanceScore(data) <= 0
}

/**
 * Quando o remoto deve substituir o local (sem merge):
 * - wipe/restore novos do Dashboard
 * - remoto bem mais rico que o cache (evita memória vazia esconder restore)
 */
function shouldReplaceLocalWithRemote(
  remote: AppData,
  local: AppData | null,
): {
  replace: boolean
  wipeId: string
  restoreId: string
} {
  const wipeId = String(remote.systemWipeId || '').trim()
  const restoreId = String(remote.systemRestoreId || '').trim()
  const wipePending = Boolean(wipeId && readLocalKey(APPLIED_SYSTEM_WIPE_KEY) !== wipeId)
  const restorePending = Boolean(
    restoreId && readLocalKey(APPLIED_SYSTEM_RESTORE_KEY) !== restoreId,
  )
  const remoteScore = appDataSubstanceScore(remote)
  const localScore = appDataSubstanceScore(local)
  const remoteRicher =
    remoteScore > localScore && (isHollowAppData(local) || remoteScore >= localScore * 2 + 10)
  // Restore no servidor + cache local oco: sempre substitui, mesmo se o id já foi marcado
  // (marcação pode ter ocorrido com snapshot incompleto / race).
  const restoreVsHollow = Boolean(restoreId && isHollowAppData(local) && remoteScore > 0)
  return {
    replace: wipePending || restorePending || remoteRicher || restoreVsHollow,
    wipeId,
    restoreId,
  }
}

const SEED_VERSION = 'v16'

const PERFIS_REMOVIDOS = new Set<UserRole>([
  'ASSINATURA_1_SOLEMP',
  'ASSINATURA_2_SOLEMP',
  'SDA',
])
export const USUARIO_CONFECCAO_SOLEMP_ID = 'user-confeccao-solemp'

let appDataCache: AppData | null = null

function getAppDataStorageKey(): string {
  if (isDemoDataSession()) return STORAGE_KEYS.DEMO_APP_DATA
  return STORAGE_KEYS.APP_DATA
}

export function clearAppDataCache(): void {
  cancelPendingCloudCache()
  appDataCache = null
}

/** Referência ao cache em memória (sem clone). Uso: serialização/backup. */
export function peekAppDataCache(): AppData | null {
  return appDataCache
}

/** Nomes sugeridos para cadastro de clínicas */
export const CLINICAS_HOSPITALARES = [
  'Clínica de Ortopedia',
  'Clínica de Cardiologia',
  'Clínica de Neurologia',
  'Clínica de Oftalmologia',
  'Clínica de Dermatologia',
  'Clínica de Ginecologia e Obstetrícia',
  'Clínica de Pediatria',
  'Clínica de Cirurgia Geral',
  'Clínica de Urologia',
  'Clínica de Otorrinolaringologia',
  'Clínica de Endocrinologia',
  'Clínica de Psiquiatria',
  'Clínica de Reumatologia',
  'Clínica de Oncologia',
  'Clínica de Anestesiologia',
] as const

export const DEFAULT_WORKFLOW_ETAPAS: Omit<WorkflowEtapa, 'id'>[] = [
  {
    chave: 'SOLICITACAO',
    nome: 'Solicitação da Clínica',
    ordem: 1,
    prazoDias: 2,
    alertaVencimentoDias: 2,
    prazoCorrecaoDias: 3,
    perfilResponsavel: 'CLINICA',
    ativo: true,
  },
  // Div. de Material — trilha Auditoria/IMH
  {
    chave: 'DIV_MAT_AUDITORIA',
    nome: 'Auditoria',
    ordem: 2,
    prazoDias: 3,
    alertaVencimentoDias: 2,
    prazoCorrecaoDias: 3,
    perfilResponsavel: 'AUDITORIA',
    ativo: true,
  },
  {
    chave: 'DIV_MAT_CONTABILIDADE_IMH',
    nome: 'IMH',
    ordem: 3,
    prazoDias: 3,
    alertaVencimentoDias: 2,
    prazoCorrecaoDias: 3,
    perfilResponsavel: 'CONTABILIDADE_IMH',
    ativo: true,
  },
  {
    chave: 'DIV_MAT_INDENIZADO',
    nome: 'Indenizado',
    ordem: 4,
    prazoDias: 1,
    alertaVencimentoDias: 1,
    prazoCorrecaoDias: 3,
    perfilResponsavel: 'CONTABILIDADE_IMH',
    ativo: true,
  },
  // Div. de Material — trilha Material (Solemp)
  {
    chave: 'DIV_MAT_CONFECCAO_SOLEMP',
    nome: 'Confecção de Solemp',
    ordem: 5,
    prazoDias: 3,
    alertaVencimentoDias: 2,
    prazoCorrecaoDias: 3,
    perfilResponsavel: 'CONFECCAO_SOLEMP',
    ativo: true,
  },
  {
    chave: 'DIV_MAT_FINANCAS',
    nome: 'Aguardando NE',
    ordem: 6,
    prazoDias: 4,
    alertaVencimentoDias: 2,
    prazoCorrecaoDias: 3,
    perfilResponsavel: 'FINANCEIRO',
    ativo: true,
  },
  {
    chave: 'DIV_MAT_EMPENHADO',
    nome: 'Empenhado',
    ordem: 7,
    prazoDias: 4,
    alertaVencimentoDias: 2,
    prazoCorrecaoDias: 3,
    perfilResponsavel: 'EMPENHADO',
    ativo: true,
  },
]

export const MOCK_CREDENTIALS: Record<string, { senha: string; userId: string }> = {
  admin: { senha: 'admin123', userId: 'user-admin' },
  gestor: { senha: 'gestor123', userId: 'user-gestor' },
  opme: { senha: 'opme123', userId: 'user-clinica-opme' },
  solemp: { senha: '123456', userId: USUARIO_CONFECCAO_SOLEMP_ID },
}

function normalizeTextoCampo(value: unknown): string {
  if (Array.isArray(value)) return value.join(', ')
  return typeof value === 'string' ? value : ''
}

function resolveEtapaId(
  etapaId: string | undefined,
  etapaNome: string | undefined,
  etapas: WorkflowEtapa[],
): string | null {
  if (etapaId && etapas.some((etapa) => etapa.id === etapaId)) return etapaId

  if (etapaId?.startsWith('etapa-')) {
    const chaveGuess = etapaId.slice('etapa-'.length)
    const porChave = etapas.find((etapa) => etapa.chave.toLowerCase() === chaveGuess)
    if (porChave) return porChave.id
  }

  if (etapaNome) {
    const porNome = etapas.find((etapa) => etapa.nome === etapaNome)
    if (porNome) return porNome.id
  }

  return null
}

function normalizeClinicas(data: AppData): { data: AppData; changed: boolean } {
  let changed = false

  for (const user of data.usuarios) {
    if (user.perfil !== 'CLINICA' || !user.clinicaId) continue
    if (data.clinicas.some((c) => c.id === user.clinicaId)) continue

    data.clinicas.push({
      id: user.clinicaId,
      nome: user.nome,
      responsavel: user.nome,
      telefone: '',
    })
    changed = true
  }

  const etapaIds = new Set(data.workflowEtapas.map((e) => e.id))

  for (const pedido of data.pedidos) {
    if (!data.clinicas.some((c) => c.id === pedido.clinicaId)) {
      const nome =
        pedido.dadosClinica?.nomeClinica?.trim() ||
        data.usuarios.find((u) => u.clinicaId === pedido.clinicaId)?.nome ||
        `Clínica ${pedido.clinicaId}`
      data.clinicas.push({
        id: pedido.clinicaId,
        nome,
        responsavel: nome,
        telefone: '',
      })
      changed = true
    }

    if (!data.empresas.some((e) => e.id === pedido.empresaId)) {
      const nome = pedido.dadosClinica?.empresaConsignada?.trim() || 'Empresa não informada'
      if (!pedido.empresaId) pedido.empresaId = `empresa-${pedido.id}`
      data.empresas.push({
        id: pedido.empresaId,
        razaoSocial: nome,
        nomeFantasia: nome,
        cnpj: '',
        contato: '',
        telefone: '',
        email: '',
      })
      changed = true
    }

    if (!data.materiais.some((m) => m.id === pedido.materialId)) {
      const descricao = pedido.dadosClinica?.materialUtilizado?.trim() || 'Material não informado'
      if (!pedido.materialId) pedido.materialId = `material-${pedido.id}`
      data.materiais.push({
        id: pedido.materialId,
        descricao,
        fabricante: '',
        unidade: 'UN',
      })
      changed = true
    }

    if (!etapaIds.has(pedido.etapaAtualId)) {
      const ativaValida = (pedido.etapasAtivasIds ?? []).find((id) => etapaIds.has(id))
      const historicoAberto = pedido.etapasHistorico.find((h) => h.dataConclusao === null)
      const historicoValido =
        historicoAberto && etapaIds.has(historicoAberto.etapaId)
          ? historicoAberto.etapaId
          : null
      const solicitacao = data.workflowEtapas.find((e) => e.chave === 'SOLICITACAO')?.id
      const remapeado = resolveEtapaId(
        pedido.etapaAtualId,
        historicoAberto?.etapaNome,
        data.workflowEtapas,
      )
      const novoId = remapeado ?? ativaValida ?? historicoValido ?? solicitacao
      if (novoId) {
        pedido.etapaAtualId = novoId
        if (!pedido.concluido && !pedido.etapasAtivasIds?.length) {
          pedido.etapasAtivasIds = [novoId]
        }
        changed = true
      }
    }

    const ativasRemapeadas = (pedido.etapasAtivasIds ?? [])
      .map((id) => resolveEtapaId(id, undefined, data.workflowEtapas) ?? id)
      .filter((id) => etapaIds.has(id))
    if (
      ativasRemapeadas.length > 0 &&
      JSON.stringify(ativasRemapeadas) !== JSON.stringify(pedido.etapasAtivasIds ?? [])
    ) {
      pedido.etapasAtivasIds = ativasRemapeadas
      changed = true
    } else if (
      !pedido.concluido &&
      !pedido.etapasAtivasIds?.length &&
      pedido.etapaAtualId &&
      etapaIds.has(pedido.etapaAtualId)
    ) {
      pedido.etapasAtivasIds = [pedido.etapaAtualId]
      changed = true
    }

    for (const historico of pedido.etapasHistorico) {
      const remapeado = resolveEtapaId(
        historico.etapaId,
        historico.etapaNome,
        data.workflowEtapas,
      )
      if (remapeado && remapeado !== historico.etapaId) {
        historico.etapaId = remapeado
        changed = true
      }
    }
  }

  return { data, changed }
}

export function generateEmptyTenantData(): AppData {
  const workflowEtapas: WorkflowEtapa[] = DEFAULT_WORKFLOW_ETAPAS.map((etapa) => ({
    ...etapa,
    id: `etapa-${etapa.chave.toLowerCase()}`,
  }))

  return {
    usuarios: [],
    clinicas: [],
    empresas: [],
    materiais: [],
    workflowEtapas,
    pedidos: [],
    solemp: [],
    notasFiscais: [],
    historico: [],
    auditoria: [],
    arquivos: [],
    notificacoes: [],
    reversoes: [],
    credenciais: {},
    consumoPlanilha: {},
    planilhasLivres: {},
    pedidoPlanilhaEnvio: {},
    planilhaAnexosPorPedido: {},
    processosArquivados: [],
    pedidosExcluidosIds: [],
  }
}

export function createOwnerGestor(uid: string, email: string, displayName?: string | null): User {
  const nomeBase = displayName?.trim() || email.split('@')[0] || 'Gestor'
  return {
    id: `user-owner-${uid}`,
    nome: nomeBase,
    posto: '',
    graduacao: 'Gestor Geral',
    login: 'gestor',
    email,
    perfil: 'GESTOR',
    clinicaId: null,
    ativo: true,
  }
}

let localSeedFactory: (() => AppData) | null = null

/** O modelo da planilha só é registrado no modo local, fora do servidor. */
export function setLocalSeedFactory(factory: () => AppData): void {
  localSeedFactory = factory
}

export function generateSeedData(): AppData {
  if (!localSeedFactory) {
    throw new Error('Seed local ainda não foi carregado')
  }
  return localSeedFactory()
}

/**
 * Remove o usuário demo "Confecção de Solemp" que vazava para tenants reais
 * via merge do cache local (antes do tenantMeta existir).
 * O seed local/demo continua em generateSeedData().
 */
function stripDemoConfeccaoFromCloudTenant(data: AppData): boolean {
  if (!isCloudAppDataSync() || !data.tenantMeta) return false
  const before = data.usuarios.length
  data.usuarios = (data.usuarios ?? []).filter((user) => {
    if (user.id !== USUARIO_CONFECCAO_SOLEMP_ID) return true
    const login = user.login?.trim().toLowerCase()
    const nome = user.nome?.trim().toLowerCase()
    // Só remove o fantasma do seed — não apaga cadastro real com outro id.
    return login !== 'solemp' && nome !== 'solemp'
  })
  if (data.usuarios.length === before) return false
  if (data.credenciais?.solemp?.userId === USUARIO_CONFECCAO_SOLEMP_ID) {
    delete data.credenciais.solemp
  }
  return true
}

/**
 * Remove o gestor demo do seed (`user-gestor`) quando o tenant já tem gestor real.
 * Evita duplicata no bate-papo da clínica (seed + cadastro HNMD/Auth).
 */
function stripDemoGestorFromCloudTenant(data: AppData): boolean {
  if (!isCloudAppDataSync() || !data.tenantMeta) return false
  const usuarios = data.usuarios ?? []
  const hasRealGestor = usuarios.some(
    (user) => user.ativo && user.perfil === 'GESTOR' && user.id !== 'user-gestor',
  )
  if (!hasRealGestor) return false

  const before = usuarios.length
  data.usuarios = usuarios.filter((user) => {
    if (user.id !== 'user-gestor') return true
    const login = user.login?.trim().toLowerCase()
    // Só remove o fantasma do seed — login típico "gestor".
    return login !== 'gestor'
  })
  if (data.usuarios.length === before) return false
  if (data.credenciais?.gestor?.userId === 'user-gestor') {
    delete data.credenciais.gestor
  }
  return true
}

function ensureBootstrapGoogleEmails(data: AppData): boolean {
  if (data.tenantMeta) return false
  const email = env.gestorGoogleEmail
  if (!email || !isMarinhaEmail(email)) return false

  let changed = false
  for (const user of data.usuarios) {
    if (
      user.ativo &&
      (user.perfil === 'GESTOR' || user.perfil === 'ADMINISTRADOR') &&
      !user.email
    ) {
      user.email = email
      changed = true
    }
  }
  return changed
}

function normalizeAppData(raw: AppData): { data: AppData; changed: boolean } {
  const { data, changed } = normalizeClinicas(raw)
  const workflowChanged = ensureWorkflowSemEtapasRemovidas(data)
  if (!data.reversoes) data.reversoes = []
  if (!data.credenciais) data.credenciais = {}
  if (!data.pedidoPlanilhaEnvio) data.pedidoPlanilhaEnvio = {}
  if (!data.planilhaAnexosPorPedido) data.planilhaAnexosPorPedido = {}
  if (!data.processosArquivados) data.processosArquivados = []
  if (!data.pedidosExcluidosIds) data.pedidosExcluidosIds = []
  if (!data.chatMensagens) data.chatMensagens = []
  data.chatMensagens = (data.chatMensagens ?? []).map((m) => ({
    ...m,
    lidasPor: Array.isArray(m.lidasPor) ? m.lidasPor : [],
    recebidasPor: Array.isArray(m.recebidasPor)
      ? m.recebidasPor
      : Array.isArray(m.lidasPor)
        ? [...m.lidasPor]
        : [],
    apagadaPara: Array.isArray(m.apagadaPara) ? m.apagadaPara : [],
    apagadaParaTodos: Boolean(m.apagadaParaTodos),
    editadoEm: m.editadoEm ?? null,
    respostaAId: m.respostaAId ?? null,
  }))
  const confeccaoUserChanged = stripDemoConfeccaoFromCloudTenant(data)
  const gestorDemoChanged = stripDemoGestorFromCloudTenant(data)
  const bootstrapEmailChanged = ensureBootstrapGoogleEmails(data)
  let perfisChanged = false
  data.usuarios = (data.usuarios ?? []).map((user) => {
    const normalized = normalizeUserPerfis(user)
    if (
      normalized.perfil !== user.perfil ||
      JSON.stringify(normalized.perfis ?? []) !== JSON.stringify(user.perfis ?? [])
    ) {
      perfisChanged = true
    }
    return normalized
  })
  data.pedidos = (data.pedidos ?? []).map((p) => ({
    ...p,
    paciente: p.paciente ?? null,
    etapasAtivasIds: p.etapasAtivasIds?.length
      ? p.etapasAtivasIds
      : !p.concluido && p.etapaAtualId
        ? [p.etapaAtualId]
        : [],
    dadosClinica: p.dadosClinica
      ? {
          ...p.dadosClinica,
          folhaSala: normalizeTextoCampo(p.dadosClinica.folhaSala),
          descricaoCirurgica: normalizeTextoCampo(p.dadosClinica.descricaoCirurgica),
          etiquetas: normalizeTextoCampo(p.dadosClinica.etiquetas),
          fotos: asStringArray(p.dadosClinica.fotos as unknown),
        }
      : null,
  }))
  data.notificacoes = (data.notificacoes ?? []).map((n) => ({
    ...n,
    reversaoId: n.reversaoId ?? null,
    perfilDestino: n.perfilDestino ?? null,
    etapaChave: n.etapaChave ?? null,
  }))
  const beforeNotifCount = data.notificacoes.length
  syncPagamentoPendenteNotifications(data)
  syncPrazoCorrecaoNotifications(data)
  const prazoEtapaNovas = syncPrazoEtapaNotifications(data)
  const notifChanged =
    data.notificacoes.length > beforeNotifCount || prazoEtapaNovas > 0
  const exclusoesChanged = aplicarExclusoesIndividuais(data)
  const orphanChanged = purgeOrphanPedidoSideData(data)
  return {
    data,
    changed:
      changed ||
      exclusoesChanged ||
      notifChanged ||
      confeccaoUserChanged ||
      gestorDemoChanged ||
      bootstrapEmailChanged ||
      workflowChanged ||
      perfisChanged ||
      orphanChanged,
  }
}

function ensureWorkflowSemEtapasRemovidas(data: AppData): boolean {
  let changed = false

  for (const etapa of data.workflowEtapas) {
    if (ETAPAS_REMOVIDAS_SET.has(etapa.chave) && etapa.ativo) {
      etapa.ativo = false
      changed = true
    }
  }

  // Elimina cópias da mesma chave (causa cards duplicados na timeline).
  const beforeEtapas = data.workflowEtapas
  const deduped = dedupeWorkflowEtapasByChave(beforeEtapas)
  if (deduped.length !== beforeEtapas.length) {
    const keptByChave = new Map(deduped.map((e) => [e.chave, e.id]))
    const idMap = new Map<string, string>()
    for (const e of beforeEtapas) {
      const keepId = keptByChave.get(e.chave)
      if (keepId && keepId !== e.id) idMap.set(e.id, keepId)
    }
    data.workflowEtapas = deduped
    changed = true
    if (idMap.size > 0) {
      for (const pedido of data.pedidos ?? []) {
        const mappedAtual = idMap.get(pedido.etapaAtualId)
        if (mappedAtual) {
          pedido.etapaAtualId = mappedAtual
        }
        if (pedido.etapasAtivasIds?.length) {
          pedido.etapasAtivasIds = [
            ...new Set(pedido.etapasAtivasIds.map((id) => idMap.get(id) ?? id)),
          ]
        }
        for (const h of pedido.etapasHistorico ?? []) {
          const mapped = idMap.get(h.etapaId)
          if (mapped) h.etapaId = mapped
        }
      }
    }
  }

  const defByChave = new Map(DEFAULT_WORKFLOW_ETAPAS.map((e) => [e.chave, e]))
  for (const def of DEFAULT_WORKFLOW_ETAPAS) {
    const existente = data.workflowEtapas.find((e) => e.chave === def.chave)
    if (!existente) {
      data.workflowEtapas.push({
        id: `etapa-${def.chave.toLowerCase()}`,
        ...def,
      })
      changed = true
      continue
    }
    if (existente.ordem !== def.ordem || !existente.ativo) {
      existente.ordem = def.ordem
      existente.ativo = true
      changed = true
    }
    if (existente.nome !== def.nome) {
      existente.nome = def.nome
      changed = true
    }
    if (existente.perfilResponsavel !== def.perfilResponsavel) {
      existente.perfilResponsavel = def.perfilResponsavel
      changed = true
    }
    if (
      typeof existente.alertaVencimentoDias !== 'number' ||
      !Number.isFinite(existente.alertaVencimentoDias)
    ) {
      existente.alertaVencimentoDias = def.alertaVencimentoDias ?? ALERTA_VENCIMENTO_PADRAO_DIAS
      changed = true
    }
    if (
      typeof existente.prazoCorrecaoDias !== 'number' ||
      !Number.isFinite(existente.prazoCorrecaoDias)
    ) {
      existente.prazoCorrecaoDias = def.prazoCorrecaoDias ?? PRAZO_CORRECAO_PADRAO_DIAS
      changed = true
    }
  }

  // Garante sincronização mesmo se chave já existir com nome legado
  for (const etapa of data.workflowEtapas) {
    const def = defByChave.get(etapa.chave)
    if (!def) continue
    if (etapa.nome !== def.nome) {
      etapa.nome = def.nome
      changed = true
    }
  }

  // O servidor identifica a etapa por etapa-<chave com _>. O id com hífen
  // não existe no fluxo e o envio é recusado.
  const idCanonico = new Map<string, string>()
  for (const etapa of data.workflowEtapas) {
    if (!etapa.chave) continue
    const canonico = `etapa-${etapa.chave.toLowerCase()}`
    const legado = `etapa-${etapa.chave.toLowerCase().replace(/_/g, '-')}`
    if (etapa.id === legado && legado !== canonico) {
      idCanonico.set(etapa.id, canonico)
      etapa.id = canonico
      changed = true
    }
  }
  if (idCanonico.size > 0) {
    data.workflowEtapas = dedupeWorkflowEtapasByChave(data.workflowEtapas)
    for (const pedido of data.pedidos ?? []) {
      const atual = idCanonico.get(pedido.etapaAtualId)
      if (atual) pedido.etapaAtualId = atual
      if (pedido.etapasAtivasIds?.length) {
        pedido.etapasAtivasIds = [
          ...new Set(pedido.etapasAtivasIds.map((id) => idCanonico.get(id) ?? id)),
        ]
      }
      for (const historico of pedido.etapasHistorico ?? []) {
        const mapped = idCanonico.get(historico.etapaId)
        if (mapped) historico.etapaId = mapped
      }
    }
  }

  for (const etapa of data.workflowEtapas) {
    if (
      typeof etapa.alertaVencimentoDias !== 'number' ||
      !Number.isFinite(etapa.alertaVencimentoDias)
    ) {
      etapa.alertaVencimentoDias = ALERTA_VENCIMENTO_PADRAO_DIAS
      changed = true
    }
    if (
      typeof etapa.prazoCorrecaoDias !== 'number' ||
      !Number.isFinite(etapa.prazoCorrecaoDias)
    ) {
      etapa.prazoCorrecaoDias = PRAZO_CORRECAO_PADRAO_DIAS
      changed = true
    }
  }

  if (backfillEmpenhadoHistorico(data)) changed = true
  if (backfillIndenizadoHistorico(data)) changed = true

  return changed
}

/** Pedidos com IMH concluída passam a ter Indenizado concluído no histórico. */
function backfillIndenizadoHistorico(data: AppData): boolean {
  const contabilidade = data.workflowEtapas.find((e) => e.chave === 'DIV_MAT_CONTABILIDADE_IMH')
  const indenizado = data.workflowEtapas.find((e) => e.chave === 'DIV_MAT_INDENIZADO')
  if (!contabilidade || !indenizado) return false

  let changed = false
  for (const pedido of data.pedidos) {
    const contabHist = pedido.etapasHistorico.find((h) => h.etapaId === contabilidade.id)
    if (!contabHist?.dataConclusao) continue

    const indenizadoHist = pedido.etapasHistorico.find((h) => h.etapaId === indenizado.id)
    if (indenizadoHist) {
      if (!indenizadoHist.dataConclusao) {
        indenizadoHist.dataConclusao = contabHist.dataConclusao
        indenizadoHist.observacao =
          indenizadoHist.observacao ||
          'Indenizado registrado automaticamente com a conclusão da IMH.'
        changed = true
      }
      continue
    }

    pedido.etapasHistorico.push({
      etapaId: indenizado.id,
      etapaNome: indenizado.nome,
      responsavelId: contabHist.responsavelId,
      responsavelNome: contabHist.responsavelNome,
      dataInicio: contabHist.dataConclusao,
      dataConclusao: contabHist.dataConclusao,
      observacao: 'Indenizado registrado automaticamente com a conclusão da IMH.',
      arquivos: [],
    })
    changed = true
  }
  return changed
}

/** Pedidos que já passaram por Aguardando NE passam a ter Empenhado no histórico. */
function backfillEmpenhadoHistorico(data: AppData): boolean {
  const financas = data.workflowEtapas.find((e) => e.chave === 'DIV_MAT_FINANCAS')
  const empenhado = data.workflowEtapas.find((e) => e.chave === 'DIV_MAT_EMPENHADO')
  if (!financas || !empenhado) return false

  let changed = false
  for (const pedido of data.pedidos) {
    const financasHist = pedido.etapasHistorico.find((h) => h.etapaId === financas.id)
    if (!financasHist?.dataConclusao) continue

    const empenhadoHist = pedido.etapasHistorico.find((h) => h.etapaId === empenhado.id)
    if (empenhadoHist) {
      if (!empenhadoHist.dataConclusao && (pedido.concluido || financasHist.dataConclusao)) {
        empenhadoHist.dataConclusao = financasHist.dataConclusao
        empenhadoHist.observacao =
          empenhadoHist.observacao || 'Empenhado registrado em Aguardando NE.'
        changed = true
      }
      continue
    }

    pedido.etapasHistorico.push({
      etapaId: empenhado.id,
      etapaNome: empenhado.nome,
      responsavelId: financasHist.responsavelId,
      responsavelNome: financasHist.responsavelNome,
      dataInicio: financasHist.dataConclusao,
      dataConclusao: financasHist.dataConclusao,
      observacao: 'Empenhado registrado em Aguardando NE.',
      arquivos: [],
    })
    changed = true
  }
  return changed
}

function migrateSimplifyFluxoFinancas(data: AppData): AppData {
  for (const etapa of data.workflowEtapas) {
    if (ETAPAS_REMOVIDAS_SET.has(etapa.chave)) {
      etapa.ativo = false
    }
  }

  const financasDef = DEFAULT_WORKFLOW_ETAPAS.find((e) => e.chave === 'DIV_MAT_FINANCAS')
  const confeccaoDef = DEFAULT_WORKFLOW_ETAPAS.find((e) => e.chave === 'DIV_MAT_CONFECCAO_SOLEMP')
  for (const etapa of data.workflowEtapas) {
    if (etapa.chave === 'DIV_MAT_FINANCAS' && financasDef) {
      etapa.ordem = financasDef.ordem
      etapa.ativo = true
    }
    if (etapa.chave === 'DIV_MAT_CONFECCAO_SOLEMP' && confeccaoDef) {
      etapa.ordem = confeccaoDef.ordem
    }
  }

  for (const user of data.usuarios) {
    if (PERFIS_REMOVIDOS.has(user.perfil)) {
      user.ativo = false
    }
  }

  const financasEtapa = data.workflowEtapas.find(
    (e) => e.chave === 'DIV_MAT_FINANCAS' && e.ativo,
  )
  if (!financasEtapa) return data

  const etapaChaveById = new Map(data.workflowEtapas.map((e) => [e.id, e.chave]))

  for (const pedido of data.pedidos) {
    if (pedido.concluido) continue

    const ativasIds = pedido.etapasAtivasIds?.length
      ? pedido.etapasAtivasIds
      : [pedido.etapaAtualId]
    const temRemovida = ativasIds.some((id) =>
      ETAPAS_REMOVIDAS_SET.has(etapaChaveById.get(id) ?? ''),
    )
    if (!temRemovida) continue

    for (const historico of pedido.etapasHistorico) {
      if (historico.dataConclusao) continue
      const chave = etapaChaveById.get(historico.etapaId) ?? ''
      if (!ETAPAS_REMOVIDAS_SET.has(chave)) continue
      historico.dataConclusao = new Date().toISOString()
      historico.observacao =
        'Etapa descontinuada — processo encaminhado para Aguardando NE.'
    }

    pedido.etapaAtualId = financasEtapa.id
    pedido.etapasAtivasIds = [financasEtapa.id]

    const jaTemFinancas = pedido.etapasHistorico.some(
      (historico) => historico.etapaId === financasEtapa.id && !historico.dataConclusao,
    )
    if (!jaTemFinancas) {
      pedido.etapasHistorico.push({
        etapaId: financasEtapa.id,
        etapaNome: financasEtapa.nome,
        responsavelId: null,
        responsavelNome: 'Sistema',
        dataInicio: new Date().toISOString(),
        dataConclusao: null,
        observacao: 'Encaminhado automaticamente após simplificação do fluxo.',
        arquivos: [],
      })
    }
  }

  return data
}

function migrateRemoveActiveTimelines(data: AppData): AppData {
  const activePedidos = data.pedidos.filter((pedido) => !pedido.concluido)
  if (activePedidos.length === 0) return data

  archiveActivePedidosAsFinalized(data, activePedidos)
  const activeIds = new Set(activePedidos.map((pedido) => pedido.id))
  removePedidosFromAppData(data, activeIds)
  return data
}

function cloneData<T>(data: T): T {
  try {
    if (typeof structuredClone === 'function') {
      return structuredClone(data)
    }
  } catch {
    // fallback abaixo
  }
  return JSON.parse(JSON.stringify(data)) as T
}

/** Carrega dados do IndexedDB (local/demo) ou cache em memória (Supabase) */
export function initAppData(): AppData {
  if (isCloudAppDataSync()) {
    if (appDataCache) return cloneData(appDataCache)
    const { data } = normalizeAppData(generateEmptyTenantData())
    appDataCache = data
    return cloneData(data)
  }

  const storageKey = getAppDataStorageKey()
  const stored = storageGet(storageKey)
  if (stored) {
    try {
      const parsed = JSON.parse(stored) as AppData & { _version?: string }
      if (parsed._version === SEED_VERSION) {
        const { _version: _, ...raw } = parsed
        const { data, changed } = normalizeAppData(raw as AppData)
        appDataCache = data
        if (changed) persistAppData(data, { silent: true })
        return cloneData(data)
      }
      if (parsed._version === 'v14') {
        const { _version: _, ...raw } = parsed
        let data = migrateSimplifyFluxoFinancas(raw as AppData)
        const { data: normalized } = normalizeAppData(data)
        appDataCache = normalized
        persistAppData(normalized)
        return cloneData(normalized)
      }
      if (parsed._version === 'v13') {
        const { _version: _, ...raw } = parsed
        let data = migrateRemoveActiveTimelines(raw as AppData)
        const { data: normalized } = normalizeAppData(data)
        appDataCache = normalized
        persistAppData(normalized)
        return cloneData(normalized)
      }
    } catch {
      // regenera dados vazios
    }
  }

  if (isDemoDataSession()) {
    const data = generateEmptyTenantData()
    appDataCache = data
    return cloneData(data)
  }

  const data = generateSeedData()
  appDataCache = data
  persistAppData(data)
  return cloneData(data)
}

export function loadAppData(): AppData {
  if (!appDataCache) {
    return initAppData()
  }
  return cloneData(appDataCache)
}

function cloneValor<T>(value: T): T {
  try {
    if (typeof structuredClone === 'function') return structuredClone(value)
  } catch {
    // fallback abaixo
  }
  return JSON.parse(JSON.stringify(value)) as T
}

/** Lê o sistema compartilhando os demais domínios e copia somente a planilha solicitada. */
export function loadAppDataParaPlanilha(clinicaId: string): AppData {
  if (!appDataCache) loadAppData()
  const current = appDataCache!
  const next = { ...current }
  if (current.planilhasLivres) {
    next.planilhasLivres = { ...current.planilhasLivres }
    if (current.planilhasLivres[clinicaId]) {
      next.planilhasLivres[clinicaId] = cloneValor(current.planilhasLivres[clinicaId])
    }
  }
  return next
}

/** Recarrega dados do IndexedDB ou cache em memória (Supabase) */
export function reloadAppDataFromStorage(): AppData {
  if (isCloudAppDataSync()) {
    return loadAppData()
  }

  const stored = storageGet(getAppDataStorageKey())
  if (!stored) {
    return loadAppData()
  }

  try {
    const parsed = JSON.parse(stored) as AppData & { _version?: string }
    const { _version: _, ...raw } = parsed
    const { data, changed } = normalizeAppData(raw as AppData)
    appDataCache = data
    // Persistência silenciosa: evita notificar/invalidar queries a cada leitura+normalize
    // (loop: normalize → persist → invalidate → refetch → normalize…).
    if (changed) persistAppData(data, { silent: true })
    return cloneData(data)
  } catch {
    return loadAppData()
  }
}

/** Sequência local para o schedule na nuvem — evita import() atrasado com AppData velho. */
let persistScheduleSeq = 0

function persistAppData(
  data: AppData,
  options?: { silent?: boolean; somentePlanilha?: boolean; change?: AppDataChange },
): void {
  const change = options?.change
  if (isCloudAppDataSync()) {
    // Nunca sobe espelho oco para a nuvem (apaga restore do Dashboard).
    if (isHollowAppData(data)) {
      if (import.meta.env.DEV) {
        console.warn('[AcompOPMS] Persistência oca ignorada (não sobe ao servidor)')
      }
      if (!options?.silent) {
        if (change) {
          notifyAppDataChangedLocal(change)
          broadcastAppDataToPeers(change)
        } else {
          notifyAppDataChanged()
        }
      }
      return
    }
    // Schedule síncrono (sem import dinâmico): evita race em que um schedule
    // atrasado reenvia AppData velho e apaga cadastro acabado de criar.
    scheduleSupabaseAppDataSync(data, SEED_VERSION, ++persistScheduleSeq)
    // Espelho IndexedDB (cache) — SoT continua no Supabase.
    const cacheGeneration = getCloudCacheClearGeneration()
    void Promise.all([
      import('@/services/tenantService'),
      import('@/data/persistence/cloudAppDataCache'),
    ]).then(([{ getTenantId }, cache]) => {
      if (cacheGeneration !== getCloudCacheClearGeneration()) return
      // Debounce: rajadas de edição gravam o espelho uma única vez (última versão).
      if (options?.somentePlanilha) {
        cache.scheduleCloudAppDataCache(getTenantId(), data)
      } else {
        cache.scheduleCloudAppDataCacheWrite(getTenantId(), data)
      }
    })
    // Notifica abas locais imediatamente; outras sessões entram via realtime.
    if (!options?.silent) {
      if (change) {
        notifyAppDataChangedLocal(change)
        broadcastAppDataToPeers(change)
      } else {
        notifyAppDataChanged()
      }
    }
    return
  }

  // Local/demo: memória imediata + IndexedDB durável antes do broadcast entre abas.
  // Evita a aba Auditoria ler IDB ainda sem o pedido recém-enviado pela Clínica.
  const key = getAppDataStorageKey()
  const payload = JSON.stringify({ ...data, _version: SEED_VERSION })
  if (!options?.silent) {
    notifyAppDataChangedLocal(change)
  }
  void storageSetAndWait(key, payload)
    .then(() => {
      if (!options?.silent) broadcastAppDataToPeers(change)
    })
    .catch((err) => {
      console.error('Falha ao persistir AppData no IndexedDB', err)
      if (!options?.silent) broadcastAppDataToPeers(change)
    })
}

const APP_DATA_CHANGED_EVENT = 'acomp-app-data-changed'
const APP_DATA_BROADCAST = 'acomp-app-data'
/** Recebe somente mensagens de abas que ainda usam a versão anterior. */
const DEMO_DATA_BROADCAST = 'acomp-demo-data'

const APP_DATA_TAB_ID =
  typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : `tab-${Date.now()}-${Math.random().toString(36).slice(2)}`

export interface AppDataChangeInfo {
  changedFields?: string[]
}

export type AppDataChange =
  | (AppDataChangeInfo & { tipo: 'planilha'; clinicaIds: string[] })
  | (AppDataChangeInfo & { tipo?: undefined; clinicaIds?: undefined })

function dadosIguais(a: unknown, b: unknown): boolean {
  if (a === b) return true
  if (!a || !b || typeof a !== 'object' || typeof b !== 'object') return false
  if (Array.isArray(a) || Array.isArray(b)) {
    if (!Array.isArray(a) || !Array.isArray(b) || a.length !== b.length) return false
    for (let i = 0; i < a.length; i += 1) {
      if (!dadosIguais(a[i], b[i])) return false
    }
    return true
  }
  const aa = a as Record<string, unknown>
  const bb = b as Record<string, unknown>
  for (const key of Object.keys(aa)) {
    if (!dadosIguais(aa[key], bb[key])) return false
  }
  for (const key of Object.keys(bb)) {
    if (bb[key] !== undefined && !Object.prototype.hasOwnProperty.call(aa, key)) return false
  }
  return true
}

function identificarMudancaRemota(
  anterior: AppData | null,
  atual: AppData,
): AppDataChange | undefined {
  if (!anterior) return undefined
  const a = anterior as unknown as Record<string, unknown>
  const b = atual as unknown as Record<string, unknown>
  for (const key of new Set([...Object.keys(a), ...Object.keys(b)])) {
    if (key === 'planilhasLivres' || key === 'medicamentosPrecos' || key === 'syncMeta') continue
    if (!dadosIguais(a[key], b[key])) return undefined
  }
  const antes = anterior.planilhasLivres ?? {}
  const depois = atual.planilhasLivres ?? {}
  const clinicaIds = [...new Set([...Object.keys(antes), ...Object.keys(depois)])].filter(
    (id) => !dadosIguais(antes[id], depois[id]),
  )
  if (clinicaIds.length === 0 && dadosIguais(anterior.medicamentosPrecos, atual.medicamentosPrecos)) {
    return undefined
  }
  // Preços alterados podem afetar planilhas antigas que ainda usam essa lista.
  if (!dadosIguais(anterior.medicamentosPrecos, atual.medicamentosPrecos)) {
    for (const [id, state] of Object.entries(depois)) {
      if (state && state.listaMedicamentos === undefined && !clinicaIds.includes(id)) {
        clinicaIds.push(id)
      }
    }
  }
  return { tipo: 'planilha', clinicaIds }
}

function notifyAppDataChangedLocal(change?: AppDataChange): void {
  if (typeof window === 'undefined') return
  window.dispatchEvent(new CustomEvent(APP_DATA_CHANGED_EVENT, { detail: change }))
}

/**
 * Campos de topo do AppData cujo conteúdo difere entre `prev` e `next`.
 * `null` quando não há cache anterior (primeira hidratação: tudo é novo).
 */
function diffAppDataFields(prev: AppData | null, next: AppData): string[] | null {
  if (!prev) return null
  const keys = new Set([...Object.keys(prev), ...Object.keys(next)])
  const changed: string[] = []
  for (const key of keys) {
    if (key === 'syncMeta') continue
    const a = (prev as unknown as Record<string, unknown>)[key]
    const b = (next as unknown as Record<string, unknown>)[key]
    if (a === b) continue
    try {
      if (JSON.stringify(a) === JSON.stringify(b)) continue
    } catch {
      // não serializável: considera alterado
    }
    changed.push(key)
  }
  return changed
}

function broadcastAppDataToPeers(change?: AppDataChange): void {
  if (typeof window === 'undefined') return
  const message = { type: APP_DATA_CHANGED_EVENT, tabId: APP_DATA_TAB_ID, change }
  try {
    const channel = new BroadcastChannel(APP_DATA_BROADCAST)
    channel.postMessage(message)
    channel.close()
  } catch {
    // BroadcastChannel indisponível
  }
}

export function notifyAppDataChanged(): void {
  notifyAppDataChangedLocal()
  broadcastAppDataToPeers()
}

export function notifyDemoAppDataChanged(): void {
  notifyAppDataChanged()
}

async function reloadCacheFromPeerStorage(): Promise<void> {
  if (isCloudAppDataSync()) return
  const key = getAppDataStorageKey()
  const before = storageGet(key)
  // Retry curto: cobre latência residual do IDB mesmo após broadcast pós-gravação.
  for (let attempt = 0; attempt < 4; attempt += 1) {
    if (attempt > 0) {
      await new Promise((resolve) => window.setTimeout(resolve, 40 * attempt))
    }
    await storageReloadKey(key)
    const after = storageGet(key)
    if (after && after !== before) break
  }
  reloadAppDataFromStorage()
}

/**
 * Escuta alterações de AppData nesta aba e em outras abas do mesmo origin.
 * Em modo nuvem, use também `subscribeAppStateRealtime` (Supabase).
 */
type AppDataListener = (change?: AppDataChange) => void

const appDataListeners = new Set<{ listener: AppDataListener }>()
let appDataChannel: BroadcastChannel | null = null
let legacyAppDataChannel: BroadcastChannel | null = null

function distribuirMudanca(change?: AppDataChange): void {
  for (const entry of [...appDataListeners]) {
    if (!appDataListeners.has(entry)) continue
    try {
      entry.listener(change)
    } catch (error) {
      // Um ouvinte com erro não impede os demais de receber a alteração.
      window.setTimeout(() => {
        throw error
      }, 0)
    }
  }
}

function handleSharedLocalChange(event: Event): void {
  distribuirMudanca((event as CustomEvent<AppDataChange | null | undefined>).detail ?? undefined)
}

function handleSharedPeerMessage(event: MessageEvent): void {
  const tabId =
    event.data && typeof event.data === 'object' && 'tabId' in event.data
      ? String((event.data as { tabId?: unknown }).tabId ?? '')
      : ''
  // Ignora eco da própria aba (evita sobrescrever cache com IDB ainda não gravado).
  if (tabId && tabId === APP_DATA_TAB_ID) return
  const change = (event.data as { change?: AppDataChange } | null)?.change
  void reloadCacheFromPeerStorage().then(() => distribuirMudanca(change))
}

export function subscribeAppDataChanged(listener: AppDataListener): () => void {
  if (typeof window === 'undefined') return () => undefined

  const entry = { listener }
  if (appDataListeners.size === 0) {
    window.addEventListener(APP_DATA_CHANGED_EVENT, handleSharedLocalChange)
    try {
      appDataChannel = new BroadcastChannel(APP_DATA_BROADCAST)
      appDataChannel.onmessage = handleSharedPeerMessage
    } catch {
      appDataChannel = null
    }
    try {
      legacyAppDataChannel = new BroadcastChannel(DEMO_DATA_BROADCAST)
      legacyAppDataChannel.onmessage = handleSharedPeerMessage
    } catch {
      legacyAppDataChannel = null
    }
  }
  appDataListeners.add(entry)

  return () => {
    if (!appDataListeners.delete(entry)) return
    if (appDataListeners.size > 0) return
    window.removeEventListener(APP_DATA_CHANGED_EVENT, handleSharedLocalChange)
    appDataChannel?.close()
    legacyAppDataChannel?.close()
    appDataChannel = null
    legacyAppDataChannel = null
  }
}

export function subscribeDemoAppDataChanged(listener: AppDataListener): () => void {
  return subscribeAppDataChanged(listener)
}

/** Persiste AppData de demonstração sem depender da rota atual. */
export function saveDemoAppData(data: AppData): void {
  const cloned = cloneData(data)
  const payload = JSON.stringify({ ...cloned, _version: SEED_VERSION })
  if (isDemoDataSession()) {
    appDataCache = cloned
  }
  notifyAppDataChangedLocal()
  void storageSetAndWait(STORAGE_KEYS.DEMO_APP_DATA, payload)
    .then(() => broadcastAppDataToPeers())
    .catch((err) => {
      console.error('Falha ao persistir demo AppData no IndexedDB', err)
      broadcastAppDataToPeers()
    })
}

/** Persiste demo data e aguarda IndexedDB (para sincronizar outras abas). */
export async function saveDemoAppDataAndWait(data: AppData): Promise<void> {
  const cloned = cloneData(data)
  await storageSetAndWait(
    STORAGE_KEYS.DEMO_APP_DATA,
    JSON.stringify({ ...cloned, _version: SEED_VERSION }),
  )
  if (isDemoDataSession()) {
    appDataCache = cloned
  }
  notifyDemoAppDataChanged()
}

/** Lê snapshot de demonstração no IndexedDB (sem exigir sessão demo ativa). */
export function peekDemoAppData(): AppData | null {
  const stored = storageGet(STORAGE_KEYS.DEMO_APP_DATA)
  if (!stored) return null

  try {
    const parsed = JSON.parse(stored) as AppData & { _version?: string }
    const { _version: _, ...raw } = parsed
    const { data } = normalizeAppData(raw as AppData)
    return cloneData(data)
  } catch {
    return null
  }
}

/**
 * Remove todas as timelines (pedidos e vínculos) do armazenamento de demonstração.
 * Usado ao sair do modo demonstração — deixa a aba Demonstração zerada.
 */
export async function clearDemoTimelines(): Promise<void> {
  const data = peekDemoAppData()
  if (!data) {
    notifyDemoAppDataChanged()
    return
  }

  if (data.pedidos.length > 0) {
    const ids = new Set(data.pedidos.map((pedido) => pedido.id))
    removePedidosFromAppData(data, ids)
  }

  await saveDemoAppDataAndWait(data)
}

/**
 * Apaga por completo o armazenamento local de demonstração (IndexedDB).
 * A aba Timeline → Demonstração fica vazia até a próxima sessão demo.
 */
export async function wipeDemoAppDataStore(): Promise<void> {
  await storageRemoveAndWait(STORAGE_KEYS.DEMO_APP_DATA)
  if (isDemoDataSession()) {
    appDataCache = null
  }
  notifyDemoAppDataChanged()
}

/** Grava uma planilha preservando as referências dos demais dados do sistema. */
export function saveAppDataPlanilha(
  data: AppData,
  clinicaId: string,
  atualizarPrecos = false,
): void {
  const atual = appDataCache ?? data
  const planilhasLivres = { ...(atual.planilhasLivres ?? {}) }
  const planilha = data.planilhasLivres?.[clinicaId]
  if (planilha) {
    planilhasLivres[clinicaId] = cloneValor(planilha)
  } else {
    delete planilhasLivres[clinicaId]
  }
  const next: AppData = { ...atual, planilhasLivres }
  if (next.pedidosExclusoes && planilhasLivres[clinicaId]) {
    planilhasLivres[clinicaId] = liberarPlanilhaLivre(
      planilhasLivres[clinicaId],
      linhasLiberadasDaClinica(next, clinicaId),
    )
  }
  if (atualizarPrecos) {
    next.medicamentosPrecos = cloneValor(data.medicamentosPrecos)
  }
  const clinicaIds = [clinicaId]
  if (atualizarPrecos) {
    for (const [id, state] of Object.entries(planilhasLivres)) {
      if (id !== clinicaId && state && state.listaMedicamentos === undefined) {
        clinicaIds.push(id)
      }
    }
  }
  salvarAppDataPreparado(next, true, { tipo: 'planilha', clinicaIds })
}

export function saveAppData(data: AppData): void {
  const next = cloneData(data)
  if (appDataCache?.pedidosExclusoes || next.pedidosExclusoes) {
    next.pedidosExclusoes = {
      ...(next.pedidosExclusoes ?? {}),
      ...(appDataCache?.pedidosExclusoes ?? {}),
    }
    aplicarExclusoesIndividuais(next)
  }
  salvarAppDataPreparado(next, false)
}

type PlanilhaSlice = NonNullable<AppData['planilhasLivres']>[string]

/** Planilha de uma clínica direto da memória (sem clonar o AppData). Somente leitura. */
export function peekPlanilhaLivresSlice(clinicaId: string): PlanilhaSlice | undefined {
  if (!appDataCache) initAppData()
  return appDataCache?.planilhasLivres?.[clinicaId]
}

/**
 * Atualiza só `planilhasLivres[clinicaId]` (e opcionalmente `medicamentosPrecos`) sem clonar o
 * AppData inteiro: o restante do cache é reaproveitado (imutável por convenção) e apenas as
 * fatias recebidas são copiadas. `null` remove a clínica.
 */
export function savePlanilhasLivresSlices(
  updates: Record<string, PlanilhaSlice | null>,
  extra?: { medicamentosPrecos?: AppData['medicamentosPrecos'] },
): void {
  if (!appDataCache) initAppData()
  const base = appDataCache
  if (!base) return
  const planilhasLivres = { ...(base.planilhasLivres ?? {}) }
  for (const [clinicaId, state] of Object.entries(updates)) {
    if (state === null) delete planilhasLivres[clinicaId]
    else {
      const copia = cloneData(state)
      planilhasLivres[clinicaId] = base.pedidosExclusoes
        ? liberarPlanilhaLivre(copia, linhasLiberadasDaClinica(base, clinicaId))
        : copia
    }
  }
  const next: AppData = { ...base, planilhasLivres }
  if (extra?.medicamentosPrecos !== undefined) {
    next.medicamentosPrecos = cloneData(extra.medicamentosPrecos)
  }
  salvarAppDataPreparado(next, true, {
    tipo: 'planilha',
    clinicaIds: [
      ...new Set([
        ...Object.keys(updates),
        ...(extra?.medicamentosPrecos !== undefined ? Object.keys(planilhasLivres) : []),
      ]),
    ],
  })
}

function salvarAppDataPreparado(
  next: AppData,
  somentePlanilha: boolean,
  change?: AppDataChange,
): void {
  // Memória do navegador oca não pode apagar estado rico já hidratado do servidor.
  if (
    isCloudAppDataSync() &&
    isHollowAppData(next) &&
    !isHollowAppData(appDataCache) &&
    appDataSubstanceScore(appDataCache) > 0
  ) {
    if (import.meta.env.DEV) {
      console.warn(
        '[AcompOPMS] saveAppData oco ignorado — mantendo cache rico do servidor/restore',
      )
    }
    return
  }
  appDataCache = next
  persistAppData(
    appDataCache,
    somentePlanilha ? { somentePlanilha: true, change } : undefined,
  )
}

function mergeAnexoLists(
  localList: ArquivoAnexo[] | undefined,
  remoteList: ArquivoAnexo[] | undefined,
): ArquivoAnexo[] {
  const byId = new Map<string, ArquivoAnexo>()
  for (const arquivo of [...(remoteList ?? []), ...(localList ?? [])]) {
    const prev = byId.get(arquivo.id)
    if (!prev) {
      byId.set(arquivo.id, { ...arquivo })
      continue
    }
    const prevScore = (prev.storagePath ? 2 : 0) + (prev.conteudoBase64 ? 1 : 0)
    const nextScore = (arquivo.storagePath ? 2 : 0) + (arquivo.conteudoBase64 ? 1 : 0)
    byId.set(arquivo.id, nextScore >= prevScore ? { ...arquivo } : prev)
  }
  return [...byId.values()]
}

function mergeById<T extends { id: string }>(remoteList: T[], localList: T[]): T[] {
  const byId = new Map<string, T>()
  for (const item of remoteList) byId.set(item.id, item)
  for (const item of localList) {
    if (!byId.has(item.id)) byId.set(item.id, item)
  }
  return [...byId.values()]
}

function mergeIdLists(...lists: Array<string[] | undefined>): string[] {
  const out: string[] = []
  const seen = new Set<string>()
  for (const list of lists) {
    for (const id of list ?? []) {
      if (!id || seen.has(id)) continue
      seen.add(id)
      out.push(id)
    }
  }
  return out
}

/**
 * Chat vive na tabela `chat_mensagens` (strip no blob). Realtime de `app_state`
 * chega com `chatMensagens: []` — sem este merge as conversas somem da UI.
 */
function mergeChatMessages(
  remoteList: ChatMessage[] | undefined,
  localList: ChatMessage[] | undefined,
): ChatMessage[] {
  const byId = new Map<string, ChatMessage>()
  for (const item of remoteList ?? []) {
    if (!item?.id) continue
    byId.set(item.id, item)
  }
  for (const item of localList ?? []) {
    if (!item?.id) continue
    const prev = byId.get(item.id)
    if (!prev) {
      byId.set(item.id, item)
      continue
    }
    const prevEdit = prev.editadoEm || ''
    const nextEdit = item.editadoEm || ''
    const preferLocalText =
      Boolean(item.apagadaParaTodos) ||
      nextEdit > prevEdit ||
      (!prev.apagadaParaTodos && item.texto && item.texto !== prev.texto && nextEdit >= prevEdit)
    byId.set(item.id, {
      ...prev,
      ...item,
      texto: preferLocalText ? item.texto : prev.texto,
      apagadaParaTodos: Boolean(prev.apagadaParaTodos || item.apagadaParaTodos),
      editadoEm: nextEdit >= prevEdit ? item.editadoEm ?? prev.editadoEm : prev.editadoEm,
      lidasPor: mergeIdLists(prev.lidasPor, item.lidasPor),
      recebidasPor: mergeIdLists(prev.recebidasPor, item.recebidasPor),
      apagadaPara: mergeIdLists(prev.apagadaPara, item.apagadaPara),
      respostaAId: item.respostaAId ?? prev.respostaAId ?? null,
    })
  }
  return [...byId.values()]
}

/** Mantém pedidos locais recém-criados e evita regressão de histórico por sync atrasado. */
function mergePedidosPreservingLocal(
  remoteList: Pedido[],
  localList: Pedido[],
  excludedIds?: Iterable<string>,
): Pedido[] {
  const excluded = new Set(excludedIds ?? [])
  const byId = new Map<string, Pedido>()
  for (const item of remoteList) {
    if (excluded.has(item.id)) continue
    byId.set(item.id, item)
  }
  for (const localItem of localList) {
    if (excluded.has(localItem.id)) {
      byId.delete(localItem.id)
      continue
    }
    const existing = byId.get(localItem.id)
    if (!existing) {
      byId.set(localItem.id, localItem)
      continue
    }
    const item = restaurarEtapasPedidoConcluido(localItem, existing)
    const score = (pedido: Pedido) => {
      const hist = pedido.etapasHistorico ?? []
      const concluidas = hist.filter((h) => h.dataConclusao).length
      const abertas = hist.filter((h) => !h.dataConclusao).length
      // Preferir mais conclusões (avanço real) e mais etapas ativas (fork Auditoria→IMH+Confecção).
      return concluidas * 100 + (pedido.etapasAtivasIds?.length ?? 0) * 10 + abertas + hist.length
    }
    if (score(item) >= score(existing)) {
      byId.set(item.id, item)
    }
  }
  return [...byId.values()]
}

function pickNewerIso(a?: string, b?: string): string | undefined {
  if (!a) return b
  if (!b) return a
  return new Date(a).getTime() >= new Date(b).getTime() ? a : b
}

/** Mantém flags de receber/enviar locais que o remoto atrasado ainda não tem. */
function mergePlanilhaEnvioSnapshots(
  localSnap: PedidoPlanilhaEnvioState | undefined,
  remoteSnap: PedidoPlanilhaEnvioState | undefined,
): PedidoPlanilhaEnvioState | undefined {
  if (!localSnap && !remoteSnap) return undefined
  if (!localSnap) return remoteSnap ? { ...remoteSnap } : undefined
  if (!remoteSnap) return { ...localSnap }

  const localLinhas = localSnap.linhas?.length ?? 0
  const remoteLinhas = remoteSnap.linhas?.length ?? 0
  const base = remoteLinhas >= localLinhas ? remoteSnap : localSnap
  const other = base === remoteSnap ? localSnap : remoteSnap

  const comentariosById = new Map<string, NonNullable<PedidoPlanilhaEnvioState['comentariosTimeline']>[number]>()
  for (const item of [
    ...(other.comentariosTimeline ?? []),
    ...(base.comentariosTimeline ?? []),
  ]) {
    comentariosById.set(item.id, { ...item })
  }
  const comentariosTimeline = [...comentariosById.values()].sort((a, b) =>
    a.em.localeCompare(b.em),
  )

  return {
    ...other,
    ...base,
    cabecalho: base.cabecalho ?? other.cabecalho,
    linhas: (base.linhas?.length ? base.linhas : other.linhas) ?? [],
    controleSolempLinhas: base.controleSolempLinhas?.length
      ? base.controleSolempLinhas
      : other.controleSolempLinhas,
    imhAbaLinhas: base.imhAbaLinhas?.length ? base.imhAbaLinhas : other.imhAbaLinhas,
    imhMedicamentoLinhas: base.imhMedicamentoLinhas?.length
      ? base.imhMedicamentoLinhas
      : other.imhMedicamentoLinhas,
    divMaterialLinhas: base.divMaterialLinhas?.length
      ? base.divMaterialLinhas
      : other.divMaterialLinhas,
    comentarioEnvio: base.comentarioEnvio ?? other.comentarioEnvio,
    comentariosTimeline:
      comentariosTimeline.length > 0 ? comentariosTimeline : undefined,
    enviadoEm:
      pickNewerIso(localSnap.enviadoEm, remoteSnap.enviadoEm) ??
      localSnap.enviadoEm ??
      remoteSnap.enviadoEm ??
      new Date().toISOString(),
    recebidaEm: pickNewerIso(localSnap.recebidaEm, remoteSnap.recebidaEm),
    encaminhadaImhEm: pickNewerIso(localSnap.encaminhadaImhEm, remoteSnap.encaminhadaImhEm),
    recebidaImhEm: pickNewerIso(localSnap.recebidaImhEm, remoteSnap.recebidaImhEm),
    recebidaConfeccaoEm: pickNewerIso(
      localSnap.recebidaConfeccaoEm,
      remoteSnap.recebidaConfeccaoEm,
    ),
    recebidaRascunhoEm: pickNewerIso(
      localSnap.recebidaRascunhoEm,
      remoteSnap.recebidaRascunhoEm,
    ),
    recebidaEmpenhadoEm: pickNewerIso(
      localSnap.recebidaEmpenhadoEm,
      remoteSnap.recebidaEmpenhadoEm,
    ),
    arquivadaEm: pickNewerIso(localSnap.arquivadaEm, remoteSnap.arquivadaEm),
    // Checklists Auditar/Indenizar: vale o conjunto da alteração mais recente.
    ...((): Pick<
      PedidoPlanilhaEnvioState,
      'auditadasLinhaIds' | 'indenizadasLinhaIds' | 'checklistEm'
    > => {
      const localEm = localSnap.checklistEm ? Date.parse(localSnap.checklistEm) : 0
      const remoteEm = remoteSnap.checklistEm ? Date.parse(remoteSnap.checklistEm) : 0
      // Reenvio da clínica (snapshot mais novo que o checklist) zera as marcas.
      const origem = localEm >= remoteEm ? localSnap : remoteSnap
      const enviadoEm = Date.parse(
        pickNewerIso(localSnap.enviadoEm, remoteSnap.enviadoEm) ?? '',
      )
      const em = origem.checklistEm ? Date.parse(origem.checklistEm) : 0
      if (!em || (Number.isFinite(enviadoEm) && enviadoEm > em)) {
        return { auditadasLinhaIds: undefined, indenizadasLinhaIds: undefined, checklistEm: undefined }
      }
      return {
        auditadasLinhaIds: origem.auditadasLinhaIds,
        indenizadasLinhaIds: origem.indenizadasLinhaIds,
        checklistEm: origem.checklistEm,
      }
    })(),
    // Se o local reenviou depois da devolução remota, não ressuscita a devolução.
    ...((): Pick<PedidoPlanilhaEnvioState, 'devolvidaEm' | 'devolvidaParaChave'> => {
      const localEnvio = localSnap.enviadoEm ? Date.parse(localSnap.enviadoEm) : 0
      const remoteDev = remoteSnap.devolvidaEm ? Date.parse(remoteSnap.devolvidaEm) : 0
      const localClearedDevolucao =
        !localSnap.devolvidaEm &&
        !localSnap.devolvidaParaChave &&
        localEnvio > 0 &&
        localEnvio >= remoteDev
      if (localClearedDevolucao) {
        return { devolvidaEm: undefined, devolvidaParaChave: undefined }
      }
      return {
        devolvidaEm: pickNewerIso(localSnap.devolvidaEm, remoteSnap.devolvidaEm),
        devolvidaParaChave: localSnap.devolvidaParaChave ?? remoteSnap.devolvidaParaChave,
      }
    })(),
  }
}

function mergePlanilhasLivresMaps(
  remote?: AppData['planilhasLivres'],
  local?: AppData['planilhasLivres'],
): AppData['planilhasLivres'] {
  const keys = new Set([
    ...Object.keys(remote ?? {}),
    ...Object.keys(local ?? {}),
  ])
  // Inclui clínicas só no backup local (após F5 o AppData remoto vem vazio).
  try {
    for (let i = 0; i < localStorage.length; i++) {
      const key = localStorage.key(i)
      if (key?.startsWith('acompopms:planilhas-livres:')) {
        keys.add(key.slice('acompopms:planilhas-livres:'.length))
      }
    }
  } catch {
    /* private mode */
  }

  const out: NonNullable<AppData['planilhasLivres']> = {}
  for (const clinicaId of keys) {
    const r = remote?.[clinicaId]
    const l = local?.[clinicaId]
    const backup = readPlanilhasLivresBackup(clinicaId)
    const newest = pickNewestPlanilhasState(pickNewestPlanilhasState(r, l), backup)
    if (newest) out[clinicaId] = newest
  }
  return out
}

function consumoPlanilhaContentScore(
  state?: NonNullable<AppData['consumoPlanilha']>[string] | null,
): number {
  if (!state) return 0
  const extras = state.extraRows?.length ?? 0
  const abas = (state.abasExtras ?? []).reduce((n, aba) => n + (aba.extraRows?.length ?? 0), 0)
  return extras + abas
}

function mergeConsumoPlanilhaMaps(
  remote?: AppData['consumoPlanilha'],
  local?: AppData['consumoPlanilha'],
): AppData['consumoPlanilha'] {
  const keys = new Set([...Object.keys(remote ?? {}), ...Object.keys(local ?? {})])
  if (keys.size === 0) return remote ?? local ?? {}
  const out: NonNullable<AppData['consumoPlanilha']> = {}
  for (const clinicaId of keys) {
    const r = remote?.[clinicaId]
    const l = local?.[clinicaId]
    if (!r && l) {
      out[clinicaId] = l
      continue
    }
    if (r && !l) {
      out[clinicaId] = r
      continue
    }
    if (!r || !l) continue
    out[clinicaId] =
      consumoPlanilhaContentScore(l) > consumoPlanilhaContentScore(r) ? l : r
  }
  return out
}

/** Preserva anexos e cadastros locais que um snapshot remoto antigo ainda não contém. */
function mergeRemotePreservingAnexos(local: AppData | null, remote: AppData): AppData {
  if (!local) return remote

  // Cadastros / pedidos acabaram de ser criados localmente: um poll/realtime
  // atrasado não deve apagá-los antes do flush refletir na nuvem.
  // Não arrasta o usuário demo de Confecção de Solemp para tenants reais.
  const localUsuarios = (local.usuarios ?? []).filter((user) => {
    if (!remote.tenantMeta) return true
    return user.id !== USUARIO_CONFECCAO_SOLEMP_ID
  })
  remote.usuarios = mergeById(remote.usuarios ?? [], localUsuarios)
  remote.clinicas = mergeById(remote.clinicas ?? [], local.clinicas ?? [])
  remote.empresas = mergeById(remote.empresas ?? [], local.empresas ?? [])
  remote.materiais = mergeById(remote.materiais ?? [], local.materiais ?? [])

  // Planilhas da aba Enviar (import CONMED/IMH) — nunca descartar rascunho local mais rico.
  remote.planilhasLivres = mergePlanilhasLivresMaps(remote.planilhasLivres, local.planilhasLivres)
  remote.consumoPlanilha = mergeConsumoPlanilhaMaps(remote.consumoPlanilha, local.consumoPlanilha)

  if (remote.pedidosExclusoes || local.pedidosExclusoes) {
    remote.pedidosExclusoes = {
      ...(local.pedidosExclusoes ?? {}),
      ...(remote.pedidosExclusoes ?? {}),
    }
  }
  const excludedIds = [
    ...new Set([
      ...(remote.pedidosExcluidosIds ?? []),
      ...(local.pedidosExcluidosIds ?? []),
      ...Object.keys(remote.pedidosExclusoes ?? {}),
    ]),
  ]
  remote.pedidosExcluidosIds = excludedIds
  remote.pedidos = mergePedidosPreservingLocal(
    remote.pedidos ?? [],
    local.pedidos ?? [],
    excludedIds,
  )
  const alivePedidoIds = new Set(remote.pedidos.map((p) => p.id))

  remote.historico = mergeById(remote.historico ?? [], local.historico ?? []).filter(
    (item) => alivePedidoIds.has(item.pedidoId),
  )
  remote.solemp = mergeById(remote.solemp ?? [], local.solemp ?? []).filter((item) =>
    alivePedidoIds.has(item.pedidoId),
  )
  remote.notasFiscais = mergeById(remote.notasFiscais ?? [], local.notasFiscais ?? []).filter(
    (item) => alivePedidoIds.has(item.pedidoId),
  )
  remote.processosArquivados = mergeById(
    remote.processosArquivados ?? [],
    local.processosArquivados ?? [],
  ).filter((item) => alivePedidoIds.has(item.pedidoId))
  if (local.notificacoes?.length || remote.notificacoes?.length) {
    remote.notificacoes = mergeById(remote.notificacoes ?? [], local.notificacoes ?? []).filter(
      (item) => !item.pedidoId || alivePedidoIds.has(item.pedidoId),
    )
  }

  const localIndex = local.planilhaAnexosPorPedido ?? {}
  const remoteIndex = { ...(remote.planilhaAnexosPorPedido ?? {}) }
  const pedidoIds = new Set([
    ...Object.keys(localIndex),
    ...Object.keys(remoteIndex),
    ...Object.keys(local.pedidoPlanilhaEnvio ?? {}),
    ...Object.keys(remote.pedidoPlanilhaEnvio ?? {}),
  ])

  if (!remote.pedidoPlanilhaEnvio) remote.pedidoPlanilhaEnvio = {}

  for (const pedidoId of pedidoIds) {
    // Timeline excluída: não ressuscita planilha (Pessoas/Procedimentos).
    if (!alivePedidoIds.has(pedidoId) || excludedIds.includes(pedidoId)) {
      delete remote.pedidoPlanilhaEnvio[pedidoId]
      delete remoteIndex[pedidoId]
      continue
    }

    const localSnap = local.pedidoPlanilhaEnvio?.[pedidoId]
    const remoteSnap = remote.pedidoPlanilhaEnvio[pedidoId]
    const mergedAnexos = mergeAnexoLists(
      [
        ...(localIndex[pedidoId] ?? []),
        ...(localSnap?.anexos ?? []),
      ],
      [
        ...(remoteIndex[pedidoId] ?? []),
        ...(remoteSnap?.anexos ?? []),
      ],
    )

    const mergedSnap = mergePlanilhaEnvioSnapshots(localSnap, remoteSnap)
    if (mergedSnap) {
      remote.pedidoPlanilhaEnvio[pedidoId] = {
        ...mergedSnap,
        anexos:
          mergedAnexos.length > 0
            ? mergedAnexos.map((arquivo) => ({ ...arquivo }))
            : mergedSnap.anexos,
      }
    }

    if (mergedAnexos.length > 0) {
      remoteIndex[pedidoId] = mergedAnexos.map((arquivo) => ({ ...arquivo }))
    }
  }

  remote.planilhaAnexosPorPedido = remoteIndex

  const arquivosById = new Map<string, ArquivoAnexo>()
  for (const arquivo of [...(remote.arquivos ?? []), ...(local.arquivos ?? [])]) {
    if (!arquivo.pedidoId || !alivePedidoIds.has(arquivo.pedidoId)) continue
    arquivosById.set(arquivo.id, { ...arquivo })
  }
  remote.arquivos = [...arquivosById.values()]

  // Domínio stripado no blob: preservar mensagens locais + mesclar recibos/leituras.
  remote.chatMensagens = mergeChatMessages(remote.chatMensagens, local.chatMensagens)

  purgeOrphanPedidoSideData(remote)

  return remote
}

/** Aplica dados vindos do Supabase no cache em memória */
export function applyRemoteAppData(raw: AppData): AppData {
  const remoteClone = cloneData(raw)
  const authority = shouldReplaceLocalWithRemote(remoteClone, appDataCache)

  // Wipe/restore / remoto rico: substitui o estado local (não mescla).
  // Sem isso, o espelho IndexedDB vazio escondia o ZIP ou ressuscitava wipe.
  if (authority.replace) {
    invalidateSupabaseAppDataSyncGeneration()
    clearAllPlanilhasLivresBackups()
    clearAllPlanilhaDrafts()
    storageRemove(STORAGE_KEYS.CLOUD_APP_CACHE)
    storageRemove(STORAGE_KEYS.APP_DATA)
    storageRemove(STORAGE_KEYS.ENVIO_ANEXOS_DRAFT)

    const { data, changed } = normalizeAppData(remoteClone)
    appDataCache = data
    if (authority.wipeId) writeLocalKey(APPLIED_SYSTEM_WIPE_KEY, authority.wipeId)
    if (authority.restoreId) writeLocalKey(APPLIED_SYSTEM_RESTORE_KEY, authority.restoreId)

    void Promise.all([
      import('@/services/tenantService'),
      import('@/data/persistence/cloudAppDataCache'),
    ]).then(([{ getTenantId }, { writeCloudAppDataCache, clearCloudAppDataCache }]) => {
      const tid = getTenantId()
      clearCloudAppDataCache()
      writeCloudAppDataCache(
        tid,
        data,
        data.systemRestoreAt || data.systemWipeAt || new Date().toISOString(),
      )
    })

    if (changed && import.meta.env.DEV) {
      console.info(
        authority.restoreId
          ? '[AcompOPMS] System restore remoto aplicado (cache local substituído)'
          : '[AcompOPMS] System wipe remoto aplicado (cache local substituído)',
      )
    }
    notifyAppDataChangedLocal()
    return cloneData(data)
  }

  const mergedRaw = mergeRemotePreservingAnexos(appDataCache, remoteClone)
  const hadDemoConfeccao = (mergedRaw.usuarios ?? []).some(
    (user) =>
      user.id === USUARIO_CONFECCAO_SOLEMP_ID &&
      (user.login?.trim().toLowerCase() === 'solemp' ||
        user.nome?.trim().toLowerCase() === 'solemp'),
  )
  const { data, changed } = normalizeAppData(mergedRaw)
  // Nada mudou em relação ao que já está em memória: não persiste, não notifica
  // (evita invalidar dezenas de queries e o ciclo notificação → refetch → notificação).
  const changedFields = diffAppDataFields(appDataCache, data)
  if (changedFields && changedFields.length === 0) {
    return cloneData(appDataCache!)
  }
  const change = identificarMudancaRemota(appDataCache, data)
  appDataCache = data
  if (usesIndexedDbAppData() && !isDemoDataSession()) {
    persistAppData(data, {
      change: change ?? (changedFields ? { changedFields } : undefined),
    })
  } else if (isCloudAppDataSync()) {
    void Promise.all([
      import('@/services/tenantService'),
      import('@/data/persistence/cloudAppDataCache'),
    ]).then(([{ getTenantId }, { writeCloudAppDataCache }]) => {
      writeCloudAppDataCache(getTenantId(), data)
    })
    if (
      changed &&
      hadDemoConfeccao &&
      data.tenantMeta &&
      !(data.usuarios ?? []).some((user) => user.id === USUARIO_CONFECCAO_SOLEMP_ID)
    ) {
      // Persiste a remoção do fantasma Confecção de Solemp no tenant.
      persistAppData(data, { silent: true })
    }
  }
  if (changed && import.meta.env.DEV) {
    console.info('[AcompOPMS] AppData normalizado após hidratação Supabase')
  }
  // No modo local, persistAppData já notificou esta aba.
  if (!(usesIndexedDbAppData() && !isDemoDataSession())) {
    // Notifica a UI (ex.: aba Enviar) quando a nuvem/tabela SQL traz planilhas.
    notifyAppDataChangedLocal(change ?? (changedFields ? { changedFields } : undefined))
  }
  return cloneData(data)
}

/**
 * Semeia o cache em memória a partir do espelho IndexedDB (modo nuvem).
 * Não grava no Supabase — só acelera a 1ª pintura.
 */
export function seedAppDataCacheFromLocalCloudCache(tenantId: string | null): boolean {
  if (!isCloudAppDataSync() || !tenantId) return false
  try {
    // Import síncrono via storage já hidratado — parse local.
    const raw = storageGet(STORAGE_KEYS.CLOUD_APP_CACHE)
    if (!raw) return false
    const envelope = JSON.parse(raw) as {
      format?: string
      tenantId?: string
      data?: AppData
    }
    if (envelope.format !== 'acomp-cloud-cache-v1') return false
    if (envelope.tenantId !== tenantId || !envelope.data) return false
    const { data } = normalizeAppData(envelope.data)
    // Nunca semear memória com espelho oco — força hidratação do servidor.
    if (isHollowAppData(data)) {
      storageRemove(STORAGE_KEYS.CLOUD_APP_CACHE)
      return false
    }
    appDataCache = data
    return true
  } catch {
    return false
  }
}

export function resetAppData(): AppData {
  cancelPendingCloudCache()
  if (usesIndexedDbAppData()) {
    storageRemove(getAppDataStorageKey())
  }
  appDataCache = null
  return initAppData()
}

/** Remove dados persistidos e sessões (mantém tema) */
export function clearAllSystemData(): AppData {
  cancelPendingCloudCache()
  if (isCloudAppDataSync()) {
    storageRemove(STORAGE_KEYS.AUTH_LEGACY)
    storageRemove(STORAGE_KEYS.AUTH_GESTOR)
    storageRemove(STORAGE_KEYS.AUTH_CLINICA)
    storageRemove(STORAGE_KEYS.AUTH_ORDENADOR)
    storageRemove(STORAGE_KEYS.AUTH_FINANCEIRO)
    storageRemove(STORAGE_KEYS.AUTH_OPEN_ACCESS)
  } else {
    Object.values(STORAGE_KEYS).forEach((key) => storageRemove(key))
  }
  appDataCache = null
  return initAppData()
}

/** Recarrega da fonte ativa — Supabase em nuvem, IndexedDB em local/demo */
export async function reloadFreshAppData(): Promise<AppData> {
  if (isCloudAppDataSync()) {
    const { refreshAppDataFromCloud, shouldPreferLocalAppData } = await import(
      '@/data/persistence/supabaseSync'
    )
    // Em janela de mutação/flush local, não puxa remoto (evita apagar pedido/flags).
    if (shouldPreferLocalAppData()) {
      return loadAppData()
    }
    const remote = await refreshAppDataFromCloud()
    if (remote) return applyRemoteAppData(remote)
    return loadAppData()
  }
  return reloadAppDataFromStorage()
}

/** Carrega AppData atualizado antes de listagens compartilhadas entre portais/abas */
export async function loadFreshAppData(): Promise<AppData> {
  if (isCloudAppDataSync()) {
    // Preferência: cache em memória já hidratado — evita refetch na nuvem a cada listagem,
    // que deixava a UI do gestor "piscando" enquanto esperava a rede.
    if (appDataCache) return cloneData(appDataCache)
    // 2º: espelho IndexedDB (rápido) antes de ir à rede.
    try {
      const { getTenantId } = await import('@/services/tenantService')
      if (seedAppDataCacheFromLocalCloudCache(getTenantId())) {
        return cloneData(appDataCache!)
      }
    } catch {
      // segue para nuvem
    }
    return reloadFreshAppData()
  }
  // Local/demo: sempre relê o IndexedDB — outras abas (ex.: Clínica → Auditoria) podem
  // ter gravado pedidos/anexos que o cache em memória desta aba ainda não viu.
  await storageReloadKey(getAppDataStorageKey())
  return reloadAppDataFromStorage()
}

/**
 * Como `loadFreshAppData`, mas em nuvem devolve o cache em memória SEM clonar (listagens/KPIs
 * só leem). O chamador NÃO pode alterar o objeto; para gravar, use `loadAppData()` (cópia).
 * As referências são estáveis entre leituras, o que permite cachear o enriquecimento dos pedidos.
 */
export async function loadFreshAppDataReadonly(): Promise<AppData> {
  if (
    isCloudAppDataSync() &&
    appDataCache &&
    storageGet(STORAGE_KEYS.FICTIONAL_ACTIVE) !== '1'
  ) {
    return appDataCache
  }
  return loadFreshAppData()
}

/**
 * Sempre busca a versão mais recente (nuvem ou IndexedDB).
 * Usar em polling de chat/badge — `loadFreshAppData` pode devolver cache obsoleto.
 */
export async function loadLatestAppData(): Promise<AppData> {
  if (isCloudAppDataSync()) {
    return reloadFreshAppData()
  }

  await storageReloadKey(getAppDataStorageKey())
  return reloadAppDataFromStorage()
}

/**
 * Aplica AppData no cache (e no IndexedDB local). Não sincroniza com Supabase
 * enquanto o seed fictício estiver ativo.
 */
export function replaceAppDataCache(data: AppData): void {
  appDataCache = cloneData(data)
  persistAppData(appDataCache, { silent: true })
}

/**
 * @deprecated Com servidor na rede os backups locais não alimentam o cache.
 * Mantido como no-op para não quebrar imports antigos.
 */
export function seedPlanilhasLivresFromLocalBackupsIntoCache(): void {
  if (isCloudAppDataSync()) return
  if (!appDataCache) return
  const backups = readAllPlanilhasLivresBackups()
  if (Object.keys(backups).length === 0) return
  const merged = mergePlanilhasLivresMaps(appDataCache.planilhasLivres, backups)
  appDataCache = { ...appDataCache, planilhasLivres: merged ?? backups }
}

/** Snapshot fictício removido. Mantido para imports antigos. */
export function tryRestoreFictionalSnapshotIntoCache(): boolean {
  return false
}

/** Delay artificial (legado do mock). Padrão 0 — não atrasa troca de abas. */
export function delay<T>(value: T, ms = 0): Promise<T> {
  if (!ms || ms <= 0) return Promise.resolve(value)
  return new Promise((resolve) => setTimeout(() => resolve(value), ms))
}

export function getRoleLabel(role: UserRole): string {
  const labels: Record<UserRole, string> = {
    ADMINISTRADOR: 'Administrador',
    GESTOR: 'Gestor',
    CLINICA: 'Clínica',
    MEDICAMENTO: 'Medicamento',
    EMPENHADO: 'Empenhado',
    ASSINANTE: 'Ordenador de Despesa',
    FINANCEIRO: 'Aguardando NE',
    AUDITORIA: 'Auditoria',
    CONTABILIDADE_IMH: 'IMH',
    CONFECCAO_SOLEMP: 'Confecção de Solemp',
    ASSINATURA_1_SOLEMP: 'Assinatura 1 Solemp',
    ASSINATURA_2_SOLEMP: 'Assinatura 2 Solemp',
    SDA: 'SDA',
    CONSULTA: 'Consulta',
  }
  return labels[role]
}
