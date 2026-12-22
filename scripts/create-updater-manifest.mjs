import { readFile, writeFile } from 'node:fs/promises'
import { basename, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const releaseTag = process.argv[2]
if (!releaseTag || !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(releaseTag)) {
  throw new Error('Pass the GitHub release tag, for example: npm run updater:manifest -- beta0.1.2')
}

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const packageInfo = JSON.parse(await readFile(join(projectRoot, 'package.json'), 'utf8'))
const tauriConfig = JSON.parse(await readFile(join(projectRoot, 'src-tauri', 'tauri.conf.json'), 'utf8'))
if (packageInfo.version !== tauriConfig.version) {
  throw new Error('package.json and tauri.conf.json must use the same release version.')
}
if (!/^\d+\.\d+\.\d+(?:-[0-9A-Za-z.-]+)?$/.test(tauriConfig.version)) {
  throw new Error('The app version must be semantic versioning before generating an updater manifest.')
}

const installerName = `TROJAN_${tauriConfig.version}_x64-setup.exe`
const nsisDirectory = join(projectRoot, 'src-tauri', 'target', 'release', 'bundle', 'nsis')
const installerPath = join(nsisDirectory, installerName)
const signaturePath = `${installerPath}.sig`
const signature = (await readFile(signaturePath, 'utf8')).trim()
if (!signature) {
  throw new Error(`The updater signature is empty: ${basename(signaturePath)}`)
}

const manifest = {
  version: tauriConfig.version,
  pub_date: new Date().toISOString(),
  notes: `See the TROJAN ${tauriConfig.version} release notes on GitHub.`,
  platforms: {
    'windows-x86_64': {
      signature,
      url: `https://github.com/TrojanCyberTool/TROJAN/releases/download/${encodeURIComponent(releaseTag)}/${encodeURIComponent(installerName)}`,
    },
  },
}

const manifestPath = join(nsisDirectory, 'latest.json')
await writeFile(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`, 'utf8')
console.log(`Created signed updater manifest: ${manifestPath}`)
