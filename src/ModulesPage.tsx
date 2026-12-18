import { useEffect, useState, type ChangeEvent, type ReactNode } from 'react'
import {
  Activity, ArrowLeft, Code2, FileSearch, FolderGit2, Network, RefreshCw, Search, ShieldCheck,
} from 'lucide-react'
import { auditNpmDependencies, type DependencyAuditReport } from './core/dependencyAudit'
import {
  readLocalProcesses,
  readNetworkInterfaces,
  type LocalProcess,
  type NetworkInterface,
} from './core/desktopModules'
import { isNativeDesktop, type LocalMonitorState } from './core/monitoring'
import ScriptModulesPanel from './ScriptModulesPanel'

export type ModuleId = 'Script Modules' | 'System Monitor' | 'Process Explorer' | 'File Inspector' | 'Dependency Auditor' | 'Network Overview'

type ModuleDefinition = {
  id: ModuleId
  description: string
  icon: typeof Activity
  privacy: string
}

const modules: ModuleDefinition[] = [
  {
    id: 'Script Modules',
    description: 'Create or import local JavaScript and Python scripts. More languages can be added later.',
    icon: Code2,
    privacy: 'User-started only. Python runs with your Windows account permissions; JavaScript runs in a Web Worker.',
  },
  {
    id: 'System Monitor',
    description: 'Live CPU, memory, process count, and uptime.',
    icon: Activity,
    privacy: 'Reads local performance counters through the desktop shell.',
  },
  {
    id: 'Process Explorer',
    description: 'Browse local process names, CPU use, and memory use.',
    icon: Search,
    privacy: 'Read-only process metadata. No process actions are performed.',
  },
  {
    id: 'File Inspector',
    description: 'Inspect one selected file and calculate its SHA-256 hash.',
    icon: FileSearch,
    privacy: 'The selected file is read locally and is never uploaded.',
  },
  {
    id: 'Dependency Auditor',
    description: 'Review npm dependency declarations against a lockfile.',
    icon: FolderGit2,
    privacy: 'Offline manifest review only; no files are uploaded and no CVE claims are made.',
  },
  {
    id: 'Network Overview',
    description: 'View local network-interface byte counters.',
    icon: Network,
    privacy: 'Reads aggregate interface counters only; no packet capture or device discovery.',
  },
]

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  const units = ['KB', 'MB', 'GB', 'TB']
  let value = bytes / 1024
  let unitIndex = 0
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex += 1
  }
  return `${value.toFixed(1)} ${units[unitIndex]}`
}

function NativeRequirement() {
  return <div className="module-notice" role="status">
    <ShieldCheck/>
    <div><b>Desktop app required</b><span>Host process and network-interface data are available only in the TROJAN desktop app.</span></div>
  </div>
}

function ModuleTitle({ title, children }: { title: string; children?: ReactNode }) {
  return <header className="panel-title"><div><span>BUILT-IN TOOL</span><h2>{title}</h2></div>{children}</header>
}

function SystemMonitor({ monitor }: { monitor: LocalMonitorState }) {
  const health = monitor.status === 'active' ? monitor.health : null
  return <article className="panel module-tool-panel">
    <ModuleTitle title="Live system health"/>
    {health
      ? <div className="module-stat-grid">
        <div><span>CPU</span><b>{health.cpuUsagePercent.toFixed(1)}%</b></div>
        <div><span>Memory</span><b>{formatBytes(health.memoryUsedBytes)} / {formatBytes(health.memoryTotalBytes)}</b></div>
        <div><span>Processes</span><b>{health.processCount.toLocaleString()}</b></div>
        <div><span>Uptime</span><b>{Math.floor(health.uptimeSeconds / 3600)}h {Math.floor((health.uptimeSeconds % 3600) / 60)}m</b></div>
        <div><span>Host</span><b>{health.hostName}</b></div>
        <div><span>Operating system</span><b>{health.osName}</b></div>
      </div>
      : <p className="module-empty">{monitor.error ?? 'Waiting for the desktop monitor to provide its first sample.'}</p>}
  </article>
}

function ProcessExplorer() {
  const [processes, setProcesses] = useState<LocalProcess[]>([])
  const [query, setQuery] = useState('')
  const [loading, setLoading] = useState(isNativeDesktop())
  const [error, setError] = useState('')

  const refresh = async () => {
    setLoading(true)
    setError('')
    try {
      setProcesses(await readLocalProcesses())
    } catch (reason) {
      console.error('Could not read local processes.', reason)
      setError(reason instanceof Error ? reason.message : String(reason))
    }
    setLoading(false)
  }

  useEffect(() => {
    if (!isNativeDesktop()) return
    let active = true
    readLocalProcesses()
      .then(result => { if (active) setProcesses(result) })
      .catch(reason => {
        console.error('Could not read local processes.', reason)
        if (active) setError(reason instanceof Error ? reason.message : String(reason))
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  const filtered = processes.filter(process =>
    `${process.name} ${process.executable ?? ''} ${process.pid}`.toLowerCase().includes(query.toLowerCase()),
  )

  return <article className="panel module-tool-panel">
    <ModuleTitle title="Read-only processes">
      <button className="secondary-button" disabled={loading} onClick={() => void refresh()}><RefreshCw/>{loading ? 'Refreshing…' : 'Refresh'}</button>
    </ModuleTitle>
    {!isNativeDesktop() && <NativeRequirement/>}
    {error && <p className="module-error" role="alert">{error}</p>}
    {isNativeDesktop() && <label className="module-filter"><Search/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Filter by process or PID"/></label>}
    {isNativeDesktop() && <div className="module-table-wrap"><table className="module-table">
      <thead><tr><th>Process</th><th>PID</th><th>CPU</th><th>Memory</th></tr></thead>
      <tbody>{filtered.map(process => <tr key={process.pid}>
        <td><b>{process.name || process.executable || 'Unknown process'}</b><small>{process.executable ?? 'Executable name unavailable'}</small></td>
        <td>{process.pid}</td><td>{process.cpuUsagePercent.toFixed(1)}%</td><td>{formatBytes(process.memoryBytes)}</td>
      </tr>)}</tbody>
    </table>{!loading && filtered.length === 0 && !error && <p className="module-empty">No matching processes found.</p>}</div>}
    <p className="module-privacy">{isNativeDesktop() ? 'Showing up to 250 processes, ordered by memory use. Process data stays on this computer.' : 'No process data is read in the browser.'}</p>
  </article>
}

function FileInspector() {
  const [file, setFile] = useState<File | null>(null)
  const [hash, setHash] = useState('')
  const [error, setError] = useState('')
  const [loading, setLoading] = useState(false)

  const selectFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const selected = event.currentTarget.files?.[0] ?? null
    setFile(selected)
    setHash('')
    setError('')
    if (!selected) return
    if (selected.size > 100 * 1024 * 1024) {
      setError('Choose a file smaller than 100 MiB.')
      return
    }
    if (!globalThis.crypto?.subtle) {
      setError('SHA-256 is unavailable in this runtime.')
      return
    }

    setLoading(true)
    try {
      const digest = await crypto.subtle.digest('SHA-256', await selected.arrayBuffer())
      setHash(Array.from(new Uint8Array(digest), byte => byte.toString(16).padStart(2, '0')).join(''))
    } catch (reason) {
      console.error('Could not calculate the selected file hash.', reason)
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setLoading(false)
    }
  }

  return <article className="panel module-tool-panel">
    <ModuleTitle title="Local file inspection"/>
    <div className="module-file-picker"><label className="secondary-button">Choose a file<input type="file" onChange={event => void selectFile(event)}/></label><span>Maximum size: 100 MiB</span></div>
    {error && <p className="module-error" role="alert">{error}</p>}
    {file && !error && <div className="module-stat-grid">
      <div><span>File name</span><b>{file.name}</b></div>
      <div><span>Size</span><b>{formatBytes(file.size)}</b></div>
      <div><span>Type</span><b>{file.type || 'Not provided'}</b></div>
      <div><span>Last modified</span><b>{new Date(file.lastModified).toLocaleString()}</b></div>
      <div className="module-hash"><span>SHA-256</span><code>{loading ? 'Calculating…' : hash}</code></div>
    </div>}
    <p className="module-privacy">Only the file you choose is inspected. TROJAN reads it locally and does not upload or execute it.</p>
  </article>
}

function DependencyAuditor() {
  const [manifest, setManifest] = useState<File | null>(null)
  const [lockfile, setLockfile] = useState<File | null>(null)
  const [report, setReport] = useState<DependencyAuditReport | null>(null)
  const [error, setError] = useState('')
  const [checking, setChecking] = useState(false)

  const review = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!manifest) return
    setChecking(true)
    setError('')
    setReport(null)
    try {
      if (manifest.size > 2 * 1024 * 1024 || (lockfile && lockfile.size > 10 * 1024 * 1024)) {
        throw new Error('Choose a package.json smaller than 2 MiB and a lockfile smaller than 10 MiB.')
      }
      const report = auditNpmDependencies(
        await manifest.text(),
        lockfile ? await lockfile.text() : null,
      )
      setReport(report)
    } catch (reason) {
      console.error('Could not review the selected npm files.', reason)
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setChecking(false)
    }
  }

  return <article className="panel module-tool-panel">
    <ModuleTitle title="Offline npm dependency review"/>
    <form className="module-audit-form" onSubmit={event => void review(event)}>
      <label>package.json<input type="file" accept=".json,application/json" onChange={event => { setManifest(event.currentTarget.files?.[0] ?? null); setReport(null) }}/></label>
      <label>package-lock.json (optional)<input type="file" accept=".json,application/json" onChange={event => { setLockfile(event.currentTarget.files?.[0] ?? null); setReport(null) }}/></label>
      <button className="primary" type="submit" disabled={!manifest || checking}>{checking ? 'Reviewing…' : 'Review files'}</button>
    </form>
    {error && <p className="module-error" role="alert">{error}</p>}
    {report && <>
      <div className="module-stat-grid">
        <div><span>Project</span><b>{report.packageName}</b></div>
        <div><span>Production</span><b>{report.productionCount}</b></div>
        <div><span>Development</span><b>{report.developmentCount}</b></div>
        <div><span>Optional</span><b>{report.optionalCount}</b></div>
        <div><span>Lockfile packages</span><b>{report.lockfilePackageCount ?? 'Not provided'}</b></div>
      </div>
      {report.issues.length > 0
        ? <div className="module-audit-issues"><b>{report.issues.length} manifest/lockfile issue{report.issues.length === 1 ? '' : 's'}</b>{report.issues.map(issue => <p key={`${issue.packageName}-${issue.message}`}><code>{issue.packageName}</code> {issue.message}</p>)}</div>
        : <p className="module-empty">No manifest/lockfile mismatches found in the selected files.</p>}
      <div className="module-table-wrap"><table className="module-table">
        <thead><tr><th>Package</th><th>Declared</th><th>Locked version</th></tr></thead>
        <tbody>{report.dependencies.map(dependency => <tr key={dependency.name}>
          <td><b>{dependency.name}</b></td><td>{dependency.specifier}</td><td>{dependency.lockedVersion ?? '—'}</td>
        </tr>)}</tbody>
      </table></div>
    </>}
    <p className="module-privacy">Checks local declarations and lockfile consistency only. No package is downloaded or executed, and no vulnerability database is queried.</p>
  </article>
}

function NetworkOverview() {
  const [interfaces, setInterfaces] = useState<NetworkInterface[]>([])
  const [loading, setLoading] = useState(isNativeDesktop())
  const [error, setError] = useState('')

  const refresh = async () => {
    setLoading(true)
    setError('')
    try {
      setInterfaces(await readNetworkInterfaces())
    } catch (reason) {
      console.error('Could not read local network interface counters.', reason)
      setError(reason instanceof Error ? reason.message : String(reason))
    }
    setLoading(false)
  }

  useEffect(() => {
    if (!isNativeDesktop()) return
    let active = true
    readNetworkInterfaces()
      .then(result => { if (active) setInterfaces(result) })
      .catch(reason => {
        console.error('Could not read local network interface counters.', reason)
        if (active) setError(reason instanceof Error ? reason.message : String(reason))
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  return <article className="panel module-tool-panel">
    <ModuleTitle title="Local network interfaces">
      <button className="secondary-button" disabled={loading || !isNativeDesktop()} onClick={() => void refresh()}><RefreshCw/>{loading ? 'Refreshing…' : 'Refresh'}</button>
    </ModuleTitle>
    {!isNativeDesktop() && <NativeRequirement/>}
    {error && <p className="module-error" role="alert">{error}</p>}
    {isNativeDesktop() && (interfaces.length > 0
      ? <div className="module-table-wrap"><table className="module-table">
        <thead><tr><th>Interface</th><th>Received</th><th>Sent</th><th>Total received</th><th>Total sent</th></tr></thead>
        <tbody>{interfaces.map(item => <tr key={item.name}>
          <td><b>{item.name}</b></td><td>{formatBytes(item.receivedBytes)}</td><td>{formatBytes(item.transmittedBytes)}</td>
          <td>{formatBytes(item.totalReceivedBytes)}</td><td>{formatBytes(item.totalTransmittedBytes)}</td>
        </tr>)}</tbody>
      </table></div>
      : !loading && !error && <p className="module-empty">No network interfaces were returned by the operating system.</p>)}
    <p className="module-privacy">Aggregate operating-system interface counters only. No traffic contents are captured and no remote hosts are scanned.</p>
  </article>
}

export default function ModulesPage({ monitor, initialSelected }: { monitor: LocalMonitorState; initialSelected?: ModuleId }) {
  const [selected, setSelected] = useState<ModuleId | null>(initialSelected ?? null)
  const module = modules.find(item => item.id === selected)
  const Icon = module?.icon

  if (module && Icon) {
    return <>
      <button className="back-button" onClick={() => setSelected(null)}><ArrowLeft/> All modules</button>
      <div className="module-heading"><div className="module-heading-icon"><Icon/></div><div><p>{selected === 'Script Modules' ? 'USER-CREATED • LOCAL SCRIPTS' : 'BUILT-IN • LOCAL TOOL'}</p><h1>{module.id}</h1><span>{module.description}</span></div><em className="module-ready-state">{selected === 'Script Modules' ? 'JAVASCRIPT + PYTHON' : 'READY'}</em></div>
      <p className="module-privacy">{module.privacy}</p>
      <div className="module-detail">
        {selected === 'Script Modules' && <ScriptModulesPanel/>}
        {selected === 'System Monitor' && <SystemMonitor monitor={monitor}/>}
        {selected === 'Process Explorer' && <ProcessExplorer/>}
        {selected === 'File Inspector' && <FileInspector/>}
        {selected === 'Dependency Auditor' && <DependencyAuditor/>}
        {selected === 'Network Overview' && <NetworkOverview/>}
      </div>
    </>
  }

  return <>
    <div className="page-heading"><div><p>READY-TO-USE LOCAL TOOLS</p><h1>Modules</h1></div></div>
    <div className="module-intro"><b>Build your own modules, then use TROJAN’s built-in tools.</b><span>Import or write JavaScript and Python scripts. Scripts run only when you choose Run; review the permissions shown first.</span></div>
    <div className="module-library">{modules.map(({ id, description, icon: ModuleIcon, privacy }) =>
      <article className="module-library-card" key={id}>
        <div className="library-icon"><ModuleIcon/></div>
        <div><span>{id === 'Script Modules' ? 'USER-CREATED SCRIPTS' : 'BUILT-IN • READY'}</span><h2>{id}</h2><p>{description}</p><small>{privacy}</small></div>
        <button onClick={() => setSelected(id)}>{id === 'Script Modules' ? 'Manage scripts' : 'Open module'} <ArrowLeft/></button>
      </article>)}</div>
  </>
}
