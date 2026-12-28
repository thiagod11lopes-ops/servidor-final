import { zipSync, unzipSync, strToU8, strFromU8 } from 'fflate'
import type { AppData } from '@/types'
import { loadAppData, peekAppDataCache, saveAppData, notifyAppDataChanged } from '@/mocks/seed'
import { getTenantId, getStoredOrgCode } from '@/services/tenantService'
import { isCloudAppDataSync } from '@/config/dataSource'
import { APP_DATA_SEED_VERSION } from '@/data/persistence/types'
import { stripAnexoBase64FromAppData } from '@/data/persistence/appDataAnexoSanitize'

export const TENANT_BACKUP_FORMAT = 'acomp-tenant-backup-v1'
/** localStorage: data local (YYYY-MM-DD) do último backup obrigatório do gestor. */
export const GESTOR_BACKUP_DAY_KEY = 'acompopms:gestor-backup-done-day'

export interface TenantBackupManifest {
  format: typeof TENANT_BACKUP_FORMAT
  version: string
  exportedAt: string
  tenantId: string | null
  orgCode: string | null
}

function stampFileName(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  // "/" não é válido em nome de arquivo no Windows — usa DD-MM-AAAA
  return `Backup AcompOPMS ${p(d.getDate())}-${p(d.getMonth() + 1)}-${d.getFullYear()}.zip`
}

function yieldToUi(): Promise<void> {
  return new Promise((resolve) => {
    window.setTimeout(resolve, 0)
  })
}

/**
 * Monta AppData para backup.
 * Com sincronização na nuvem, relê o servidor para o ZIP incluir auditoria,
 * preços e consumo. Se a leitura falhar, usa o cache local.
 */
export async function collectTenantAppDataForBackup(): Promise<AppData> {
  if (isCloudAppDataSync()) {
    try {
      const { refreshAppDataFromCloud } = await import('@/data/persistence/supabaseSync')
      const remote = await refreshAppDataFromCloud()
      if (remote) return remote
    } catch (error) {
      console.warn('[AcompOPMS] backup: falha ao ler nuvem, usando cache local:', error)
    }
  }

  const cached = peekAppDataCache()
  if (cached) return cached
  return loadAppData()
}

export async function buildTenantBackupBlob(data?: AppData): Promise<{
  blob: Blob
  fileName: string
  manifest: TenantBackupManifest
}> {
  await yieldToUi()
  const raw = data ?? (await collectTenantAppDataForBackup())
  // Sem base64 inline: reduz tamanho/CPU e alinha com o restore (Storage paths).
  const appData = stripAnexoBase64FromAppData(raw)

  const manifest: TenantBackupManifest = {
    format: TENANT_BACKUP_FORMAT,
    version: APP_DATA_SEED_VERSION,
    exportedAt: new Date().toISOString(),
    tenantId: getTenantId(),
    orgCode: appData.tenantMeta?.orgCode ?? getStoredOrgCode(),
  }

  await yieldToUi()
  const encoder = new TextEncoder()
  const appdataBytes = encoder.encode(JSON.stringify(appData))
  await yieldToUi()
  // level 1: compressão leve e bem mais rápida que o padrão (6) em JSON grande
  const zipped = zipSync(
    {
      'manifest.json': strToU8(JSON.stringify(manifest)),
      'appdata.json': appdataBytes,
    },
    { level: 1 },
  )
  const blob = new Blob([zipped], { type: 'application/zip' })
  return { blob, fileName: stampFileName(), manifest }
}

function triggerBrowserDownload(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob)
  const anchor = document.createElement('a')
  anchor.href = url
  anchor.download = fileName
  anchor.rel = 'noopener'
  document.body.appendChild(anchor)
  anchor.click()
  anchor.remove()
  URL.revokeObjectURL(url)
}

function todayLocalIsoDate(): string {
  const d = new Date()
  const p = (n: number) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
}

/** Gera e baixa o ZIP na pasta Downloads do navegador. */
export async function downloadTenantBackup(): Promise<TenantBackupManifest> {
  const { blob, fileName, manifest } = await buildTenantBackupBlob()
  triggerBrowserDownload(blob, fileName)
  markGestorBackupDoneForToday()
  return manifest
}

export function markGestorBackupDoneForToday(): void {
  try {
    localStorage.setItem(GESTOR_BACKUP_DAY_KEY, todayLocalIsoDate())
  } catch {
    // private mode
  }
}

export function isGestorBackupDoneForToday(): boolean {
  try {
    return localStorage.getItem(GESTOR_BACKUP_DAY_KEY) === todayLocalIsoDate()
  } catch {
    return false
  }
}

function parseJsonBytes<T>(bytes: Uint8Array | undefined, label: string): T {
  if (!bytes || bytes.length === 0) {
    throw new Error(`Arquivo de backup inválido: falta ${label}.`)
  }
  try {
    return JSON.parse(strFromU8(bytes)) as T
  } catch {
    throw new Error(`Arquivo de backup inválido: ${label} não é JSON.`)
  }
}

/** Lê e valida um ZIP gerado por downloadTenantBackup. */
export async function parseTenantBackupFile(file: File): Promise<{
  manifest: TenantBackupManifest
  data: AppData
}> {
  const buffer = new Uint8Array(await file.arrayBuffer())
  let unzipped: Record<string, Uint8Array>
  try {
    unzipped = unzipSync(buffer)
  } catch {
    throw new Error('Não foi possível abrir o ZIP. Selecione um backup válido do AcompOPMS.')
  }

  const manifest = parseJsonBytes<TenantBackupManifest>(unzipped['manifest.json'], 'manifest.json')
  if (manifest.format !== TENANT_BACKUP_FORMAT) {
    throw new Error('Formato de backup não reconhecido.')
  }

  const data = parseJsonBytes<AppData>(unzipped['appdata.json'], 'appdata.json')
  if (!data || typeof data !== 'object' || !Array.isArray(data.pedidos)) {
    throw new Error('appdata.json inválido neste backup.')
  }

  return { manifest, data }
}

/**
 * Substitui os dados do tenant pelo backup e grava no servidor.
 * Anexos binários do Storage não vêm no ZIP — apenas metadados/paths.
 */
export async function restoreTenantBackup(data: AppData): Promise<void> {
  saveAppData(data)
  if (isCloudAppDataSync()) {
    const { flushSupabaseAppDataSync } = await import('@/data/persistence/supabaseSync')
    await flushSupabaseAppDataSync()
  }
  notifyAppDataChanged()
}
