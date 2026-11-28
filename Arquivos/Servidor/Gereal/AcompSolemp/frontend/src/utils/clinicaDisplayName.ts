/**
 * Nome curto da clínica para UI (bate-papo / sidebar).
 * Ex.: "Clínica de Nefrologia" → "Nefrologia"
 */
export function shortClinicaDisplayName(raw: string | null | undefined): string {
  let name = String(raw || '').trim()
  if (!name) return ''
  name = name.replace(/^cl[ií]nica\s+de\s+/i, '')
  name = name.replace(/^cl[ií]nica\s+/i, '')
  return name.trim() || String(raw || '').trim()
}
