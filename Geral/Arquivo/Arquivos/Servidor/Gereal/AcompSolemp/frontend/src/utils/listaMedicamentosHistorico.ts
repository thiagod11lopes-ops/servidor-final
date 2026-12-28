import type {
  ListaMedicamentoHistoricoExcluido,
  ListaMedicamentoMovimentacao,
  ListaMedicamentosLinha,
} from '@/types'
import { parseListaMedQtdNumber } from '@/utils/listaMedicamentosStatus'

export function arquivarHistoricoMedicamentos(
  atual: ListaMedicamentoHistoricoExcluido[] | undefined,
  removidas: ListaMedicamentosLinha[],
): ListaMedicamentoHistoricoExcluido[] | undefined {
  const novos: ListaMedicamentoHistoricoExcluido[] = []
  for (const linha of removidas) {
    if (!linha.movimentacoes?.length) continue
    novos.push({
      id: linha.id,
      neb: linha.neb ?? '',
      medicamento: linha.medicamento ?? '',
      lote: linha.lote ?? '',
      validade: linha.validade ?? '',
      uf: linha.uf ?? '',
      movimentacoes: [...linha.movimentacoes],
    })
  }
  return novos.length ? [...(atual ?? []), ...novos] : atual
}
export interface UsuarioRegistroEstoque {
  id?: string | null
  nome?: string | null
}

function formatar(n: number): string {
  const arredondado = Math.round(n * 1000) / 1000
  return Number.isInteger(arredondado) ? String(arredondado) : String(arredondado).replace('.', ',')
}

function criarRegistro(
  linha: ListaMedicamentosLinha,
  tipo: 'entrada' | 'saida',
  quantidade: number,
  antes: number,
  depois: number,
  origemTipo: 'cadastro' | 'importacao' | 'ajuste' | 'exclusao' | 'exclusao_importacao',
  origemDestino: string,
  usuario: UsuarioRegistroEstoque | null,
): ListaMedicamentosLinha {
  const agora = new Date()
  const data = `${String(agora.getDate()).padStart(2, '0')}/${String(agora.getMonth() + 1).padStart(2, '0')}/${agora.getFullYear()}`
  const mov: ListaMedicamentoMovimentacao = {
    id: `lista-med-mov-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
    tipo,
    qtd: formatar(quantidade),
    data,
    origemDestino,
    responsavel: usuario?.nome?.trim() || 'Usuário',
    usuarioId: usuario?.id ?? null,
    ...(usuario ? { usuarioNome: usuario.nome?.trim() || 'Usuário' } : {}),
    origemTipo,
    estoqueAntes: formatar(antes),
    estoqueDepois: formatar(depois),
    createdAt: agora.toISOString(),
  }
  return { ...linha, movimentacoes: [...(linha.movimentacoes ?? []), mov] }
}

export function registrarCadastroMedicamento(
  linha: ListaMedicamentosLinha,
  origem: 'cadastro' | 'importacao',
  usuario: UsuarioRegistroEstoque | null,
): ListaMedicamentosLinha {
  const qtd = parseListaMedQtdNumber(linha.qtd ?? '')
  return criarRegistro(
    linha,
    qtd < 0 ? 'saida' : 'entrada',
    Math.abs(qtd),
    0,
    qtd,
    origem,
    origem === 'importacao' ? 'Importação de planilha' : 'Cadastro de medicamento',
    usuario,
  )
}

export function registrarAjusteMedicamento(
  anterior: ListaMedicamentosLinha,
  atual: ListaMedicamentosLinha,
  usuario: UsuarioRegistroEstoque | null,
  origemDestino = 'Edição do medicamento',
  motivoAjuste?: string,
): ListaMedicamentosLinha {
  const antes = parseListaMedQtdNumber(anterior.qtd ?? '')
  const depois = parseListaMedQtdNumber(atual.qtd ?? '')
  const diferenca = Math.round((depois - antes) * 1000) / 1000
  if (diferenca === 0) return atual
  const registrado = criarRegistro(
    atual,
    diferenca > 0 ? 'entrada' : 'saida',
    Math.abs(diferenca),
    antes,
    depois,
    'ajuste',
    origemDestino,
    usuario,
  )
  const motivo = motivoAjuste?.trim()
  if (!motivo) return registrado
  const movimentacoes = [...(registrado.movimentacoes ?? [])]
  const ultimo = movimentacoes.length - 1
  movimentacoes[ultimo] = { ...movimentacoes[ultimo], motivoAjuste: motivo }
  return { ...registrado, movimentacoes }
}

export function quantidadeMedicamentoAlterada(
  anterior: ListaMedicamentosLinha,
  atual: Pick<ListaMedicamentosLinha, 'qtd'>,
): boolean {
  const antes = parseListaMedQtdNumber(anterior.qtd ?? '')
  const depois = parseListaMedQtdNumber(atual.qtd ?? '')
  return Math.round((depois - antes) * 1000) / 1000 !== 0
}

export function registrarExclusaoMedicamento(
  linha: ListaMedicamentosLinha,
  origem: 'exclusao' | 'exclusao_importacao',
  usuario: UsuarioRegistroEstoque | null,
): ListaMedicamentosLinha {
  const antes = parseListaMedQtdNumber(linha.qtd ?? '')
  return criarRegistro(
    linha,
    antes < 0 ? 'entrada' : 'saida',
    Math.abs(antes),
    antes,
    0,
    origem,
    origem === 'exclusao_importacao'
      ? 'Removido por importação com substituição'
      : 'Exclusão do medicamento',
    usuario,
  )
}
