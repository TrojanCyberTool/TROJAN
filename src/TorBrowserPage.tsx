import { useEffect, useRef, useState } from 'react'
import { ExternalLink, LockKeyhole, RefreshCw, ShieldCheck } from 'lucide-react'
import { getTorBrowserStatus, launchTorBrowser, type TorBrowserStatus } from './core/desktopModules'
import { isNativeDesktop } from './core/monitoring'

export default function TorBrowserPage() {
  const [status, setStatus] = useState<TorBrowserStatus | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')
  const busy = useRef(false)

  useEffect(() => {
    if (!isNativeDesktop()) return
    let active = true
    busy.current = true
    void getTorBrowserStatus()
      .then(result => {
        if (!active) return
        setStatus(result)
        setError('')
      })
      .catch(reason => {
        console.error('Could not inspect Tor Browser installation.', reason)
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
      setStatus(await getTorBrowserStatus())
      setError('')
    } catch (reason) {
      console.error('Could not inspect Tor Browser installation.', reason)
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      busy.current = false
      setLoading(false)
    }
  }

  const openBrowser = async () => {
    if (!status?.installed || loading) return
    if (!window.confirm('Open the detected Tor Browser in a separate window? Browsing activity in other apps will not use Tor.')) return
    setLoading(true)
    setError('')
    setNotice('')
    try {
      await launchTorBrowser()
      setNotice('Tor Browser opened separately. TROJAN’s own network connections remain direct.')
    } catch (reason) {
      console.error('Could not launch Tor Browser.', reason)
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setLoading(false)
    }
  }

  return <>
    <div className="page-heading"><div><p>OPTIONAL EXTERNAL PRIVACY BROWSER</p><h1>Tor Browser</h1></div>
      <button className="secondary-button" type="button" onClick={() => void refresh()} disabled={!isNativeDesktop() || loading}><RefreshCw/>{loading ? 'Checking…' : 'Check installation'}</button>
    </div>
    <p className="playground-privacy">This workspace opens the official Tor Browser as a separate application. It does not route TROJAN, API Playground, Ollama, or other apps through Tor.</p>
    {!isNativeDesktop()
      ? <div className="module-notice" role="status"><LockKeyhole/><div><b>Windows desktop app required</b><span>Installation detection and launch use the local Windows app.</span></div></div>
      : <>
        {error && <p className="workbench-error" role="alert">{error}</p>}
        {notice && <p className="workbench-notice" role="status">{notice}</p>}
        <section className="panel tor-browser-panel">
          <div className="tor-browser-icon"><LockKeyhole/></div>
          <div className="tor-browser-content">
            <span className="tor-browser-eyebrow">SEPARATE APPLICATION</span>
            <h2>{status === null ? 'Checking for Tor Browser' : status.installed ? 'Tor Browser detected' : 'Tor Browser not detected'}</h2>
            <p>{status?.installed
              ? 'TROJAN found a Tor Browser executable in a common Windows installation folder. Launching it opens its own browser profile and Tor connection.'
              : 'Install Tor Browser from the official Tor Project website. After installation, use Check installation to look in common Windows locations.'}</p>
            {status?.installed
              ? <button className="primary" type="button" disabled={loading} onClick={() => void openBrowser()}><LockKeyhole/>Open Tor Browser</button>
              : <a className="primary tor-download-link" href="https://www.torproject.org/download/" target="_blank" rel="noreferrer">Official Tor Project download<ExternalLink/></a>}
          </div>
          <ShieldCheck className="tor-browser-shield"/>
        </section>
        <p className="tor-browser-caveat"><ShieldCheck/> Tor Browser can reduce linkability for browsing performed inside that browser. It does not make users automatically anonymous, and signing into personal accounts or changing browser defaults can affect privacy. TROJAN does not inspect or control Tor Browser traffic.</p>
      </>}
  </>
}
