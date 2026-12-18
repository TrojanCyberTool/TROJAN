import { useMemo, useState, type ChangeEvent } from 'react'
import { Braces, Check, Copy, Download, Minimize2, Search, WandSparkles } from 'lucide-react'

type JsonValidation = {
  valid: boolean
  message: string
}

function validateJson(source: string): JsonValidation {
  if (!source.trim()) return { valid: false, message: 'Enter JSON to validate.' }
  try {
    JSON.parse(source)
    return { valid: true, message: 'Valid JSON' }
  } catch (error) {
    return {
      valid: false,
      message: error instanceof Error ? error.message : 'Invalid JSON',
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function TreeNode({ name, value, depth = 0 }: { name?: string; value: unknown; depth?: number }) {
  const isObject = isRecord(value)
  const isArray = Array.isArray(value)
  const isContainer = isObject || isArray
  const entries = isObject
    ? Object.entries(value)
    : isArray
      ? value.map((item, index) => [String(index), item] as [string, unknown])
      : null

  if (!isContainer) {
    const primitive = typeof value === 'string'
      ? `"${value}"`
      : value === null
        ? 'null'
        : String(value)
    return <div className="json-tree-row" style={{ paddingLeft: `${depth * 14}px` }}>
      {name !== undefined && <span className="json-tree-key">{name}: </span>}
      <span className={typeof value === 'string' ? 'json-tree-string' : 'json-tree-value'}>{primitive}</span>
    </div>
  }

  return <details className="json-tree-node" open={depth < 3} style={{ marginLeft: `${depth * 14}px` }}>
    <summary>{name !== undefined ? `${name}: ` : ''}{isArray ? `[${entries?.length ?? 0}]` : `{${entries?.length ?? 0}}`}</summary>
    <div>{entries?.map(([key, item]) => <TreeNode key={key} name={key} value={item} depth={depth + 1}/>)}</div>
  </details>
}

export default function JSONStudioPage() {
  const [source, setSource] = useState('{\n  "name": "TROJAN",\n  "local": true,\n  "tools": ["terminal", "json", "ai"]\n}')
  const [comparison, setComparison] = useState('')
  const [query, setQuery] = useState('')
  const [status, setStatus] = useState('')
  const validation = useMemo(() => validateJson(source), [source])
  const parsed = useMemo(() => {
    try {
      return JSON.parse(source) as unknown
    } catch {
      return null
    }
  }, [source])

  const format = (indent = 2) => {
    try {
      setSource(JSON.stringify(JSON.parse(source), null, indent))
      setStatus('Formatted JSON')
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not format JSON')
    }
  }

  const minify = () => {
    try {
      setSource(JSON.stringify(JSON.parse(source)))
      setStatus('Minified JSON')
    } catch (error) {
      setStatus(error instanceof Error ? error.message : 'Could not minify JSON')
    }
  }

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(source)
      setStatus('Copied to clipboard')
    } catch {
      setStatus('Clipboard access was unavailable')
    }
  }

  const download = () => {
    const url = URL.createObjectURL(new Blob([source], { type: 'application/json' }))
    const link = document.createElement('a')
    link.href = url
    link.download = 'trojan-data.json'
    link.click()
    URL.revokeObjectURL(url)
  }

  const loadFile = (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.currentTarget.files?.[0]
    if (!file) return
    if (file.size > 5 * 1024 * 1024) {
      setStatus('Choose a JSON file smaller than 5 MiB.')
      return
    }
    void file.text().then(setSource).catch(() => setStatus('Could not read the selected file'))
  }

  const comparisonResult = useMemo(() => {
    if (!comparison.trim()) return 'Comparison input is empty.'
    try {
      const left = JSON.parse(source)
      const right = JSON.parse(comparison)
      return JSON.stringify(left) === JSON.stringify(right)
        ? 'The two JSON documents are structurally equal.'
        : 'The documents differ.'
    } catch (error) {
      return error instanceof Error ? error.message : 'Comparison input is invalid.'
    }
  }, [source, comparison])

  return <div className="json-studio">
    <div className="page-heading">
      <div><p>LOCAL DATA TOOL</p><h1>JSON Studio</h1></div>
      <div className="json-heading-actions">
        <label className="secondary-button">Open file<input type="file" accept=".json,application/json" onChange={loadFile}/></label>
        <button className="secondary-button" onClick={() => void copy()}><Copy/>Copy</button>
        <button className="primary" onClick={download}><Download/>Export</button>
      </div>
    </div>
    <div className="json-toolbar">
      <button className="secondary-button" onClick={() => format()}><WandSparkles/>Format</button>
      <button className="secondary-button" onClick={minify}><Minimize2/>Minify</button>
      <button className="secondary-button" onClick={() => format(4)}>Indent 4</button>
      <label><Search/><input value={query} onChange={event => setQuery(event.target.value)} placeholder="Find in tree"/></label>
      <span className={validation.valid ? 'json-valid' : 'json-invalid'}><Check/> {validation.message}</span>
    </div>
    {status && <p className="json-status" role="status">{status}</p>}
    <div className="json-studio-grid">
      <article className="panel json-editor-panel">
        <header className="panel-title"><div><span>EDITOR</span><h2>JSON source</h2></div></header>
        <textarea value={source} onChange={event => setSource(event.target.value)} spellCheck={false} aria-label="JSON source"/>
      </article>
      <article className="panel json-tree-panel">
        <header className="panel-title"><div><span>TREE VIEW</span><h2>Structure</h2></div><Braces/></header>
        <div className="json-tree">
          {validation.valid && parsed !== null
            ? <TreeNode value={parsed}/>
            : <p className="json-empty">Resolve validation errors to view the tree.</p>}
          {query.trim() && validation.valid && <p className="json-filter-note">Tree search: use browser Find (Ctrl+F) for "{query}".</p>}
        </div>
      </article>
      <article className="panel json-compare-panel">
        <header className="panel-title"><div><span>COMPARISON</span><h2>Compare JSON</h2></div></header>
        <textarea value={comparison} onChange={event => setComparison(event.target.value)} spellCheck={false} aria-label="JSON comparison source" placeholder="Paste a second JSON document"/>
        <p className={comparison ? 'json-compare-result' : 'json-compare-result muted'}>{comparisonResult}</p>
      </article>
    </div>
  </div>
}
