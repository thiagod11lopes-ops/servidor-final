/** Remove acentos para comparação de nomes. */
function stripAccents(value: string): string {
  return value.normalize('NFD').replace(/\p{M}/gu, '')
}

const POSTO_PREFIX =
  /^(MN|SD|CB|3SG|2SG|1SG|SO|GM|2T|1T|CT|CC|CF|CMG|CA|VA|AE|ALTE)\b/i

/** Primeiro nome próprio (ignora posto/graduação no início). */
export function extractFirstGivenName(fullName: string): string {
  let s = String(fullName || '').trim()
  if (!s) return ''
  s = s.replace(POSTO_PREFIX, '').trim()
  const first = s.split(/\s+/).find(Boolean) || ''
  return first
}

/** Nomes masculinos que terminam em "a". */
const MASCULINE_ENDING_A = new Set(
  [
    'luca',
    'lucca',
    'nikita',
    'joshua',
    'mika',
    'sasha',
    'noa',
    'guia',
    'baptista',
    'batista',
  ].map((n) => stripAccents(n)),
)

/** Nomes femininos que não terminam em "a". */
const FEMININE_EXCEPTIONS = new Set(
  [
    'alice',
    'beatriz',
    'beatrix',
    'carmen',
    'conceicao',
    'denes',
    'denise',
    'doris',
    'ester',
    'esther',
    'helen',
    'helenice',
    'inez',
    'ines',
    'iris',
    'isabel',
    'isabelle',
    'isis',
    'ivone',
    'ivonete',
    'karen',
    'karin',
    'lauren',
    'leonor',
    'lis',
    'lourdes',
    'luzia',
    'mabel',
    'marlene',
    'mercedes',
    'michele',
    'michelle',
    'miriam',
    'myriam',
    'nadir',
    'natalie',
    'nicole',
    'noemi',
    'raquel',
    'rachel',
    'rosalind',
    'rosimere',
    'ruth',
    'sharon',
    'solange',
    'vany',
    'veneza',
    'yasmin',
    'iasmine',
  ].map((n) => stripAccents(n)),
)

export type NomeGenero = 'F' | 'M'

/**
 * Heurística de gênero pelo primeiro nome (PT-BR).
 * Padrão: termina em "a" → feminino; senão masculino, com listas de exceção.
 */
export function inferNomeGenero(fullName: string): NomeGenero {
  const first = extractFirstGivenName(fullName)
  if (!first) return 'M'
  const key = stripAccents(first).toLowerCase()
  if (!key) return 'M'
  if (FEMININE_EXCEPTIONS.has(key)) return 'F'
  if (key.endsWith('a')) {
    if (MASCULINE_ENDING_A.has(key)) return 'M'
    return 'F'
  }
  return 'M'
}

/** Rótulo "Gestor" / "Gestora" conforme o nome. */
export function gestorTituloPorNome(fullName: string): 'Gestor' | 'Gestora' {
  return inferNomeGenero(fullName) === 'F' ? 'Gestora' : 'Gestor'
}
