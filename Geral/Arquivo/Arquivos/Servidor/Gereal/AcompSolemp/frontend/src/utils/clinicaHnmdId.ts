import type { ClinicaEntidadeTipo } from '@/types/cadastroPerfis'

export function tipoEntidadeDoPerfil(
  perfil: string | null | undefined,
  perfis: readonly string[] | null | undefined = [],
): ClinicaEntidadeTipo {
  const all = [perfil, ...(perfis ?? [])].map((item) => String(item ?? '').toUpperCase())
  if (all.includes('MEDICAMENTO')) return 'medicamento'
  if (all.includes('EMPENHADO')) return 'empenhado'
  return 'clinica'
}

/** Mesmo id que o servidor deriva do setor HNMD. */
export function clinicaHnmdId(nomeEntidade: string, tipo: ClinicaEntidadeTipo): string {
  const prefix =
    tipo === 'medicamento' ? 'medicamento' : tipo === 'empenhado' ? 'empenhado' : 'clinica'
  const slug = nomeEntidade
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48)
  return `${prefix}-hnmd-${slug || 'setor'}`
}

export function clinicaHnmdIdDoUsuario(user: {
  setorNome?: string | null
  nome?: string | null
  login?: string | null
  perfil?: string | null
  perfis?: readonly string[] | null
}): string | null {
  const nome = String(user.setorNome || user.nome || user.login || '').trim()
  if (!nome) return null
  return clinicaHnmdId(nome, tipoEntidadeDoPerfil(user.perfil, user.perfis))
}
