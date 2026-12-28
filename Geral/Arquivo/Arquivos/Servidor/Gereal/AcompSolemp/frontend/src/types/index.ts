export type UserRole =
  | 'ADMINISTRADOR'
  | 'GESTOR'
  | 'CLINICA'
  | 'MEDICAMENTO'
  | 'EMPENHADO'
  | 'ASSINANTE'
  | 'FINANCEIRO'
  | 'AUDITORIA'
  | 'CONTABILIDADE_IMH'
  | 'CONFECCAO_SOLEMP'
  | 'ASSINATURA_1_SOLEMP'
  | 'ASSINATURA_2_SOLEMP'
  | 'SDA'
  | 'CONSULTA'

export type PrazoStatus = 'NO_PRAZO' | 'PROXIMO_VENCIMENTO' | 'ATRASADO'

export type NotificationType =
  | 'VENCENDO'
  | 'ATRASADO'
  | 'SOLEMP_CRIADA'
  | 'ASSINATURA_REALIZADA'
  | 'NF_ANEXADA'
  | 'PAGAMENTO_PENDENTE'
  | 'PAGAMENTO_REALIZADO'
  | 'REVERSAO_TIMELINE'
  | 'RESPOSTA_GESTOR'
  | 'ETAPA_PENDENTE'
  | 'PLANILHA_DEVOLVIDA'
  | 'PLANILHA_CORRIGIDA_REENVIADA'
  | 'PRAZO_CORRECAO_VENCIDO'
  | 'ESTOQUE_BAIXO'
  | 'ESTOQUE_ZERADO'
  | 'VALIDADE_PROXIMA'
  | 'VALIDADE_VENCIDA'

export type ReversaoStatus = 'PENDENTE' | 'CIENTE' | 'RESPONDIDO'

export interface ReversaoTimeline {
  id: string
  pedidoId: string
  pedidoNumero: string
  clinicaNome: string
  etapaDeNome: string
  etapaParaNome: string
  motivo: string
  usuarioId: string
  usuarioNome: string
  data: string
  status: ReversaoStatus
  respostaGestor: string | null
  dataResposta: string | null
  gestorNome: string | null
}

export interface User {
  id: string
  nome: string
  posto: string
  graduacao: string
  login: string
  /** Identidade Auth sintética (ex.: 12.14@hnmd.local) — não é e-mail institucional */
  email?: string | null
  /** Perfil ativo da sessão / principal do cadastro */
  perfil: UserRole
  /**
   * Tipos de cadastro autorizados pelo gestor.
   * Se omitido, equivale a `[perfil]` (retrocompatível).
   */
  perfis?: UserRole[]
  clinicaId: string | null
  /** Nome do setor/clínica (cadastro HNMD / Regimento) — exibição no bate-papo. */
  setorNome?: string | null
  ativo: boolean
}

export interface Clinica {
  id: string
  nome: string
  responsavel: string
  telefone: string
  /** medicamento = envio direto IMH; empenhado = portal clínica com NE no card */
  tipo?: 'clinica' | 'medicamento' | 'empenhado'
}

export interface Empresa {
  id: string
  razaoSocial: string
  nomeFantasia: string
  cnpj: string
  contato: string
  telefone: string
  email: string
}

export interface Material {
  id: string
  descricao: string
  fabricante: string
  unidade: string
}

/** Dias restantes padrão para o card Próx. vencimento (quando a etapa não tem valor próprio). */
export const ALERTA_VENCIMENTO_PADRAO_DIAS = 2

/** Dias padrão para corrigir planilha após devolução (quando a etapa não tem valor próprio). */
export const PRAZO_CORRECAO_PADRAO_DIAS = 3

export interface WorkflowEtapa {
  id: string
  chave: string
  nome: string
  ordem: number
  prazoDias: number
  /** Dias restantes para o processo entrar em Próx. vencimento. */
  alertaVencimentoDias: number
  /**
   * Dias úteis de calendário para o setor corrigir a planilha após devolução.
   * Contado a partir de `planilhaDevolvidaEm`.
   */
  prazoCorrecaoDias: number
  perfilResponsavel: UserRole
  ativo: boolean
}

export interface HistoricoEvento {
  id: string
  pedidoId: string
  etapaId: string
  etapaNome: string
  usuarioId: string
  usuarioNome: string
  data: string
  observacao: string
}

/** Ações do histórico auditável do PED (append-only). */
export type PedidoAuditoriaAcao =
  | 'PEDIDO_CRIADO'
  | 'ETAPA_AVANCADA'
  | 'PLANILHA_ENVIADA'
  | 'PLANILHA_DEVOLVIDA'
  | 'PLANILHA_REENVIADA'
  | 'SOLEMP_CONFECCIONADA'
  | 'NE_INFORMADA'
  | 'NF_ANEXADA'
  | 'PAGAMENTO_CONFIRMADO'
  | 'ARQUIVADO'
  | 'OUTRO'

/** Evento imutável de auditoria — quem mudou o quê no PED. */
export interface PedidoAuditoriaEvento {
  id: string
  pedidoId: string
  /** ISO */
  em: string
  usuarioId: string
  usuarioNome: string
  acao: PedidoAuditoriaAcao
  titulo: string
  detalhe?: string | null
  etapaChave?: string | null
  etapaNome?: string | null
  /** Ex.: valor antigo → novo */
  alteracao?: string | null
}

export interface ArquivoAnexo {
  id: string
  pedidoId: string
  nome: string
  tipo: 'PDF' | 'SOLEMP' | 'NOTA_FISCAL' | 'DESPACHO' | 'OUTRO'
  dataUpload: string
  tamanhoKb: number
  /** Conteúdo do arquivo em Base64 (modo local/demo ou fallback). */
  conteudoBase64?: string
  /** Caminho no Storage Supabase (`planilha-anexos`) para download entre usuários. */
  storagePath?: string
  /** MIME type original do arquivo, quando conhecido. */
  mimeType?: string
}

export interface Solemp {
  id: string
  numero: string
  pedidoId: string
  data: string
  assinada: boolean
  arquivoPDF: string | null
  /** Valor da SOLEMP informado na confecção */
  valor?: number
  /** Nome de quem registrou a Assinatura 1 */
  assinatura1Nome?: string
  /** Nome de quem registrou a Assinatura 2 */
  assinatura2Nome?: string
}

export interface NotaFiscal {
  id: string
  pedidoId: string
  numero: string
  serie: string
  valor: number
  arquivo: string | null
  dataEmissao: string
  /** Nome da empresa informado no pagamento */
  empresaNome?: string
}

export interface PedidoEtapaHistorico {
  etapaId: string
  etapaNome: string
  responsavelId: string | null
  responsavelNome: string | null
  dataInicio: string
  dataConclusao: string | null
  observacao: string
  arquivos: string[]
}

export type PacienteVinculo = 'TITULAR' | 'DEPENDENTE'

export type TipoUsuarioPaciente =
  | 'MILITAR'
  | 'MILITAR_DA_RESERVA'
  | 'MILITAR_RESERVADO'
  | 'DEPENDENTE_DIRETO'
  | 'DEPENDENTE_INDIRETO'
  | 'PENSIONISTA'

export interface PacientePedido {
  nome: string
  vinculo: PacienteVinculo
  nip: string
  nipTitular: string
  nomeTitular: string
  tipoUsuario: TipoUsuarioPaciente
}

export interface DadosClinicaLancamento {
  nomeClinica: string
  medico: string
  procedimento: string
  dataCirurgia: string
  empresaConsignada: string
  pregao: string
  materialUtilizado: string
  quantidade: number
  valorUnitario: number
  valorTotal: number
  folhaSala: string
  descricaoCirurgica: string
  etiquetas: string
  fotos: string[]
}

export interface Pedido {
  id: string
  numero: string
  clinicaId: string
  empresaId: string
  materialId: string
  quantidade: number
  valor: number
  observacoes: string
  paciente: PacientePedido | null
  dadosClinica: DadosClinicaLancamento | null
  dataSolicitacao: string
  dataEntrega: string | null
  /** Etapa principal (compatibilidade / listagens) */
  etapaAtualId: string
  /** Etapas ativas em paralelo (ex.: Auditoria e Assinatura 1 Solemp) */
  etapasAtivasIds: string[]
  responsavelAtualId: string | null
  concluido: boolean
  etapasHistorico: PedidoEtapaHistorico[]
  /** IDs das linhas da planilha de consumo incluídas neste envio (lote) */
  consumoRowIds?: string[]
  /**
   * Marcado em Aguardando NE via "Aguardando Empenhar".
   * Não avança para Empenhado — só aplica a tarja "Aguardando" no card.
   */
  aguardandoEmpenho?: boolean
  /** ISO da marcação aguardando empenho */
  aguardandoEmpenhoEm?: string
  /** Número do empenho (NE) gerado — informado ao enviar a planilha em Aguardando NE. */
  empenhoNumero?: string | null
  /** Chave da etapa que recebeu a planilha devolvida (tarja "Devolvido"). */
  planilhaDevolvidaParaChave?: string | null
  /** ISO da última devolução de planilha */
  planilhaDevolvidaEm?: string | null
  /** Texto informado na devolução da planilha (exibido nos detalhes da etapa). */
  planilhaDevolvidaJustificativa?: string | null
  /**
   * Trilha append-only das devoluções da planilha (não é limpa no reenvio).
   * Exibe quem devolveu, para quem e o motivo.
   */
  planilhaDevolucoes?: PlanilhaDevolucaoRegistro[]
}

/** Registro permanente de uma devolução de planilha. */
export interface PlanilhaDevolucaoRegistro {
  id: string
  em: string
  deEtapaChave: string | null
  deEtapaNome: string
  paraEtapaChave: string
  paraEtapaNome: string
  porUsuarioId: string
  porUsuarioNome: string
  justificativa: string
}

export interface Notification {
  id: string
  tipo: NotificationType
  titulo: string
  mensagem: string
  pedidoId: string | null
  reversaoId: string | null
  /** Perfil que deve receber a notificação (null = geral/gestor/clínica) */
  perfilDestino: UserRole | null
  etapaChave: string | null
  lida: boolean
  data: string
}

export interface PedidoFilters {
  clinicaId?: string
  empresaId?: string
  responsavelId?: string
  etapaId?: string
  status?: PrazoStatus | 'CONCLUIDO' | 'EM_ANDAMENTO'
  dataInicio?: string
  dataFim?: string
  valorMin?: number
  valorMax?: number
  materialId?: string
  busca?: string
}

export interface AguardandoEmpenhoItem {
  pedidoId: string
  pedidoNumero: string
  solempNumero: string
  valor: number
  setorTipo: 'clinica' | 'medicamento' | 'empenhado'
  setorLabel: string
  setorNome: string
  diasNaEtapa: number
  dataSolicitacao: string
}

/** Resumo de processo para modais de detalhe do dashboard */
export interface DashboardPedidoItem {
  pedidoId: string
  pedidoNumero: string
  clinicaNome: string
  empresaNome: string
  materialDescricao: string
  etapaAtual: string
  valor: number
  solempNumero: string | null
  prazoStatus: PrazoStatus
  diasNaEtapa: number
  diasRestantes: number
  dataSolicitacao: string
  concluido: boolean
  setorTipo: 'clinica' | 'medicamento' | 'empenhado'
  setorLabel: string
  setorNome: string
  /** Dias do envio da planilha (clínica/medicamento) até a conclusão na timeline */
  diasAteConclusao?: number
  /** Nomes dos cards da timeline em que o PED está ativo (paralelos inclusos) */
  etapasAtivasNomes?: string
}

export interface DashboardEmpenhadoItem {
  pedidoId: string
  pedidoNumero: string
  solempNumero: string | null
  empenhoNumero: string | null
  valor: number
  dataEmpenho: string
  mesChave: string
  mesLabel: string
  setorTipo: 'clinica' | 'medicamento' | 'empenhado'
  setorLabel: string
  setorNome: string
  clinicaNome: string
  empresaNome: string
  dataSolicitacao: string
}

export interface DashboardCorrecaoVencidaItem {
  pedidoId: string
  pedidoNumero: string
  clinicaNome: string
  valor: number
  devolvidaEm: string
  prazoCorrecaoDias: number
  diasEmAtraso: number
  vencimentoEm: string
  corretorPerfil: 'CLINICA' | 'MEDICAMENTO' | string
  etapaDevolveuNome: string
}

export interface EmpenhadoMesTotal {
  /** Chave YYYY-MM */
  mesChave: string
  /** Ex.: Julho/2026 */
  mesLabel: string
  valor: number
  quantidade: number
}

export interface DashboardMetrics {
  totalProcessos: number
  emAndamento: number
  concluidos: number
  atrasados: number
  proximosVencimento: number
  /** Planilhas devolvidas com prazo de correção ultrapassado */
  correcoesVencidas: number
  tempoMedioPagamento: number
  tempoMedioPorEtapa: { etapa: string; dias: number }[]
  valorPagoMes: number
  quantidadePagoMes: number
  /** Solemps ativas só na etapa Aguardando NE (após Confecção) */
  valorAguardandoEmpenho: number
  quantidadeAguardandoEmpenho: number
  aguardandoEmpenhoItens: AguardandoEmpenhoItem[]
  /** Soma de todos os processos que concluíram Empenhado */
  valorTotalEmpenhado: number
  quantidadeTotalEmpenhado: number
  /** Data do primeiro empenho (ISO) */
  dataPrimeiroEmpenho: string | null
  /** Totais por mês (mais recente primeiro) */
  totaisEmpenhadoPorMes: EmpenhadoMesTotal[]
  /** Listas detalhadas para modais dos cards */
  todosItens: DashboardPedidoItem[]
  emAndamentoItens: DashboardPedidoItem[]
  concluidosItens: DashboardPedidoItem[]
  atrasadosItens: DashboardPedidoItem[]
  proximosVencimentoItens: DashboardPedidoItem[]
  correcoesVencidasItens: DashboardCorrecaoVencidaItem[]
  pagoMesItens: DashboardPedidoItem[]
  empenhadoItens: DashboardEmpenhadoItem[]
  rankingClinicas: { nome: string; total: number; valor: number }[]
  rankingEmpresas: { nome: string; total: number; valor: number }[]
  rankingResponsaveis: { nome: string; total: number; atrasados: number }[]
  rankingGargalos: { etapa: string; mediaDias: number; atrasados: number }[]
  processosPorMes: { mes: string; total: number; concluidos: number }[]
  valorPorEtapa: { etapa: string; valor: number }[]
  /** PEDs ativos por card da timeline (etapas ativas, ordenadas) */
  emAndamentoPorEtapa: { etapa: string; quantidade: number; ordem: number; valor?: number }[]
  /**
   * Valores da coluna % A INDENIZAR ainda em Auditoria ou IMH
   * (a serem indenizados).
   */
  valorASerIndenizadoLinhas: import('@/utils/totalIndenizado').TotalIndenizadoLinha[]
  /**
   * Valores da coluna % A INDENIZAR já finalizados em IMH
   * (total indenizado).
   */
  totalIndenizadoLinhas: import('@/utils/totalIndenizado').TotalIndenizadoLinha[]
  /**
   * NIPs únicos por planilha IMH, somados entre planilhas
   * (mesmo NIP em outra planilha conta de novo).
   */
  pessoasAtendidas: number
  /** Total de linhas das planilhas Div. Material. */
  procedimentos: number
  /** Soma dos valores provenientes de clínicas (OPME). */
  valorTotalOpme: number
  /** Soma dos valores provenientes de medicamento (PME). */
  valorTotalPme: number
  /** Valor indenizado mensal comparado: clínicas (OPME) × medicamento (PME). */
  indenizadoMensalPorOrigem: import('@/utils/totalIndenizado').IndenizadoMensalOrigem[]
}

export interface PedidoComDetalhes extends Pedido {
  clinica: Clinica
  empresa: Empresa
  material: Material
  etapaAtual: WorkflowEtapa
  responsavelAtual: User | null
  prazoStatus: PrazoStatus
  diasNaEtapa: number
  diasRestantes: number
  solemp: Solemp | null
  notaFiscal: NotaFiscal | null
}

export interface AuthUser extends User {
  token: string
}

export interface LoginCredentials {
  login: string
  senha: string
}

export interface CredencialUsuario {
  senha: string
  userId: string
}

import type { ConsumoMaterialRow } from '@/utils/consumoMaterialOds'
import type { ImhCabecalho, ImhLinha } from '@/utils/imhPlanilhaTemplate'
import type { ControleSolempLinha } from '@/utils/controleSolempTemplate'

export interface ConsumoPlanilhaAba {
  id: string
  nome: string
  mes: number
  ano: number
  extraRows: ConsumoMaterialRow[]
}

export interface ConsumoPlanilhaClinicaState {
  /** Legado — espelha finalizedAuditoriaRowIds ao salvar */
  finalizedRowIds: string[]
  finalizedAuditoriaRowIds?: string[]
  finalizedMaterialRowIds?: string[]
  /** Linhas desmarcadas após devolução da planilha (checkbox laranja). */
  devolvidosAuditoriaRowIds?: string[]
  devolvidosMaterialRowIds?: string[]
  /** Planilha principal (aba Consumo Material Consignado) */
  extraRows: ConsumoMaterialRow[]
  /** Planilhas adicionais em abas próprias */
  abasExtras?: ConsumoPlanilhaAba[]
  /** Id da aba ativa (`principal` ou id de abasExtras) */
  abaAtivaId?: string
}

/** Aba de planilha livre (grade estilo Excel) na página Planilhas */
export interface PlanilhaLivreAba {
  id: string
  nome: string
  /** @deprecated legado — preferir `sheet` */
  grid?: string[][]
  /** Grade rica com estilos e mesclas */
  sheet?: import('@/utils/planilhaBrancaGrid').PlanilhaSheetData
}

/** Linha de material do formulário CONMED COMRJ */
export interface ConmedComrjMaterialItem {
  id: string
  mapaDaSala: string
  danfe: string
  item: string
  nebPi: string
  descricao: string
  qt: string
  valorUnit: string
  /** Calculado: QT × VALOR UNIT */
  valorTotal: string
}

/** Paciente com materiais vinculados */
export interface ConmedComrjPaciente {
  id: string
  nip: string
  iniciais: string
  data: string
  procedimento: string
  materiais: ConmedComrjMaterialItem[]
  /** Soma automática dos VALOR TOTAL dos materiais deste paciente */
  valorPorPaciente: string
}

/** Formulário + planilha unificada da aba CONMED COMRJ */
export interface ConmedComrjFormData {
  numero: string
  data: string
  processo: string
  pregaoTad: string
  vigencia: string
  fornecedor: string
  /** Pacientes do processo (cada um com seus materiais) */
  pacientes: ConmedComrjPaciente[]
}

/** Linha da planilha IMH (aba IMH do ODS: indenização / procedimento) */
export interface ImhAbaLinha {
  id: string
  data: string
  nip: string
  nomeUsuario: string
  vinculo: string
  descricao: string
  nipTitular: string
  valorUnit: string
  quantidade: string
  /** Calculado: QT × VALOR UNIT */
  valorTotal: string
  pctIndenizar: string
  /** Liga esta linha à linha correspondente da Div. Material. */
  pairId?: string
}

/** Formulário + planilha unificada da aba IMH (modelo ODS) */
export interface ImhAbaFormData {
  clinica: string
  numeroCp: string
  linhas: ImhAbaLinha[]
  /** Linhas já enviadas para Auditoria (checklist cinza). */
  finalizedImhIds?: string[]
  /** Linhas desmarcadas após devolução da planilha (checkbox laranja). */
  devolvidosImhIds?: string[]
}

/** Linha da planilha IMH do portal medicamento (Modelo IHM — PME) */
export interface ImhMedicamentoLinha {
  id: string
  data: string
  nip: string
  nome: string
  itemPme: string
  lote: string
  /** Validade no formato dd/mm/aaaa */
  validade: string
  qtd: string
  valorUnitario: string
  /** Calculado: QTD × VALOR UNITÁRIO */
  total: string
  nipTitular: string
  postoGrad: string
  vinculo: string
  pctIndenizar: string
  /** Calculado: TOTAL × (% A INDENIZAR) */
  valorIndenizar: string
  om: string
  unidadeFornecimento: string
  quantidadeAdquirida: string
  /** Quantidade fornecida por OSE */
  qtdFornecidaOse: string
  /** Maneira de fornecimento (ex.: PELA OMH, POR OSE) */
  maneiraFornecimento: string
  /** ID da linha na Lista de Medicamentos usada na baixa de estoque */
  listaMedicamentoId?: string
  /** QTD efetivamente movimentada no estoque (baixa/devolução) */
  estoqueQtdMovida?: string
}

/** Formulário + planilha unificada da aba IMH (medicamento / PME) */
export interface ImhMedicamentoFormData {
  linhas: ImhMedicamentoLinha[]
  /** Linhas já enviadas para o card IMH na timeline */
  finalizedImhIds?: string[]
  /** Linhas desmarcadas após devolução da planilha (checkbox laranja). */
  devolvidosImhIds?: string[]
}

/** Linha da lista de medicamentos com preços (portal medicamento) */
export interface ListaMedicamentosLinha {
  id: string
  neb: string
  medicamento: string
  lote: string
  /** Validade no formato dd/mm/aaaa */
  validade: string
  uf: string
  /** Quantidade em estoque */
  qtd: string
  /** Limiar de alerta de estoque baixo */
  estoqueBaixo: string
  /** Estoque desejado usado para calcular a quantidade do pedido. */
  estoqueNecessario?: string
  /** Dias de antecedência para alerta de próximo do vencimento (por medicamento) */
  avisoValidadeDias: string
  precoReferencia: string
  /** Histórico de entradas/saídas manuais */
  movimentacoes?: ListaMedicamentoMovimentacao[]
  /** Marcação manual para incluir a linha no pedido de reposição. */
  pedidoMarcado?: boolean
}

/** Movimentação de estoque (manual ou automática via IMH) */
export interface ListaMedicamentoMovimentacao {
  id: string
  tipo: 'entrada' | 'saida'
  qtd: string
  /** Data da movimentação no formato dd/mm/aaaa */
  data: string
  /** De onde veio (entrada) ou para onde vai (saída) */
  origemDestino: string
  /** Nome de quem registrou (usuário logado ou digitado na mov. manual) */
  responsavel: string
  /** Id do usuário logado, quando a mov. veio da sessão */
  usuarioId?: string | null
  /** Nome do usuário conectado no momento do registro. */
  usuarioNome?: string | null
  /** Motivo informado ao alterar diretamente a quantidade. */
  motivoAjuste?: string
  /**
   * Origem do lançamento no ledger.
   * Omitido / `manual` = entrada/saída pela Lista; `imh_*` = baixa/estorno do IMH PME.
   */
  origemTipo?:
    | 'manual'
    | 'imh_baixa'
    | 'imh_devolucao'
    | 'cadastro'
    | 'importacao'
    | 'ajuste'
    | 'exclusao'
    | 'exclusao_importacao'
  /** Ex.: id da linha IMH ou NIP do paciente */
  referencia?: string | null
  pacienteNome?: string | null
  pacienteNip?: string | null
  /** QTD imediatamente antes desta movimentação. */
  estoqueAntes?: string | null
  /** QTD imediatamente depois desta movimentação. */
  estoqueDepois?: string | null
  /** True quando a saída deixou (ou manteve) estoque < 0 com autorização explícita. */
  autorizouNegativo?: boolean
  /** Motivo obrigatório ao autorizar estoque negativo. */
  motivoNegativo?: string | null
  /** ISO 8601 do momento do registro no sistema */
  createdAt: string
  /** Dados do lote anterior quando a substituição da planilha transfere o histórico. */
  dadosHistoricos?: {
    neb: string
    medicamento: string
    lote: string
    validade: string
    uf: string
  }
}

/** Quantidade a pedir, configurada por nome do medicamento. */
export interface ListaMedicamentoPedidoConfig {
  medicamento: string
  quantidadePedir: string
}

/** Linha gravada de um pedido de reposição já realizado. */
export interface ListaMedicamentoPedidoLinha {
  linhaId: string
  medicamento: string
  lote: string
  uf: string
  precoUnitario: string
  estoqueAtual?: string
  estoqueNecessario?: string
  quantidadePedir: string
  total: string
}

export interface ListaMedicamentoPedidoRealizado {
  id: string
  numero?: string
  /** ISO 8601 */
  criadoEm: string
  totalGeral?: string
  linhas: ListaMedicamentoPedidoLinha[]
}

/** Histórico preservado de um lote removido da lista de medicamentos. */
export interface ListaMedicamentoHistoricoExcluido {
  id: string
  neb: string
  medicamento: string
  lote: string
  validade: string
  uf: string
  movimentacoes: ListaMedicamentoMovimentacao[]
}

/** Formulário + planilha unificada da aba Lista de Medicamentos */
export interface ListaMedicamentosFormData {
  linhas: ListaMedicamentosLinha[]
  historicoExcluidos?: ListaMedicamentoHistoricoExcluido[]
  pedidosConfig?: ListaMedicamentoPedidoConfig[]
  pedidosRealizados?: ListaMedicamentoPedidoRealizado[]
  /** Medicamentos com pedido já gerado e ainda não repostos no estoque. */
  pedidosAbertos?: string[]
}

/** Linha da planilha Lista de Materiais (aba LISTA DE MATERIAIS do ODS) */
export interface ListaMateriaisLinha {
  id: string
  item: string
  pi: string
  catmat: string
  lote: string
  especificacao: string
  uf: string
  qtdMin: string
  qtdTotal: string
  valor: string
  fornecedor: string
}

/** Formulário + planilha unificada da aba Lista de Materiais */
export interface ListaMateriaisFormData {
  /** Ex.: APÊNDICE III - PE 90058/2025 */
  apendice: string
  linhas: ListaMateriaisLinha[]
}

export interface ClinicaPlanilhasLivresState {
  abas: PlanilhaLivreAba[]
  abaAtivaId: string | null
  conmedComrj?: ConmedComrjFormData
  /** Formulário tipado da aba IMH (layout anexo CP) */
  imh?: ImhAbaFormData
  /** Formulário tipado da aba IMH do portal medicamento (Modelo IHM — PME) */
  imhMedicamento?: ImhMedicamentoFormData
  /** Formulário tipado da aba Lista de Medicamentos (preços) */
  listaMedicamentos?: ListaMedicamentosFormData
  /** Banco de pacientes PME (aba Pacientes — só planilha) */
  pacientesPme?: import('@/utils/pacientesPme').PacientePmeRow[]
  /** Formulário tipado da aba Lista de Materiais */
  listaMateriais?: ListaMateriaisFormData
  /** Lançamentos tipados da aba Consumo Material Consignado */
  consumoMaterialConsignado?: import('@/utils/consumoMaterialOds').ConsumoMaterialRow[]
  /**
   * Snapshot das linhas da aba Div. Material (grade DM).
   * Complementa o rebuild a partir do CONMED — evita grade vazia após F5/troca de aba.
   */
  divMaterialLinhas?: import('@/utils/divMaterialForm').DivMaterialLinha[]
  /** A clínica já incluiu, editou ou excluiu linhas; não remontar a grade pelo CONMED. */
  linhasAjustadasManualmente?: boolean
  /** Última gravação desta planilha. A cópia mais nova vence a mais rica e antiga. */
  planilhaAtualizadaEm?: string
  /** Linhas da Div. Material já enviadas para Confecção de Solemp. */
  finalizedDivMaterialIds?: string[]
  /** Linhas da Div. Material desmarcadas após devolução (reenvio). */
  devolvidosDivMaterialIds?: string[]
  /** Últimos filtros Todos/data das planilhas IMH e Div. Material. */
  planilhaFiltros?: import('@/utils/planilhaDataFiltro').PlanilhaFiltrosPersistidos
  /**
   * ISO da última edição (carimbado em saveState / merge). Critério de versão no cliente:
   * a cópia mais nova vence — não a mais rica (exclusões precisam persistir após F5).
   */
  editedAt?: string
}

/** Comentário de envio de setor/clínica na timeline (histórico cumulativo). */
export interface PlanilhaComentarioTimeline {
  id: string
  texto: string
  responsavelId?: string | null
  responsavelNome: string
  etapaChave?: string | null
  etapaNome?: string | null
  em: string
}

export interface PedidoPlanilhaEnvioState {
  /** Formato da planilha anexada ao pedido. Default: IMH/OPME. */
  formato?: 'imh' | 'imhAba' | 'controleSolemp' | 'imhMedicamento' | 'divMaterial'
  cabecalho: ImhCabecalho
  linhas: ImhLinha[]
  /** Linhas no formato Controle SOLEMP (envio Confecção de Solemp). */
  controleSolempLinhas?: ControleSolempLinha[]
  /** Planilha PME enviada da aba IMH de medicamentos (subconjunto de colunas para IMH). */
  imhMedicamentoLinhas?: ImhMedicamentoLinha[]
  /** Snapshot fiel da aba IMH da clínica (mesmas colunas/valores para Auditoria e IMH). */
  imhAbaLinhas?: ImhAbaLinha[]
  /** Linhas da aba Div. Material enviadas para Confecção de Solemp. */
  divMaterialLinhas?: import('@/utils/divMaterialForm').DivMaterialLinha[]
  /** Arquivos anexados no envio da planilha (visíveis na timeline). */
  anexos?: ArquivoAnexo[]
  /**
   * Comentário legado do envio da clínica.
   * Preferir `comentariosTimeline` (histórico cumulativo).
   */
  comentarioEnvio?: string
  /**
   * Comentários acumulados ao longo da timeline (clínica + setores).
   * Exibidos na aba lateral ao clicar em qualquer card.
   */
  comentariosTimeline?: PlanilhaComentarioTimeline[]
  /** Quem enviou a planilha (cadastro da clínica). */
  enviadoPorId?: string | null
  enviadoPorNome?: string | null
  enviadoEm: string
  /** ISO da devolução da planilha para um setor/origem */
  devolvidaEm?: string
  /** Destino da devolução (`SOLICITACAO` = clínica/medicamento) */
  devolvidaParaChave?: string
  recebidaEm?: string
  /** Planilha encaminhada pela Auditoria ao IMH */
  encaminhadaImhEm?: string
  /** Planilha recebida pela IMH */
  recebidaImhEm?: string
  /** Planilha recebida pela Confecção de Solemp (trilha Div. Material) */
  recebidaConfeccaoEm?: string
  /** Planilha recebida em Aguardando NE (cadeia Confecção) */
  recebidaRascunhoEm?: string
  /** Planilha recebida em Empenhado (cadeia Confecção) */
  recebidaEmpenhadoEm?: string
  /** Planilha arquivada pela IMH ao finalizar */
  arquivadaEm?: string
  /** IDs das linhas já conferidas pela Auditoria (checklist "Auditar"). */
  auditadasLinhaIds?: string[]
  /** IDs das linhas já conferidas pela IMH (checklist "Indenizar"). */
  indenizadasLinhaIds?: string[]
  /** ISO da última alteração dos checklists (resolve conflito entre estações). */
  checklistEm?: string
}

export interface ProcessoArquivado {
  id: string
  pedidoId: string
  pedidoNumero: string
  clinicaId: string
  clinicaNome: string
  etapaChave: string
  etapaNome: string
  arquivoNome: string
  concluidoEm: string
  concluidoPorUsuarioId: string
  concluidoPorNome: string
  observacao: string
  valor: number
  mensagemArquivamento: string
  /** Número do empenho (NE) informado ao enviar a planilha em Aguardando NE. */
  empenhoNumero?: string | null
  /** Número da nota fiscal informado em Aguardando NE. */
  notaFiscalNumero?: string | null
}

export interface TenantMeta {
  orgCode: string
  ownerEmail: string
  ownerUid: string
  createdAt: string
}

export interface AppData {
  usuarios: User[]
  clinicas: Clinica[]
  empresas: Empresa[]
  materiais: Material[]
  workflowEtapas: WorkflowEtapa[]
  pedidos: Pedido[]
  solemp: Solemp[]
  notasFiscais: NotaFiscal[]
  historico: HistoricoEvento[]
  /** Trilha auditável append-only dos PEDs (quem / o quê / quando). */
  auditoria?: PedidoAuditoriaEvento[]
  arquivos: ArquivoAnexo[]
  notificacoes: Notification[]
  reversoes: ReversaoTimeline[]
  credenciais: Record<string, CredencialUsuario>
  consumoPlanilha?: Record<string, ConsumoPlanilhaClinicaState>
  /** Planilhas livres (grade Excel) da página Planilhas da clínica */
  planilhasLivres?: Record<string, ClinicaPlanilhasLivresState>
  /** Catálogo interno de preços (sincronizado a partir de Planilhas → Medicamentos). */
  medicamentosPrecos?: import('@/utils/medicamentosPrecos').MedicamentoPrecoRow[]
  pedidoPlanilhaEnvio?: Record<string, PedidoPlanilhaEnvioState>
  /**
   * Índice dedicado de anexos por pedido (espelho de pedidoPlanilhaEnvio[*].anexos).
   * Evita perda quando um sync remoto sobrescreve o snapshot da planilha.
   */
  planilhaAnexosPorPedido?: Record<string, ArquivoAnexo[]>
  processosArquivados?: ProcessoArquivado[]
  /**
   * Timelines excluídas — impede sync antigo de ressuscitar pedido/planilha
   * (e com isso manter Pessoas atendidas / Procedimentos fantasmas).
   */
  pedidosExcluidosIds?: string[]
  /** Exclusões individuais definitivas e linhas liberadas para um novo envio. */
  pedidosExclusoes?: Record<string, { clinicaId: string | null; rowIds: string[] }>
  /** Mensagens do bate-papo entre setores (DM + grupo geral) */
  chatMensagens?: ChatMessage[]
  /** Metadados da organização (multi-tenant) */
  tenantMeta?: TenantMeta
  /**
   * Marcadores de exclusão/restauração global no Dashboard.
   * Quando presentes e ainda não aplicados no browser, o cliente substitui
   * o cache local (não mescla) — evita ressuscitar wipe ou manter vazio pós-restore.
   */
  systemWipeId?: string
  systemWipeAt?: string
  systemRestoreId?: string
  systemRestoreAt?: string
}

export type ChatThreadKind = 'grupo' | 'dm'

export interface ChatMessage {
  id: string
  /** `grupo` ou `dm:userIdA:userIdB` (ids em ordem alfabética) */
  threadId: string
  autorId: string
  autorNome: string
  autorPerfil: UserRole
  texto: string
  data: string
  /** IDs de usuários que já leram a mensagem */
  lidasPor: string[]
  /**
   * IDs de usuários que já receberam a mensagem no cliente
   * (online / sync) — estilo WhatsApp: 2 traços cinza.
   */
  recebidasPor?: string[]
  /** ISO da última edição (estilo WhatsApp: “editada”) */
  editadoEm?: string | null
  /** Apagada para todos — permanece o placeholder na conversa */
  apagadaParaTodos?: boolean
  /** IDs de usuários que apagaram “só para mim” */
  apagadaPara?: string[]
  /** ID da mensagem respondida (citação) */
  respostaAId?: string | null
}
