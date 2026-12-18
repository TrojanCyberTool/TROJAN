const connectionStorageKey = 'trojan.ollama.connections.v1'

export type OllamaConnection = {
  id: string
  name: string
  endpoint: string
}

export type OllamaModel = {
  name: string
}

export type OllamaChatMessage = {
  role: 'system' | 'user' | 'assistant'
  content: string
}

export type OllamaConnectionLoad = {
  connections: OllamaConnection[]
  error: string | null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isOllamaConnection(value: unknown): value is OllamaConnection {
  if (!isRecord(value)) return false
  return typeof value.id === 'string'
    && value.id.length > 0
    && typeof value.name === 'string'
    && value.name.trim().length > 0
    && typeof value.endpoint === 'string'
}

function isOllamaModel(value: unknown): value is OllamaModel {
  return isRecord(value) && typeof value.name === 'string' && value.name.trim().length > 0
}

export function normalizeOllamaEndpoint(value: string): string {
  let endpoint: URL
  try {
    endpoint = new URL(value.trim())
  } catch {
    throw new Error('Enter a valid local Ollama URL, such as http://127.0.0.1:11434.')
  }

  const loopbackHosts = ['localhost', '127.0.0.1']
  if (endpoint.protocol !== 'http:'
    || !loopbackHosts.includes(endpoint.hostname.toLowerCase())
    || endpoint.username
    || endpoint.password
    || (endpoint.pathname !== '/' && endpoint.pathname !== '')
    || endpoint.search
    || endpoint.hash) {
    throw new Error('Ollama connections must use a loopback HTTP address without credentials or a path.')
  }
  return endpoint.origin
}

export function loadOllamaConnections(): OllamaConnectionLoad {
  try {
    const stored = window.localStorage.getItem(connectionStorageKey)
    if (stored === null) return { connections: [], error: null }

    const parsed: unknown = JSON.parse(stored)
    if (!Array.isArray(parsed) || !parsed.every(isOllamaConnection)) {
      throw new Error('Saved Ollama connections have an invalid format.')
    }

    const connections = parsed.map(connection => ({
      ...connection,
      endpoint: normalizeOllamaEndpoint(connection.endpoint),
    }))
    return { connections, error: null }
  } catch (error) {
    console.error('Could not load local Ollama connections.', error)
    return {
      connections: [],
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

export function saveOllamaConnections(connections: OllamaConnection[]): string | null {
  try {
    window.localStorage.setItem(connectionStorageKey, JSON.stringify(connections))
    return null
  } catch (error) {
    console.error('Could not save local Ollama connections.', error)
    return error instanceof Error ? error.message : String(error)
  }
}

async function fetchWithTimeout(url: string, init?: RequestInit, timeoutMs = 5000): Promise<Response> {
  const controller = new AbortController()
  const timeout = window.setTimeout(() => controller.abort(), timeoutMs)
  try {
    return await fetch(url, { ...init, signal: controller.signal })
  } catch (error) {
    if (error instanceof DOMException && error.name === 'AbortError') {
      throw new Error('The local Ollama request timed out.')
    }
    throw error
  } finally {
    window.clearTimeout(timeout)
  }
}

export async function fetchOllamaModels(connection: OllamaConnection): Promise<OllamaModel[]> {
  const endpoint = normalizeOllamaEndpoint(connection.endpoint)
  const response = await fetchWithTimeout(`${endpoint}/api/tags`)
  if (!response.ok) throw new Error(`Ollama returned HTTP ${response.status} while listing models.`)

  const payload: unknown = await response.json()
  if (!isRecord(payload) || !Array.isArray(payload.models)) {
    throw new Error('Ollama returned an invalid model list.')
  }
  const models = payload.models.filter(isOllamaModel)
  if (models.length !== payload.models.length) {
    throw new Error('Ollama returned an invalid model list.')
  }
  return models
}

async function sendOllamaChat(
  connection: OllamaConnection,
  model: string,
  messages: OllamaChatMessage[],
): Promise<string> {
  const endpoint = normalizeOllamaEndpoint(connection.endpoint)
  const response = await fetchWithTimeout(`${endpoint}/api/chat`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      model,
      messages,
      stream: false,
    }),
  }, 120_000)
  if (!response.ok) throw new Error(`Ollama returned HTTP ${response.status} while generating a response.`)

  const payload: unknown = await response.json()
  if (!isRecord(payload)
    || !isRecord(payload.message)
    || typeof payload.message.content !== 'string') {
    throw new Error('Ollama returned an invalid chat response.')
  }
  return payload.message.content
}

export async function sendOllamaMessage(
  connection: OllamaConnection,
  model: string,
  message: string,
  history: OllamaChatMessage[] = [],
): Promise<string> {
  return sendOllamaChat(connection, model, [...history, { role: 'user', content: message }])
}

export async function generateOllamaProjectDraft(
  connection: OllamaConnection,
  model: string,
  request: string,
  history: OllamaChatMessage[] = [],
): Promise<string> {
  const systemPrompt = [
    'You generate small, complete software project drafts for a local desktop workbench.',
    'Return exactly one JSON object with this shape: {"summary":"short summary","files":[{"path":"relative/path","content":"complete UTF-8 file contents"}]}.',
    'Do not wrap the JSON in Markdown fences or include text outside the JSON object.',
    'Create at most 50 files; each file must be at most 256 KiB and all files together at most 2 MiB.',
    'Use relative paths only. Never use absolute paths, parent traversal, hidden metadata paths, or shell scripts that perform destructive actions.',
    'Generated files are shown to the user for review. TROJAN will not execute generated code or shell commands.',
  ].join(' ')
  return sendOllamaChat(connection, model, [
    { role: 'system', content: systemPrompt },
    ...history.slice(-12),
    { role: 'user', content: request },
  ])
}
