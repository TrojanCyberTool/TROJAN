import packageInfo from '../../package.json'
import { relaunch } from '@tauri-apps/plugin-process'
import { check } from '@tauri-apps/plugin-updater'
import { isNativeDesktop } from './monitoring'

type BrowserUpdate = {
  kind: 'browser'
  version: string
  url: string
}

type SignedUpdate = {
  kind: 'signed'
  version: string
  notes: string
  installAndRelaunch: (onProgress: (progress: string) => void) => Promise<void>
}

export type AvailableUpdate = BrowserUpdate | SignedUpdate

type GitHubRelease = {
  tag_name: string
  prerelease: boolean
  assets: { name: string; browser_download_url: string }[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function parseVersion(value: string): number[] | null {
  const match = /^(?:beta[-.]?)?v?(\d+)\.(\d+)(?:\.(\d+))?$/i.exec(value.trim())
  if (!match) return null
  return [Number(match[1]), Number(match[2]), Number(match[3] ?? 0)]
}

function isNewerVersion(candidate: string, current: string): boolean {
  const candidateParts = parseVersion(candidate)
  const currentParts = parseVersion(current)
  if (!candidateParts || !currentParts) return false
  for (let index = 0; index < candidateParts.length; index += 1) {
    if (candidateParts[index] !== currentParts[index]) {
      return candidateParts[index] > currentParts[index]
    }
  }
  return false
}

function isGitHubRelease(value: unknown): value is GitHubRelease {
  return isRecord(value)
    && typeof value.tag_name === 'string'
    && typeof value.prerelease === 'boolean'
    && Array.isArray(value.assets)
    && value.assets.every(asset => isRecord(asset)
      && typeof asset.name === 'string'
      && typeof asset.browser_download_url === 'string')
}

export async function checkForAvailableUpdate(): Promise<AvailableUpdate | null> {
  if (isNativeDesktop()) {
    const update = await check({ timeout: 8000 })
    if (!update) return null
    return {
      kind: 'signed',
      version: update.version,
      notes: update.body ?? '',
      installAndRelaunch: async onProgress => {
        let downloadedBytes = 0
        let totalBytes = 0
        await update.downloadAndInstall(event => {
          if (event.event === 'Started') {
            totalBytes = event.data.contentLength ?? 0
            onProgress(totalBytes > 0
              ? `Downloading update (${Math.ceil(totalBytes / (1024 * 1024))} MB)…`
              : 'Downloading update…')
          } else if (event.event === 'Progress') {
            downloadedBytes += event.data.chunkLength
            onProgress(totalBytes > 0
              ? `Downloading update (${Math.min(100, Math.round(downloadedBytes / totalBytes * 100))}%)…`
              : `Downloading update (${Math.ceil(downloadedBytes / (1024 * 1024))} MB)…`)
          } else {
            onProgress('Installing verified update and restarting…')
          }
        })
        await relaunch()
      },
    }
  }

  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), 8000)
  try {
    const response = await fetch('https://api.github.com/repos/TrojanCyberTool/TROJAN/releases/latest', {
      headers: { Accept: 'application/vnd.github+json' },
      signal: controller.signal,
    })
    if (!response.ok) {
      throw new Error(`GitHub returned HTTP ${response.status} while checking for updates.`)
    }
    const payload: unknown = await response.json()
    if (!isGitHubRelease(payload) || payload.prerelease) {
      throw new Error('GitHub returned invalid release information.')
    }
    if (!isNewerVersion(payload.tag_name, packageInfo.version)) return null

    const installer = payload.assets.find(asset => asset.name.endsWith('_x64-setup.exe'))
    if (!installer) {
      throw new Error(`Release ${payload.tag_name} does not include a Windows x64 installer.`)
    }
    const installerUrl = new URL(installer.browser_download_url)
    if (installerUrl.protocol !== 'https:' || installerUrl.hostname !== 'github.com') {
      throw new Error('The update installer link is not a trusted GitHub HTTPS URL.')
    }
    return { kind: 'browser', version: payload.tag_name.replace(/^v/, ''), url: installerUrl.toString() }
  } finally {
    window.clearTimeout(timeout)
  }
}
