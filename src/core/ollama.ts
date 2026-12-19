import { invoke } from '@tauri-apps/api/core'
import { isNativeDesktop } from './monitoring'

const connectionStorageKey = 'trojan.ollama.connections.v1'

export type OllamaConnection = {
  id: string
  name: string
  endpoint: string
  provider: 'ollama' | 'localai' | 'openai-compatible'
  apiKeyConfigured?: boolean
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
    && (value.provider === undefined || value.provider === 'ollama' || value.provider === 'localai' || value.provider === 'openai-compatible')
    && (value.apiKeyConfigured === undefined || typeof value.apiKeyConfigured === 'boolean')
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

export function normalizeOpenAIEndpoint(value: string): string {
  let endpoint: URL
  try {
    endpoint = new URL(value.trim())
  } catch {
    throw new Error('Enter a valid HTTPS OpenAI-compatible API URL.')
  }

  const loopbackHosts = ['localhost', '127.0.0.1', '[::1]']
  const localHttp = endpoint.protocol === 'http:' && loopbackHosts.includes(endpoint.hostname.toLowerCase())
  if ((endpoint.protocol !== 'https:' && !localHttp)
    || endpoint.username
    || endpoint.password
    || endpoint.search
    || endpoint.hash) {
    throw new Error('API endpoints must use HTTPS (or HTTP on loopback) and cannot include credentials or query parameters.')
  }
  const path = endpoint.pathname.replace(/\/+$/, '')
  return `${endpoint.origin}${path}`
}

export function normalizeLocalAIEndpoint(value: string): string {
  let endpoint: URL
  try {
    endpoint = new URL(value.trim())
  } catch {
    throw new Error('Enter a valid LocalAI loopback URL, such as http://127.0.0.1:8080/v1.')
  }
  const loopbackHosts = ['localhost', '127.0.0.1', '[::1]']
  if (endpoint.protocol !== 'http:'
    || !loopbackHosts.includes(endpoint.hostname.toLowerCase())
    || endpoint.username
    || endpoint.password
    || endpoint.search
    || endpoint.hash) {
    throw new Error('LocalAI connections must use loopback HTTP without credentials or query parameters.')
  }
  return `${endpoint.origin}${endpoint.pathname.replace(/\/+$/, '')}`
}

function normalizeConnection(connection: OllamaConnection): OllamaConnection {
  const provider = connection.provider ?? 'ollama'
  return {
    ...connection,
    provider,
    endpoint: provider === 'ollama'
      ? normalizeOllamaEndpoint(connection.endpoint)
      : provider === 'localai'
        ? normalizeLocalAIEndpoint(connection.endpoint)
        : normalizeOpenAIEndpoint(connection.endpoint),
    apiKeyConfigured: provider === 'openai-compatible' && connection.apiKeyConfigured === true,
  }
}

export function loadOllamaConnections(): OllamaConnectionLoad {
  try {
    const stored = window.localStorage.getItem(connectionStorageKey)
    if (stored === null) return { connections: [], error: null }

    const parsed: unknown = JSON.parse(stored)
    if (!Array.isArray(parsed) || !parsed.every(isOllamaConnection)) {
      throw new Error('Saved Ollama connections have an invalid format.')
    }

    const connections = parsed.map(normalizeConnection)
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
      throw new Error('The AI provider request timed out.')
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

async function getApiKey(connection: OllamaConnection): Promise<string> {
  if (!connection.apiKeyConfigured) return ''
  if (!isNativeDesktop()) {
    throw new Error('OpenAI-compatible API keys are available only in the TROJAN desktop app.')
  }
  const apiKey: unknown = await invoke('read_ai_api_key', { providerId: connection.id })
  if (typeof apiKey !== 'string' || !apiKey) {
    throw new Error('No API key is saved for this provider. Remove it and add it again with a key.')
  }
  return apiKey
}

function getOpenAIEndpoint(connection: OllamaConnection): string {
  return normalizeOpenAIEndpoint(connection.endpoint)
}

function requireCompatibleProvider(connection: OllamaConnection): void {
  if (connection.provider !== 'openai-compatible') {
    throw new Error('This action is available only for OpenAI-compatible providers.')
  }
}

export async function fetchProviderModels(connection: OllamaConnection): Promise<OllamaModel[]> {
  if (connection.provider === 'ollama') return fetchOllamaModels(connection)
  if (connection.provider !== 'localai') requireCompatibleProvider(connection)
  const providerName = connection.provider === 'localai' ? 'LocalAI' : 'API provider'
  const apiKey = connection.provider === 'localai' ? '' : await getApiKey(connection)
  const endpoint = connection.provider === 'localai'
    ? normalizeLocalAIEndpoint(connection.endpoint)
    : getOpenAIEndpoint(connection)
  const response = await fetchWithTimeout(`${endpoint}/models`, {
    headers: apiKey ? { Authorization: `Bearer ${apiKey}` } : undefined,
  })
  if (!response.ok) throw new Error(`${providerName} returned HTTP ${response.status} while listing models.`)

  const payload: unknown = await response.json()
  if (!isRecord(payload) || !Array.isArray(payload.data)) {
    throw new Error(`${providerName} returned an invalid model list.`)
  }
  const models = payload.data
    .filter((model): model is Record<string, unknown> => isRecord(model) && typeof model.id === 'string')
    .map(model => ({ name: model.id as string }))
  if (models.length !== payload.data.length || models.some(model => !model.name.trim())) {
    throw new Error(`${providerName} returned an invalid model list.`)
  }
  return models
}

export async function storeAIProviderKey(providerId: string, apiKey: string): Promise<void> {
  if (!isNativeDesktop()) {
    throw new Error('Secure API key storage is available only in the TROJAN Windows desktop app.')
  }
  await invoke('store_ai_api_key', { providerId, apiKey })
}

export async function deleteAIProviderKey(providerId: string): Promise<void> {
  if (!isNativeDesktop()) {
    throw new Error('Secure API key storage is available only in the TROJAN Windows desktop app.')
  }
  await invoke('delete_ai_api_key', { providerId })
}

export async function pullOllamaModel(
  connection: OllamaConnection,
  modelName: string,
  onProgress: (progress: string) => void,
): Promise<void> {
  if (connection.provider !== 'ollama') {
    throw new Error('Model downloads are available only for Ollama connections.')
  }
  const model = modelName.trim()
  if (!model || model.length > 200 || [...model].some(character => character.charCodeAt(0) < 32)) {
    throw new Error('Enter a valid Ollama model name.')
  }
  const endpoint = normalizeOllamaEndpoint(connection.endpoint)
  const response = await fetchWithTimeout(`${endpoint}/api/pull`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ name: model, stream: true }),
  }, 900_000)
  if (!response.ok) {
    throw new Error(`Ollama returned HTTP ${response.status} while downloading the model.`)
  }
  if (!response.body) throw new Error('Ollama did not provide model download progress.')

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let buffer = ''
  const readProgress = (line: string) => {
    if (!line.trim()) return
    const payload: unknown = JSON.parse(line)
    if (!isRecord(payload)) throw new Error('Ollama returned invalid model download progress.')
    if (typeof payload.error === 'string') throw new Error(`Ollama could not download the model: ${payload.error}`)
    const status = typeof payload.status === 'string' ? payload.status : 'Downloading model'
    const completed = typeof payload.completed === 'number' ? payload.completed : null
    const total = typeof payload.total === 'number' ? payload.total : null
    onProgress(completed !== null && total !== null && total > 0
      ? `${status} (${Math.min(100, Math.round(completed / total * 100))}%)`
      : status)
  }
  try {
    while (true) {
      const { done, value } = await reader.read()
      buffer += decoder.decode(value, { stream: !done })
      const lines = buffer.split('\n')
      buffer = lines.pop() ?? ''
      for (const line of lines) readProgress(line)
      if (done) break
    }
    readProgress(buffer)
  } catch (error) {
    await reader.cancel()
    throw error
  }
}

async function sendCompatibleChat(
  connection: OllamaConnection,
  model: string,
  messages: OllamaChatMessage[],
): Promise<string> {
  if (connection.provider !== 'localai') requireCompatibleProvider(connection)
  const apiKey = connection.provider === 'localai' ? '' : await getApiKey(connection)
  const endpoint = connection.provider === 'localai'
    ? normalizeLocalAIEndpoint(connection.endpoint)
    : getOpenAIEndpoint(connection)
  const response = await fetchWithTimeout(`${endpoint}/chat/completions`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      ...(apiKey ? { Authorization: `Bearer ${apiKey}` } : {}),
    },
    body: JSON.stringify({ model, messages, stream: false }),
  }, 120_000)
  const providerName = connection.provider === 'localai' ? 'LocalAI' : 'API provider'
  if (!response.ok) throw new Error(`${providerName} returned HTTP ${response.status} while generating a response.`)

  const payload: unknown = await response.json()
  if (!isRecord(payload)
    || !Array.isArray(payload.choices)
    || !isRecord(payload.choices[0])
    || !isRecord(payload.choices[0].message)
    || typeof payload.choices[0].message.content !== 'string') {
    throw new Error(`${providerName} returned an invalid chat response.`)
  }
  return payload.choices[0].message.content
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

async function sendProviderChat(
  connection: OllamaConnection,
  model: string,
  messages: OllamaChatMessage[],
): Promise<string> {
  if (connection.provider === 'openai-compatible' || connection.provider === 'localai') {
    return sendCompatibleChat(connection, model, messages)
  }
  return sendOllamaChat(connection, model, messages)
}

export async function sendAIMessage(
  connection: OllamaConnection,
  model: string,
  message: string,
  history: OllamaChatMessage[] = [],
): Promise<string> {
  return sendProviderChat(connection, model, [...history, { role: 'user', content: message }])
}

export async function generateAIProjectDraft(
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
  return sendProviderChat(connection, model, [
    { role: 'system', content: systemPrompt },
    ...history.slice(-12),
    { role: 'user', content: request },
  ])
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
