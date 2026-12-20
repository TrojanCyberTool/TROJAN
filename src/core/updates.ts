import packageInfo from '../../package.json'

export type AvailableUpdate = {
  version: string
  url: string
}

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
    return { version: payload.tag_name.replace(/^v/, ''), url: installerUrl.toString() }
  } finally {
    window.clearTimeout(timeout)
  }
}
