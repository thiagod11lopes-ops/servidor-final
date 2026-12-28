import { getSupabaseClient } from '@/supabase/client'
import { clinicaHnmdIdDoUsuario } from '@/utils/clinicaHnmdId'

const PERFIS_PORTAL = new Set(['CLINICA', 'MEDICAMENTO', 'EMPENHADO'])

/**
 * Clínica do login atual.
 * HNMD não tem linha em usuarios: o id sai do setor, igual ao envio da planilha.
 */
export async function clinicaIdDoLoginAtual(
  client: ReturnType<typeof getSupabaseClient>,
): Promise<string | null> {
  const { data: sessionData } = await client.auth.getSession()
  const user = sessionData.session?.user
  if (!user?.id) return null

  const { data: profile } = await client
    .from('profiles')
    .select('perfil, app_user_id')
    .eq('id', user.id)
    .maybeSingle()
  const perfil = String(profile?.perfil ?? '').toUpperCase()
  if (!PERFIS_PORTAL.has(perfil) || !profile?.app_user_id) return null

  const { data: usuario } = await client
    .from('usuarios')
    .select('data')
    .eq('id', profile.app_user_id)
    .maybeSingle()
  const cadastrada = String((usuario?.data as { clinicaId?: string } | null)?.clinicaId ?? '')
  if (cadastrada) return cadastrada

  const meta = (user.user_metadata ?? {}) as {
    setorNome?: string
    nome?: string
    codigo?: string
    funcoes?: string[]
  }
  return clinicaHnmdIdDoUsuario({
    setorNome: meta.setorNome,
    nome: meta.nome,
    login: meta.codigo,
    perfil,
    perfis: meta.funcoes,
  })
}
