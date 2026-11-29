import { useEffect } from 'react'
import { useAuth } from '@/contexts/AuthContext'
import { themePreferenceKey, useThemeMode } from '@/contexts/ThemeContext'

/**
 * Mantém o tema claro/escuro ligado ao usuário autenticado atual.
 * Cada usuário guarda a própria preferência neste computador.
 */
export function ThemeUserSync() {
  const { bindThemeUser } = useThemeMode()
  const { gestorUser, clinicaUser, ordenadorUser, financeiroUser, demoMode } = useAuth()

  useEffect(() => {
    const active =
      demoMode?.authUser ??
      gestorUser ??
      clinicaUser ??
      ordenadorUser ??
      financeiroUser ??
      null
    bindThemeUser(themePreferenceKey(active))
  }, [
    bindThemeUser,
    clinicaUser,
    demoMode?.authUser,
    financeiroUser,
    gestorUser,
    ordenadorUser,
  ])

  return null
}
