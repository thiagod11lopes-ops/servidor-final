import type {
  AppData,
  ImhAbaLinha,
  ImhMedicamentoLinha,
  Pedido,
  PedidoPlanilhaEnvioState,
} from '@/types'
import { DIV_MATERIAL_COLUNAS, type DivMaterialLinha } from '@/utils/divMaterialForm'

/**
 * Detecção de linhas de planilha já enviadas antes (mesma clínica).
 * Uma linha é "repetida" quando TODOS os campos da tabela são iguais (após normalização:
 * caixa, acentos, espaços, datas e números em formatos diferentes).
 */

export type PlanilhaTipoDuplicidade = 'IMH' | 'DIV_MATERIAL' | 'IMH_MEDICAMENTO'

export const PLANILHA_TIPO_LABEL: Record<PlanilhaTipoDuplicidade, string> = {
  IMH: 'IMH',
  DIV_MATERIAL: 'Div. Material',
  IMH_MEDICAMENTO: 'IMH Medicamento',
}

export interface OcorrenciaAnterior {
  pedidoId: string
  /** Número do PED. */
  pedidoNumero: string
  /** Em andamento / Concluído / Arquivado. */
  situacao: string
  /** Onde os dados estão agora (etapa atual ou arquivo). */
  local: string
  enviadoEm?: string
}

export interface LinhaRepetida {
  tipo: PlanilhaTipoDuplicidade
  rowId: string
  /** Principais colunas da linha (para o usuário reconhecer). */
  resumo: { rotulo: string; valor: string }[]
  ocorrencias: OcorrenciaAnterior[]
}

export interface BuscarDuplicidadeInput {
  data: AppData
  clinicaId: string
  /** Pedido que está sendo corrigido/reenviado: não conta como "já enviado". */
  ignorarPedidoId?: string | null
  imhAba?: ImhAbaLinha[]
  divMaterial?: DivMaterialLinha[]
  imhMedicamento?: ImhMedicamentoLinha[]
}

const IMH_CAMPOS: (keyof ImhAbaLinha)[] = [
  'data',
  'nip',
  'nomeUsuario',
  'vinculo',
  'descricao',
  'nipTitular',
  'valorUnit',
  'quantidade',
  'valorTotal',
  'pctIndenizar',
]

const DIV_CAMPOS: string[] = DIV_MATERIAL_COLUNAS.map((coluna) => String(coluna.key))

const IMH_MED_CAMPOS: (keyof ImhMedicamentoLinha)[] = [
  'data',
  'nip',
  'nome',
  'itemPme',
  'lote',
  'validade',
  'qtd',
  'valorUnitario',
  'total',
  'nipTitular',
  'postoGrad',
  'vinculo',
  'pctIndenizar',
  'valorIndenizar',
  'om',
  'unidadeFornecimento',
  'quantidadeAdquirida',
  'qtdFornecidaOse',
  'maneiraFornecimento',
]

const RESUMO_IMH: [keyof ImhAbaLinha, string][] = [
  ['data', 'Data'],
  ['nip', 'NIP'],
  ['nomeUsuario', 'Usuário'],
  ['descricao', 'Descrição'],
  ['valorTotal', 'Valor total'],
]
const RESUMO_DIV: [string, string][] = [
  ['dataProcedimento', 'Data'],
  ['nip', 'NIP'],
  ['nomePaciente', 'Paciente'],
  ['descricaoMaterial', 'Material'],
  ['valorTotal', 'Valor total'],
]
const RESUMO_IMH_MED: [keyof ImhMedicamentoLinha, string][] = [
  ['data', 'Data'],
  ['nip', 'NIP'],
  ['nome', 'Paciente'],
  ['itemPme', 'Item PME'],
  ['total', 'Total'],
]

/** Normaliza uma célula para comparação (datas, números, texto). */
export function normalizarCelula(valor: unknown): string {
  let texto = String(valor ?? '').trim()
  if (!texto) return ''

  // Data dd/mm/aaaa, dd-mm-aa, aaaa-mm-dd (com ou sem hora).
  const iso = texto.match(/^(\d{4})-(\d{2})-(\d{2})(?:[T\s].*)?$/)
  if (iso) return `${iso[1]}-${iso[2]}-${iso[3]}`
  const br = texto.match(/^(\d{1,2})[/.-](\d{1,2})[/.-](\d{2}|\d{4})$/)
  if (br) {
    const ano = br[3].length === 2 ? `20${br[3]}` : br[3]
    return `${ano}-${br[2].padStart(2, '0')}-${br[1].padStart(2, '0')}`
  }

  // Valores monetários / decimais: "R$ 1.234,50" == "1234,5" == "1234.50".
  const semMoeda = texto.replace(/^r\$\s*/i, '').replace(/\s+/g, '')
  if (/^-?(\d{1,3}(\.\d{3})+|\d+)(,\d+)$/.test(semMoeda)) {
    const numero = Number(semMoeda.replace(/\./g, '').replace(',', '.'))
    if (Number.isFinite(numero)) return String(numero)
  }
  if (/^-?\d+\.\d+$/.test(semMoeda)) {
    const numero = Number(semMoeda)
    if (Number.isFinite(numero)) return String(numero)
  }

  // Texto: sem acentos, minúsculo, espaços colapsados. (Inteiros como NIP ficam como estão.)
  texto = texto
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
  return texto
}

function assinatura(row: object, campos: string[]): string | null {
  const record = row as Record<string, unknown>
  const partes = campos.map((campo) => normalizarCelula(record[campo]))
  // Linha sem nenhum dado não é comparada.
  if (partes.every((parte) => parte === '')) return null
  return partes.join('\u241F')
}

function rowId(row: object): string {
  const id = (row as { id?: unknown }).id
  return typeof id === 'string' ? id : ''
}

function resumoDe(
  row: object,
  colunas: [string, string][],
): { rotulo: string; valor: string }[] {
  const record = row as Record<string, unknown>
  return colunas
    .map(([campo, rotulo]) => ({ rotulo, valor: String(record[campo] ?? '').trim() }))
    .filter((item) => item.valor)
}

function descreverPedido(data: AppData, pedido: Pedido): Omit<OcorrenciaAnterior, 'enviadoEm'> {
  const arquivado = (data.processosArquivados ?? []).find((a) => a.pedidoId === pedido.id)
  const etapaIds = pedido.etapasAtivasIds?.length
    ? pedido.etapasAtivasIds
    : pedido.etapaAtualId
      ? [pedido.etapaAtualId]
      : []
  const etapas = etapaIds
    .map((id) => data.workflowEtapas.find((etapa) => etapa.id === id)?.nome)
    .filter((nome): nome is string => Boolean(nome))

  if (arquivado) {
    const quando = arquivado.concluidoEm
      ? new Date(arquivado.concluidoEm).toLocaleDateString('pt-BR')
      : ''
    const partes = [
      arquivado.arquivoNome ? `arquivo "${arquivado.arquivoNome}"` : '',
      arquivado.etapaNome ? `etapa ${arquivado.etapaNome}` : '',
      quando ? `em ${quando}` : '',
      arquivado.empenhoNumero ? `NE ${arquivado.empenhoNumero}` : '',
    ].filter(Boolean)
    return {
      pedidoId: pedido.id,
      pedidoNumero: pedido.numero,
      situacao: 'Arquivado',
      local: `Processos arquivados${partes.length ? ` — ${partes.join(', ')}` : ''}`,
    }
  }
  if (pedido.concluido) {
    return {
      pedidoId: pedido.id,
      pedidoNumero: pedido.numero,
      situacao: 'Concluído',
      local: 'Concluído (sem registro de arquivamento)',
    }
  }
  return {
    pedidoId: pedido.id,
    pedidoNumero: pedido.numero,
    situacao: 'Em andamento',
    local: etapas.length ? `Etapa atual: ${etapas.join(' / ')}` : 'Em andamento na timeline',
  }
}

type LinhasAnteriores = { rowId: string; pedido: Pedido; envio: PedidoPlanilhaEnvioState }

function indexar<T extends object>(
  data: AppData,
  clinicaId: string,
  ignorarPedidoId: string | null | undefined,
  campos: string[],
  pegarLinhas: (envio: PedidoPlanilhaEnvioState) => T[] | undefined,
): Map<string, LinhasAnteriores[]> {
  const indice = new Map<string, LinhasAnteriores[]>()
  const envios = data.pedidoPlanilhaEnvio ?? {}
  for (const pedido of data.pedidos ?? []) {
    if (pedido.clinicaId !== clinicaId) continue
    if (ignorarPedidoId && pedido.id === ignorarPedidoId) continue
    const envio = envios[pedido.id]
    if (!envio) continue
    for (const linha of pegarLinhas(envio) ?? []) {
      const chave = assinatura(linha, campos)
      if (!chave) continue
      const lista = indice.get(chave) ?? []
      lista.push({ rowId: rowId(linha), pedido, envio })
      indice.set(chave, lista)
    }
  }
  return indice
}

function cruzar<T extends object>(
  data: AppData,
  tipo: PlanilhaTipoDuplicidade,
  linhasAtuais: T[] | undefined,
  campos: string[],
  resumoCampos: [string, string][],
  indice: Map<string, LinhasAnteriores[]>,
): LinhaRepetida[] {
  const repetidas: LinhaRepetida[] = []
  for (const linha of linhasAtuais ?? []) {
    const chave = assinatura(linha, campos)
    if (!chave) continue
    const idAtual = rowId(linha)
    const vistos = new Set<string>()
    const ocorrencias: OcorrenciaAnterior[] = []
    for (const anterior of indice.get(chave) ?? []) {
      // A mesma linha reenviada (ex.: devolvida e corrigida) não é duplicidade.
      if (idAtual && anterior.rowId === idAtual) continue
      if (vistos.has(anterior.pedido.id)) continue
      vistos.add(anterior.pedido.id)
      ocorrencias.push({
        ...descreverPedido(data, anterior.pedido),
        enviadoEm: anterior.envio.enviadoEm,
      })
    }
    if (ocorrencias.length === 0) continue
    repetidas.push({
      tipo,
      rowId: idAtual,
      resumo: resumoDe(linha, resumoCampos),
      ocorrencias,
    })
  }
  return repetidas
}

/** Cruza as linhas que serão enviadas com tudo o que a mesma clínica já enviou. */
export function buscarLinhasRepetidas(input: BuscarDuplicidadeInput): LinhaRepetida[] {
  const { data, clinicaId, ignorarPedidoId } = input
  const resultado: LinhaRepetida[] = []

  if (input.imhAba?.length) {
    const indice = indexar(data, clinicaId, ignorarPedidoId, IMH_CAMPOS, (e) => e.imhAbaLinhas)
    resultado.push(
      ...cruzar(
        data,
        'IMH',
        input.imhAba,
        IMH_CAMPOS,
        RESUMO_IMH as [string, string][],
        indice,
      ),
    )
  }
  if (input.divMaterial?.length) {
    const indice = indexar(data, clinicaId, ignorarPedidoId, DIV_CAMPOS, (e) => e.divMaterialLinhas)
    resultado.push(...cruzar(data, 'DIV_MATERIAL', input.divMaterial, DIV_CAMPOS, RESUMO_DIV, indice))
  }
  if (input.imhMedicamento?.length) {
    const indice = indexar(
      data,
      clinicaId,
      ignorarPedidoId,
      IMH_MED_CAMPOS,
      (e) => e.imhMedicamentoLinhas,
    )
    resultado.push(
      ...cruzar(
        data,
        'IMH_MEDICAMENTO',
        input.imhMedicamento,
        IMH_MED_CAMPOS,
        RESUMO_IMH_MED as [string, string][],
        indice,
      ),
    )
  }
  return resultado
}
