import { useState } from 'react'
import { Globe, Send } from 'lucide-react'

type RequestMethod = 'GET' | 'POST' | 'PUT' | 'PATCH' | 'DELETE' | 'HEAD'

type ApiResponse = {
  status: number
  statusText: string
  durationMs: number
  headers: string[]
  body: string
  truncated: boolean
}

const requestMethods: RequestMethod[] = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD']
const maxRequestBodyBytes = 64 * 1024
const maxResponseBytes = 1024 * 1024
const requestTimeoutMs = 20_000

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

async function readResponseBody(response: Response): Promise<{ body: string; truncated: boolean }> {
  if (!response.body) return { body: '', truncated: false }
  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let body = ''
  let bytesRead = 0
  let truncated = false
  while (true) {
    const { done, value } = await reader.read()
    if (done) break
    const remaining = maxResponseBytes - bytesRead
    const retained = value.subarray(0, Math.max(0, remaining))
    body += decoder.decode(retained, { stream: true })
    bytesRead += retained.byteLength
    if (retained.byteLength < value.byteLength) {
      truncated = true
      await reader.cancel()
      break
    }
  }
  body += decoder.decode()
  return { body, truncated }
}

export default function APIPlaygroundPage() {
  const [url, setUrl] = useState('')
  const [method, setMethod] = useState<RequestMethod>('GET')
  const [headersText, setHeadersText] = useState('{}')
  const [body, setBody] = useState('')
  const [response, setResponse] = useState<ApiResponse | null>(null)
  const [error, setError] = useState('')
  const [sending, setSending] = useState(false)

  const sendRequest = async () => {
    if (sending) return
    setError('')
    setResponse(null)

    let target: URL
    try {
      if (url.trim().length > 4096) throw new Error('The request URL must be no longer than 4,096 characters.')
      target = new URL(url.trim())
      if (target.protocol !== 'https:' || target.username || target.password) {
        throw new Error('Enter an HTTPS URL without embedded credentials.')
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Enter a valid HTTPS URL.')
      return
    }

    let requestHeaders: Headers
    try {
      const parsed: unknown = JSON.parse(headersText)
      if (!isRecord(parsed)) {
        throw new Error('Headers must be a JSON object with string values.')
      }
      requestHeaders = new Headers()
      for (const [name, value] of Object.entries(parsed)) {
        if (typeof value !== 'string') throw new Error('Header values must be strings.')
        requestHeaders.set(name, value)
      }
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Enter valid JSON request headers.')
      return
    }

    if (new Blob([body]).size > maxRequestBodyBytes) {
      setError('The request body is limited to 64 KiB.')
      return
    }
    if (method === 'POST' || method === 'PUT' || method === 'PATCH' || method === 'DELETE') {
      if (!window.confirm(`Send this ${method} request to ${target.origin}? Review the URL, headers, and body first.`)) return
    }

    const controller = new AbortController()
    const timeout = window.setTimeout(() => controller.abort(), requestTimeoutMs)
    const startedAt = performance.now()
    setSending(true)
    try {
      const result = await fetch(target, {
        method,
        headers: requestHeaders,
        body: method === 'GET' || method === 'HEAD' || !body ? undefined : body,
        credentials: 'omit',
        redirect: 'error',
        signal: controller.signal,
      })
      const responseBody = await readResponseBody(result)
      const responseHeaders: string[] = []
      result.headers.forEach((value, name) => responseHeaders.push(`${name}: ${value}`))
      setResponse({
        status: result.status,
        statusText: result.statusText,
        durationMs: Math.round(performance.now() - startedAt),
        headers: responseHeaders,
        ...responseBody,
      })
    } catch (reason) {
      console.error('The API Playground request failed.', reason)
      setError(controller.signal.aborted
        ? 'The request timed out after 20 seconds.'
        : reason instanceof Error ? `${reason.message}. The endpoint may reject cross-origin requests (CORS).` : String(reason))
    } finally {
      window.clearTimeout(timeout)
      setSending(false)
    }
  }

  return <>
    <div className="page-heading"><div><p>MANUAL HTTPS • ONE REQUEST AT A TIME</p><h1>API Playground</h1></div></div>
    <p className="playground-privacy">Requests are sent only when you click Send. HTTPS only, redirects blocked, cookies omitted, no scanning or request sequences. Request data and credentials are not saved. Browser CORS rules apply.</p>
    <section className="panel api-playground-request">
      <div className="api-request-line">
        <select aria-label="HTTP method" value={method} onChange={event => setMethod(event.target.value as RequestMethod)}>{requestMethods.map(value => <option key={value} value={value}>{value}</option>)}</select>
        <input aria-label="HTTPS request URL" type="url" value={url} onChange={event => setUrl(event.target.value)} placeholder="https://api.example.com/v1/resource" spellCheck={false}/>
        <button className="primary" type="button" disabled={sending || !url.trim()} onClick={() => void sendRequest()}><Send/>{sending ? 'Sending…' : 'Send'}</button>
      </div>
      <div className="api-request-editors">
        <label>Headers <small>JSON object; values are kept in memory only.</small><textarea spellCheck={false} value={headersText} onChange={event => setHeadersText(event.target.value)} /></label>
        {method !== 'GET' && method !== 'HEAD' && <label>Request body <small>Maximum 64 KiB.</small><textarea spellCheck={false} value={body} onChange={event => setBody(event.target.value)} placeholder={'{"example": true}'}/></label>}
      </div>
    </section>
    {error && <p className="workbench-error" role="alert">{error}</p>}
    <section className="panel api-playground-response">
      <header className="panel-title"><div><span>RESPONSE</span><h2>{response ? `${response.status} ${response.statusText}` : sending ? 'Waiting for response…' : 'No response yet'}</h2></div><span>{response ? `${response.durationMs} ms` : <Globe/>}</span></header>
      {response && <>
        <details className="api-response-headers"><summary>Response headers ({response.headers.length})</summary><pre>{response.headers.join('\n') || 'No readable response headers.'}</pre></details>
        <pre className="api-response-body">{response.body || 'The response has an empty body.'}{response.truncated ? '\n\n[Response truncated at 1 MiB]' : ''}</pre>
      </>}
    </section>
  </>
}
