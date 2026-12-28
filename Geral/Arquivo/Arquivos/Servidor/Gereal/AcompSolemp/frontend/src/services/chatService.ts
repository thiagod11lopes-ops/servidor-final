import type { AppData, ChatMessage, User, UserRole } from '@/types'
import {
  delay,
  loadAppData,
  loadLatestAppData,
  saveAppData,
  getRoleLabel,
} from '@/mocks/seed'
import { isCloudAppDataSync } from '@/config/dataSource'
import { shortClinicaDisplayName } from '@/utils/clinicaDisplayName'
import { canonicalizeHnmdCodigo } from '@/utils/hnmdCodigo'
import {
  fetchUsuariosHnmdParaChat,
  mapHnmdPublicoToUser,
} from '@/services/usuariosHnmdService'

export const CHAT_GRUPO_THREAD_ID = 'grupo'

/** Janela para apagar para todos / editar (estilo WhatsApp ≈ 1 h). */
export const CHAT_EDIT_DELETE_WINDOW_MS = 60 * 60 * 1000

export const CHAT_DELETED_PLACEHOLDER = 'Esta mensagem foi apagada'

/** Status de entrega das mensagens enviadas (estilo WhatsApp). */
export type ChatDeliveryStatus = 'sent' | 'delivered' | 'read'

/** Destinatários esperados de uma mensagem (exceto o autor). */
export function resolveOutgoingRecipients(
  threadId: string,
  autorId: string,
  usuarios: User[],
): string[] {
  if (threadId === CHAT_GRUPO_THREAD_ID) {
    return (usuarios ?? [])
      .filter((u) => u.ativo && u.id !== autorId)
      .map((u) => u.id)
  }
  const peer = parseChatDmPeerId(threadId, autorId)
  return peer ? [peer] : []
}

/**
 * 1 traço = enviada (peer offline / ainda não sincronizou)
 * 2 traços = recebida no cliente do destinatário
 * 2 traços verdes = lida
 */
export function getOutgoingDeliveryStatus(
  m: ChatMessage,
  recipientIds: string[],
): ChatDeliveryStatus {
  const recipients = recipientIds.filter((id) => id && id !== m.autorId)
  if (!recipients.length) return 'sent'
  const lidas = m.lidasPor ?? []
  const recebidas = m.recebidasPor ?? []
  const has = (lista: string[], id: string) => lista.includes(id)
  if (recipients.every((id) => has(lidas, id))) return 'read'
  if (recipients.every((id) => has(recebidas, id) || has(lidas, id))) return 'delivered'
  return 'sent'
}

/** Conversa 1:1 entre dois usuários (ids ordenados). */
export function chatDmThreadId(userIdA: string, userIdB: string): string {
  const [x, y] = [userIdA, userIdB].sort((a, b) => a.localeCompare(b))
  return `dm:${x}:${y}`
}

export function parseChatDmPeerId(threadId: string, meuId: string): string | null {
  if (!threadId.startsWith('dm:')) return null
  const parts = threadId.split(':')
  if (parts.length !== 3) return null
  const [, a, b] = parts
  if (a === meuId) return b
  if (b === meuId) return a
  return null
}

/** Thread em que o usuário participa (grupo ou DM próprio). */
export function chatThreadInvolvesUser(threadId: string, userId: string): boolean {
  if (threadId === CHAT_GRUPO_THREAD_ID) return true
  return parseChatDmPeerId(threadId, userId) != null
}

export function isChatMessageVisibleTo(m: ChatMessage, userId: string): boolean {
  return !(m.apagadaPara ?? []).includes(userId)
}

export function canEditOrDeleteForEveryone(m: ChatMessage, userId: string): boolean {
  if (m.autorId !== userId) return false
  if (m.apagadaParaTodos) return false
  const age = Date.now() - new Date(m.data).getTime()
  return age >= 0 && age <= CHAT_EDIT_DELETE_WINDOW_MS
}

function ensureChat(data: AppData): ChatMessage[] {
  if (!data.chatMensagens) data.chatMensagens = []
  return data.chatMensagens
}

function sameHnmdLogin(a: string, b: string): boolean {
  const ca = canonicalizeHnmdCodigo(a)
  const cb = canonicalizeHnmdCodigo(b)
  if (ca && cb) return ca === cb
  const ta = a.trim().toUpperCase()
  const tb = b.trim().toUpperCase()
  if (!ta || !tb) return false
  return ta === tb
}

function normIdentity(value: string | null | undefined): string {
  return String(value || '').trim().toLowerCase()
}

/**
 * Mesma pessoa no bate-papo (id Auth, login HNMD ou e-mail).
 * Evita DM consigo mesmo quando há cópia com id diferente no AppData.
 */
export function isSameChatPerson(
  a: Pick<User, 'id' | 'login' | 'email'>,
  b: Pick<User, 'id' | 'login' | 'email'>,
): boolean {
  if (a.id && b.id && a.id === b.id) return true
  if (sameHnmdLogin(a.login || '', b.login || '')) return true
  const aEmail = normIdentity(a.email)
  const bEmail = normIdentity(b.email)
  const aLogin = normIdentity(a.login)
  const bLogin = normIdentity(b.login)
  if (aEmail && bEmail && aEmail === bEmail) return true
  if (aEmail && bLogin && aEmail === bLogin) return true
  if (bEmail && aLogin && bEmail === aLogin) return true
  return false
}

const SEED_GESTOR_IDS = new Set(['user-gestor', 'user-admin'])

/** Preferência ao colapsar cópias do gestor (seed vs HNMD/Auth). */
function gestorPreferenceScore(u: User): number {
  let score = 0
  if (!SEED_GESTOR_IDS.has(u.id)) score += 100
  if (u.id.startsWith('user-owner-')) score += 40
  const login = String(u.login || '')
    .trim()
    .toLowerCase()
  if (login && login !== 'gestor' && login !== 'admin') score += 50
  if (String(u.email || '').trim()) score += 20
  if (String(u.posto || '').trim()) score += 5
  if (String(u.nome || '').trim() && !/^gestor$/i.test(u.nome.trim())) score += 5
  return score
}

function pickPreferredGestor(gestores: User[]): User {
  return [...gestores].sort((a, b) => {
    const diff = gestorPreferenceScore(b) - gestorPreferenceScore(a)
    if (diff !== 0) return diff
    return a.id.localeCompare(b.id)
  })[0]
}

/**
 * Remove cópias da mesma pessoa e mantém um único GESTOR ativo na lista.
 * Evita o seed `user-gestor` + gestor HNMD aparecerem juntos no bate-papo da clínica.
 */
export function dedupeChatParticipants(users: User[]): User[] {
  const unique: User[] = []
  for (const user of users) {
    const idx = unique.findIndex((u) => isSameChatPerson(u, user))
    if (idx < 0) {
      unique.push(user)
      continue
    }
    // Mantém a cópia "melhor" (id Auth/HNMD em vez do seed).
    if (gestorPreferenceScore(user) > gestorPreferenceScore(unique[idx])) {
      unique[idx] = user
    }
  }

  const gestores = unique.filter((u) => u.perfil === 'GESTOR' && u.ativo)
  if (gestores.length <= 1) return unique

  const keep = pickPreferredGestor(gestores)
  return unique.filter((u) => u.perfil !== 'GESTOR' || u.id === keep.id)
}

/** Participantes: gestores ativos + usuários cadastrados ativos (exceto eu). */
export function listChatParticipants(data: AppData, me: User): User[] {
  return dedupeChatParticipants(
    (data.usuarios ?? []).filter((u) => u.ativo && !isSameChatPerson(u, me)),
  ).sort((a, b) => {
    const ga = a.perfil === 'GESTOR' || a.perfil === 'ADMINISTRADOR' ? 0 : 1
    const gb = b.perfil === 'GESTOR' || b.perfil === 'ADMINISTRADOR' ? 0 : 1
    if (ga !== gb) return ga - gb
    return a.nome.localeCompare(b.nome, 'pt-BR')
  })
}

/**
 * Garante o usuário logado + cadastros HNMD (com senha) em AppData.usuarios.
 * Sem isso o bate-papo fica vazio: o Dashboard cadastra fora do blob de usuários.
 */
const CHAT_USERS_SYNC_MIN_MS = 5 * 60_000
const lastChatUsersSyncAt = new Map<string, number>()

/**
 * Só abre o painel / intervalo longo: recarga + HTTP ao Dashboard + possível save.
 * Dentro do intervalo devolve os dados em memória (sem rede e sem gravar).
 */
async function ensureChatUsersSynced(me: User): Promise<AppData> {
  const last = lastChatUsersSyncAt.get(me.id) ?? 0
  if (Date.now() - last < CHAT_USERS_SYNC_MIN_MS) return loadAppData()
  lastChatUsersSyncAt.set(me.id, Date.now())
  try {
    return await syncChatUsersNow(me)
  } catch (error) {
    lastChatUsersSyncAt.delete(me.id)
    throw error
  }
}

async function syncChatUsersNow(me: User): Promise<AppData> {
  const data = await loadLatestAppData()
  if (!Array.isArray(data.usuarios)) data.usuarios = []
  let changed = false

  const upsert = (user: User, opts?: { forceNome?: boolean }) => {
    const idx = data.usuarios.findIndex((u) => isSameChatPerson(u, user))
    if (idx < 0) {
      data.usuarios.push({ ...user, ativo: true })
      changed = true
      return
    }
    const prev = data.usuarios[idx]
    const next: User = {
      ...prev,
      ...user,
      id: user.id,
      // Sempre aplicar nome de guerra quando veio do sync HNMD.
      nome: opts?.forceNome && user.nome ? user.nome : user.nome || prev.nome,
      ativo: true,
      perfis: user.perfis?.length ? user.perfis : prev.perfis,
    }
    if (
      prev.id !== next.id ||
      prev.nome !== next.nome ||
      prev.posto !== next.posto ||
      prev.perfil !== next.perfil ||
      prev.ativo !== next.ativo ||
      (prev.email || '') !== (next.email || '') ||
      (prev.login || '') !== (next.login || '') ||
      (prev.setorNome || '') !== (next.setorNome || '')
    ) {
      data.usuarios[idx] = next
      changed = true
    }
  }

  upsert({ ...me, ativo: true })

  try {
    const rows = await fetchUsuariosHnmdParaChat()
    for (const row of rows) {
      const mapped = mapHnmdPublicoToUser(row)
      if (!mapped) continue
      // Mantém o id da sessão atual se for a mesma pessoa (evita DM consigo mesmo).
      if (isSameChatPerson(mapped, me)) {
        upsert(
          {
            ...mapped,
            id: me.id,
            nome: (row.nomeGuerra || mapped.nome || me.nome).trim(),
            posto: me.posto || mapped.posto,
            setorNome: mapped.setorNome || me.setorNome || null,
          },
          { forceNome: Boolean(row.nomeGuerra) },
        )
        continue
      }
      upsert(mapped, { forceNome: Boolean(row.nomeGuerra) })
    }
  } catch (error) {
    // Dashboard offline e sem espelho local: mantém só o que já estiver no AppData.
    if (import.meta.env.DEV) {
      console.warn('[AcompOPMS] Diretório HNMD indisponível para o bate-papo', error)
    }
  }

  // Colapsa cópias residuais do usuário logado (ids diferentes no AppData).
  const selfRows = data.usuarios.filter((u) => isSameChatPerson(u, me))
  if (selfRows.length > 1) {
    const merged: User = {
      ...selfRows[0],
      ...me,
      id: me.id,
      ativo: true,
      nome: me.nome || selfRows[0].nome,
      posto: me.posto || selfRows[0].posto,
      login: me.login || selfRows[0].login,
      email: me.email || selfRows[0].email,
      setorNome: me.setorNome || selfRows[0].setorNome || null,
    }
    data.usuarios = [...data.usuarios.filter((u) => !isSameChatPerson(u, me)), merged]
    changed = true
  } else if (selfRows.length === 1 && selfRows[0].id !== me.id) {
    selfRows[0].id = me.id
    changed = true
  }

  // Colapsa seed `user-gestor` + gestor HNMD (e outras cópias da mesma pessoa).
  const ativos = data.usuarios.filter((u) => u.ativo)
  const inativos = data.usuarios.filter((u) => !u.ativo)
  const deduped = dedupeChatParticipants(ativos)
  if (deduped.length !== ativos.length) {
    data.usuarios = [...deduped, ...inativos]
    changed = true
  }

  if (changed) await persistChatSend(data)
  return data
}

export interface ChatThreadSummary {
  threadId: string
  kind: 'grupo' | 'dm'
  label: string
  subtitle: string
  peerUserId: string | null
  peerPerfil: UserRole | null
  lastMessage: ChatMessage | null
  unread: number
}

function visibleThreadMessages(
  mensagens: ChatMessage[],
  threadId: string,
  userId: string,
): ChatMessage[] {
  return mensagens
    .filter((m) => m.threadId === threadId && isChatMessageVisibleTo(m, userId))
    .sort((a, b) => a.data.localeCompare(b.data))
}

function unreadInThread(mensagens: ChatMessage[], threadId: string, user: User): number {
  return mensagens.filter(
    (m) =>
      m.threadId === threadId &&
      isChatMessageVisibleTo(m, user.id) &&
      !m.apagadaParaTodos &&
      m.autorId !== user.id &&
      !(m.lidasPor ?? []).includes(user.id),
  ).length
}

/** Nome de guerra com Posto/Graduação ao lado (ex.: "CMG Andréia"). */
function peerLabel(user: User): string {
  const nome = String(user.nome || '').trim() || user.login || 'Usuário'
  const posto = String(user.posto || user.graduacao || '').trim()
  return posto ? `${posto} ${nome}` : nome
}

function resolveClinicaOuSetorNome(data: AppData, user: User): string {
  const fromField = String(user.setorNome || '').trim()
  if (fromField) {
    return user.perfil === 'CLINICA' || user.perfil === 'MEDICAMENTO' || user.perfil === 'EMPENHADO'
      ? shortClinicaDisplayName(fromField)
      : fromField
  }
  if (user.clinicaId) {
    const clinica = (data.clinicas ?? []).find((c) => c.id === user.clinicaId)
    const nome = String(clinica?.nome || '').trim()
    if (nome) return shortClinicaDisplayName(nome)
  }
  return ''
}

/** Função exibida abaixo do nome no bate-papo: Gestor, IMH, Clínica etc. */
export function rotuloFuncaoChat(
  thread: Pick<ChatThreadSummary, 'subtitle' | 'peerPerfil'>,
): string {
  if (thread.peerPerfil) return getRoleLabel(thread.peerPerfil)
  const limpo = thread.subtitle.replace(/^Particular · /, '').trim()
  return limpo.split('·')[0]?.trim() || limpo || 'Conversa particular'
}

/** Ex.: "Particular · Clínica · Nefrologia" (sem o prefixo "Clínica de"). */
function peerSubtitle(data: AppData, user: User): string {
  const role = getRoleLabel(user.perfil)
  const isClinicaLike =
    user.perfil === 'CLINICA' ||
    user.perfil === 'MEDICAMENTO' ||
    user.perfil === 'EMPENHADO'
  if (isClinicaLike) {
    const clinicaNome = resolveClinicaOuSetorNome(data, user)
    return clinicaNome ? `Particular · ${role} · ${clinicaNome}` : `Particular · ${role}`
  }
  const setorNome = resolveClinicaOuSetorNome(data, user)
  return setorNome ? `Particular · ${role} · ${setorNome}` : `Particular · ${role}`
}

async function persistChatSend(data: AppData): Promise<void> {
  saveAppData(data)
  if (!isCloudAppDataSync()) return
  try {
    const { flushSupabaseAppDataSync } = await import('@/data/persistence/supabaseSync')
    await flushSupabaseAppDataSync()
  } catch {
    // Persistência local já gravou; a próxima sync cobre falhas transitórias.
  }
}

function findOwnedMessage(
  mensagens: ChatMessage[],
  messageId: string,
  user: User,
): ChatMessage {
  const msg = mensagens.find((m) => m.id === messageId)
  if (!msg) throw new Error('Mensagem não encontrada.')
  if (!chatThreadInvolvesUser(msg.threadId, user.id)) {
    throw new Error('Sem permissão nesta conversa.')
  }
  return msg
}

export const chatService = {
  async listThreads(user: User): Promise<ChatThreadSummary[]> {
    await delay(null, 80)
    const data = await ensureChatUsersSynced(user)
    const mensagens = ensureChat(data)
    const peers = listChatParticipants(data, user)

    const grupoMsgs = visibleThreadMessages(mensagens, CHAT_GRUPO_THREAD_ID, user.id)

    const threads: ChatThreadSummary[] = [
      {
        threadId: CHAT_GRUPO_THREAD_ID,
        kind: 'grupo',
        label: 'Grupo — todos os setores',
        subtitle: 'Todos podem ler e escrever',
        peerUserId: null,
        peerPerfil: null,
        lastMessage: grupoMsgs.length ? grupoMsgs[grupoMsgs.length - 1] : null,
        unread: unreadInThread(mensagens, CHAT_GRUPO_THREAD_ID, user),
      },
    ]

    for (const peer of peers) {
      const threadId = chatDmThreadId(user.id, peer.id)
      const msgs = visibleThreadMessages(mensagens, threadId, user.id)
      threads.push({
        threadId,
        kind: 'dm',
        label: peerLabel(peer),
        subtitle: peerSubtitle(data, peer),
        peerUserId: peer.id,
        peerPerfil: peer.perfil,
        lastMessage: msgs.length ? msgs[msgs.length - 1] : null,
        unread: unreadInThread(mensagens, threadId, user),
      })
    }

    const [grupo, ...dms] = threads
    dms.sort((a, b) => {
      const ta = a.lastMessage?.data ?? ''
      const tb = b.lastMessage?.data ?? ''
      if (ta !== tb) return tb.localeCompare(ta)
      return a.label.localeCompare(b.label, 'pt-BR')
    })
    return [grupo, ...dms]
  },

  async listMessages(threadId: string, user: User): Promise<ChatMessage[]> {
    await delay(null, 50)
    if (!chatThreadInvolvesUser(threadId, user.id)) return []
    // Dados em memória: realtime + invalidação por evento mantêm o cache atualizado.
    const data = loadAppData()
    return visibleThreadMessages(ensureChat(data), threadId, user.id)
  },

  async sendMessage(
    user: User,
    threadId: string,
    texto: string,
    respostaAId?: string | null,
  ): Promise<ChatMessage> {
    await delay(null, 60)
    const limpo = texto.trim()
    if (!limpo) throw new Error('Digite uma mensagem.')
    if (limpo.length > 2000) throw new Error('Mensagem muito longa (máx. 2000 caracteres).')

    if (threadId !== CHAT_GRUPO_THREAD_ID) {
      const peerId = parseChatDmPeerId(threadId, user.id)
      if (!peerId) throw new Error('Conversa inválida.')
      const dataCheck = loadAppData()
      const peer = dataCheck.usuarios.find((u) => u.id === peerId && u.ativo)
      if (!peer) throw new Error('Participante não encontrado.')
    }

    const data = loadAppData()
    const mensagens = ensureChat(data)

    let respostaValida: string | null = null
    if (respostaAId) {
      const alvo = mensagens.find((m) => m.id === respostaAId && m.threadId === threadId)
      if (alvo && isChatMessageVisibleTo(alvo, user.id) && !alvo.apagadaParaTodos) {
        respostaValida = alvo.id
      }
    }

    const msg: ChatMessage = {
      id: `chat-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      threadId,
      autorId: user.id,
      autorNome: peerLabel(user),
      autorPerfil: user.perfil,
      texto: limpo,
      data: new Date().toISOString(),
      lidasPor: [user.id],
      recebidasPor: [user.id],
      apagadaPara: [],
      apagadaParaTodos: false,
      editadoEm: null,
      respostaAId: respostaValida,
    }
    mensagens.push(msg)
    await persistChatSend(data)
    return msg
  },

  async editMessage(user: User, messageId: string, texto: string): Promise<ChatMessage> {
    await delay(null, 60)
    const limpo = texto.trim()
    if (!limpo) throw new Error('Digite uma mensagem.')
    if (limpo.length > 2000) throw new Error('Mensagem muito longa (máx. 2000 caracteres).')

    const data = loadAppData()
    const mensagens = ensureChat(data)
    const msg = findOwnedMessage(mensagens, messageId, user)
    if (!canEditOrDeleteForEveryone(msg, user.id)) {
      throw new Error('Não é possível editar esta mensagem.')
    }
    msg.texto = limpo
    msg.editadoEm = new Date().toISOString()
    await persistChatSend(data)
    return msg
  },

  async deleteMessageForMe(user: User, messageId: string): Promise<void> {
    await delay(null, 40)
    const data = loadAppData()
    const mensagens = ensureChat(data)
    const msg = findOwnedMessage(mensagens, messageId, user)
    const lista = msg.apagadaPara ?? []
    if (!lista.includes(user.id)) {
      msg.apagadaPara = [...lista, user.id]
      await persistChatSend(data)
    }
  },

  async deleteMessageForEveryone(user: User, messageId: string): Promise<ChatMessage> {
    await delay(null, 40)
    const data = loadAppData()
    const mensagens = ensureChat(data)
    const msg = findOwnedMessage(mensagens, messageId, user)
    if (!canEditOrDeleteForEveryone(msg, user.id)) {
      throw new Error('Só é possível apagar para todos dentro de 1 hora.')
    }
    msg.apagadaParaTodos = true
    msg.texto = CHAT_DELETED_PLACEHOLDER
    msg.editadoEm = null
    msg.respostaAId = null
    await persistChatSend(data)
    return msg
  },

  async markThreadRead(user: User, threadId: string): Promise<void> {
    await delay(null, 30)
    if (!chatThreadInvolvesUser(threadId, user.id)) return
    const data = loadAppData()
    const mensagens = ensureChat(data)
    let changed = false
    for (const m of mensagens) {
      if (m.threadId !== threadId) continue
      if (!isChatMessageVisibleTo(m, user.id)) continue
      if (m.apagadaParaTodos) continue
      if (m.autorId === user.id) continue
      if (!(m.recebidasPor ?? []).includes(user.id)) {
        m.recebidasPor = [...(m.recebidasPor ?? []), user.id]
        changed = true
      }
      if (!(m.lidasPor ?? []).includes(user.id)) {
        m.lidasPor = [...(m.lidasPor ?? []), user.id]
        changed = true
      }
    }
    if (changed) await persistChatSend(data)
  },

  /**
   * Marca mensagens como recebidas no cliente do usuário logado
   * (está online / sincronizou) — sem abrir a conversa = 2 traços cinza.
   * Usa o cache local (sem reload/sync de usuários) para não disparar
   * tempestade de flush que apagava o chat no Realtime.
   */
  async markDeliveredForUser(user: User): Promise<boolean> {
    const data = loadAppData()
    const mensagens = ensureChat(data)
    if (!mensagens.length) return false
    let changed = false
    for (const m of mensagens) {
      if (!chatThreadInvolvesUser(m.threadId, user.id)) continue
      if (!isChatMessageVisibleTo(m, user.id)) continue
      if (m.apagadaParaTodos) continue
      if (m.autorId === user.id) continue
      if (!(m.recebidasPor ?? []).includes(user.id)) {
        m.recebidasPor = [...(m.recebidasPor ?? []), user.id]
        changed = true
      }
    }
    if (changed) await persistChatSend(data)
    return changed
  },

  /** IDs dos outros participantes ativos (para ticks do grupo). */
  async listOtherParticipantIds(user: User): Promise<string[]> {
    const data = loadAppData()
    return listChatParticipants(data, user).map((u) => u.id)
  },

  /**
   * Conta mensagens não lidas apenas nas conversas do usuário
   * (grupo geral + DMs em que ele participa) — alimenta o badge do ícone.
   */
  async unreadCount(user: User): Promise<number> {
    // Só leitura em memória: sem recarga da nuvem, sem chamada ao Dashboard e sem gravar
    // (o badge fica montado em várias sidebars; a sincronização de usuários é do painel).
    const mensagens = ensureChat(loadAppData())
    return mensagens.filter(
      (m) =>
        chatThreadInvolvesUser(m.threadId, user.id) &&
        isChatMessageVisibleTo(m, user.id) &&
        !m.apagadaParaTodos &&
        m.autorId !== user.id &&
        !(m.lidasPor ?? []).includes(user.id),
    ).length
  },
}
