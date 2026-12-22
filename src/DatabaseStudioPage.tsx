import { useState } from 'react'
import { Database, Play, RefreshCw } from 'lucide-react'
import {
  connectDatabase,
  executeDatabaseQuery,
  type DatabaseEngine,
  type DatabaseQueryResult,
  type DatabaseTable,
} from './core/desktopModules'
import { isNativeDesktop } from './core/monitoring'

const starterQuery = 'SELECT 1;'

function quoteIdentifier(identifier: string, engine: DatabaseEngine): string {
  return engine === 'postgres'
    ? `"${identifier.replace(/"/g, '""')}"`
    : `\`${identifier.replace(/`/g, '``')}\``
}

function tableQuery(table: DatabaseTable, engine: DatabaseEngine): string {
  return `SELECT * FROM ${quoteIdentifier(table.schema, engine)}.${quoteIdentifier(table.name, engine)} LIMIT 100;`
}

export default function DatabaseStudioPage() {
  const [engine, setEngine] = useState<DatabaseEngine>('postgres')
  const [connectionString, setConnectionString] = useState('')
  const [tables, setTables] = useState<DatabaseTable[]>([])
  const [connectionVerified, setConnectionVerified] = useState(false)
  const [query, setQuery] = useState(starterQuery)
  const [result, setResult] = useState<DatabaseQueryResult | null>(null)
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const testConnection = async () => {
    if (!connectionString.trim() || loading) return
    setLoading(true)
    setError('')
    setNotice('')
    setResult(null)
    try {
      const availableTables = await connectDatabase(engine, connectionString)
      setTables(availableTables)
      setConnectionVerified(true)
      setNotice(`Connection verified. Found ${availableTables.length} table${availableTables.length === 1 ? '' : 's'}. Credentials are kept in memory only.`)
    } catch (reason) {
      console.error(`Could not connect to the ${engine} database.`, reason)
      setConnectionVerified(false)
      setTables([])
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setLoading(false)
    }
  }

  const runQuery = async () => {
    if (!connectionVerified || !query.trim() || loading) return
    if (!window.confirm('Run this SQL against the selected database? SQL can read or change data and schema. Confirm that you trust this query.')) return
    setLoading(true)
    setError('')
    setNotice('')
    setResult(null)
    try {
      setResult(await executeDatabaseQuery(engine, connectionString, query))
    } catch (reason) {
      console.error('The Database Studio query failed.', reason)
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setLoading(false)
    }
  }

  return <>
    <div className="page-heading"><div><p>POSTGRESQL • MYSQL • MANUAL QUERIES</p><h1>Database Studio</h1></div></div>
    {!isNativeDesktop() && <div className="module-notice" role="status"><Database/><div><b>Desktop app required</b><span>Database connections are available in the TROJAN desktop app.</span></div></div>}
    {isNativeDesktop() && <>
      <p className="playground-privacy">Connect to a PostgreSQL or MySQL database with a connection URL. Credentials are not saved. Queries run only after confirmation, with a 20-second limit and a maximum of 500 returned rows.</p>
      <section className="panel database-connection">
        <label>Database engine<select value={engine} onChange={event => {
          const value = event.currentTarget.value
          if (value === 'postgres' || value === 'mysql') {
            setEngine(value)
            setConnectionVerified(false)
            setTables([])
          }
        }}><option value="postgres">PostgreSQL</option><option value="mysql">MySQL</option></select></label>
        <label className="database-connection-string">Connection URL<input type="password" autoComplete="off" spellCheck={false} value={connectionString} onChange={event => {
          setConnectionString(event.target.value)
          setConnectionVerified(false)
          setTables([])
        }} placeholder={engine === 'postgres' ? 'postgresql://user:password@host:5432/database' : 'mysql://user:password@host:3306/database'}/></label>
        <button className="primary" type="button" disabled={loading || !connectionString.trim()} onClick={() => void testConnection()}><RefreshCw/>{loading ? 'Connecting…' : 'Test connection'}</button>
      </section>
      {error && <p className="workbench-error" role="alert">{error}</p>}
      {notice && <p className="workbench-notice" role="status">{notice}</p>}
      {connectionVerified && <div className="database-studio-layout">
        <aside className="panel database-tables">
          <header className="panel-title"><div><span>DATABASE</span><h2>Tables ({tables.length})</h2></div></header>
          <div>{tables.map(table => <button key={`${table.schema}.${table.name}`} type="button" onClick={() => setQuery(tableQuery(table, engine))}><Database/><span>{table.schema}.{table.name}</span></button>)}</div>
          {tables.length === 0 && <p>No tables found in this database.</p>}
        </aside>
        <section className="panel database-query">
          <header className="panel-title"><div><span>SQL EDITOR</span><h2>{engine === 'postgres' ? 'PostgreSQL' : 'MySQL'}</h2></div></header>
          <form onSubmit={event => { event.preventDefault(); void runQuery() }}>
            <textarea aria-label="SQL query" spellCheck={false} maxLength={64 * 1024} value={query} onChange={event => setQuery(event.target.value)} />
            <button className="primary" type="submit" disabled={loading || !query.trim()}><Play/>{loading ? 'Running…' : 'Run with confirmation'}</button>
          </form>
          {result && <div className="database-query-result">
            <span>{result.rows.length} row{result.rows.length === 1 ? '' : 's'} returned{result.truncated ? ' · display limited to 500 rows' : ''}</span>
            {result.columns.length > 0
              ? <div className="database-result-scroll"><table><thead><tr>{result.columns.map((column, index) => <th key={`${column}-${index}`}>{column}</th>)}</tr></thead><tbody>{result.rows.map((row, rowIndex) => <tr key={rowIndex}>{row.map((cell, cellIndex) => <td key={`${rowIndex}-${cellIndex}`}>{cell}</td>)}</tr>)}</tbody></table></div>
              : <p>Statement completed without returning rows.</p>}
          </div>}
        </section>
      </div>}
    </>}
  </>
}
