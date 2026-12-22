import { useEffect, useMemo, useState, type FormEvent } from 'react'
import {
  Bot, Check, ChevronDown, Copy, Download, FileCode2, FolderGit2, HardDrive, Plus, RefreshCw, Search, Send, Trash2, Upload,
} from 'lucide-react'
import {
  deleteAIProviderKey,
  fetchProviderModels,
  generateAIProjectDraft,
  loadOllamaConnections,
  normalizeLocalAIEndpoint,
  normalizeOpenAIEndpoint,
  normalizeOllamaEndpoint,
  pullOllamaModel,
  saveOllamaConnections,
  sendAIMessage,
  storeAIProviderKey,
  type OllamaChatMessage,
  type OllamaConnection,
  type OllamaModel,
} from './core/ollama'
import {
  deleteLocalModelFile,
  getLocalModelDirectory,
  importLocalModelFile,
  listLocalModelFiles,
  listSavedProjects,
  saveGeneratedProject,
  type GeneratedProjectFile,
  type LocalModelFile,
  type SavedProject,
} from './core/desktopModules'
import { isNativeDesktop } from './core/monitoring'

const conversationsStorageKey = 'trojan.workbench.conversations.v1'
const maxStoredConversations = 8
const maxStoredMessages = 20
const maxStoredMessageCharacters = 8000

type WorkbenchMessage = {
  id: string
  role: 'user' | 'assistant'
  content: string
}

type Conversation = {
  id: string
  title: string
  updatedAt: number
  messages: WorkbenchMessage[]
}

type ProjectDraft = {
  summary: string
  files: GeneratedProjectFile[]
}

type DraftState = ProjectDraft & {
  name: string
  savedProject: SavedProject | null
}

type ConnectionStatus = {
  state: 'idle' | 'checking' | 'connected' | 'error'
  detail: string
}

type ConversationLoad = {
  conversations: Conversation[]
  error: string | null
}

const ollamaModelCatalog = [
  { name: 'Llama 3.2 · 3B', tag: 'llama3.2:3b', category: 'General', description: 'Compact general-purpose chat model for everyday local use.' },
  { name: 'Qwen 3 · 8B', tag: 'qwen3:8b', category: 'General', description: 'A versatile model with chat and reasoning capabilities.' },
  { name: 'Gemma 3 · 4B', tag: 'gemma3:4b', category: 'General', description: 'Lightweight multimodal-capable model family; Ollama support varies by tag.' },
  { name: 'Qwen 2.5 Coder · 7B', tag: 'qwen2.5-coder:7b', category: 'Coding', description: 'Code-focused model for programming questions and drafts.' },
  { name: 'DeepSeek R1 · 8B', tag: 'deepseek-r1:8b', category: 'Reasoning', description: 'Reasoning-oriented model; responses may take longer to generate.' },
]

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isWorkbenchMessage(value: unknown): value is WorkbenchMessage {
  return isRecord(value)
    && typeof value.id === 'string'
    && (value.role === 'user' || value.role === 'assistant')
    && typeof value.content === 'string'
}

function isConversation(value: unknown): value is Conversation {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.title === 'string'
    && typeof value.updatedAt === 'number'
    && Number.isFinite(value.updatedAt)
    && Array.isArray(value.messages)
    && value.messages.every(isWorkbenchMessage)
}

function loadConversations(): ConversationLoad {
  try {
    const stored = window.localStorage.getItem(conversationsStorageKey)
    if (stored === null) return { conversations: [], error: null }
    const parsed: unknown = JSON.parse(stored)
    if (!Array.isArray(parsed) || !parsed.every(isConversation)) {
      throw new Error('Saved workbench conversations have an invalid format.')
    }
    return { conversations: parsed, error: null }
  } catch (error) {
    console.error('Could not load local workbench conversations.', error)
    return {
      conversations: [],
      error: error instanceof Error ? error.message : String(error),
    }
  }
}

function createConversation(): Conversation {
  return {
    id: crypto.randomUUID(),
    title: 'New chat',
    updatedAt: Date.now(),
    messages: [],
  }
}

function normalizeProjectPath(path: string): string {
  const normalized = path.replace(/\\/g, '/')
  if (!normalized || normalized.length > 240 || normalized.startsWith('/') || /^[a-z]:/i.test(normalized)) {
    throw new Error('The model returned an invalid project file path.')
  }
  const segments = normalized.split('/')
  const reservedNames = /^(con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i
  if (segments.some(segment =>
    !segment
      || segment === '.'
      || segment === '..'
      || /[<>:"|?*]/.test(segment)
      || Array.from(segment).some(character => character.charCodeAt(0) < 32)
      || /[. ]$/.test(segment)
      || reservedNames.test(segment),
  ) || segments.some(segment => segment.toLowerCase() === '.trojan-project.json')) {
    throw new Error('The model returned a project path that is not safe to save.')
  }
  return segments.join('/')
}

function parseProjectDraft(response: string): ProjectDraft {
  const fenced = response.trim().match(/^```(?:json)?\s*([\s\S]*?)\s*```$/i)
  let parsed: unknown
  try {
    parsed = JSON.parse(fenced ? fenced[1] : response)
  } catch {
    throw new Error('The model did not return valid project JSON. Try again with a smaller project request.')
  }
  if (!isRecord(parsed) || typeof parsed.summary !== 'string' || !Array.isArray(parsed.files)) {
    throw new Error('The model response is missing a project summary or file list.')
  }
  if (parsed.files.length === 0 || parsed.files.length > 50) {
    throw new Error('Project drafts must contain between 1 and 50 files.')
  }

  const paths = new Set<string>()
  let totalBytes = 0
  const files = parsed.files.map((file): GeneratedProjectFile => {
    if (!isRecord(file) || typeof file.path !== 'string' || typeof file.content !== 'string') {
      throw new Error('A generated project file has an invalid format.')
    }
    const path = normalizeProjectPath(file.path)
    if (paths.has(path.toLowerCase())) throw new Error('The model returned duplicate project file paths.')
    paths.add(path.toLowerCase())
    const size = new Blob([file.content]).size
    if (size > 256 * 1024) throw new Error(`Generated file "${path}" exceeds the 256 KiB limit.`)
    totalBytes += size
    if (totalBytes > 2 * 1024 * 1024) throw new Error('Project drafts cannot exceed 2 MiB of file content.')
    return { path, content: file.content }
  })

  return { summary: parsed.summary.trim().slice(0, 1000), files }
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function formatModelSize(bytes: number): string {
  const units = ['B', 'KB', 'MB', 'GB', 'TB']
  let value = bytes
  let unitIndex = 0
  while (value >= 1024 && unitIndex < units.length - 1) {
    value /= 1024
    unitIndex += 1
  }
  return `${value.toFixed(unitIndex > 0 ? 1 : 0)} ${units[unitIndex]}`
}

function getConversationTitle(prompt: string): string {
  const firstLine = prompt.trim().split(/\r?\n/)[0] ?? ''
  return firstLine.slice(0, 48) || 'New chat'
}

function getHistory(messages: WorkbenchMessage[]): OllamaChatMessage[] {
  return messages.slice(-12).map(message => ({
    role: message.role,
    content: message.content.slice(-4000),
  }))
}

export default function AIWorkbenchPage() {
  const [conversationLoad] = useState(loadConversations)
  const [conversations, setConversations] = useState(conversationLoad.conversations)
  const [selectedConversationId, setSelectedConversationId] = useState(conversationLoad.conversations[0]?.id ?? '')
  const [conversationStorageError, setConversationStorageError] = useState(conversationLoad.error)
  const [connectionsLoad] = useState(loadOllamaConnections)
  const [connections, setConnections] = useState(connectionsLoad.connections)
  const [selectedConnectionId, setSelectedConnectionId] = useState(connectionsLoad.connections[0]?.id ?? '')
  const [connectionStorageError, setConnectionStorageError] = useState(connectionsLoad.error)
  const [connectionStatuses, setConnectionStatuses] = useState<Record<string, ConnectionStatus>>({})
  const [modelsByConnection, setModelsByConnection] = useState<Record<string, OllamaModel[]>>({})
  const [selectedModelByConnection, setSelectedModelByConnection] = useState<Record<string, string>>({})
  const [draftsByMessage, setDraftsByMessage] = useState<Record<string, DraftState>>({})
  const [projects, setProjects] = useState<SavedProject[]>([])
  const [localModelFiles, setLocalModelFiles] = useState<LocalModelFile[]>([])
  const [localModelDirectory, setLocalModelDirectory] = useState('')
  const [localModelError, setLocalModelError] = useState('')
  const [localModelBusy, setLocalModelBusy] = useState(false)
  const [projectError, setProjectError] = useState('')
  const [addingConnection, setAddingConnection] = useState(false)
  const [draftConnectionName, setDraftConnectionName] = useState('')
  const [draftEndpoint, setDraftEndpoint] = useState('http://127.0.0.1:11434')
  const [draftProvider, setDraftProvider] = useState<OllamaConnection['provider']>('ollama')
  const [draftApiKey, setDraftApiKey] = useState('')
  const [connectionFormError, setConnectionFormError] = useState('')
  const [connectionNotice, setConnectionNotice] = useState('')
  const [pullModelName, setPullModelName] = useState('')
  const [pullProgress, setPullProgress] = useState('')
  const [pullError, setPullError] = useState('')
  const [pullingModel, setPullingModel] = useState(false)
  const [modelCatalogSearch, setModelCatalogSearch] = useState('')
  const [prompt, setPrompt] = useState('')
  const [projectMode, setProjectMode] = useState(false)
  const [sending, setSending] = useState(false)
  const [savingDraftId, setSavingDraftId] = useState('')
  const [chatError, setChatError] = useState('')
  const [chatSearch, setChatSearch] = useState('')
  const [copiedMessageId, setCopiedMessageId] = useState('')

  const activeConversation = conversations.find(item => item.id === selectedConversationId) ?? null
  const selectedConnection = connections.find(item => item.id === selectedConnectionId) ?? null
  const availableModels = selectedConnection ? modelsByConnection[selectedConnection.id] ?? [] : []
  const filteredOllamaCatalog = ollamaModelCatalog.filter(model =>
    `${model.name} ${model.tag} ${model.category} ${model.description}`
      .toLowerCase()
      .includes(modelCatalogSearch.trim().toLowerCase()),
  )
  const selectedModel = selectedConnection
    ? selectedModelByConnection[selectedConnection.id] ?? availableModels[0]?.name ?? ''
    : ''
  const localProjectAccess = isNativeDesktop()

  const persistConversations = useMemo(() => conversations.slice(-maxStoredConversations), [conversations])

  useEffect(() => {
    try {
      const bounded = persistConversations.map(conversation => ({
        ...conversation,
        messages: conversation.messages.slice(-maxStoredMessages).map(message => ({
          ...message,
          content: message.content.slice(0, maxStoredMessageCharacters),
        })),
      }))
      window.localStorage.setItem(conversationsStorageKey, JSON.stringify(bounded))
      setConversationStorageError(null)
    } catch (error) {
      console.error('Could not save workbench conversations locally.', error)
      setConversationStorageError(describeError(error))
    }
  }, [persistConversations])

  const refreshProjects = async () => {
    if (!isNativeDesktop()) return
    setProjectError('')
    try {
      setProjects(await listSavedProjects())
    } catch (error) {
      console.error('Could not refresh local project workspaces.', error)
      setProjectError(describeError(error))
    }
  }

  useEffect(() => {
    if (isNativeDesktop()) void refreshProjects()
  }, [])

  const refreshLocalModelFiles = async () => {
    if (!isNativeDesktop()) return
    try {
      setLocalModelDirectory(await getLocalModelDirectory())
      setLocalModelFiles(await listLocalModelFiles())
      setLocalModelError('')
    } catch (error) {
      console.error('Could not load imported local AI model files.', error)
      setLocalModelError(describeError(error))
    }
  }

  useEffect(() => {
    if (isNativeDesktop()) void refreshLocalModelFiles()
  }, [])

  const importModelFile = async () => {
    if (!isNativeDesktop() || localModelBusy) return
    setLocalModelBusy(true)
    setLocalModelError('')
    try {
      const imported = await importLocalModelFile()
      if (imported) {
        setLocalModelFiles(current => [...current, imported].sort((left, right) => left.name.localeCompare(right.name)))
        setConnectionNotice(`${imported.name} imported. LocalAI model name: ${imported.runtimeModelName}.`)
      }
    } catch (error) {
      console.error('Could not import a local GGUF model.', error)
      setLocalModelError(describeError(error))
    } finally {
      setLocalModelBusy(false)
    }
  }

  const removeModelFile = async (model: LocalModelFile) => {
    if (!window.confirm(`Remove "${model.name}" from TROJAN's local model library? This deletes the imported copy, not the original file.`)) return
    setLocalModelError('')
    try {
      await deleteLocalModelFile(model.name)
      setLocalModelFiles(current => current.filter(item => item.name !== model.name))
      setConnectionNotice(`${model.name} removed from the local model library.`)
    } catch (error) {
      console.error(`Could not remove local model "${model.name}".`, error)
      setLocalModelError(describeError(error))
    }
  }

  const checkConnection = async (connection: OllamaConnection) => {
    const providerName = connection.provider === 'ollama' ? 'Ollama' : connection.provider === 'localai' ? 'LocalAI' : 'API'
    setConnectionStatuses(current => ({
      ...current,
      [connection.id]: { state: 'checking', detail: `Checking ${providerName}…` },
    }))
    try {
      const models = await fetchProviderModels(connection)
      setModelsByConnection(current => ({ ...current, [connection.id]: models }))
      setSelectedModelByConnection(current => ({
        ...current,
        [connection.id]: current[connection.id] && models.some(model => model.name === current[connection.id])
          ? current[connection.id]
          : models[0]?.name ?? '',
      }))
      setConnectionStatuses(current => ({
        ...current,
        [connection.id]: {
          state: 'connected',
          detail: models.length > 0 ? `${models.length} model${models.length === 1 ? '' : 's'} available` : 'Connected, but no models are installed',
        },
      }))
    } catch (error) {
      console.error(`Could not connect to the AI provider at ${connection.endpoint}.`, error)
      setConnectionStatuses(current => ({
        ...current,
        [connection.id]: { state: 'error', detail: describeError(error) },
      }))
      setModelsByConnection(current => ({ ...current, [connection.id]: [] }))
    }
  }

  useEffect(() => {
    if (selectedConnection && !connectionStatuses[selectedConnection.id]) {
      void checkConnection(selectedConnection)
    }
  }, [selectedConnection, connectionStatuses])

  const saveConnections = (next: OllamaConnection[]): boolean => {
    const error = saveOllamaConnections(next)
    if (error) {
      setConnectionStorageError(`Could not save provider settings: ${error}`)
      return false
    }
    setConnectionStorageError(null)
    setConnections(next)
    return true
  }

  const addConnection = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setConnectionFormError('')
    const name = draftConnectionName.trim()
    if (!name) {
      setConnectionFormError('Give this AI provider a name.')
      return
    }
    let endpoint: string
    try {
      endpoint = draftProvider === 'ollama'
        ? normalizeOllamaEndpoint(draftEndpoint)
        : draftProvider === 'localai'
          ? normalizeLocalAIEndpoint(draftEndpoint)
          : normalizeOpenAIEndpoint(draftEndpoint)
    } catch (error) {
      setConnectionFormError(describeError(error))
      return
    }
    if (connections.some(connection => connection.endpoint === endpoint && connection.provider === draftProvider)) {
      setConnectionFormError('A connection to this endpoint already exists.')
      return
    }
    const connection: OllamaConnection = {
      id: crypto.randomUUID(),
      name,
      endpoint,
      provider: draftProvider,
      apiKeyConfigured: draftProvider === 'openai-compatible' && !!draftApiKey.trim(),
    }
    try {
      if (connection.apiKeyConfigured) await storeAIProviderKey(connection.id, draftApiKey)
    } catch (error) {
      setConnectionFormError(describeError(error))
      return
    }
    if (!saveConnections([...connections, connection])) {
      if (connection.apiKeyConfigured) {
        try {
          await deleteAIProviderKey(connection.id)
        } catch (error) {
          setConnectionStorageError(`Could not save provider settings or clean up its API key: ${describeError(error)}`)
        }
      }
      return
    }
    setSelectedConnectionId(connection.id)
    setModelsByConnection(current => ({ ...current, [connection.id]: [] }))
    setConnectionStatuses(current => ({ ...current, [connection.id]: { state: 'idle', detail: 'Not checked' } }))
    setAddingConnection(false)
    setDraftConnectionName('')
    setDraftApiKey('')
    setConnectionNotice(`${connection.name} added.`)
    void checkConnection(connection)
  }

  const removeConnection = async (connection: OllamaConnection) => {
    if (!window.confirm(`Remove the local connection "${connection.name}"?`)) return
    if (connection.apiKeyConfigured) {
      try {
        await deleteAIProviderKey(connection.id)
      } catch (error) {
        setConnectionNotice(`Could not remove the saved API key: ${describeError(error)}`)
        return
      }
    }
    const next = connections.filter(item => item.id !== connection.id)
    if (!saveConnections(next)) return
    setModelsByConnection(current => {
      const updated = { ...current }
      delete updated[connection.id]
      return updated
    })
    setConnectionStatuses(current => {
      const updated = { ...current }
      delete updated[connection.id]
      return updated
    })
    if (selectedConnectionId === connection.id) setSelectedConnectionId(next[0]?.id ?? '')
  }

  const downloadOllamaModel = async (modelName: string) => {
    if (!selectedConnection || selectedConnection.provider !== 'ollama' || pullingModel || !modelName.trim()) return
    setPullError('')
    setPullProgress('Starting model download…')
    setPullingModel(true)
    try {
      await pullOllamaModel(selectedConnection, modelName, setPullProgress)
      setConnectionNotice(`${modelName.trim()} is ready.`)
      setPullModelName('')
      await checkConnection(selectedConnection)
    } catch (error) {
      console.error('Could not download an Ollama model.', error)
      setPullError(describeError(error))
    } finally {
      setPullingModel(false)
      setPullProgress('')
    }
  }

  const submitModelTag = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    void downloadOllamaModel(pullModelName)
  }

  const createChat = () => {
    const conversation = createConversation()
    setConversations(current => [conversation, ...current])
    setSelectedConversationId(conversation.id)
    setPrompt('')
    setProjectMode(false)
    setChatError('')
  }

  const deleteChat = (conversation: Conversation) => {
    if (!window.confirm(`Delete the local chat "${conversation.title}"?`)) return
    const next = conversations.filter(item => item.id !== conversation.id)
    setConversations(next)
    if (selectedConversationId === conversation.id) setSelectedConversationId(next[0]?.id ?? '')
    setDraftsByMessage(current => {
      const updated = { ...current }
      for (const message of conversation.messages) delete updated[message.id]
      return updated
    })
  }

  const appendMessage = (conversation: Conversation, message: WorkbenchMessage) => {
    setConversations(current => {
      const target = current.find(item => item.id === conversation.id)
      const messages = [...(target?.messages ?? conversation.messages), message]
      const title = target?.messages.length || conversation.messages.length
        ? target?.title ?? conversation.title
        : getConversationTitle(message.role === 'user' ? message.content : conversation.title)
      const updated: Conversation = { ...conversation, title, updatedAt: Date.now(), messages }
      return [updated, ...current.filter(item => item.id !== conversation.id)]
    })
  }

  const sendMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const content = prompt.trim()
    if (!content || !selectedConnection || !selectedModel || sending) return

    const conversation = activeConversation ?? createConversation()
    if (!activeConversation) setSelectedConversationId(conversation.id)
    const history = getHistory(conversation.messages)
    const userMessage: WorkbenchMessage = { id: crypto.randomUUID(), role: 'user', content }
    appendMessage(conversation, userMessage)
    setPrompt('')
    setChatError('')
    setSending(true)

    try {
      if (projectMode) {
        const response = await generateAIProjectDraft(selectedConnection, selectedModel, content, history)
        const draft = parseProjectDraft(response)
        const assistantMessage: WorkbenchMessage = {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: `Project draft ready: ${draft.summary}`,
        }
        appendMessage(conversation, assistantMessage)
        setDraftsByMessage(current => ({
          ...current,
          [assistantMessage.id]: {
            ...draft,
            name: getConversationTitle(content),
            savedProject: null,
          },
        }))
      } else {
        const response = await sendAIMessage(selectedConnection, selectedModel, content, history)
        appendMessage(conversation, {
          id: crypto.randomUUID(),
          role: 'assistant',
          content: response,
        })
      }
    } catch (error) {
      console.error(projectMode ? 'The AI project generation failed.' : 'The AI chat request failed.', error)
      setChatError(describeError(error))
    } finally {
      setSending(false)
    }
  }

  const updateDraftName = (messageId: string, name: string) => {
    setDraftsByMessage(current => ({
      ...current,
      [messageId]: { ...current[messageId], name },
    }))
  }

  const saveDraft = async (messageId: string) => {
    const draft = draftsByMessage[messageId]
    if (!draft || draft.savedProject || !isNativeDesktop()) return
    setSavingDraftId(messageId)
    setChatError('')
    try {
      const savedProject = await saveGeneratedProject(crypto.randomUUID(), draft.name, draft.files)
      setDraftsByMessage(current => ({
        ...current,
        [messageId]: { ...current[messageId], savedProject },
      }))
      setProjects(current => [savedProject, ...current.filter(project => project.id !== savedProject.id)])
    } catch (error) {
      console.error('Could not save the approved generated project.', error)
      setChatError(describeError(error))
    } finally {
      setSavingDraftId('')
    }
  }

  const filteredConversations = conversations.filter(conversation => {
    const query = chatSearch.trim().toLowerCase()
    if (!query) return true
    return conversation.title.toLowerCase().includes(query)
      || conversation.messages.some(message => message.content.toLowerCase().includes(query))
  })

  const exportConversation = () => {
    if (!activeConversation) return
    const markdown = [
      `# ${activeConversation.title}`,
      '',
      ...activeConversation.messages.flatMap(message => [
        `## ${message.role === 'user' ? 'You' : 'UnfilteredAI'}`,
        '',
        message.content,
        '',
      ]),
    ].join('\n')
    const url = URL.createObjectURL(new Blob([markdown], { type: 'text/markdown;charset=utf-8' }))
    const anchor = document.createElement('a')
    anchor.href = url
    anchor.download = `${activeConversation.title.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() || 'unfilteredai-chat'}.md`
    anchor.click()
    URL.revokeObjectURL(url)
  }

  const copyMessage = async (message: WorkbenchMessage) => {
    try {
      await navigator.clipboard.writeText(message.content)
      setCopiedMessageId(message.id)
      window.setTimeout(() => setCopiedMessageId(current => current === message.id ? '' : current), 1600)
    } catch (error) {
      console.error('Could not copy the AI response.', error)
      setChatError('Could not copy the response to the clipboard.')
    }
  }

  return <div className="workbench-page">
    <div className="page-heading workbench-heading"><div><p>AI + PROJECT WORKSPACE</p><h1>UnfilteredAI</h1></div>
      <div className="workbench-heading-actions">
        <button className="secondary-button" disabled={!activeConversation} onClick={exportConversation}><Download/>Export chat</button>
        <button className="primary" onClick={createChat}><Plus/>New chat</button>
      </div>
    </div>
    <p className="workbench-privacy-note">Chats and provider settings are saved in this TROJAN profile. Ollama downloads models to the configured Ollama service; imported GGUF files stay on this computer and require LocalAI setup before use. Prompts go only to your selected local service or API. External API keys are stored in Windows Credential Manager.</p>
    {(conversationStorageError || connectionStorageError || projectError) && <p className="workbench-error" role="alert">{conversationStorageError ?? connectionStorageError ?? projectError}</p>}
    {connectionNotice && <p className="workbench-notice" role="status">{connectionNotice}</p>}
    <div className="workbench-layout">
      <aside className="panel workbench-sidebar">
        <div className="workbench-sidebar-title"><span>LOCAL CHATS</span><button aria-label="New chat" title="New chat" onClick={createChat}><Plus/></button></div>
        <label className="workbench-chat-search"><Search/><input value={chatSearch} onChange={event => setChatSearch(event.target.value)} placeholder="Search chats" aria-label="Search chats"/></label>
        <div className="workbench-chat-list">{filteredConversations.map(conversation =>
          <div className={conversation.id === selectedConversationId ? 'workbench-chat-item active' : 'workbench-chat-item'} key={conversation.id}>
            <button onClick={() => { setSelectedConversationId(conversation.id); setChatError('') }}>
              <b>{conversation.title}</b><span>{conversation.messages.length} messages</span>
            </button>
            <button className="workbench-delete-chat" title={`Delete ${conversation.title}`} aria-label={`Delete ${conversation.title}`} onClick={() => deleteChat(conversation)}><Trash2/></button>
          </div>)}
          {conversations.length === 0 && <p className="workbench-sidebar-empty">Your private local chats will appear here.</p>}
          {conversations.length > 0 && filteredConversations.length === 0 && <p className="workbench-sidebar-empty">No chats match your search.</p>}
        </div>
        <div className="workbench-sidebar-title local-models-title"><span>LOCAL GGUF MODELS</span><button aria-label="Import a GGUF model" title="Import a GGUF model" disabled={!isNativeDesktop() || localModelBusy} onClick={() => void importModelFile()}><Upload/></button></div>
        {localModelFiles.length > 0 && <div className="local-model-list">{localModelFiles.map(model =>
          <div className="local-model-item" key={model.name}>
            <HardDrive/>
            <span><b title={model.name}>{model.name}</b><small>{formatModelSize(model.sizeBytes)} · LocalAI: {model.runtimeModelName}</small></span>
            <button type="button" className="workbench-delete-chat" title={`Remove ${model.name}`} aria-label={`Remove ${model.name}`} onClick={() => void removeModelFile(model)}><Trash2/></button>
          </div>)}</div>}
        {!isNativeDesktop() && <p className="workbench-sidebar-empty">GGUF import is available in the Windows desktop app.</p>}
        {isNativeDesktop() && localModelFiles.length === 0 && !localModelError && <p className="workbench-sidebar-empty">No GGUF files imported yet.</p>}
        {localModelError && <p className="workbench-error local-model-error" role="alert">{localModelError}</p>}
        <p className="local-model-help">Imported files are copied here with LocalAI configs. Configure LocalAI to scan this directory before selecting its imported model name in the chat.</p>
        {localModelDirectory && <code className="local-model-directory" title={localModelDirectory}>{localModelDirectory}</code>}
        <div className="workbench-sidebar-title connection-sidebar-title"><span>AI CONNECTIONS</span><button aria-label="Add AI connection" title="Add AI connection" onClick={() => { setAddingConnection(current => !current); setConnectionFormError('') }}><Plus/></button></div>
        {addingConnection && <form className="workbench-add-connection" onSubmit={addConnection}>
          <label>Provider<select value={draftProvider} onChange={event => {
            const value = event.target.value
            if (value !== 'ollama' && value !== 'localai' && value !== 'openai-compatible') return
            const provider: OllamaConnection['provider'] = value
            setDraftProvider(provider)
            setDraftEndpoint(provider === 'ollama' ? 'http://127.0.0.1:11434' : provider === 'localai' ? 'http://127.0.0.1:8080/v1' : 'https://api.openai.com/v1')
          }}><option value="ollama">Ollama models</option><option value="localai">LocalAI GGUF library</option><option value="openai-compatible">External OpenAI-compatible API</option></select></label>
          <label>Name<input required maxLength={50} value={draftConnectionName} onChange={event => setDraftConnectionName(event.target.value)} placeholder={draftProvider === 'ollama' ? 'My Ollama service' : draftProvider === 'localai' ? 'My LocalAI server' : 'My API provider'}/></label>
          <label>{draftProvider === 'ollama' ? 'Loopback URL' : draftProvider === 'localai' ? 'LocalAI loopback URL' : 'API base URL'}<input required maxLength={256} value={draftEndpoint} onChange={event => setDraftEndpoint(event.target.value)}/></label>
          {draftProvider === 'openai-compatible' && <label>API key (optional)<input type="password" autoComplete="new-password" maxLength={5120} value={draftApiKey} onChange={event => setDraftApiKey(event.target.value)} placeholder="Saved to Windows Credential Manager"/></label>}
          {connectionFormError && <p className="workbench-error" role="alert">{connectionFormError}</p>}
          {draftProvider === 'openai-compatible' && !isNativeDesktop() && <p className="module-privacy">API keys can only be saved in the TROJAN Windows desktop app.</p>}
          <button type="submit" className="primary"><Plus/>Add connection</button>
        </form>}
        <div className="workbench-provider-list">{connections.map(connection => {
          const status = connectionStatuses[connection.id] ?? { state: 'idle' as const, detail: 'Not checked' }
          return <div className={connection.id === selectedConnectionId ? 'workbench-provider active' : 'workbench-provider'} key={connection.id}>
            <button onClick={() => setSelectedConnectionId(connection.id)}><Bot/><span><b>{connection.name}</b><small>{connection.provider === 'ollama' ? 'OLLAMA' : connection.provider === 'localai' ? 'LOCALAI' : 'EXTERNAL API'}</small><small className={`provider-status ${status.state}`}>{status.detail}</small></span></button>
            <button className="workbench-delete-chat" title={`Remove ${connection.name}`} aria-label={`Remove ${connection.name}`} onClick={() => void removeConnection(connection)}><Trash2/></button>
          </div>
        })}</div>
        {selectedConnection?.provider === 'ollama' && <section className="ollama-model-library">
          <div className="workbench-sidebar-title"><span>MODEL LIBRARY</span></div>
          <label className="ollama-model-search"><Search/><input aria-label="Search model library" value={modelCatalogSearch} onChange={event => setModelCatalogSearch(event.target.value)} placeholder="Search recommended models"/></label>
          <p className="ollama-model-disclaimer">Downloads can be large and use your Ollama service’s disk space.</p>
          <div className="ollama-model-catalog">
            {filteredOllamaCatalog.map(model => {
              const installed = availableModels.find(item => item.name === model.tag)
              return <article className="ollama-catalog-card" key={model.tag}>
                <div><b>{model.name}</b><span>{model.category} · <code>{model.tag}</code></span><p>{model.description}</p></div>
                <button type="button" className={installed ? 'secondary-button' : 'primary'} disabled={pullingModel} onClick={() => {
                  if (installed && selectedConnection) {
                    setSelectedModelByConnection(current => ({ ...current, [selectedConnection.id]: installed.name }))
                  } else {
                    void downloadOllamaModel(model.tag)
                  }
                }}>{installed ? 'Use model' : pullingModel ? 'Downloading…' : 'Download'}</button>
              </article>
            })}
            {filteredOllamaCatalog.length === 0 && <p className="workbench-sidebar-empty">No recommended models match that search.</p>}
          </div>
        </section>}
        {selectedConnection?.provider === 'ollama' && <form className="workbench-add-connection workbench-model-download" onSubmit={submitModelTag}>
          <label>Or enter an Ollama model tag<input maxLength={200} value={pullModelName} onChange={event => setPullModelName(event.target.value)} placeholder="e.g. llama3.2:3b"/></label>
          <button type="submit" className="secondary-button" disabled={pullingModel || !pullModelName.trim()}>{pullingModel ? 'Downloading…' : 'Download custom tag'}</button>
          {pullProgress && <p className="module-privacy" role="status">{pullProgress}</p>}
          {pullError && <p className="workbench-error" role="alert">{pullError}</p>}
        </form>}
        <div className="workbench-sidebar-footer">
          <button className="secondary-button" disabled={!selectedConnection || connectionStatuses[selectedConnection.id]?.state === 'checking'} onClick={() => selectedConnection && void checkConnection(selectedConnection)}><RefreshCw/>Refresh models</button>
          <span>{projects.length} saved project{projects.length === 1 ? '' : 's'}</span>
        </div>
      </aside>
      <section className="panel workbench-chat-panel">
        <header className="workbench-chat-header">
          <div><span>ACTIVE PROVIDER</span>
            <select value={selectedConnectionId} onChange={event => setSelectedConnectionId(event.target.value)} disabled={connections.length === 0}>
              {connections.length === 0 ? <option value="">Add an AI provider</option> : connections.map(connection => <option value={connection.id} key={connection.id}>{connection.name}</option>)}
            </select>
          </div>
          <div><span>MODEL</span>
            <select value={selectedModel} onChange={event => {
              if (selectedConnection) setSelectedModelByConnection(current => ({ ...current, [selectedConnection.id]: event.target.value }))
            }} disabled={availableModels.length === 0}>
              {availableModels.length === 0 ? <option value="">No installed models</option> : availableModels.map(model => <option value={model.name} key={model.name}>{model.name}</option>)}
            </select>
          </div>
        </header>
        <div className="workbench-messages" aria-live="polite">
          {activeConversation?.messages.map(message => {
            const draft = draftsByMessage[message.id]
            return <article className={`workbench-message ${message.role}`} key={message.id}>
              <div className="workbench-message-heading"><b>{message.role === 'user' ? 'You' : selectedModel || 'UnfilteredAI'}</b>{message.role === 'assistant' && <button type="button" className="workbench-copy-message" onClick={() => void copyMessage(message)}><Copy/><span>{copiedMessageId === message.id ? 'Copied' : 'Copy'}</span></button>}</div>
              <p>{message.content}</p>
              {draft && <section className="project-draft-preview">
                <header><div><span>REVIEW BEFORE SAVING</span><b>{draft.files.length} generated file{draft.files.length === 1 ? '' : 's'}</b></div></header>
                <label>Project name<input value={draft.name} maxLength={120} onChange={event => updateDraftName(message.id, event.target.value)} disabled={!!draft.savedProject}/></label>
                <div className="project-draft-files">{draft.files.map(file =>
                  <details key={file.path}>
                    <summary><FileCode2/><span>{file.path}</span><ChevronDown/></summary>
                    <pre>{file.content}</pre>
                  </details>)}</div>
                {draft.savedProject
                  ? <p className="workbench-notice"><Check/>Saved to {draft.savedProject.path}</p>
                  : <button className="primary" disabled={!localProjectAccess || savingDraftId === message.id || !draft.name.trim()} onClick={() => void saveDraft(message.id)}>
                    <FolderGit2/>{!localProjectAccess ? 'Desktop app required to save' : savingDraftId === message.id ? 'Saving project…' : 'Save approved project'}
                  </button>}
                <p className="module-privacy">Files are stored in TROJAN’s application-data directory. Generated code is not executed.</p>
              </section>}
            </article>
          })}
          {!activeConversation?.messages.length && <div className="workbench-empty">
            <Bot/><h2>Start with an AI model</h2>
            <p>Ask a question, or switch to Build project to generate a project draft you can review and save.</p>
            {!selectedConnection && <span>Add an Ollama or LocalAI connection, or an external API connection, in the left panel to begin.</span>}
          </div>}
          {sending && <p className="workbench-pending">{projectMode ? 'Preparing a project draft…' : 'AI provider is responding…'}</p>}
        </div>
        {chatError && <p className="workbench-error" role="alert">{chatError}</p>}
        <form className="workbench-composer" onSubmit={event => void sendMessage(event)}>
          <div className="workbench-mode-switch">
            <button type="button" className={!projectMode ? 'active' : ''} onClick={() => setProjectMode(false)}>Chat</button>
            <button type="button" className={projectMode ? 'active' : ''} onClick={() => setProjectMode(true)}><FolderGit2/>Build project</button>
          </div>
          <div className="workbench-input-row">
            <textarea value={prompt} maxLength={6000} onChange={event => setPrompt(event.target.value)}
              placeholder={projectMode ? 'Describe the project to generate…' : 'Chat with your selected model…'}
              disabled={!selectedConnection || !selectedModel || sending}/>
            <button className="primary" type="submit" disabled={!selectedConnection || !selectedModel || !prompt.trim() || sending} aria-label={projectMode ? 'Generate project draft' : 'Send message'}><Send/></button>
          </div>
          <span className="workbench-composer-hint">{projectMode ? 'The model returns a file draft; inspect each file before saving.' : 'Only the recent messages in this chat are sent with your prompt.'}</span>
        </form>
      </section>
    </div>
  </div>
}
