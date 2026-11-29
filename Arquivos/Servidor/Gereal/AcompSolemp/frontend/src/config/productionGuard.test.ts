import { afterEach, describe, expect, it, vi } from 'vitest'

describe('productionGuard', () => {
  afterEach(() => {
    vi.unstubAllEnvs()
    vi.resetModules()
  })

  it('em PROD sem supabase retorna block', async () => {
    vi.stubEnv('PROD', true)
    vi.stubEnv('DEV', false)
    vi.stubEnv('VITE_DATA_SOURCE', 'local')
    vi.stubEnv('VITE_SUPABASE_URL', '')
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '')
    vi.stubEnv('VITE_ALLOW_LOCAL_DATASOURCE', '')

    const { evaluateDataSourceGuard } = await import('@/config/productionGuard')
    const result = evaluateDataSourceGuard()
    expect(result.level).toBe('block')
  })

  it('override VITE_ALLOW_LOCAL_DATASOURCE evita block em PROD', async () => {
    vi.stubEnv('PROD', true)
    vi.stubEnv('DEV', false)
    vi.stubEnv('VITE_DATA_SOURCE', 'local')
    vi.stubEnv('VITE_SUPABASE_URL', '')
    vi.stubEnv('VITE_SUPABASE_ANON_KEY', '')
    vi.stubEnv('VITE_ALLOW_LOCAL_DATASOURCE', 'true')

    const { evaluateDataSourceGuard, isRealDeploymentEnvironment } = await import(
      '@/config/productionGuard'
    )
    expect(isRealDeploymentEnvironment()).toBe(false)
    const result = evaluateDataSourceGuard()
    expect(result.level).toBe('warn')
  })
})
