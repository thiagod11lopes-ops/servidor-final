import type { AppData, User, WorkflowEtapa } from '@/types'
import {
  DEFAULT_WORKFLOW_ETAPAS,
  USUARIO_CONFECCAO_SOLEMP_ID,
} from '@/mocks/seed'
import {
  buildPedidosConsumoMaterialSeed,
  USUARIO_CLINICA_OPME_ID,
} from '@/mocks/consumoMaterialPedidosSeed'
import {
  CLINICA_CONSUMO_OPME_NOME,
  CONSUMO_MATERIAL_SEED,
} from '@/utils/consumoMaterialTemplate'

/** Seed local com o modelo da planilha. Só entra quando o app não usa o servidor. */
export function generateSeedData(): AppData {
  const workflowEtapas: WorkflowEtapa[] = DEFAULT_WORKFLOW_ETAPAS.map((etapa) => ({
    ...etapa,
    id: `etapa-${etapa.chave.toLowerCase()}`,
  }))

  const consumoSeed = buildPedidosConsumoMaterialSeed(workflowEtapas)

  const usuarios: User[] = [
    {
      id: 'user-admin',
      nome: 'Almirante Santos',
      posto: 'VA',
      graduacao: 'Administrador',
      login: 'admin',
      perfil: 'ADMINISTRADOR',
      clinicaId: null,
      ativo: true,
    },
    {
      id: 'user-gestor',
      nome: 'Capitão de Mar e Guerra Silva',
      posto: 'CMG',
      graduacao: 'Gestor',
      login: 'gestor',
      perfil: 'GESTOR',
      clinicaId: null,
      ativo: true,
    },
    {
      id: USUARIO_CLINICA_OPME_ID,
      nome: CLINICA_CONSUMO_OPME_NOME,
      posto: 'HN',
      graduacao: 'Clínica OPME',
      login: 'opme',
      perfil: 'CLINICA',
      clinicaId: consumoSeed.clinica.id,
      ativo: true,
    },
    {
      id: USUARIO_CONFECCAO_SOLEMP_ID,
      nome: 'Solemp',
      posto: '',
      graduacao: 'Confecção de Solemp',
      login: 'solemp',
      perfil: 'CONFECCAO_SOLEMP',
      perfis: ['CONFECCAO_SOLEMP'],
      clinicaId: null,
      ativo: true,
    },
  ]

  return {
    usuarios,
    clinicas: [consumoSeed.clinica],
    empresas: consumoSeed.empresas,
    materiais: consumoSeed.materiais,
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
    consumoPlanilha: {
      [consumoSeed.clinica.id]: {
        finalizedRowIds: CONSUMO_MATERIAL_SEED.map((row) => row.id),
        extraRows: CONSUMO_MATERIAL_SEED.map((row) => ({ ...row })),
      },
    },
  }
}
