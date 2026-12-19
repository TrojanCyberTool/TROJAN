import { invoke } from '@tauri-apps/api/core'

export type LocalProcess = {
  pid: number
  name: string
  executable: string | null
  cpuUsagePercent: number
  memoryBytes: number
}

export type NetworkInterface = {
  name: string
  receivedBytes: number
  transmittedBytes: number
  totalReceivedBytes: number
  totalTransmittedBytes: number
}

export type SavedProject = {
  id: string
  name: string
  path: string
  fileCount: number
  createdAtUnixMs: number
}

export type GeneratedProjectFile = {
  path: string
  content: string
}

export type ScriptModuleLanguage = 'javascript' | 'python'

export type ScriptModule = {
  id: string
  name: string
  language: ScriptModuleLanguage
  source: string
  updatedAtUnixMs: number
}

export type LocalModelFile = {
  name: string
  sizeBytes: number
  runtimeModelName: string
}

export type CommandResult = {
  stdout: string
  stderr: string
  exitCode: number | null
  timedOut: boolean
  outputTruncated: boolean
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isLocalProcess(value: unknown): value is LocalProcess {
  return isRecord(value)
    && typeof value.pid === 'number'
    && Number.isInteger(value.pid)
    && value.pid > 0
    && typeof value.name === 'string'
    && (typeof value.executable === 'string' || value.executable === null)
    && typeof value.cpuUsagePercent === 'number'
    && Number.isFinite(value.cpuUsagePercent)
    && typeof value.memoryBytes === 'number'
    && Number.isFinite(value.memoryBytes)
}

function isNetworkInterface(value: unknown): value is NetworkInterface {
  return isRecord(value)
    && typeof value.name === 'string'
    && typeof value.receivedBytes === 'number'
    && typeof value.transmittedBytes === 'number'
    && typeof value.totalReceivedBytes === 'number'
    && typeof value.totalTransmittedBytes === 'number'
}

function isSavedProject(value: unknown): value is SavedProject {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.name === 'string'
    && typeof value.path === 'string'
    && typeof value.fileCount === 'number'
    && Number.isInteger(value.fileCount)
    && typeof value.createdAtUnixMs === 'number'
    && Number.isFinite(value.createdAtUnixMs)
}

function isScriptModule(value: unknown): value is ScriptModule {
  return isRecord(value)
    && typeof value.id === 'string'
    && typeof value.name === 'string'
    && (value.language === 'javascript' || value.language === 'python')
    && typeof value.source === 'string'
    && typeof value.updatedAtUnixMs === 'number'
    && Number.isFinite(value.updatedAtUnixMs)
}

function isCommandResult(value: unknown): value is CommandResult {
  return isRecord(value)
    && typeof value.stdout === 'string'
    && typeof value.stderr === 'string'
    && (typeof value.exitCode === 'number' || value.exitCode === null)
    && typeof value.timedOut === 'boolean'
    && typeof value.outputTruncated === 'boolean'
}

function isLocalModelFile(value: unknown): value is LocalModelFile {
  return isRecord(value)
    && typeof value.name === 'string'
    && value.name.toLowerCase().endsWith('.gguf')
    && typeof value.sizeBytes === 'number'
    && Number.isFinite(value.sizeBytes)
    && value.sizeBytes > 0
    && typeof value.runtimeModelName === 'string'
}

export async function readLocalProcesses(): Promise<LocalProcess[]> {
  const result: unknown = await invoke('get_local_processes')
  if (!Array.isArray(result) || !result.every(isLocalProcess)) {
    throw new Error('The native process explorer returned invalid data.')
  }
  return result
}

export async function readNetworkInterfaces(): Promise<NetworkInterface[]> {
  const result: unknown = await invoke('get_network_interfaces')
  if (!Array.isArray(result) || !result.every(isNetworkInterface)) {
    throw new Error('The native network overview returned invalid data.')
  }
  return result
}

export async function listSavedProjects(): Promise<SavedProject[]> {
  const result: unknown = await invoke('list_saved_projects')
  if (!Array.isArray(result) || !result.every(isSavedProject)) {
    throw new Error('The project service returned invalid project metadata.')
  }
  return result
}

export async function listLocalModelFiles(): Promise<LocalModelFile[]> {
  const result: unknown = await invoke('list_local_model_files')
  if (!Array.isArray(result) || !result.every(isLocalModelFile)) {
    throw new Error('The local model library returned invalid file metadata.')
  }
  return result
}

export async function getLocalModelDirectory(): Promise<string> {
  const result: unknown = await invoke('get_local_model_directory')
  if (typeof result !== 'string' || !result.trim()) {
    throw new Error('The local model library returned an invalid directory path.')
  }
  return result
}

export async function importLocalModelFile(): Promise<LocalModelFile | null> {
  const result: unknown = await invoke('import_local_model_file')
  if (result === null) return null
  if (!isLocalModelFile(result)) {
    throw new Error('The local model library returned invalid imported-file metadata.')
  }
  return result
}

export async function deleteLocalModelFile(name: string): Promise<void> {
  await invoke('delete_local_model_file', { name })
}

export async function saveGeneratedProject(
  id: string,
  name: string,
  files: GeneratedProjectFile[],
): Promise<SavedProject> {
  const result: unknown = await invoke('save_generated_project', {
    request: { id, name, files },
  })
  if (!isSavedProject(result)) {
    throw new Error('The project service returned invalid saved-project metadata.')
  }
  return result
}

export async function listScriptModules(): Promise<ScriptModule[]> {
  const result: unknown = await invoke('list_script_modules')
  if (!Array.isArray(result) || !result.every(isScriptModule)) {
    throw new Error('The local script-module service returned invalid data.')
  }
  return result
}

export async function saveScriptModule(module: ScriptModule): Promise<ScriptModule> {
  const result: unknown = await invoke('save_script_module', {
    request: {
      id: module.id,
      name: module.name,
      language: module.language,
      source: module.source,
    },
  })
  if (!isScriptModule(result)) {
    throw new Error('The local script-module service returned invalid saved-module data.')
  }
  return result
}

export async function deleteScriptModule(id: string): Promise<void> {
  await invoke('delete_script_module', { id })
}

export async function runPythonModule(source: string): Promise<CommandResult> {
  const result: unknown = await invoke('run_python_module', { source })
  if (!isCommandResult(result)) {
    throw new Error('The Python runner returned invalid execution data.')
  }
  return result
}

export async function runTerminalCommand(command: string): Promise<CommandResult> {
  const result: unknown = await invoke('run_terminal_command', { command })
  if (!isCommandResult(result)) {
    throw new Error('The terminal returned invalid execution data.')
  }
  return result
}
