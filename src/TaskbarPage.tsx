import { useEffect, useState, type ReactNode } from 'react'
import { Activity, AppWindow, Clock3, RefreshCw, X } from 'lucide-react'
import { isNativeDesktop, type LocalMonitorState } from './core/monitoring'
import { readTaskbarApps, requestGracefulAppClose, type TaskbarApp } from './core/taskbar'

type TaskbarState = {
  status: 'checking' | 'browser' | 'active' | 'unavailable'
  apps: TaskbarApp[]
  error: string | null
}

function formatUptime(seconds: number): string {
  const days = Math.floor(seconds / 86400)
  const hours = Math.floor((seconds % 86400) / 3600)
  const minutes = Math.floor((seconds % 3600) / 60)
  if (days > 0) return `${days}d ${hours}h`
  if (hours > 0) return `${hours}h ${minutes}m`
  return `${minutes}m`
}

function Metric({ label, value, detail, icon }: { label: string; value: string; detail: string; icon: ReactNode }) {
  return <article className="metric-card"><div className="metric-icon">{icon}</div><div><span>{label}</span><b>{value}</b></div><em>{detail}</em></article>
}

export default function TaskbarPage({ monitor }: { monitor: LocalMonitorState }) {
  const [taskbar, setTaskbar] = useState<TaskbarState>(() => ({
    status: isNativeDesktop() ? 'checking' : 'browser',
    apps: [],
    error: null,
  }))
  const [pendingApp, setPendingApp] = useState<TaskbarApp | null>(null)
  const [closingPid, setClosingPid] = useState<number | null>(null)
  const [actionMessage, setActionMessage] = useState('')
  const [refreshVersion, setRefreshVersion] = useState(0)

  useEffect(() => {
    if (!isNativeDesktop()) return

    let stopped = false
    let timer = 0
    const poll = async () => {
      try {
        const apps = await readTaskbarApps()
        if (stopped) return
        setTaskbar({ status: 'active', apps, error: null })
      } catch (error) {
        console.error('The native taskbar could not read visible applications.', error)
        if (stopped) return
        setTaskbar({
          status: 'unavailable',
          apps: [],
          error: error instanceof Error ? error.message : String(error),
        })
      }
      if (!stopped) timer = window.setTimeout(poll, 2500)
    }

    void poll()
    return () => {
      stopped = true
      window.clearTimeout(timer)
    }
  }, [refreshVersion])

  const closePendingApp = async () => {
    if (!pendingApp) return
    setClosingPid(pendingApp.pid)
    setActionMessage('')
    try {
      await requestGracefulAppClose(pendingApp.pid)
      setActionMessage(`Close request sent to ${pendingApp.name}. Windows may ask the app to save changes.`)
      setPendingApp(null)
    } catch (error) {
      console.error(`Could not request a graceful close for ${pendingApp.name}.`, error)
      setActionMessage(error instanceof Error ? error.message : String(error))
    } finally {
      setClosingPid(null)
    }
  }

  if (taskbar.status === 'browser') {
    return <>
      <div className="page-heading"><div><p>WINDOWS APPLICATIONS</p><h1>Taskbar</h1></div></div>
      <div className="panel service-status-panel" role="status"><div className="service-status-icon"><AppWindow/></div><div><span>DESKTOP APP REQUIRED</span><h2>Taskbar access is unavailable in the browser</h2><p>Launch TROJAN as a Tauri desktop app to list visible applications. The browser build cannot enumerate or close host applications.</p></div></div>
    </>
  }

  const liveHealth = monitor.status === 'active' ? monitor.health : null
  const windowCount = taskbar.apps.reduce((count, app) => count + app.windowTitles.length, 0)
  const currentValue = (value: string) => taskbar.status === 'active' ? value : taskbar.status === 'checking' ? 'Waiting' : 'Unavailable'

  return <>
    <div className="page-heading">
      <div><p>VISIBLE USER APPLICATIONS</p><h1>Taskbar</h1></div>
      <button className="primary" onClick={() => setRefreshVersion(version => version + 1)}><RefreshCw/>Refresh</button>
    </div>
    <div className="metric-grid taskbar-metrics">
      <Metric label="CPU Usage" value={liveHealth ? `${liveHealth.cpuUsagePercent.toFixed(1)}%` : 'Unavailable'} detail={liveHealth ? 'Live system reading' : 'Monitor unavailable'} icon={<Activity/>}/>
      <Metric label="Visible Apps" value={currentValue(taskbar.apps.length.toLocaleString())} detail="Interactive windows" icon={<AppWindow/>}/>
      <Metric label="Visible Windows" value={currentValue(windowCount.toLocaleString())} detail="User session" icon={<AppWindow/>}/>
      <Metric label="System Uptime" value={liveHealth ? formatUptime(liveHealth.uptimeSeconds) : 'Unavailable'} detail="Since boot" icon={<Clock3/>}/>
    </div>
    <article className="panel taskbar-panel">
      <header className="panel-title"><div><span>{taskbar.status === 'active' ? 'REFRESHES EVERY 2.5 SECONDS' : 'NATIVE APPLICATION LIST'}</span><h2>Running applications</h2></div><span className={`taskbar-state ${taskbar.status}`}>{taskbar.status === 'active' ? 'CONNECTED' : taskbar.status === 'checking' ? 'CONNECTING' : 'UNAVAILABLE'}</span></header>
      {taskbar.error && <p className="taskbar-message error" role="status">{taskbar.error}</p>}
      {actionMessage && <p className="taskbar-message" role="status">{actionMessage}</p>}
      {taskbar.status === 'active' && taskbar.apps.length === 0
        ? <p className="taskbar-empty">No visible user applications were found.</p>
        : <div className="taskbar-app-list">{taskbar.apps.map(app =>
          <article className="taskbar-app" key={app.pid}>
            <div className="taskbar-app-icon"><AppWindow/></div>
            <div className="taskbar-app-info"><b>{app.name || 'Application'}</b><span>{app.windowTitles.join(' • ')}</span><small>PID {app.pid} · {app.windowTitles.length} visible {app.windowTitles.length === 1 ? 'window' : 'windows'}</small></div>
            <button className="secondary-button close-app-button" disabled={closingPid === app.pid} onClick={() => setPendingApp(app)}>Close app</button>
          </article>)}</div>}
      <p className="monitor-scope-note">Only visible, titled windows in this user session are listed. Close sends a normal Windows close request; TROJAN never force-terminates apps or closes background/system services.</p>
    </article>
    {pendingApp && <div className="dialog-backdrop" role="presentation" onMouseDown={() => setPendingApp(null)}>
      <section className="form-dialog close-app-dialog" role="alertdialog" aria-modal="true" aria-labelledby="close-app-title" aria-describedby="close-app-description" onMouseDown={event => event.stopPropagation()}>
        <header><div><span>GRACEFUL CLOSE REQUEST</span><h2 id="close-app-title">Close {pendingApp.name || 'application'}?</h2></div><button className="icon-button" aria-label="Cancel" onClick={() => setPendingApp(null)}><X/></button></header>
        <p id="close-app-description">TROJAN will ask Windows to close this app’s visible windows. The app may show its own save-changes prompt. No process will be force-killed.</p>
        <footer><button className="secondary-button" onClick={() => setPendingApp(null)}>Cancel</button><button className="primary" disabled={closingPid !== null} onClick={() => void closePendingApp()}>{closingPid === pendingApp.pid ? 'Requesting…' : 'Request close'}</button></footer>
      </section>
    </div>}
  </>
}
