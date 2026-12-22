import { useEffect, useState, type ChangeEvent } from 'react'
import { Code2, FilePlus2, Play, Plus, RefreshCw, Save, Trash2 } from 'lucide-react'
import {
  deleteScriptModule,
  listScriptModules,
  runPythonModule,
  saveScriptModule,
  type CommandResult,
  type ScriptModule,
  type ScriptModuleLanguage,
} from './core/desktopModules'
import { isNativeDesktop } from './core/monitoring'
import { runJavaScriptInWorker } from './core/javascriptWorker'

const maxScriptBytes = 128 * 1024

function formatExecutionResult(result: CommandResult): string {
  const sections = [
    result.stdout && `Output:\n${result.stdout}`,
    result.stderr && `Errors:\n${result.stderr}`,
    result.exitCode !== null && `Exit code: ${result.exitCode}`,
    result.timedOut && 'Stopped after the 30-second execution limit.',
    result.outputTruncated && 'Output was truncated at 256 KiB.',
  ].filter(Boolean)
  return sections.join('\n\n') || 'The script completed with no output.'
}

export default function ScriptModulesPanel() {
  const [modules, setModules] = useState<ScriptModule[]>([])
  const [selectedId, setSelectedId] = useState('')
  const [name, setName] = useState('')
  const [language, setLanguage] = useState<ScriptModuleLanguage>('javascript')
  const [source, setSource] = useState('')
  const [loading, setLoading] = useState(isNativeDesktop())
  const [running, setRunning] = useState(false)
  const [saving, setSaving] = useState(false)
  const [error, setError] = useState('')
  const [output, setOutput] = useState('')

  const refresh = async () => {
    if (!isNativeDesktop()) return
    setLoading(true)
    setError('')
    try {
      setModules(await listScriptModules())
    } catch (reason) {
      console.error('Could not load local script modules.', reason)
      setError(reason instanceof Error ? reason.message : String(reason))
    }
    setLoading(false)
  }

  useEffect(() => {
    if (!isNativeDesktop()) return
    let active = true
    listScriptModules()
      .then(result => { if (active) setModules(result) })
      .catch(reason => {
        console.error('Could not load local script modules.', reason)
        if (active) setError(reason instanceof Error ? reason.message : String(reason))
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  const startNew = () => {
    setSelectedId('')
    setName('')
    setLanguage('javascript')
    setSource('')
    setOutput('')
    setError('')
  }

  const openModule = (module: ScriptModule) => {
    setSelectedId(module.id)
    setName(module.name)
    setLanguage(module.language)
    setSource(module.source)
    setOutput('')
    setError('')
  }

  const importFile = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0]
    event.currentTarget.value = ''
    if (!file) return
    const extension = file.name.split('.').pop()?.toLowerCase()
    if (extension !== 'js' && extension !== 'py') {
      setError('Choose a JavaScript (.js) or Python (.py) file.')
      return
    }
    if (file.size > maxScriptBytes) {
      setError('Script files must be no larger than 128 KiB.')
      return
    }
    try {
      setSelectedId('')
      setName(file.name.replace(/\.(js|py)$/i, '').slice(0, 120))
      setLanguage(extension === 'py' ? 'python' : 'javascript')
      setSource(await file.text())
      setOutput('')
      setError('')
    } catch (reason) {
      console.error('Could not read the selected script file.', reason)
      setError(reason instanceof Error ? reason.message : String(reason))
    }
  }

  const save = async () => {
    const normalizedName = name.trim()
    if (!normalizedName || normalizedName.length > 120) {
      setError('Enter a module name between 1 and 120 characters.')
      return
    }
    if (!source.trim() || new Blob([source]).size > maxScriptBytes) {
      setError('Add source code no larger than 128 KiB before saving.')
      return
    }
    if (modules.some(module =>
      module.id !== selectedId && module.name.toLowerCase() === normalizedName.toLowerCase(),
    )) {
      setError('A module with that name already exists.')
      return
    }

    setSaving(true)
    setError('')
    try {
      const saved = await saveScriptModule({
        id: selectedId || crypto.randomUUID(),
        name: normalizedName,
        language,
        source,
        updatedAtUnixMs: Date.now(),
      })
      setModules(current => [saved, ...current.filter(module => module.id !== saved.id)])
      setSelectedId(saved.id)
      setOutput('')
    } catch (reason) {
      console.error('Could not save the local script module.', reason)
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setSaving(false)
    }
  }

  const remove = async () => {
    const selected = modules.find(module => module.id === selectedId)
    if (!selected || !window.confirm(`Delete the saved module "${selected.name}" from TROJAN?`)) return
    try {
      await deleteScriptModule(selected.id)
      setModules(current => current.filter(module => module.id !== selected.id))
      startNew()
    } catch (reason) {
      console.error('Could not delete the local script module.', reason)
      setError(reason instanceof Error ? reason.message : String(reason))
    }
  }

  const run = async () => {
    if (!source.trim() || running) return
    const permissionWarning = language === 'python'
      ? 'Python scripts run with your Windows user permissions and can read or change files and start processes.'
      : 'JavaScript runs in a separate Web Worker without direct access to TROJAN native commands. Common network APIs are disabled.';
    if (!window.confirm(`Run "${name.trim() || 'untitled module'}" now?\n\n${permissionWarning}\n\nReview the complete source in the editor before continuing. TROJAN will not run it automatically.`)) return

    setRunning(true)
    setError('')
    setOutput('')
    try {
      if (language === 'python') {
        const result = await runPythonModule(source)
        setOutput(formatExecutionResult(result))
      } else {
        setOutput(await runJavaScriptInWorker(source))
      }
    } catch (reason) {
      console.error(`The ${language} script module failed.`, reason)
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setRunning(false)
    }
  }

  return <div className="script-modules">
    <div className="script-module-intro">
      <div><b>User-created script modules</b><span>Import a file from this device or write a script here. JavaScript and Python are supported.</span></div>
      <div className="script-module-actions">
        <label className="secondary-button"><FilePlus2/>Import script<input type="file" accept=".js,.py,text/javascript,text/x-python" onChange={event => void importFile(event)}/></label>
        <button className="primary" onClick={startNew}><Plus/>New module</button>
      </div>
    </div>
    {!isNativeDesktop() && <div className="module-notice" role="status"><Code2/><div><b>Desktop app required</b><span>Saved modules and Python execution are available in the TROJAN desktop app.</span></div></div>}
    {isNativeDesktop() && <div className="script-module-layout">
      <aside className="panel script-module-list">
        <header><span>LOCAL MODULES ({modules.length}/50)</span><button aria-label="Refresh modules" title="Refresh" disabled={loading} onClick={() => void refresh()}><RefreshCw/></button></header>
        {modules.map(module => <button key={module.id} className={module.id === selectedId ? 'script-module-item active' : 'script-module-item'} onClick={() => openModule(module)}>
          <Code2/><span><b>{module.name}</b><small>{module.language} · {new Date(module.updatedAtUnixMs).toLocaleDateString()}</small></span>
        </button>)}
        {modules.length === 0 && <p className="script-module-empty">No saved scripts yet. Create or import one to get started.</p>}
      </aside>
      <section className="panel script-module-editor">
        <header><b>{selectedId ? 'Edit script module' : 'New script module'}</b><span>Saved in TROJAN’s local application-data folder.</span></header>
        <label>Module name<input maxLength={120} value={name} onChange={event => setName(event.target.value)} placeholder="My local script"/></label>
        <label>Language<select value={language} onChange={event => {
          const value = event.currentTarget.value
          if (value === 'javascript' || value === 'python') setLanguage(value)
        }}><option value="javascript">JavaScript</option><option value="python">Python</option></select></label>
        <label>Source code<textarea maxLength={maxScriptBytes} spellCheck={false} value={source} onChange={event => setSource(event.target.value)} placeholder={language === 'python' ? 'print("Hello from TROJAN")' : 'console.log("Hello from TROJAN")'}/></label>
        <p className="module-privacy">Maximum 128 KiB per script. Classic JavaScript without ES module imports runs in a Web Worker for up to 10 seconds. Python requires the Python launcher and runs with your Windows account permissions for up to 30 seconds; Python can read or change local files and start processes. Processes it starts may continue after the runner stops.</p>
        {error && <p className="module-error" role="alert">{error}</p>}
        <div className="script-module-actions">
          <button className="secondary-button" disabled={!source.trim() || running} onClick={() => void run()}><Play/>{running ? 'Running…' : 'Run with confirmation'}</button>
          <button className="primary" disabled={saving} onClick={() => void save()}><Save/>{saving ? 'Saving…' : 'Save module'}</button>
          {selectedId && <button className="secondary-button script-module-delete" onClick={() => void remove()}><Trash2/>Delete</button>}
        </div>
        {output && <pre className="script-module-output" aria-live="polite">{output}</pre>}
      </section>
    </div>}
  </div>
}
