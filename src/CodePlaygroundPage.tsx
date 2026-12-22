import { useState } from 'react'
import { Play, RotateCcw } from 'lucide-react'
import { runJavaScriptInWorker } from './core/javascriptWorker'

const starterCode = `const numbers = [2, 4, 6, 8];
console.log("Numbers:", numbers);
console.log("Average:", numbers.reduce((sum, number) => sum + number, 0) / numbers.length);`

export default function CodePlaygroundPage() {
  const [source, setSource] = useState(starterCode)
  const [output, setOutput] = useState('')
  const [error, setError] = useState('')
  const [running, setRunning] = useState(false)

  const run = async () => {
    if (!source.trim() || running) return
    if (!window.confirm('Run this JavaScript in a temporary Web Worker? Network APIs and direct access to TROJAN native commands are disabled.')) return
    setRunning(true)
    setError('')
    setOutput('')
    try {
      setOutput(await runJavaScriptInWorker(source))
    } catch (reason) {
      console.error('Code Playground JavaScript execution failed.', reason)
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setRunning(false)
    }
  }

  return <>
    <div className="page-heading">
      <div><p>JAVASCRIPT • ISOLATED WORKER</p><h1>Code Playground</h1></div>
      <div className="playground-heading-actions">
        <button className="secondary-button" type="button" onClick={() => { setSource(starterCode); setOutput(''); setError('') }}><RotateCcw/>Reset</button>
        <button className="primary" type="button" disabled={running || !source.trim()} onClick={() => void run()}><Play/>{running ? 'Running…' : 'Run with confirmation'}</button>
      </div>
    </div>
    <p className="playground-privacy">JavaScript runs only when you click Run and confirm. It has no DOM, network APIs, or TROJAN native access, and is stopped after 10 seconds. Maximum source size: 128 KiB.</p>
    <div className="code-playground-layout">
      <section className="panel code-playground-editor">
        <header className="panel-title"><div><span>EDITOR</span><h2>JavaScript</h2></div><small>{new Blob([source]).size.toLocaleString()} / 131,072 bytes</small></header>
        <textarea aria-label="JavaScript source code" spellCheck={false} value={source} onChange={event => setSource(event.target.value)} />
      </section>
      <section className="panel code-playground-output">
        <header className="panel-title"><div><span>LOCAL EXECUTION</span><h2>Console output</h2></div></header>
        {error ? <pre className="playground-error" role="alert">{error}</pre> : <pre>{output || 'Run code to see its console output here.'}</pre>}
      </section>
    </div>
  </>
}
