import type { AppData } from '@/types'
import { stripAnexoBase64FromAppData } from '@/data/persistence/appDataAnexoSanitize'

export const APP_DATA_SEED_VERSION = 'v15'

export interface AppDataSnapshot {
  version: string
  /** JSON do payload. Em snapshots vindos do servidor é calculado só se alguém ler (ver `payloadObject`). */
  payload: string
  updatedAt: string
  /** Payload já como objeto (resposta jsonb do Supabase): evita serializar para parsear de novo. */
  payloadObject?: AppData
}

/**
 * Snapshot a partir de um payload que pode já ser objeto. Para objeto, `payload` (string) é um
 * getter preguiçoso — o caminho normal usa `payloadObject` e nunca paga a serialização.
 */
export function createAppDataSnapshot(
  version: string,
  payload: unknown,
  updatedAt: string,
): AppDataSnapshot {
  if (typeof payload === 'string') return { version, payload, updatedAt }
  const snapshot = { version, updatedAt, payloadObject: payload as AppData } as AppDataSnapshot
  let cached: string | undefined
  Object.defineProperty(snapshot, 'payload', {
    enumerable: true,
    get: () => (cached ??= JSON.stringify(payload)),
  })
  return snapshot
}

export interface AppDataPersistence {
  /** Lê snapshot remoto; null se inexistente */
  load(): Promise<AppDataSnapshot | null>
  /** Persiste snapshot remoto */
  save(data: AppData, version: string): Promise<void>
}

export function serializeAppData(data: AppData, version: string): AppDataSnapshot {
  return {
    version,
    payload: JSON.stringify(data),
    updatedAt: new Date().toISOString(),
  }
}

export function deserializeAppData(snapshot: AppDataSnapshot): AppData {
  const data =
    snapshot.payloadObject && typeof snapshot.payloadObject === 'object'
      ? snapshot.payloadObject
      : (JSON.parse(snapshot.payload) as AppData)
  // Fase 1: não reintroduzir base64 do snapshot cloud na memória.
  return stripAnexoBase64FromAppData(data)
}
