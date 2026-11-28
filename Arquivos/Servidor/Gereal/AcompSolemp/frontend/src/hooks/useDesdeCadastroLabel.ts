import { useEffect, useMemo, useState } from 'react'
import { useSupabaseDataSource } from '@/config/dataSource'
import {
  formatGestorDesdeLabel,
  getProfileForCurrentUser,
  getTenantById,
} from '@/data/persistence/supabaseTenant'
import { getSupabaseClient } from '@/supabase/client'
import { shortClinicaDisplayName } from '@/utils/clinicaDisplayName'
import { gestorTituloPorNome } from '@/utils/nomeGenero'

export type DesdeCadastroInfo = {
  /** Ex.: "Gestor desde 27/11/2026" ou "Responsável desde 27/11/2026" */
  desdeLabel: string | null
  /** Nome do setor/clínica (usuários que não são gestor). */
  setorNome: string | null
}

/**
 * Linha da sidebar: "Gestor/Gestora desde dd/mm/aaaa" ou "Responsável desde dd/mm/aaaa",
 * e nome do setor para responsáveis.
 */
export function useDesdeCadastroLabel(options: {
  enabled: boolean
  isGestorRole: boolean
  displayName: string
}): DesdeCadastroInfo {
  const { enabled, isGestorRole, displayName } = options
  const isSupabase = useSupabaseDataSource()
  const [dateLabel, setDateLabel] = useState<string | null>(null)
  const [setorNome, setSetorNome] = useState<string | null>(null)

  useEffect(() => {
    let cancelled = false
    async function load() {
      if (!enabled || !isSupabase) {
        if (!cancelled) {
          setDateLabel(null)
          setSetorNome(null)
        }
        return
      }
      try {
        let raw: string | null = null
        let setor: string | null = null
        if (isGestorRole) {
          const profile = await getProfileForCurrentUser()
          if (profile?.tenant_id) {
            const tenant = await getTenantById(profile.tenant_id)
            raw = tenant?.gestor_since || tenant?.created_at || null
          }
        } else {
          const { data } = await getSupabaseClient().auth.getSession()
          const meta = data.session?.user?.user_metadata || {}
          const rawSetor =
            String(meta.setorNome || meta.setor_nome || meta.clinicaNome || '').trim() || null
          setor = rawSetor ? shortClinicaDisplayName(rawSetor) || rawSetor : null
          raw = data.session?.user?.created_at || null
          if (!raw) {
            const profile = await getProfileForCurrentUser()
            if (profile?.tenant_id) {
              const tenant = await getTenantById(profile.tenant_id)
              raw = tenant?.created_at || null
            }
          }
        }
        const label = formatGestorDesdeLabel(raw)
        if (!cancelled) {
          setDateLabel(label)
          setSetorNome(isGestorRole ? null : setor)
        }
      } catch {
        if (!cancelled) {
          setDateLabel(null)
          setSetorNome(null)
        }
      }
    }
    void load()
    return () => {
      cancelled = true
    }
  }, [enabled, isGestorRole, isSupabase])

  const desdeLabel = useMemo(() => {
    if (!dateLabel) return null
    const titulo = isGestorRole ? gestorTituloPorNome(displayName) : 'Responsável'
    return `${titulo} desde ${dateLabel}`
  }, [dateLabel, isGestorRole, displayName])

  return { desdeLabel, setorNome }
}
