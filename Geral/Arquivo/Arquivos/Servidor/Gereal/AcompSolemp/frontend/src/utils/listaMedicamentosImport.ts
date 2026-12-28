import type { ListaMedicamentosFormData, ListaMedicamentosLinha } from '@/types'
import {
  arquivarHistoricoMedicamentos,
  registrarAjusteMedicamento,
  registrarCadastroMedicamento,
  registrarExclusaoMedicamento,
  type UsuarioRegistroEstoque,
} from '@/utils/listaMedicamentosHistorico'
import {
  createEmptyListaMedicamentosLinha,
  formatListaMedAvisoValidadeDias,
  formatListaMedNeb,
  formatListaMedNome,
  formatListaMedPreco,
  formatListaMedQtd,
  formatListaMedUf,
  formatListaMedLote,
  formatListaMedValidade,
  linhaListaMedicamentosHasContent,
  sortListaMedicamentosLinhas,
  withNormalizedListaMedicamentosLinha,
} from '@/utils/listaMedicamentosForm'
import {
  parseSpreadsheetSheetsFile,
  type SpreadsheetSheetImport,
} from '@/utils/consumoMaterialOds'

function norm(value: string): string {
  return value
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/\s+/g, ' ')
    .trim()
    .toUpperCase()
}

function cleanImportedText(value: string): string {
  return value
    .replace(/<text:s\b([^>]*)\/>/gi, (_all, attrs: string) => {
      const count = Number(attrs.match(/text:c="(\d+)"/i)?.[1] ?? '1')
      return ' '.repeat(Number.isFinite(count) && count > 0 ? Math.min(count, 40) : 1)
    })
    .replace(/<\/?text:[^>]+>/gi, ' ')
    .replace(/<\/?[a-z][^>]*>/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim()
}

function cell(rows: string[][], r: number, c: number): string {
  return cleanImportedText(String(rows[r]?.[c] ?? ''))
}

function normalizeImportValidade(raw: string): string {
  const trimmed = raw.trim()
  if (!trimmed) return ''
  const serial = parseFloat(trimmed.replace(',', '.'))
  if (Number.isFinite(serial) && serial > 30_000 && serial < 60_000) {
    const excelEpoch = Date.UTC(1899, 11, 30)
    const date = new Date(excelEpoch + Math.round(serial) * 86_400_000)
    const day = String(date.getUTCDate()).padStart(2, '0')
    const month = String(date.getUTCMonth() + 1).padStart(2, '0')
    const year = String(date.getUTCFullYear())
    return `${day}/${month}/${year}`
  }
  return formatListaMedValidade(trimmed)
}

function findHeaderRow(rows: string[][]): number {
  for (let r = 0; r < Math.min(rows.length, 40); r++) {
    const joined = (rows[r] ?? []).map((v) => norm(String(v ?? ''))).join('|')
    if (
      joined.includes('NEB') &&
      joined.includes('MEDICAMENTO') &&
      (joined.includes('PRECO') || joined.includes('REFERENCIA') || joined.includes('UF'))
    ) {
      return r
    }
  }
  return -1
}

function mapHeaderColumns(
  header: string[],
): Partial<Record<keyof ListaMedicamentosLinha, number>> {
  const map: Partial<Record<keyof ListaMedicamentosLinha, number>> = {}
  header.forEach((raw, index) => {
    const n = norm(raw)
    if (!n) return
    if (n === 'NEB') map.neb = index
    else if (n.includes('MEDICAMENTO')) map.medicamento = index
    else if (n === 'LOTE') map.lote = index
    else if (n.includes('VALIDADE')) map.validade = index
    else if (n === 'UF') map.uf = index
    else if (n === 'QTD' || n === 'QUANTIDADE') map.qtd = index
    else if (n.includes('ESTOQUE') && n.includes('BAIXO')) map.estoqueBaixo = index
    else if (
      (n.includes('AVISO') && n.includes('VALIDADE')) ||
      (n.includes('PROXIMO') && n.includes('VENC')) ||
      (n.includes('DIAS') && n.includes('VALIDADE'))
    ) {
      map.avisoValidadeDias = index
    }
    else if (n.includes('PRECO') || n.includes('REFERENCIA')) map.precoReferencia = index
  })
  return map
}

export function parseListaMedicamentosFromGrid(rows: string[][]): ListaMedicamentosFormData {
  const headerIndex = findHeaderRow(rows)
  if (headerIndex < 0) {
    return { linhas: [] }
  }

  const colMap = mapHeaderColumns(rows[headerIndex] ?? [])
  const linhas: ListaMedicamentosLinha[] = []

  for (let r = headerIndex + 1; r < rows.length; r++) {
    const nebRaw = colMap.neb !== undefined ? cell(rows, r, colMap.neb) : ''
    const medRaw = colMap.medicamento !== undefined ? cell(rows, r, colMap.medicamento) : ''
    if (!nebRaw.trim() && !medRaw.trim()) continue

    const linha = withNormalizedListaMedicamentosLinha({
      ...createEmptyListaMedicamentosLinha(),
      id: `lista-med-import-${Date.now()}-${linhas.length + 1}-${Math.random().toString(36).slice(2, 6)}`,
      neb: formatListaMedNeb(nebRaw),
      medicamento: formatListaMedNome(medRaw),
      lote: colMap.lote !== undefined ? formatListaMedLote(cell(rows, r, colMap.lote)) : '',
      validade:
        colMap.validade !== undefined
          ? normalizeImportValidade(cell(rows, r, colMap.validade))
          : '',
      uf: colMap.uf !== undefined ? formatListaMedUf(cell(rows, r, colMap.uf)) : '',
      qtd: colMap.qtd !== undefined ? formatListaMedQtd(cell(rows, r, colMap.qtd)) : '',
      estoqueBaixo:
        colMap.estoqueBaixo !== undefined
          ? formatListaMedQtd(cell(rows, r, colMap.estoqueBaixo))
          : '',
      avisoValidadeDias:
        colMap.avisoValidadeDias !== undefined
          ? formatListaMedAvisoValidadeDias(cell(rows, r, colMap.avisoValidadeDias))
          : '',
      precoReferencia:
        colMap.precoReferencia !== undefined
          ? formatListaMedPreco(cell(rows, r, colMap.precoReferencia))
          : '',
    })

    if (linhaListaMedicamentosHasContent(linha)) linhas.push(linha)
  }

  return { linhas }
}

export interface RegistroImportacaoMedicamentos {
  usuario: UsuarioRegistroEstoque | null
}

export function mergeListaMedicamentosImport(
  current: ListaMedicamentosFormData,
  imported: ListaMedicamentosFormData,
  registro?: RegistroImportacaoMedicamentos,
): ListaMedicamentosFormData {
  const existingKeys = new Set(
    current.linhas.map((l) => `${norm(l.neb)}|${norm(l.medicamento)}`),
  )
  const novos = imported.linhas.filter((l) => {
    const key = `${norm(l.neb)}|${norm(l.medicamento)}`
    if (existingKeys.has(key)) return false
    existingKeys.add(key)
    return true
  })

  return {
    ...current,
    linhas: sortListaMedicamentosLinhas([
      ...current.linhas,
      ...(registro
        ? novos.map((linha) => registrarCadastroMedicamento(linha, 'importacao', registro.usuario))
        : novos),
    ]),
  }
}

/** Substitui as linhas pelas do arquivo, preservando histórico e estoque necessário. */
export function substituirListaMedicamentosImport(
  current: ListaMedicamentosFormData,
  imported: ListaMedicamentosFormData,
  registro?: RegistroImportacaoMedicamentos,
): ListaMedicamentosFormData {
  const chave = (linha: ListaMedicamentosLinha) => {
    const nome = norm(linha.medicamento)
    return nome ? `nome:${nome}` : `neb:${norm(linha.neb)}`
  }

  const anteriores = new Map<string, ListaMedicamentosLinha[]>()
  for (const linha of current.linhas) {
    const key = chave(linha)
    const grupo = anteriores.get(key)
    if (grupo) grupo.push(linha)
    else anteriores.set(key, [linha])
  }

  const linhas = imported.linhas.map((linha) => ({ ...linha }))
  const usados = new Set<ListaMedicamentosLinha>()
  const correspondentes = new Set<number>()
  const anterioresPorIndice = new Map<number, ListaMedicamentosLinha>()

  const vincular = (index: number, anterior: ListaMedicamentosLinha) => {
    usados.add(anterior)
    correspondentes.add(index)
    anterioresPorIndice.set(index, anterior)
    linhas[index] = {
      ...linhas[index],
      id: anterior.id,
      estoqueNecessario: anterior.estoqueNecessario || '',
      ...(anterior.movimentacoes ? { movimentacoes: [...anterior.movimentacoes] } : {}),
    }
  }

  const criterios: Array<(a: ListaMedicamentosLinha, b: ListaMedicamentosLinha) => boolean> = [
    (a, b) =>
      norm(a.lote) === norm(b.lote) &&
      norm(a.neb) === norm(b.neb) &&
      norm(a.validade) === norm(b.validade),
    (a, b) => norm(a.lote) === norm(b.lote) && norm(a.neb) === norm(b.neb),
    (a, b) => norm(a.lote) === norm(b.lote),
  ]

  for (const criterio of criterios) {
    linhas.forEach((linha, index) => {
      if (correspondentes.has(index)) return
      const anterior = anteriores
        .get(chave(linha))
        ?.find((item) => !usados.has(item) && criterio(item, linha))
      if (anterior) vincular(index, anterior)
    })
  }

  const primeiroIndice = new Map<string, number>()
  linhas.forEach((linha, index) => {
    const key = chave(linha)
    if (!primeiroIndice.has(key)) primeiroIndice.set(key, index)
    if (!linha.estoqueNecessario) {
      const necessario =
        anteriores.get(key)?.find((item) => item.estoqueNecessario?.trim())?.estoqueNecessario ?? ''
      linhas[index] = { ...linha, estoqueNecessario: necessario }
    }
  })

  const removidas: ListaMedicamentosLinha[] = []
  // Mantém o histórico do mesmo medicamento quando o lote mudou ou há linhas repetidas.
  for (const anterior of current.linhas) {
    if (usados.has(anterior)) continue
    const comExclusao = registro
      ? registrarExclusaoMedicamento(anterior, 'exclusao_importacao', registro.usuario)
      : anterior
    const key = chave(anterior)
    const mesmoLote = linhas.findIndex(
      (linha) => chave(linha) === key && norm(linha.lote) === norm(anterior.lote),
    )
    const destino = mesmoLote >= 0 ? mesmoLote : primeiroIndice.get(key)
    if (destino === undefined) {
      removidas.push(comExclusao)
      continue
    }
    if (registro) {
      // Guarda a remoção do lote separadamente para não alterar os cálculos do lote mantido.
      removidas.push({
        ...comExclusao,
        movimentacoes: comExclusao.movimentacoes!.slice(-1),
      })
    }
    if (!anterior.movimentacoes?.length) continue
    const alvo = linhas[destino]
    const transferidas = anterior.movimentacoes.map((mov) => ({
      ...mov,
      dadosHistoricos: mov.dadosHistoricos ?? {
        neb: anterior.neb,
        medicamento: anterior.medicamento,
        lote: anterior.lote,
        validade: anterior.validade,
        uf: anterior.uf,
      },
    }))
    linhas[destino] = {
      ...alvo,
      movimentacoes: [...(alvo.movimentacoes ?? []), ...transferidas],
    }
  }

  const resultado = registro
    ? linhas.map((linha, index) => {
        const anterior = anterioresPorIndice.get(index)
        if (anterior) {
          return registrarAjusteMedicamento(
            anterior,
            linha,
            registro.usuario,
            'Substituição por importação de planilha',
          )
        }
        return registrarCadastroMedicamento(linha, 'importacao', registro.usuario)
      })
    : linhas

  const historicoExcluidos = arquivarHistoricoMedicamentos(current.historicoExcluidos, removidas)
  return {
    ...current,
    linhas: sortListaMedicamentosLinhas(resultado),
    ...(historicoExcluidos ? { historicoExcluidos } : {}),
  }
}

function sheetHasContent(sheet: SpreadsheetSheetImport): boolean {
  return sheet.rows.some((row) => row.some((cellValue) => String(cellValue ?? '').trim()))
}

export async function loadListaMedicamentosSheetsFromFile(
  file: File,
): Promise<SpreadsheetSheetImport[]> {
  return (await parseSpreadsheetSheetsFile(file)).filter(sheetHasContent)
}

/** Índice sugerido da aba com NEB/Medicamento (ou -1). */
export function findListaMedicamentosSheetIndex(sheets: SpreadsheetSheetImport[]): number {
  const byHeader = sheets.findIndex((s) => findHeaderRow(s.rows) >= 0)
  if (byHeader >= 0) return byHeader
  const byName = sheets.findIndex((s) => {
    const n = norm(s.nome)
    return n.includes('PLANILHA1') || n.includes('MEDICAMENTO') || n.includes('PRECO')
  })
  return byName
}
