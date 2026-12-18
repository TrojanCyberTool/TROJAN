import { invoke } from '@tauri-apps/api/core'

export type TaskbarApp = {
  pid: number
  name: string
  windowTitles: string[]
}

function isTaskbarApp(value: unknown): value is TaskbarApp {
  if (typeof value !== 'object' || value === null) return false
  const record = value as Record<string, unknown>
  return typeof record.pid === 'number'
    && Number.isInteger(record.pid)
    && record.pid > 0
    && typeof record.name === 'string'
    && Array.isArray(record.windowTitles)
    && record.windowTitles.every(title => typeof title === 'string')
}

export async function readTaskbarApps(): Promise<TaskbarApp[]> {
  const result: unknown = await invoke('get_taskbar_apps')
  if (!Array.isArray(result) || !result.every(isTaskbarApp)) {
    throw new Error('The native taskbar returned an invalid application list.')
  }
  return result
}

export async function requestGracefulAppClose(pid: number): Promise<void> {
  if (!Number.isInteger(pid) || pid <= 0) {
    throw new Error('A valid application process ID is required.')
  }
  await invoke('request_graceful_app_close', { pid })
}
