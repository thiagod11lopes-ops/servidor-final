/** Chave de comparação de NIP (só dígitos). */
export function normalizePacienteNipKey(raw: string): string {
  return raw.replace(/\D/g, '')
}
