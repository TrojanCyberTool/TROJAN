import { lazy, Suspense, useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react'
import {
  Activity, AppWindow, Bell, ChevronDown, ChevronRight, CircleGauge, Fingerprint, FolderGit2, LayoutDashboard, Menu, Network,
  Pin, Radio, Search, Settings, ShieldCheck, SlidersHorizontal, Terminal, X,
  type LucideIcon,
} from 'lucide-react'
import { Area, AreaChart, CartesianGrid, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { isNativeDesktop, readLocalSystemHealth, type LocalMonitorState } from './core/monitoring'
import { listSavedProjects, type SavedProject } from './core/desktopModules'
import { applyTheme, loadTheme, themePresets, type TrojanTheme } from './core/theme'
import { checkForAvailableUpdate, type AvailableUpdate } from './core/updates'
import AIWorkbenchPage from './AIWorkbenchPage'
import APIPlaygroundPage from './APIPlaygroundPage'
import CodePlaygroundPage from './CodePlaygroundPage'
import DatabaseStudioPage from './DatabaseStudioPage'
import JSONStudioPage from './JSONStudioPage'
import ModulesPage from './ModulesPage'
import ProjectsPage from './ProjectsPage'
import TaskbarPage from './TaskbarPage'
import TerminalPage from './TerminalPage'
import GitStudioPage from './GitStudioPage'
import KaliToolsPage from './KaliToolsPage'
import TorBrowserPage from './TorBrowserPage'
import './App.css'

type Page =
  | 'Overview' | 'Taskbar' | 'Terminal' | 'Global Search'
  | 'UnfilteredAI' | 'Automation' | 'Knowledge Base'
  | 'Code Playground' | 'API Playground' | 'Database Studio' | 'Git Studio'
  | 'JSON Studio' | 'Regex Lab' | 'Encoder Lab' | 'Diff Viewer'
  | 'System Monitor' | 'Process Explorer' | 'Network Tools' | 'File Explorer'
  | 'Phishing Detector'
  | 'Kali Tools' | 'Tor Browser'
  | 'My Modules' | 'Module Marketplace' | 'Module Builder'
  | 'Modules' | 'Projects' | 'Integrations' | 'Reports' | 'Activity Logs' | 'Settings'

const navigationSections: { title: string; items: { label: Page; icon: LucideIcon; status?: 'available' | 'unavailable' }[] }[] = [
  { title: 'COMMAND', items: [
    { label: 'Overview', icon: LayoutDashboard },
    { label: 'Taskbar', icon: AppWindow },
    { label: 'Terminal', icon: Terminal },
    { label: 'Global Search', icon: Search },
  ] },
  { title: 'INTELLIGENCE', items: [
    { label: 'UnfilteredAI', icon: Fingerprint },
    { label: 'Automation', icon: Activity, status: 'unavailable' },
    { label: 'Knowledge Base', icon: FolderGit2, status: 'unavailable' },
  ] },
  { title: 'DEVELOPMENT', items: [
    { label: 'Code Playground', icon: Terminal },
    { label: 'API Playground', icon: Network },
    { label: 'Database Studio', icon: CircleGauge },
    { label: 'Git Studio', icon: FolderGit2 },
  ] },
  { title: 'UTILITIES', items: [
    { label: 'JSON Studio', icon: FolderGit2 },
    { label: 'Regex Lab', icon: Search, status: 'unavailable' },
    { label: 'Encoder Lab', icon: ShieldCheck, status: 'unavailable' },
    { label: 'Diff Viewer', icon: FolderGit2, status: 'unavailable' },
  ] },
  { title: 'SYSTEM', items: [
    { label: 'System Monitor', icon: Activity },
    { label: 'Process Explorer', icon: Fingerprint },
    { label: 'Network Tools', icon: Network },
    { label: 'File Explorer', icon: FolderGit2, status: 'unavailable' },
  ] },
  { title: 'NETWORK & SECURITY', items: [
    { label: 'Phishing Detector', icon: ShieldCheck, status: 'unavailable' },
  ] },
  { title: 'PRIVACY', items: [
    { label: 'Tor Browser', icon: ShieldCheck },
  ] },
  { title: 'KALI TOOLS', items: [
    { label: 'Kali Tools', icon: Terminal },
  ] },
  { title: 'EXTENSIONS', items: [
    { label: 'My Modules', icon: FolderGit2 },
    { label: 'Module Marketplace', icon: FolderGit2, status: 'unavailable' },
    { label: 'Module Builder', icon: FolderGit2, status: 'unavailable' },
  ] },
  { title: 'MANAGEMENT', items: [
    { label: 'Projects', icon: FolderGit2 },
    { label: 'Integrations', icon: Network, status: 'unavailable' },
    { label: 'Reports', icon: CircleGauge, status: 'unavailable' },
    { label: 'Activity Logs', icon: Activity, status: 'unavailable' },
    { label: 'Settings', icon: Settings },
  ] },
]
const pages = navigationSections.flatMap(section => section.items)

const ThreeHorse = lazy(() => import('./ThreeHorse'))

function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${minutes}m`
  return `${minutes}m`
}

function formatMemory(bytes: number): string {
  return `${(bytes / (1024 ** 3)).toFixed(1)} GB`
}

function loadPinnedPages(): Page[] {
  const defaultPages: Page[] = ['Terminal', 'UnfilteredAI', 'My Modules', 'Projects', 'Taskbar', 'Settings']
  try {
    const stored: unknown = JSON.parse(localStorage.getItem('trojan.pinned-navigation') ?? 'null')
    if (!Array.isArray(stored)) return defaultPages
    return [...new Set(stored.filter((page): page is Page =>
      typeof page === 'string' && pages.some(item => item.label === page)))]
  } catch {
    return defaultPages
  }
}

function Stallion({ small = false }: { small?: boolean }) {
  return <img className={small ? 'stallion small' : 'stallion'} src="/assets/trojan-logo.png" alt="TROJAN stallion"/>
}

function App() {
  const [page, setPage] = useState<Page>('Overview')
  const [theme, setTheme] = useState<TrojanTheme>(() => loadTheme())
  const [menuOpen, setMenuOpen] = useState(false)
  const [noticeOpen, setNoticeOpen] = useState(false)
  const [searchOpen, setSearchOpen] = useState(false)
  const [navigationQuery, setNavigationQuery] = useState('')
  const [collapsedSections, setCollapsedSections] = useState<string[]>(() => {
    try {
      return JSON.parse(localStorage.getItem('trojan.collapsed-navigation') ?? '[]') as string[]
    } catch {
      return []
    }
  })
  const [pinnedPages, setPinnedPages] = useState<Page[]>(() => {
    return loadPinnedPages()
  })
  const [availableUpdate, setAvailableUpdate] = useState<AvailableUpdate | null>(null)
  const [updateInstalling, setUpdateInstalling] = useState(false)
  const [updateProgress, setUpdateProgress] = useState('')
  const [updateInstallError, setUpdateInstallError] = useState('')
  const [updateCheckStatus, setUpdateCheckStatus] = useState<'checking' | 'offline' | 'current' | 'error'>(
    () => navigator.onLine ? 'checking' : 'offline',
  )
  const [showSplash, setShowSplash] = useState(true)
  const [chartStartedAtUnixMs] = useState(() => Date.now())
  const [monitor, setMonitor] = useState<LocalMonitorState>(() => ({
    status: isNativeDesktop() ? 'checking' : 'browser',
    health: null,
    history: [],
    error: null,
  }))
  const searchRef = useRef<HTMLInputElement>(null)
  useEffect(() => {
    applyTheme(theme)
  }, [theme])
  useEffect(() => {
    if (theme.appearance !== 'system') return
    const media = window.matchMedia('(prefers-color-scheme: dark)')
    const handler = () => applyTheme(theme)
    media.addEventListener('change', handler)
    return () => media.removeEventListener('change', handler)
  }, [theme])
  useEffect(() => {
    const delay = window.matchMedia('(prefers-reduced-motion: reduce)').matches ? 450 : 2500
    const timer = window.setTimeout(() => setShowSplash(false), delay)
    return () => window.clearTimeout(timer)
  }, [])
  useEffect(() => {
    if (!isNativeDesktop()) {
      return
    }

    let stopped = false
    let timer = 0
    const poll = async () => {
      try {
        const health = await readLocalSystemHealth()
        if (stopped) return
        setMonitor(current => ({
          status: 'active',
          health,
          history: [...current.history, health].slice(-60),
          error: null,
        }))
      } catch (error) {
        console.error('The native local monitor could not read system health.', error)
        if (stopped) return
        const detail = error instanceof Error ? error.message : String(error)
        setMonitor(current => ({
          ...current,
          status: 'unavailable',
          health: null,
          error: `Native system monitoring is unavailable: ${detail}`,
        }))
      }
      if (!stopped) timer = window.setTimeout(poll, 2000)
    }
    void poll()
    return () => {
      stopped = true
      window.clearTimeout(timer)
    }
  }, [])
  useEffect(() => {
    const handler = (event: KeyboardEvent) => {
      if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === 'k') {
        event.preventDefault(); setSearchOpen(true); setTimeout(() => searchRef.current?.focus(), 0)
      }
    }
    window.addEventListener('keydown', handler); return () => window.removeEventListener('keydown', handler)
  }, [])
  useEffect(() => {
    localStorage.setItem('trojan.collapsed-navigation', JSON.stringify(collapsedSections))
  }, [collapsedSections])
  useEffect(() => {
    localStorage.setItem('trojan.pinned-navigation', JSON.stringify(pinnedPages))
  }, [pinnedPages])
  useEffect(() => {
    let active = true
    const checkUpdates = async () => {
      if (!navigator.onLine) {
        setUpdateCheckStatus('offline')
        return
      }
      setUpdateCheckStatus('checking')
      try {
        const update = await checkForAvailableUpdate()
        if (!active) return
        if (update && localStorage.getItem('trojan.dismissed-update') !== update.version) {
          setAvailableUpdate(update)
        } else {
          setAvailableUpdate(null)
        }
        setUpdateCheckStatus('current')
      } catch (error) {
        console.warn('Could not check for TROJAN updates.', error)
        if (active) setUpdateCheckStatus(navigator.onLine ? 'error' : 'offline')
      }
    }
    const handleOnline = () => void checkUpdates()
    const handleOffline = () => setUpdateCheckStatus('offline')
    void checkUpdates()
    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    const interval = window.setInterval(() => void checkUpdates(), 60 * 60 * 1000)
    return () => {
      active = false
      window.clearInterval(interval)
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
    }
  }, [])
  const installAvailableUpdate = async () => {
    if (!availableUpdate || availableUpdate.kind !== 'signed' || updateInstalling) return
    if (!window.confirm(`Install TROJAN ${availableUpdate.version} now? The verified update will restart TROJAN.`)) return
    setUpdateInstalling(true)
    setUpdateInstallError('')
    setUpdateProgress('Preparing update…')
    try {
      await availableUpdate.installAndRelaunch(setUpdateProgress)
    } catch (error) {
      console.error('Could not install the signed TROJAN update.', error)
      setUpdateInstallError(error instanceof Error ? error.message : String(error))
      setUpdateProgress('')
    } finally {
      setUpdateInstalling(false)
    }
  }
  const navigate = (next: Page) => {
    if (next === 'Global Search') {
      setSearchOpen(true)
      setTimeout(() => searchRef.current?.focus(), 0)
      setMenuOpen(false)
      return
    }
    if (next !== 'Overview') {
      try {
        const recent = JSON.parse(localStorage.getItem('trojan.recent-tools') ?? '[]') as Page[]
        const nextRecent = [next, ...recent.filter(item => item !== next)].slice(0, 8)
        localStorage.setItem('trojan.recent-tools', JSON.stringify(nextRecent))
      } catch {
        localStorage.setItem('trojan.recent-tools', JSON.stringify([next]))
      }
    }
    setPage(next)
    setMenuOpen(false)
  }
  const toggleSection = (title: string) => {
    setCollapsedSections(current => current.includes(title)
      ? current.filter(item => item !== title)
      : [...current, title])
  }
  const togglePinned = (target: Page) => {
    setPinnedPages(current => current.includes(target)
      ? current.filter(item => item !== target)
      : [...current, target])
  }
  const visiblePinned = pinnedPages
    .map(label => navigationSections.flatMap(section => section.items).find(item => item.label === label))
    .filter((item): item is { label: Page; icon: LucideIcon; status?: 'available' | 'unavailable' } => Boolean(item))
  const normalizedNavigationQuery = navigationQuery.trim().toLowerCase()
  return <div className="app-shell">
    <aside className={menuOpen ? 'sidebar open' : 'sidebar'}>
      <div className="brand"><Stallion /><div><b>TROJAN</b><span>SECURITY INTELLIGENCE</span></div><button className="close-menu" aria-label="Close menu" onClick={() => setMenuOpen(false)}><X /></button></div>
      <label className="navigation-search"><Search/><input value={navigationQuery} onChange={event => setNavigationQuery(event.target.value)} placeholder="Find a tool" aria-label="Find a tool"/></label>
      {visiblePinned.length > 0 && !normalizedNavigationQuery && <div className="pinned-navigation"><span className="nav-section-title">PINNED</span>{visiblePinned.map(({ label, icon: Icon }) =>
        <button key={`pinned-${label}`} aria-current={page === label ? 'page' : undefined} className={page === label ? 'nav-item active' : 'nav-item'} onClick={() => navigate(label)}><Icon /><span>{label}</span></button>)}</div>}
      <nav aria-label="Main navigation">{navigationSections.map(({ title, items }) => {
        const filteredItems = items.filter(({ label }) => label.toLowerCase().includes(normalizedNavigationQuery))
        if (normalizedNavigationQuery && filteredItems.length === 0) return null
        const collapsed = !normalizedNavigationQuery && collapsedSections.includes(title)
        return <div className="nav-section" key={title}>
          <button className="nav-section-toggle" type="button" aria-expanded={!collapsed} onClick={() => toggleSection(title)}><span className="nav-section-title">{title}</span><ChevronDown className={collapsed ? 'collapsed' : ''}/></button>
          {!collapsed && <div className="nav-section-items">{filteredItems.map(({ label, icon: Icon, status }) =>
            <div className="nav-item-row" key={label}>
              <button aria-current={page === label ? 'page' : undefined} className={page === label ? 'nav-item active' : 'nav-item'} onClick={() => navigate(label)}><Icon /><span>{label}</span>{status === 'unavailable' && <em>SOON</em>}</button>
              <button className={pinnedPages.includes(label) ? 'pin-item pinned' : 'pin-item'} type="button" aria-label={`${pinnedPages.includes(label) ? 'Unpin' : 'Pin'} ${label}`} title={`${pinnedPages.includes(label) ? 'Unpin' : 'Pin'} ${label}`} onClick={() => togglePinned(label)}><Pin/></button>
            </div>)}</div>}
        </div>
      })}</nav>
      <div className="sidebar-embers" aria-hidden="true">{Array.from({ length: 18 }, (_, index) =>
        <i key={index} style={{
          left: `${4 + (index * 37) % 92}%`,
          animationDelay: `${-((index * 0.61) % 5.2)}s`,
          animationDuration: `${3.4 + (index % 5) * 0.48}s`,
        }}/>)}</div>
      <div className={`local-status ${monitor.status}`}><div><i /><span>{monitor.status === 'active' ? 'ACTIVE LOCAL' : monitor.status === 'checking' ? 'CONNECTING' : 'LOCAL MODE'}</span></div><small>{monitor.status === 'active' ? 'Read-only system telemetry' : monitor.status === 'unavailable' ? 'System monitor unavailable' : monitor.status === 'checking' ? 'Checking native monitor' : 'Browser demo • no host access'}</small></div>
    </aside>
    {menuOpen && <button className="scrim" aria-label="Close menu" onClick={() => setMenuOpen(false)} />}
    <main><header className="topbar">
      <button className="menu-button" aria-label="Open menu" onClick={() => setMenuOpen(true)}><Menu /></button>
      <button className="global-search" onClick={() => setSearchOpen(true)}><Search /><span>Search anything...</span><kbd>Ctrl + K</kbd></button>
      <div className={`top-status ${monitor.status}`}><ShieldCheck /><div><b>Local system monitor</b><span><i />{monitor.status === 'active' ? ' Live • read-only' : monitor.status === 'unavailable' ? ' Monitor unavailable' : monitor.status === 'checking' ? ' Connecting to monitor' : ' Desktop app required'}</span></div></div>
      <div className="notification-wrap"><button className="icon-button" aria-label="Notifications" onClick={() => setNoticeOpen(!noticeOpen)}><Bell /></button>
        {noticeOpen && <div className="notification-menu"><b>Local app</b><p>System readings, module results, chats, and projects stay in this user profile unless you choose to share them.</p><p className="update-check-status">Update check: {updateCheckStatus === 'checking' ? 'Checking for updates…' : updateCheckStatus === 'offline' ? 'Waiting for an internet connection' : updateCheckStatus === 'error' ? 'Could not check; will retry later' : availableUpdate ? 'Update available' : 'Up to date'}</p></div>}
      </div>
    </header><section className="content">
      {availableUpdate && <aside className="update-notice" role="status">
        <div><b>TROJAN {availableUpdate.version} is available</b><span>{availableUpdate.kind === 'signed'
          ? updateProgress || availableUpdate.notes || 'Install the signed update from here. TROJAN will restart when installation completes.'
          : 'Download the latest installer from GitHub Releases and run it to update.'}</span>
          {updateInstallError && <span className="update-install-error" role="alert">{updateInstallError}</span>}
        </div>
        {availableUpdate.kind === 'signed'
          ? <button className="primary" type="button" disabled={updateInstalling} onClick={() => void installAvailableUpdate()}>{updateInstalling ? 'Updating…' : 'Update and restart'}</button>
          : <a className="primary" href={availableUpdate.url} target="_blank" rel="noreferrer">Download installer</a>}
        <button className="update-dismiss" aria-label="Dismiss update notice" disabled={updateInstalling} onClick={() => {
          localStorage.setItem('trojan.dismissed-update', availableUpdate.version)
          setAvailableUpdate(null)
        }}><X/></button>
      </aside>}
      {page === 'Overview' ? <Overview
        monitor={monitor}
        chartStartedAtUnixMs={chartStartedAtUnixMs}
        onNavigate={navigate}
        pinnedPages={pinnedPages}
        onTogglePinned={togglePinned}
      /> :
        <StandardPage page={page} monitor={monitor} theme={theme} onThemeChange={setTheme} />}
    </section></main>
    {searchOpen && <SearchDialog onClose={() => setSearchOpen(false)} onNavigate={(target) => { navigate(target); setSearchOpen(false) }} inputRef={searchRef} />}
    {showSplash && <LoadingScreen />}
  </div>
}

function LoadingScreen() {
  return <div className="loading-screen" role="status" aria-label="Loading TROJAN">
    <div className="loading-mark">
      <img className="loading-horse" src="/assets/trojan-silhouette.png" alt=""/>
      <img className="loading-mane" src="/assets/trojan-mane.png" alt=""/>
      <ManeParticles className="loading-particles"/>
    </div>
    <div className="loading-wordmark"><b>TROJAN</b><span>SECURE TODAY. SAFER TOMORROW.</span></div>
    <div className="loading-track"><i/></div>
  </div>
}

function ManeParticles({ className = '' }: { className?: string }) {
  return <span className={`mane-particles ${className}`} aria-hidden="true">
    {Array.from({ length: 28 }, (_, index) =>
      <i key={index} style={{
        left: `${34 + (index * 41) % 50}%`,
        top: `${10 + (index * 29) % 82}%`,
        animationDelay: `${-((index * 0.47) % 4.8)}s`,
        animationDuration: `${2.6 + (index % 5) * 0.42}s`,
      }}/>)}
  </span>
}

function formatHostName(hostName: string): string {
  return hostName.trim().toLocaleLowerCase().replace(/(^|[-_.\s])([a-z])/g, (_, boundary: string, letter: string) => `${boundary}${letter.toLocaleUpperCase()}`)
}

function Overview({ monitor, chartStartedAtUnixMs, onNavigate, pinnedPages, onTogglePinned }: {
  monitor: LocalMonitorState
  chartStartedAtUnixMs: number
  onNavigate: (page: Page) => void
  pinnedPages: Page[]
  onTogglePinned: (page: Page) => void
}) {
  const [projects, setProjects] = useState<SavedProject[]>([])
  const [projectError, setProjectError] = useState('')
  const [now] = useState(() => new Date())
  const [quickAccessEditorOpen, setQuickAccessEditorOpen] = useState(false)
  useEffect(() => {
    if (!isNativeDesktop()) {
      return
    }
    void listSavedProjects()
      .then(items => {
        setProjects(items)
        setProjectError('')
      })
      .catch(error => {
        console.error('Could not load saved TROJAN projects.', error)
        setProjectError(error instanceof Error ? error.message : String(error))
      })
  }, [])
  const live = monitor.status === 'active' ? monitor.health : null
  const chartData = monitor.history.map(sample => ({
    sampledAtUnixMs: sample.sampledAtUnixMs,
    cpu: sample.cpuUsagePercent,
    storage: sample.diskTotalBytes > 0 ? sample.diskUsedBytes / sample.diskTotalBytes * 100 : 0,
  }))
  const latestSampleAt = monitor.history[monitor.history.length - 1]?.sampledAtUnixMs ?? chartStartedAtUnixMs
  if (chartData.length > 0 && latestSampleAt - chartStartedAtUnixMs <= 120_000) {
    chartData.unshift({ sampledAtUnixMs: chartStartedAtUnixMs, cpu: 0, storage: 0 })
  }
  const unavailable = monitor.status === 'browser'
    ? 'Launch the TROJAN desktop app to read this computer’s performance.'
    : monitor.error ?? 'Waiting for the first native system-health sample.'
  const currentValue = (value: string) => live ? value : monitor.status === 'checking' ? 'Waiting' : 'Unavailable'
  const pinnedItems = pinnedPages
    .map(label => pages.find(item => item.label === label))
    .filter((item): item is { label: Page; icon: LucideIcon; status?: 'available' | 'unavailable' } => Boolean(item))
  const recentTools = (() => {
    try {
      const recent: unknown = JSON.parse(localStorage.getItem('trojan.recent-tools') ?? '[]')
      return Array.isArray(recent)
        ? recent.filter((item): item is Page => typeof item === 'string' && pages.some(page => page.label === item)).slice(0, 3)
        : []
    } catch {
      return []
    }
  })()
  const totalProjectFiles = projects.reduce((total, project) => total + project.fileCount, 0)
  return <>
    <div className="welcome">
      <div className="hero-stallion" aria-hidden="true">
        <Suspense fallback={null}><ThreeHorse/></Suspense>
        <img className="hero-horse-base horse-fallback" src="/assets/trojan-silhouette.png" alt=""/>
        <img className="hero-horse-mane horse-fallback" src="/assets/trojan-mane.png" alt=""/>
      </div>
      <div className="welcome-copy"><p>{live ? 'LIVE SYSTEM PERFORMANCE' : monitor.status === 'unavailable' ? 'LOCAL MONITOR UNAVAILABLE' : monitor.status === 'browser' ? 'DESKTOP MONITOR REQUIRED' : 'CONNECTING TO LOCAL MONITOR'}</p><h1>Good {now.getHours() < 12 ? 'morning' : now.getHours() < 18 ? 'afternoon' : 'evening'}{live?.hostName.trim() ? `, ${formatHostName(live.hostName)}` : ''}</h1><span>{now.toLocaleDateString(undefined, { weekday: 'long', month: 'long', day: 'numeric' })} • {live ? `Monitoring ${live.hostName}` : 'Local workspace ready'}</span></div>
    </div>
    <div className="dashboard-top-grid">
      <article className="panel quick-access-panel">
        <PanelTitle title="Quick access" eyebrow="YOUR TOOLS">
          <button className="quick-access-edit" type="button" aria-expanded={quickAccessEditorOpen} onClick={() => setQuickAccessEditorOpen(current => !current)}>
            <SlidersHorizontal/>{quickAccessEditorOpen ? 'Done' : 'Edit tools'}
          </button>
        </PanelTitle>
        {quickAccessEditorOpen && <div className="quick-access-editor" aria-label="Choose Quick Access tools">
          {pages.map(({ label, icon: Icon }) => <label key={label}>
            <input type="checkbox" checked={pinnedPages.includes(label)} onChange={() => onTogglePinned(label)}/>
            <Icon/><span>{label}</span>
          </label>)}
        </div>}
        <div className="quick-access-grid">
          {pinnedItems.map(({ label, icon: Icon }) =>
            <button key={label} className="quick-access-item" onClick={() => onNavigate(label)}><Icon/><span>{label}</span></button>)}
          {pinnedItems.length === 0 && <p className="quick-access-empty">No tools selected. Choose “Edit tools” to add your favorites.</p>}
        </div>
      </article>
      <article className="panel workspace-overview-panel">
        <PanelTitle title="Workspace overview" eyebrow="LIVE WORKSPACE SNAPSHOT"/>
        <div className="workspace-overview">
          <div className="workspace-summary-card"><span>LOCAL MONITOR</span><b className={`workspace-summary-value ${monitor.status}`}>{monitor.status === 'active' ? 'Active' : monitor.status === 'unavailable' ? 'Unavailable' : monitor.status === 'checking' ? 'Connecting' : 'Desktop only'}</b><small>{live ? `Last sample ${new Date(live.sampledAtUnixMs).toLocaleTimeString()}` : 'Read-only desktop telemetry'}</small></div>
          <div className="workspace-summary-card"><span>MEMORY AVAILABLE</span><b className="workspace-summary-value">{live ? formatMemory(Math.max(0, live.memoryTotalBytes - live.memoryUsedBytes)) : '—'}</b><small>{live ? `${Math.round((live.memoryTotalBytes - live.memoryUsedBytes) / live.memoryTotalBytes * 100)}% of system memory` : 'Available when desktop monitor connects'}</small></div>
          <div className="workspace-summary-card"><span>SAVED PROJECTS</span><b className="workspace-summary-value">{projectError ? 'Unavailable' : isNativeDesktop() ? projects.length.toLocaleString() : 'Desktop only'}</b><small>{projectError ? 'Could not load local project details' : `${totalProjectFiles.toLocaleString()} saved file${totalProjectFiles === 1 ? '' : 's'}`}</small></div>
          <div className="workspace-summary-card"><span>RECENT TOOLS</span><b className="workspace-summary-value">{recentTools.length ? recentTools[0] : 'No recent tools'}</b><small>{recentTools.slice(1).join(' • ') || `${pinnedItems.length} quick-access tool${pinnedItems.length === 1 ? '' : 's'} pinned`}</small></div>
        </div>
      </article>
    </div>
    <div className="metric-grid">
      <Metric label="CPU Usage" value={currentValue(live ? `${live.cpuUsagePercent.toFixed(1)}%` : '')} trend={live ? 'Live sample' : 'No live sample'} good={!!live} icon={<Activity/>}/>
      <Metric label="Memory Used" value={currentValue(live ? formatMemory(live.memoryUsedBytes) : '')} trend={live ? `${Math.round(live.memoryUsedBytes / live.memoryTotalBytes * 100)}% of total` : 'No live sample'} icon={<CircleGauge/>}/>
      <Metric label="System Processes" value={currentValue(live ? live.processCount.toLocaleString() : '')} trend={live ? 'Local count' : 'No live sample'} icon={<Fingerprint/>}/>
      <Metric label="System Uptime" value={currentValue(live ? formatUptime(live.uptimeSeconds) : '')} trend={live ? 'Since boot' : 'No live sample'} good={!!live} icon={<Radio/>}/>
    </div>
    <div className="overview-grid">
      <article className="panel chart-panel"><PanelTitle title="CPU & Storage" eyebrow={live ? 'Live readings • 2 second refresh' : 'Live history unavailable'}><span className={live ? 'live-range' : 'monitor-state-label'}>{live ? 'LIVE' : 'WAITING'}</span></PanelTitle>
        <div className="chart-wrap">{live && chartData.length > 0 ? <ResponsiveContainer width="100%" height="100%"><AreaChart data={chartData} margin={{top:12,right:8,left:-20,bottom:0}}><defs><linearGradient id="cpuFill" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="var(--trojan-accent)" stopOpacity={.3}/><stop offset="100%" stopColor="var(--trojan-accent)" stopOpacity={0}/></linearGradient></defs><CartesianGrid stroke="#252830" strokeDasharray="3 6" vertical={false}/><XAxis dataKey="sampledAtUnixMs" type="number" domain={['dataMin', 'dataMax']} tickCount={6} tickFormatter={(value: number) => new Date(value).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })} stroke="#686e78" tickLine={false} axisLine={false} fontSize={9}/><YAxis domain={[0,100]} stroke="#686e78" tickLine={false} axisLine={false} fontSize={9} unit="%"/><Tooltip labelFormatter={(value: number) => new Date(value).toLocaleTimeString()} contentStyle={{background:'#17191e',border:'1px solid #252830',borderRadius:4,fontSize:10}} formatter={(value: number) => [`${value.toFixed(1)}%`]}/><Area type="monotone" dataKey="cpu" stroke="var(--trojan-accent)" strokeWidth={2} fill="url(#cpuFill)" name="CPU usage" isAnimationActive animationDuration={1200} animationEasing="linear" dot={false}/><Area type="monotone" dataKey="storage" stroke="#20c987" strokeWidth={2} fill="none" name="Disk used" isAnimationActive animationDuration={1200} animationEasing="linear" dot={false}/></AreaChart></ResponsiveContainer> : <div className="monitor-chart-empty">{unavailable}</div>}</div>
        <div className="chart-legend">{live ? <><span><i className="red"/>CPU usage</span><span><i className="green"/>Disk used</span><em>Last 2 minutes</em></> : <span>No live samples</span>}</div>
      </article>
      <article className="panel system-info-panel"><PanelTitle title="This computer" eyebrow={live ? 'Read-only host details' : 'Monitor status'}/><div className="system-facts">
        <div><span>Host</span><b>{live?.hostName ?? 'Unavailable'}</b></div>
        <div><span>Operating system</span><b>{live?.osName ?? (monitor.status === 'browser' ? 'Desktop app required' : 'Waiting for sample')}</b></div>
        <div><span>Last sample</span><b>{live ? new Date(live.sampledAtUnixMs).toLocaleTimeString() : monitor.status === 'unavailable' ? 'Unavailable' : '—'}</b></div>
      </div><button className="secondary-button system-info-action" onClick={() => onNavigate('Taskbar')}><AppWindow/> Open Taskbar</button>
        <p className="monitor-scope-note">Performance telemetry only. TROJAN does not infer threats or inspect network traffic.</p>
      </article>
    </div>
  </>
}

function Metric({label,value,trend,bad,good,icon}:{label:string;value:string;trend:string;bad?:boolean;good?:boolean;icon:ReactNode}) {
  return <article className="metric-card"><div className="metric-icon">{icon}</div><div><span>{label}</span><b>{value}</b></div><em className={bad?'bad':good?'good':''}>{bad?'↑':'◆'} {trend}</em></article>
}
function PanelTitle({title,eyebrow,children}:{title:string;eyebrow:string;children?:ReactNode}) {
  return <header className="panel-title"><div><span>{eyebrow}</span><h2>{title}</h2></div>{children}</header>
}
function StandardPage({ page, monitor, theme, onThemeChange }: { page: Page; monitor: LocalMonitorState; theme: TrojanTheme; onThemeChange: (theme: TrojanTheme) => void }) {
  if (page === 'Modules' || page === 'My Modules' || page === 'System Monitor' || page === 'Process Explorer' || page === 'Network Tools') {
    const initialSelected = page === 'My Modules'
      ? 'Script Modules'
      : page === 'System Monitor' || page === 'Process Explorer'
        ? page
        : page === 'Network Tools'
          ? 'Network Overview'
          : undefined
    return <ModulesPage key={page} monitor={monitor} initialSelected={initialSelected}/>
  }
  if (page === 'Terminal') return <TerminalPage/>
  if (page === 'Code Playground') return <CodePlaygroundPage/>
  if (page === 'API Playground') return <APIPlaygroundPage/>
  if (page === 'Database Studio') return <DatabaseStudioPage/>
  if (page === 'UnfilteredAI') return <AIWorkbenchPage/>
  if (page === 'JSON Studio') return <JSONStudioPage/>
  if (page === 'Projects') return <ProjectsPage/>
  if (page === 'Git Studio') return <GitStudioPage/>
  if (page === 'Kali Tools') return <KaliToolsPage/>
  if (page === 'Tor Browser') return <TorBrowserPage/>
  if (page === 'Taskbar') return <TaskbarPage monitor={monitor}/>
  if (page === 'Settings') return <SettingsPage theme={theme} onThemeChange={onThemeChange}/>
  return <UnavailableWorkspacePage page={page}/>
}

function UnavailableWorkspacePage({ page }: { page: Page }) {
  return <>
    <div className="page-heading"><div><p>NATIVE SERVICE NOT CONFIGURED</p><h1>{page}</h1></div></div>
    <article className="panel unavailable-workspace">
      <ShieldCheck/>
      <h2>Workspace ready for integration</h2>
      <p>This workspace is registered in TROJAN’s navigation, but its backend or provider has not been implemented yet. No results are simulated.</p>
    </article>
  </>
}

function SettingsPage({ theme, onThemeChange }: { theme: TrojanTheme; onThemeChange: (theme: TrojanTheme) => void }) {
  return <>
    <div className="page-heading"><div><p>LOCAL APPLICATION</p><h1>Settings</h1></div></div>
    <article className="panel theme-settings">
      <div className="theme-settings-header"><div><span>APPEARANCE</span><h2>Theme</h2></div><div className="theme-preview" style={{ '--preview-accent': theme.accent } as CSSProperties}><i/><i/><i/></div></div>
      <div className="theme-settings-grid">
        <section>
          <span className="theme-setting-label">Accent colour</span>
          <div className="accent-presets">{themePresets.map(preset =>
            <button key={preset.value} className={theme.accent.toLowerCase() === preset.value ? 'selected' : ''} style={{ background: preset.value }} aria-label={preset.name} title={preset.name} onClick={() => onThemeChange({ ...theme, accent: preset.value })}/>)}
            <label className="custom-accent" title="Custom accent colour"><input type="color" value={theme.accent} onChange={event => onThemeChange({ ...theme, accent: event.target.value })}/><span>Custom</span></label>
          </div>
        </section>
        <section>
          <span className="theme-setting-label">Appearance</span>
          <div className="segmented-theme-control">{(['dark','light','system'] as const).map(value =>
            <button key={value} className={theme.appearance === value ? 'selected' : ''} onClick={() => onThemeChange({ ...theme, appearance: value })}>{value}</button>)}</div>
        </section>
        <section>
          <span className="theme-setting-label">Surface contrast</span>
          <div className="segmented-theme-control">{(['standard','higher'] as const).map(value =>
            <button key={value} className={theme.surfaceContrast === value ? 'selected' : ''} onClick={() => onThemeChange({ ...theme, surfaceContrast: value })}>{value}</button>)}</div>
        </section>
        <section>
          <span className="theme-setting-label">Interface density</span>
          <div className="segmented-theme-control">{(['comfortable','compact'] as const).map(value =>
            <button key={value} className={theme.interfaceDensity === value ? 'selected' : ''} onClick={() => onThemeChange({ ...theme, interfaceDensity: value })}>{value}</button>)}</div>
        </section>
      </div>
    </article>
    <article className="panel settings-content app-about">
      <h2>Privacy &amp; local storage</h2>
      <p>TROJAN reads host performance, process, and network-interface metadata only when you open the matching desktop tools. Selected files are inspected locally. TROJAN does not upload data on its own; PowerShell and Python code you choose to run can access resources permitted to your Windows account.</p>
      <p>AI chats are saved unencrypted in this Windows user profile. Prompts are sent only to the loopback Ollama endpoint selected in AI Workbench. Generated project files are saved in TROJAN’s application-data directory only after you approve them.</p>
      <p>Terminal commands and Python scripts can read or change files and start processes with your Windows account permissions. Each run requires confirmation and is time/output limited. JavaScript modules run in a separate Web Worker.</p>
      <p>Legacy investigation records were left in local storage when the Investigations page was removed. They are not displayed or deleted by this version.</p>
      <p>Imported and authored JavaScript/Python modules are saved unencrypted in the local application-data folder. TROJAN does not run them automatically; review their source and permissions before manually running them.</p>
    </article>
  </>
}

function SearchDialog({onClose,onNavigate,inputRef}:{onClose:()=>void;onNavigate:(page:Page)=>void;inputRef:RefObject<HTMLInputElement>}) {
  const [query,setQuery]=useState('')
  const results=pages.filter(item=>item.label.toLowerCase().includes(query.toLowerCase()))
  return <div className="dialog-backdrop" role="presentation" onMouseDown={onClose}><div className="search-dialog" role="dialog" aria-label="Global search" onMouseDown={event=>event.stopPropagation()}><label><Search/><input ref={inputRef} value={query} onChange={event=>setQuery(event.target.value)} placeholder="Search destinations..."/></label><div>{results.map(({label,icon:Icon})=> <button key={label} onClick={()=>onNavigate(label)}><Icon/><span>{label}</span><ChevronRight/></button>)}</div></div></div>
}

export default App
