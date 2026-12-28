import { env, isSupabaseConfigured } from '@/config/env'
import {
  getActiveDataSourceLabel,
  isDemoDataSession,
  useSupabaseDataSource,
} from '@/config/dataSource'

/**
 * Escape hatch só para engenharia (ex.: testes E2E locais em build).
 * Nunca use em servidor com dados reais.
 */
function allowLocalDataSourceOverride(): boolean {
  return String(import.meta.env.VITE_ALLOW_LOCAL_DATASOURCE || '').trim() === 'true'
}

/**
 * Ambiente que deve operar só com Supabase (produção ou acesso "de verdade" na rede).
 * - Build de produção (Vite PROD)
 * - Ou host que não é loopback (IP/alias da LAN)
 * Loopback em DEV continua podendo usar IndexedDB local para desenvolvimento.
 */
export function isRealDeploymentEnvironment(): boolean {
  if (allowLocalDataSourceOverride()) return false
  if (import.meta.env.PROD) return true
  if (typeof window === 'undefined') return false
  const host = window.location.hostname
  const loopback =
    host === 'localhost' || host === '127.0.0.1' || host === '[::1]'
  return !loopback
}

export type DataSourceGuardResult =
  | { level: 'ok' }
  | { level: 'block'; title: string; message: string; details: string[] }
  | { level: 'warn'; title: string; message: string; kind: 'local-dev' | 'demo' }

/** Avalia se o dataSource atual é aceitável neste host/build. */
export function evaluateDataSourceGuard(): DataSourceGuardResult {
  const cloudOk = useSupabaseDataSource()
  const label = getActiveDataSourceLabel()

  if (cloudOk) {
    if (isDemoDataSession()) {
      return {
        level: 'warn',
        kind: 'demo',
        title: 'Modo demonstração',
        message:
          'Você está na Timeline de demonstração. Os dados são fictícios e isolados — não use para operação real.',
      }
    }
    return { level: 'ok' }
  }

  const details = [
    `dataSource: ${env.dataSource}`,
    `Supabase URL: ${env.supabase.url ? 'definida' : 'ausente'}`,
    `Supabase anon key: ${env.supabase.anonKey ? 'definida' : 'ausente'}`,
    `Fonte ativa: ${label}`,
    `Build: ${import.meta.env.PROD ? 'produção' : 'desenvolvimento'}`,
  ]

  if (isRealDeploymentEnvironment()) {
    const misconfigured =
      env.dataSource === 'supabase' && !isSupabaseConfigured()
    return {
      level: 'block',
      title: misconfigured
        ? 'Servidor sem Supabase configurado'
        : 'Modo local não permitido neste ambiente',
      message: misconfigured
        ? 'O sistema está em ambiente real, mas a URL/chave do Supabase não foram carregadas. Corrija o server-config do servidor e reinicie.'
        : 'Modo local/IndexedDB é apenas para desenvolvimento. Em ambiente real o dataSource deve ser Supabase com Auth configurado.',
      details,
    }
  }

  // DEV em localhost — avisa, não bloqueia (fluxo de engenharia).
  return {
    level: 'warn',
    kind: 'local-dev',
    title: 'Modo local (não produtivo)',
    message:
      'Este navegador está em modo IndexedDB local, sem Supabase. Não use com dados reais de produção. Configure o servidor (dataSource=supabase) para operação.',
  }
}
