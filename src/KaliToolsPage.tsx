import { useEffect, useRef, useState } from 'react'
import { Activity, BookOpen, Check, Copy, ExternalLink, RefreshCw, ShieldCheck, Terminal } from 'lucide-react'
import { getKaliEnvironment, launchKaliEnvironment, type KaliEnvironment } from './core/desktopModules'
import { isNativeDesktop } from './core/monitoring'

const kaliUtilities = [
  { name: 'Terminal', description: 'Use Kali’s own shell and installed packages in a separate WSL terminal.' },
  { name: 'Network diagnostics', description: 'Common local diagnostics such as ip, ping, ss, and curl, where installed.' },
  { name: 'File and hash utilities', description: 'Inspect local files and calculate hashes with tools such as file and sha256sum.' },
  { name: 'Package management', description: 'Manage Kali packages from inside the Kali environment using apt.' },
]

export default function KaliToolsPage() {
  const [environment, setEnvironment] = useState<KaliEnvironment | null>(null)
  const [selectedDistribution, setSelectedDistribution] = useState('')
  const [loading, setLoading] = useState(false)
  const busy = useRef(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const [commandCopied, setCommandCopied] = useState(false)

  useEffect(() => {
    if (!isNativeDesktop()) return
    let active = true
    busy.current = true
    void getKaliEnvironment()
      .then(result => {
        if (!active) return
        setEnvironment(result)
        setError('')
        setSelectedDistribution(current =>
          result.distributions.includes(current)
            ? current
            : result.kaliDistribution ?? '',
        )
      })
      .catch(reason => {
        console.error('Could not inspect Kali WSL status.', reason)
        if (active) setError(reason instanceof Error ? reason.message : String(reason))
      })
      .finally(() => {
        busy.current = false
      })
    return () => {
      active = false
    }
  }, [])

  const refresh = async () => {
    if (busy.current) return
    busy.current = true
    setLoading(true)
    setNotice('')
    try {
      const result = await getKaliEnvironment()
      setEnvironment(result)
      setError('')
      setSelectedDistribution(current =>
        result.distributions.includes(current)
          ? current
          : result.kaliDistribution ?? '',
      )
    } catch (reason) {
      console.error('Could not inspect Kali WSL status.', reason)
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      busy.current = false
      setLoading(false)
    }
  }

  const openKali = async () => {
    if (!selectedDistribution || loading) return
    if (!window.confirm(`Open the installed Kali distribution "${selectedDistribution}" in a new terminal window?`)) return
    setLoading(true)
    setError('')
    setNotice('')
    try {
      await launchKaliEnvironment(selectedDistribution)
      setNotice('Kali terminal opened. Commands run in WSL, not inside TROJAN.')
    } catch (reason) {
      console.error('Could not open Kali WSL.', reason)
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setLoading(false)
    }
  }

  const copyInstallCommand = async () => {
    try {
      await navigator.clipboard.writeText('wsl --install -d kali-linux')
      setCommandCopied(true)
    } catch (reason) {
      console.error('Could not copy the Kali WSL install command.', reason)
      setError('Could not copy the install command. Select and copy it manually.')
    }
  }

  return <>
    <div className="page-heading"><div><p>WINDOWS SUBSYSTEM FOR LINUX • LOCAL TERMINAL</p><h1>Kali Tools</h1></div>
      <button className="secondary-button" type="button" onClick={() => void refresh()} disabled={!isNativeDesktop() || loading}><RefreshCw/>{loading ? 'Checking…' : 'Refresh status'}</button>
    </div>
    <p className="playground-privacy">TROJAN detects installed WSL distributions and can open an installed Kali terminal. It does not execute Kali commands, scan targets, or install software for you.</p>
    {!isNativeDesktop()
      ? <div className="module-notice" role="status"><Terminal/><div><b>Windows desktop app required</b><span>Kali integration uses Windows Subsystem for Linux (WSL).</span></div></div>
      : <>
        {error && <p className="workbench-error" role="alert">{error}</p>}
        {notice && <p className="workbench-notice" role="status">{notice}</p>}
        <section className="panel kali-environment">
          <header className="panel-title"><div><span>WSL ENVIRONMENT</span><h2>{environment?.kaliDistribution ? 'Kali is installed' : 'Kali status'}</h2></div><Activity/></header>
          {!environment && !error && <p>Checking Windows Subsystem for Linux…</p>}
          {environment && <>
            <p>{!environment.wslAvailable
              ? 'WSL was not found. Enable or install WSL from Windows, then check again.'
              : environment.kaliDistribution
                ? `Detected ${environment.kaliDistribution}. TROJAN opens it in a separate terminal; your shell stays under your control.`
                : 'WSL is available, but no Kali distribution was found.'}</p>
            {environment.kaliDistribution
              ? <div className="kali-launch-row">
                <label>Installed Kali distribution<select value={selectedDistribution} onChange={event => setSelectedDistribution(event.currentTarget.value)}>
                  {environment.distributions.filter(name => name.toLowerCase().includes('kali')).map(name => <option value={name} key={name}>{name}</option>)}
                </select></label>
                <button className="primary" type="button" onClick={() => void openKali()} disabled={loading || !selectedDistribution}><Terminal/>Open Kali terminal</button>
              </div>
              : <div className="kali-install-guidance">
                <span>To install Kali in WSL, review the official setup guidance, then run this command yourself in an elevated Windows Terminal:</span>
                <div><code>wsl --install -d kali-linux</code><button className="secondary-button" type="button" onClick={() => void copyInstallCommand()}>{commandCopied ? <Check/> : <Copy/>}{commandCopied ? 'Copied' : 'Copy command'}</button></div>
                <a href="https://www.kali.org/docs/wsl/win-kex/" target="_blank" rel="noreferrer">Kali WSL documentation <ExternalLink/></a>
              </div>}
            {environment.distributions.length > 0 && <p className="kali-distro-note">Other detected distributions: {environment.distributions.join(', ')}</p>}
          </>}
        </section>
        <header className="kali-tools-heading"><div><span>AVAILABLE IN KALI</span><h2>Common utilities</h2></div></header>
        <div className="kali-utilities-grid">{kaliUtilities.map(tool =>
          <article className="panel kali-utility-card" key={tool.name}><ShieldCheck/><div><h3>{tool.name}</h3><p>{tool.description}</p></div></article>)}</div>
        <p className="kali-safety-note"><BookOpen/> Tool availability depends on your Kali installation. Use Kali and its packages only on systems and networks you own or are authorized to assess.</p>
      </>}
  </>
}
