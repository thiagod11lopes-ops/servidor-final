import {
  ALERTA_VENCIMENTO_PADRAO_DIAS,
  PRAZO_CORRECAO_PADRAO_DIAS,
  type Clinica,
  type Empresa,
  type HistoricoEvento,
  type Material,
  type Notification,
  type NotificationType,
  type User,
  type WorkflowEtapa,
} from '@/types'
import { delay, loadFreshAppData, loadAppData, saveAppData } from '@/mocks/seed'
import { filtrarEtapasParaTimeline } from '@/utils/timelineFlow'
import { notificacaoPertenceAosTipos, notificacaoVisivelParaGestor } from '@/utils/notificacoes'
import {
  filtrarNotificacoesEstoquePorClinica,
  syncEstoqueMedicamentoNotifications,
} from '@/utils/estoqueMedicamentoAlertas'
import { syncPrazoCorrecaoNotifications } from '@/utils/prazoCorrecao'
import { syncPrazoEtapaNotifications } from '@/utils/prazoEtapaAlertas'

export const cadastroService = {
  async listClinicas(): Promise<Clinica[]> {
    await delay(null)
    return loadAppData().clinicas
  },

  async listEmpresas(): Promise<Empresa[]> {
    await delay(null)
    return loadAppData().empresas
  },

  async listMateriais(): Promise<Material[]> {
    await delay(null)
    return loadAppData().materiais
  },

  async listUsuarios(): Promise<User[]> {
    await delay(null)
    return loadAppData().usuarios
  },

  async saveClinica(clinica: Clinica): Promise<Clinica> {
    await delay(null)
    const data = loadAppData()
    const index = data.clinicas.findIndex((c) => c.id === clinica.id)
    if (index >= 0) data.clinicas[index] = clinica
    else data.clinicas.push(clinica)
    saveAppData(data)
    return clinica
  },

  async saveEmpresa(empresa: Empresa): Promise<Empresa> {
    await delay(null)
    const data = loadAppData()
    const index = data.empresas.findIndex((e) => e.id === empresa.id)
    if (index >= 0) data.empresas[index] = empresa
    else data.empresas.push(empresa)
    saveAppData(data)
    return empresa
  },

  async findOrCreateEmpresaByNome(nome: string): Promise<Empresa> {
    await delay(null, 200)
    const trimmed = nome.trim()
    if (!trimmed) throw new Error('Informe a empresa fornecedora')

    const data = loadAppData()
    const existing = data.empresas.find(
      (e) =>
        e.nomeFantasia.localeCompare(trimmed, 'pt-BR', { sensitivity: 'accent' }) === 0 ||
        e.razaoSocial.localeCompare(trimmed, 'pt-BR', { sensitivity: 'accent' }) === 0,
    )
    if (existing) return existing

    return this.saveEmpresa({
      id: `empresa-${Date.now()}`,
      nomeFantasia: trimmed,
      razaoSocial: trimmed,
      cnpj: '',
      contato: '',
      telefone: '',
      email: '',
    })
  },

  async saveMaterial(material: Material): Promise<Material> {
    await delay(null)
    const data = loadAppData()
    const index = data.materiais.findIndex((m) => m.id === material.id)
    if (index >= 0) data.materiais[index] = material
    else data.materiais.push(material)
    saveAppData(data)
    return material
  },

  async findOrCreateMaterialByDescricao(input: string): Promise<Material> {
    await delay(null, 200)
    const trimmed = input.trim()
    if (!trimmed) throw new Error('Informe o material')

    const match = trimmed.match(/^(.+?)\s*\(([A-Za-z]+)\)\s*$/)
    const descricao = (match ? match[1] : trimmed).trim()
    const unidade = match ? match[2].toUpperCase() : 'UN'

    const data = loadAppData()
    const existing = data.materiais.find(
      (m) => m.descricao.localeCompare(descricao, 'pt-BR', { sensitivity: 'accent' }) === 0,
    )
    if (existing) return existing

    return this.saveMaterial({
      id: `material-${Date.now()}`,
      descricao,
      fabricante: '',
      unidade,
    })
  },

  async saveUsuario(usuario: User): Promise<User> {
    await delay(null)
    const data = loadAppData()
    const index = data.usuarios.findIndex((u) => u.id === usuario.id)
    if (index >= 0) data.usuarios[index] = usuario
    else data.usuarios.push(usuario)
    saveAppData(data)
    return usuario
  },
}

export const workflowService = {
  async listEtapas(): Promise<WorkflowEtapa[]> {
    await delay(null)
    const data = await loadFreshAppData()
    return filtrarEtapasParaTimeline(data.workflowEtapas)
  },

  async saveEtapas(etapas: WorkflowEtapa[]): Promise<WorkflowEtapa[]> {
    await delay(null)
    const data = loadAppData()
    data.workflowEtapas = etapas
    saveAppData(data)
    return etapas
  },

  /** Atualiza prazo, alerta de vencimento e prazo de correção das etapas. */
  async updatePrazos(
    prazos: Array<{
      id: string
      prazoDias: number
      alertaVencimentoDias?: number
      prazoCorrecaoDias?: number
    }>,
  ): Promise<WorkflowEtapa[]> {
    await delay(null, 300)
    const data = loadAppData()
    const map = new Map(
      prazos.map((item) => {
        const prazoDias = Math.max(1, Math.min(365, Math.round(Number(item.prazoDias)) || 1))
        const alertaInformado =
          item.alertaVencimentoDias === undefined
            ? undefined
            : Math.max(0, Math.min(365, Math.round(Number(item.alertaVencimentoDias)) || 0))
        const correcaoInformada =
          item.prazoCorrecaoDias === undefined
            ? undefined
            : Math.max(0, Math.min(365, Math.round(Number(item.prazoCorrecaoDias)) || 0))
        return [item.id, { prazoDias, alertaInformado, correcaoInformada }] as const
      }),
    )
    data.workflowEtapas = data.workflowEtapas.map((etapa) => {
      const update = map.get(etapa.id)
      if (!update) return etapa
      const alertaVencimentoDias =
        update.alertaInformado === undefined
          ? Math.min(etapa.alertaVencimentoDias ?? ALERTA_VENCIMENTO_PADRAO_DIAS, update.prazoDias)
          : Math.min(update.alertaInformado, update.prazoDias)
      const prazoCorrecaoDias =
        update.correcaoInformada === undefined
          ? (etapa.prazoCorrecaoDias ?? PRAZO_CORRECAO_PADRAO_DIAS)
          : update.correcaoInformada
      return { ...etapa, prazoDias: update.prazoDias, alertaVencimentoDias, prazoCorrecaoDias }
    })
    saveAppData(data)
    return filtrarEtapasParaTimeline(data.workflowEtapas)
  },
}

export const historicoService = {
  async list(pedidoId?: string): Promise<HistoricoEvento[]> {
    await delay(null)
    const data = await loadFreshAppData()
    let historico = data.historico
    if (pedidoId) historico = historico.filter((h) => h.pedidoId === pedidoId)
    return historico.sort(
      (a, b) => new Date(b.data).getTime() - new Date(a.data).getTime(),
    )
  },
}

export const notificationService = {
  async list(
    perfil?: Notification['perfilDestino'],
    options?: { clinicaId?: string | null },
  ): Promise<Notification[]> {
    await delay(null, 300)
    const data = loadAppData()
    const before = data.notificacoes.length
    syncPrazoCorrecaoNotifications(data)
    const prazoEtapaNovas = syncPrazoEtapaNotifications(data)
    const estoqueNovas = syncEstoqueMedicamentoNotifications(data)
    if (data.notificacoes.length !== before || prazoEtapaNovas > 0 || estoqueNovas > 0) {
      saveAppData(data)
    }
    let all = data.notificacoes.sort(
      (a, b) => new Date(b.data).getTime() - new Date(a.data).getTime(),
    )

    if (perfil === 'GESTOR' || perfil === 'ADMINISTRADOR') {
      return all.filter(notificacaoVisivelParaGestor)
    }
    if (!perfil) {
      return filtrarNotificacoesEstoquePorClinica(all, options?.clinicaId)
    }

    all = all.filter(
      (n) =>
        n.perfilDestino === perfil ||
        (n.perfilDestino == null &&
          (perfil === 'CLINICA' || perfil === 'EMPENHADO') &&
          n.tipo === 'RESPOSTA_GESTOR'),
    )
    // Farmácia PME: só alertas de estoque/validade da própria clínica.
    if (perfil === 'MEDICAMENTO' || options?.clinicaId) {
      all = filtrarNotificacoesEstoquePorClinica(all, options?.clinicaId)
    }
    return all
  },

  async markAsRead(id: string): Promise<void> {
    await delay(null, 200)
    const data = loadAppData()
    const notif = data.notificacoes.find((n) => n.id === id)
    if (notif) notif.lida = true
    saveAppData(data)
  },

  async markAllAsRead(
    perfil?: Notification['perfilDestino'],
    options?: { tipos?: NotificationType[]; excludeTipos?: NotificationType[] },
  ): Promise<void> {
    await delay(null, 200)
    const data = loadAppData()
    data.notificacoes.forEach((n) => {
      if (!notificacaoPertenceAosTipos(n, options?.tipos, options?.excludeTipos)) return
      if (perfil === 'GESTOR' || perfil === 'ADMINISTRADOR') {
        if (notificacaoVisivelParaGestor(n)) n.lida = true
        return
      }
      if (!perfil) {
        n.lida = true
        return
      }
      if (
        n.perfilDestino === perfil ||
        (n.perfilDestino == null &&
          (perfil === 'CLINICA' || perfil === 'EMPENHADO') &&
          n.tipo === 'RESPOSTA_GESTOR')
      ) {
        n.lida = true
      }
    })
    saveAppData(data)
  },
}
