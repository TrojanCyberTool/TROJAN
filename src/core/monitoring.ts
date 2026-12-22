import { invoke, isTauri } from '@tauri-apps/api/core'

export type LocalSystemHealth = {
  cpuUsagePercent: number
  memoryUsedBytes: number
  memoryTotalBytes: number
  diskUsedBytes: number
  diskTotalBytes: number
  processCount: number
  uptimeSeconds: number
  hostName: string
  osName: string
  sampledAtUnixMs: number
}

export type LocalMonitorState = {
  status: 'checking' | 'browser' | 'active' | 'unavailable'
  health: LocalSystemHealth | null
  history: LocalSystemHealth[]
  error: string | null
}

export function isNativeDesktop(): boolean {
  return isTauri()
}

function isLocalSystemHealth(value: unknown): value is LocalSystemHealth {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return typeof record.cpuUsagePercent === 'number'
    && Number.isFinite(record.cpuUsagePercent)
    && record.cpuUsagePercent >= 0
    && record.cpuUsagePercent <= 100
    && typeof record.memoryUsedBytes === 'number'
    && Number.isFinite(record.memoryUsedBytes)
    && record.memoryUsedBytes >= 0
    && typeof record.memoryTotalBytes === 'number'
    && Number.isFinite(record.memoryTotalBytes)
    && record.memoryTotalBytes > 0
    && typeof record.diskUsedBytes === 'number'
    && Number.isFinite(record.diskUsedBytes)
    && record.diskUsedBytes >= 0
    && typeof record.diskTotalBytes === 'number'
    && Number.isFinite(record.diskTotalBytes)
    && record.diskTotalBytes >= record.diskUsedBytes
    && typeof record.processCount === 'number'
    && Number.isInteger(record.processCount)
    && record.processCount >= 0
    && typeof record.uptimeSeconds === 'number'
    && Number.isFinite(record.uptimeSeconds)
    && record.uptimeSeconds >= 0
    && typeof record.hostName === 'string'
    && typeof record.osName === 'string'
    && typeof record.sampledAtUnixMs === 'number'
    && Number.isFinite(record.sampledAtUnixMs)
}

export async function readLocalSystemHealth(): Promise<LocalSystemHealth> {
  const result: unknown = await invoke('get_local_system_health')
  if (!isLocalSystemHealth(result)) {
    throw new Error('The native monitor returned an invalid health sample.')
  }
  return result
}
