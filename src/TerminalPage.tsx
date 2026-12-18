import { useState, type FormEvent } from 'react'
import { AlertTriangle, Play, Trash2 } from 'lucide-react'
import { runTerminalCommand, type CommandResult } from './core/desktopModules'
import { isNativeDesktop } from './core/monitoring'

type TerminalEntry = {
  id: string
  command: string
  result: CommandResult | null
  error: string | null
}

function formatResult(result: CommandResult): string {
  const sections = [
    result.stdout && result.stdout.trimEnd(),
    result.stderr && `Error output:\n${result.stderr.trimEnd()}`,
    result.exitCode !== null && `Exit code: ${result.exitCode}`,
    result.timedOut && 'Command stopped after the 30-second limit.',
    result.outputTruncated && 'A stdout/stderr stream exceeded its 128 KiB limit.',
  ].filter(Boolean)
  return sections.join('\n\n') || 'Command completed with no output.'
}

export default function TerminalPage() {
  const [command, setCommand] = useState('')
  const [entries, setEntries] = useState<TerminalEntry[]>([])
  const [running, setRunning] = useState(false)

  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const submittedCommand = command.trim()
    if (!submittedCommand || running) return
    const confirmed = window.confirm(
      `Run this PowerShell command as your Windows user?\n\n${submittedCommand.slice(0, 1000)}${submittedCommand.length > 1000 ? '\n…' : ''}\n\nCommands can read and modify files, start processes, and access resources available to your account. TROJAN does not inspect or rewrite commands.`,
    )
    if (!confirmed) return

    const id = crypto.randomUUID()
    setCommand('')
    setRunning(true)
    setEntries(current => [{ id, command: submittedCommand, result: null, error: null }, ...current].slice(0, 25))
    try {
      const result = await runTerminalCommand(submittedCommand)
      setEntries(current => current.map(entry => entry.id === id ? { ...entry, result } : entry))
    } catch (reason) {
      console.error('The local PowerShell command failed.', reason)
      setEntries(current => current.map(entry => entry.id === id
        ? { ...entry, error: reason instanceof Error ? reason.message : String(reason) }
        : entry))
    } finally {
      setRunning(false)
    }
  }

  return <div className="terminal-page">
    <div className="page-heading"><div><p>USER-STARTED POWERSHELL • WINDOWS</p><h1>Terminal</h1></div>
      <button className="secondary-button" disabled={entries.length === 0 || running} onClick={() => setEntries([])}><Trash2/>Clear output</button>
    </div>
    <div className="terminal-warning"><AlertTriangle/><div><b>Commands run with your Windows account permissions.</b><span>Review each command before confirming. TROJAN runs each entry in a new, non-interactive PowerShell process with a 30-second limit; shell state does not persist between entries. TROJAN can stop the PowerShell process at the limit, but processes it started may continue. Output is capped at 256 KiB.</span></div></div>
    {!isNativeDesktop() && <div className="module-notice" role="status"><AlertTriangle/><div><b>Desktop app required</b><span>The PowerShell runner is available only in the TROJAN Windows desktop app.</span></div></div>}
    {isNativeDesktop() && <section className="panel terminal-console">
      <div className="terminal-toolbar"><i/><i/><i/><span>POWERSHELL • LOCAL USER</span></div>
      <div className="terminal-output" aria-live="polite">
        {entries.length === 0 && <p className="terminal-empty">No commands have been run. Enter a command below to begin.</p>}
        {entries.map(entry => <article className="terminal-entry" key={entry.id}>
          <div className="terminal-command"><span>PS &gt;</span><pre>{entry.command}</pre></div>
          {entry.result ? <pre className="terminal-result">{formatResult(entry.result)}</pre> : null}
          {entry.error && <pre className="terminal-result terminal-error" role="alert">{entry.error}</pre>}
          {!entry.result && !entry.error && <p className="terminal-pending">Running…</p>}
        </article>)}
      </div>
      <form className="terminal-composer" onSubmit={event => void submit(event)}>
        <label htmlFor="terminal-command">PowerShell command</label>
        <textarea id="terminal-command" autoComplete="off" maxLength={8192} spellCheck={false} value={command} onChange={event => setCommand(event.target.value)} placeholder="Get-Process | Select-Object -First 10" rows={3}/>
        <div><span>One command per process · 8 KiB maximum</span><button className="primary" type="submit" disabled={running || !command.trim()}><Play/>{running ? 'Running…' : 'Run command'}</button></div>
      </form>
    </section>}
  </div>
}
