/** Assinatura barata (FNV-1a 32 bits + tamanho) para detectar mudança de conteúdo. Não é criptográfica. */
export function fastSignature(text: string): string {
  let hash = 2166136261
  for (let i = 0; i < text.length; i += 1) {
    hash ^= text.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return `${text.length}:${hash >>> 0}`
}

/** Assinatura do JSON de um valor (vazio quando não serializável). */
export function jsonSignature(value: unknown): string {
  try {
    return fastSignature(JSON.stringify(value))
  } catch {
    return ''
  }
}
