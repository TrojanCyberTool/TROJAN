import { useState, type FormEvent, type ReactNode } from 'react'
import { Bot, Plus, RefreshCw, Send, Trash2 } from 'lucide-react'
import {
  fetchOllamaModels,
  loadOllamaConnections,
  normalizeOllamaEndpoint,
  saveOllamaConnections,
  sendOllamaMessage,
  type OllamaConnection,
  type OllamaModel,
} from './core/ollama'

type ConnectionStatus = {
  state: 'idle' | 'checking' | 'connected' | 'error'
  detail: string
}

type ChatMessage = {
  role: 'user' | 'assistant'
  content: string
  id: string
}

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export default function AIAnalystPage() {
  const [stored] = useState(loadOllamaConnections)
  const [connections, setConnections] = useState(stored.connections)
  const [selectedId, setSelectedId] = useState(stored.connections[0]?.id ?? '')
  const [storageError, setStorageError] = useState(stored.error)
  const [connectionStatuses, setConnectionStatuses] = useState<Record<string, ConnectionStatus>>({})
  const [modelsByConnection, setModelsByConnection] = useState<Record<string, OllamaModel[]>>({})
  const [model, setModel] = useState('')
  const [adding, setAdding] = useState(false)
  const [draftName, setDraftName] = useState('')
  const [draftEndpoint, setDraftEndpoint] = useState('http://127.0.0.1:11434')
  const [formError, setFormError] = useState('')
  const [messages, setMessages] = useState<ChatMessage[]>([])
  const [prompt, setPrompt] = useState('')
  const [sending, setSending] = useState(false)
  const [chatError, setChatError] = useState('')

  const selectedConnection = connections.find(connection => connection.id === selectedId) ?? null
  const availableModels = selectedConnection ? modelsByConnection[selectedConnection.id] ?? [] : []
  const selectedModel = availableModels.some(item => item.name === model) ? model : availableModels[0]?.name ?? ''

  const checkConnection = async (connection: OllamaConnection) => {
    setConnectionStatuses(current => ({
      ...current,
      [connection.id]: { state: 'checking', detail: 'Checking local Ollama…' },
    }))
    try {
      const models = await fetchOllamaModels(connection)
      setModelsByConnection(current => ({ ...current, [connection.id]: models }))
      setConnectionStatuses(current => ({
        ...current,
        [connection.id]: {
          state: 'connected',
          detail: models.length > 0 ? `${models.length} model${models.length === 1 ? '' : 's'} available` : 'Connected, but no models are installed',
        },
      }))
    } catch (error) {
      console.error(`Could not connect to Ollama at ${connection.endpoint}.`, error)
      setConnectionStatuses(current => ({
        ...current,
        [connection.id]: { state: 'error', detail: describeError(error) },
      }))
      setModelsByConnection(current => ({ ...current, [connection.id]: [] }))
    }
  }

  const saveConnections = (next: OllamaConnection[]): boolean => {
    const error = saveOllamaConnections(next)
    if (error) {
      setStorageError(`Could not save provider settings: ${error}`)
      return false
    }
    setStorageError(null)
    setConnections(next)
    return true
  }

  const addConnection = (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    setFormError('')
    const name = draftName.trim()
    if (!name) {
      setFormError('Give this local Ollama connection a name.')
      return
    }

    let endpoint: string
    try {
      endpoint = normalizeOllamaEndpoint(draftEndpoint)
    } catch (error) {
      setFormError(describeError(error))
      return
    }
    if (connections.some(connection => connection.endpoint === endpoint)) {
      setFormError('A connection to this Ollama endpoint already exists.')
      return
    }

    const connection: OllamaConnection = { id: crypto.randomUUID(), name, endpoint, provider: 'ollama' }
    if (!saveConnections([...connections, connection])) return
    setSelectedId(connection.id)
    setModel('')
    setMessages([])
    setAdding(false)
    setDraftName('')
    void checkConnection(connection)
  }

  const removeConnection = (connection: OllamaConnection) => {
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
    if (selectedId === connection.id) {
      setSelectedId(next[0]?.id ?? '')
      setModel('')
      setMessages([])
    }
  }

  const selectConnection = (id: string) => {
    setSelectedId(id)
    setModel('')
    setMessages([])
    setChatError('')
    const connection = connections.find(item => item.id === id)
    if (connection) void checkConnection(connection)
  }

  const sendMessage = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    const content = prompt.trim()
    if (!selectedConnection || !selectedModel || !content || sending) return

    const userMessage: ChatMessage = { role: 'user', content, id: crypto.randomUUID() }
    const history = messages.slice(-20).map(({ role, content: messageContent }) => ({ role, content: messageContent }))
    setMessages(current => [...current, userMessage])
    setPrompt('')
    setChatError('')
    setSending(true)
    try {
      const response = await sendOllamaMessage(selectedConnection, selectedModel, content, history)
      setMessages(current => [...current, { role: 'assistant', content: response, id: crypto.randomUUID() }])
    } catch (error) {
      console.error('The local Ollama request failed.', error)
      setChatError(describeError(error))
    } finally {
      setSending(false)
    }
  }

  return <>
    <div className="page-heading">
      <div><p>LOCAL MODEL PROVIDERS</p><h1>AI Analyst</h1></div>
      <button className="primary" onClick={() => { setAdding(current => !current); setFormError('') }}><Plus/>{adding ? 'Cancel' : 'Add Ollama'}</button>
    </div>
    <p className="ollama-privacy-note">Ollama runs locally. TROJAN stores only connection names and loopback addresses; prompts are sent only to the local endpoint you choose and chat history stays in memory.</p>
    {storageError && <p className="ollama-error" role="alert">{storageError}</p>}
    {adding && <article className="panel ollama-add-panel">
      <PanelTitle title="Add local Ollama" eyebrow="LOOPBACK CONNECTION"/>
      <form className="ollama-add-form" onSubmit={addConnection}>
        <label>Connection name<input autoFocus maxLength={50} required value={draftName} onChange={event => setDraftName(event.target.value)} placeholder="My local model"/></label>
        <label>Local endpoint<input required maxLength={256} value={draftEndpoint} onChange={event => setDraftEndpoint(event.target.value)} placeholder="http://127.0.0.1:11434"/></label>
        <button className="primary" type="submit"><Plus/>Add connection</button>
        {formError && <p className="ollama-error" role="alert">{formError}</p>}
      </form>
    </article>}
    <article className="panel ollama-connections">
      <PanelTitle title="Ollama connections" eyebrow={`${connections.length} CONFIGURED`}/>
      {connections.length === 0
        ? <div className="ollama-empty"><Bot/><h2>No local model connected</h2><p>Install and run Ollama, then download whichever model you want using Ollama. TROJAN does not download model files. Add the local endpoint and refresh the model list to select an installed model.</p></div>
        : <div className="ollama-connection-list">{connections.map(connection => {
          const status = connectionStatuses[connection.id] ?? { state: 'idle' as const, detail: 'Not checked' }
          return <div className="ollama-connection" key={connection.id}>
            <div className="ollama-provider-icon"><Bot/></div>
            <div className="ollama-provider-details"><b>{connection.name}</b><span>{connection.endpoint}</span><small className={`provider-status ${status.state}`}>{status.detail}</small></div>
            <button className="icon-button" aria-label={`Check ${connection.name}`} title="Check connection" disabled={status.state === 'checking'} onClick={() => void checkConnection(connection)}><RefreshCw/></button>
            <button className="icon-button remove-provider" aria-label={`Remove ${connection.name}`} title="Remove connection" onClick={() => removeConnection(connection)}><Trash2/></button>
          </div>
        })}</div>}
      {connections.length > 0 && <p className="monitor-scope-note">If the check is blocked by browser CORS, allow the TROJAN origin in Ollama’s OLLAMA_ORIGINS setting and restart Ollama.</p>}
    </article>
    <article className="panel ollama-chat">
      <PanelTitle title="Local analyst" eyebrow="NO CLOUD PROVIDER"/>
      <div className="ollama-chat-controls">
        <label>Connection<select value={selectedId} onChange={event => selectConnection(event.target.value)} disabled={connections.length === 0}>
          {connections.length === 0 ? <option value="">Add an Ollama connection first</option> : connections.map(connection => <option value={connection.id} key={connection.id}>{connection.name}</option>)}
        </select></label>
        <div className="ollama-model-row"><label>Model<select value={selectedModel} onChange={event => setModel(event.target.value)} disabled={availableModels.length === 0}>
          {availableModels.length === 0 ? <option value="">Download a model, then refresh</option> : availableModels.map(item => <option value={item.name} key={item.name}>{item.name}</option>)}
        </select></label><button className="secondary-button" disabled={!selectedConnection || connectionStatuses[selectedConnection.id]?.state === 'checking'} onClick={() => selectedConnection && void checkConnection(selectedConnection)}><RefreshCw/>Refresh models</button></div>
      </div>
      <div className="ollama-messages" aria-live="polite">
        {messages.length === 0 && <p className="ollama-chat-empty">Connect a local model to start. System metrics are never added to your prompt automatically.</p>}
        {messages.map(message => <div className={`ollama-message ${message.role}`} key={message.id}><b>{message.role === 'user' ? 'You' : selectedModel || 'Ollama'}</b><p>{message.content}</p></div>)}
        {sending && <p className="ollama-chat-pending">Local model is responding…</p>}
      </div>
      {chatError && <p className="ollama-error" role="alert">{chatError}</p>}
      <form className="ollama-prompt" onSubmit={event => void sendMessage(event)}>
        <textarea value={prompt} maxLength={6000} onChange={event => setPrompt(event.target.value)} placeholder="Ask your local model…" disabled={!selectedConnection || !selectedModel || sending}/>
        <button className="primary" type="submit" disabled={!selectedConnection || !selectedModel || !prompt.trim() || sending} aria-label="Send prompt"><Send/></button>
      </form>
    </article>
  </>
}

function PanelTitle({title,eyebrow,children}:{title:string;eyebrow:string;children?:ReactNode}) {
  return <header className="panel-title"><div><span>{eyebrow}</span><h2>{title}</h2></div>{children}</header>
}
