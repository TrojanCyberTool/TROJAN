import { useState } from 'react'
import { Activity, GitBranch, History, RefreshCw } from 'lucide-react'
import {
  commitGitChanges,
  inspectGitRepository,
  pushGitChanges,
  readGitFileDiff,
  stageGitFiles,
  type GitRepositorySnapshot,
} from './core/desktopModules'
import { isNativeDesktop } from './core/monitoring'

const lastRepositoryStorageKey = 'trojan.git-studio.last-repository'

function readLastRepository(): string {
  try {
    return window.localStorage.getItem(lastRepositoryStorageKey) ?? ''
  } catch (error) {
    console.warn('Could not read the last Git Studio repository path.', error)
    return ''
  }
}

export default function GitStudioPage() {
  const [repositoryPath, setRepositoryPath] = useState(readLastRepository)
  const [repository, setRepository] = useState<GitRepositorySnapshot | null>(null)
  const [selectedFile, setSelectedFile] = useState('')
  const [selectedFiles, setSelectedFiles] = useState<string[]>([])
  const [commitMessage, setCommitMessage] = useState('')
  const [diff, setDiff] = useState('')
  const [loading, setLoading] = useState(false)
  const [actionBusy, setActionBusy] = useState(false)
  const [diffLoading, setDiffLoading] = useState(false)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const openRepository = async (path = repositoryPath) => {
    if (!isNativeDesktop()) return
    setLoading(true)
    setError('')
    setSelectedFile('')
    setSelectedFiles([])
    setDiff('')
    try {
      const result = await inspectGitRepository(path)
      setRepository(result)
      setRepositoryPath(result.root)
      try {
        window.localStorage.setItem(lastRepositoryStorageKey, result.root)
      } catch (storageError) {
        console.warn('Could not remember the Git Studio repository path.', storageError)
      }
    } catch (reason) {
      console.error('Could not inspect the selected Git repository.', reason)
      setRepository(null)
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setLoading(false)
    }
  }

  const performGitAction = async (action: () => Promise<void>, successMessage: string) => {
    if (!repository) return
    setActionBusy(true)
    setError('')
    setNotice('')
    try {
      await action()
      setNotice(successMessage)
      setSelectedFiles([])
      await openRepository(repository.root)
    } catch (reason) {
      console.error('A Git Studio operation failed.', reason)
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setActionBusy(false)
    }
  }

  const stageSelectedFiles = () => {
    if (!repository) return
    const files = selectedFiles.filter(path => repository.files.some(file => file.path === path))
    if (files.length === 0) {
      setError('Select one or more changed files to stage.')
      return
    }
    if (!window.confirm(`Stage ${files.length} selected file${files.length === 1 ? '' : 's'}?`)) return
    void performGitAction(
      () => stageGitFiles(repository.root, files),
      `Staged ${files.length} file${files.length === 1 ? '' : 's'}.`,
    )
  }

  const createCommit = () => {
    if (!repository) return
    if (!commitMessage.trim()) {
      setError('Enter a commit message first.')
      return
    }
    if (!window.confirm('Commit the currently staged changes? Your configured Git hooks may run.')) return
    void performGitAction(async () => {
      await commitGitChanges(repository.root, commitMessage)
      setCommitMessage('')
    }, 'Commit created.')
  }

  const pushBranch = () => {
    if (!repository) return
    if (!window.confirm(`Push ${repository.branch} to its configured upstream? This will not force-push. Your configured pre-push hook may run.`)) return
    void performGitAction(
      () => pushGitChanges(repository.root),
      `Pushed ${repository.branch} to its configured upstream.`,
    )
  }

  const allFilesSelected = Boolean(repository?.files.length)
    && repository?.files.every(file => selectedFiles.includes(file.path))
  const stagedFileCount = repository?.files.filter(file =>
    file.status !== '??' && file.status[0] !== ' ').length ?? 0

  const selectFile = async (filePath: string, status: string) => {
    if (!repository) return
    setSelectedFile(filePath)
    setDiff('')
    if (status === '??') return
    setDiffLoading(true)
    setError('')
    try {
      setDiff(await readGitFileDiff(repository.root, filePath))
    } catch (reason) {
      console.error('Could not read the selected Git diff.', reason)
      setError(reason instanceof Error ? reason.message : String(reason))
    } finally {
      setDiffLoading(false)
    }
  }

  return <>
    <div className="page-heading">
      <div><p>LOCAL DEVELOPMENT • GIT WORKSPACE</p><h1>Git Studio</h1></div>
      {repository && <button className="secondary-button" type="button" disabled={loading || actionBusy} onClick={() => void openRepository()}><RefreshCw/>{loading ? 'Refreshing…' : 'Refresh'}</button>}
    </div>
    <p className="git-studio-privacy">Review local changes, stage selected files, commit with a message, and push to the configured upstream. Each mutating action requires confirmation; Git Studio never force-pushes.</p>
    {!isNativeDesktop()
      ? <div className="module-notice" role="status"><GitBranch/><div><b>Desktop app required</b><span>Open TROJAN on this computer to inspect local Git repositories.</span></div></div>
      : <>
        <form className="panel git-studio-open" onSubmit={event => { event.preventDefault(); void openRepository() }}>
          <label htmlFor="git-repository-path">Local repository folder</label>
          <div><input id="git-repository-path" value={repositoryPath} onChange={event => setRepositoryPath(event.target.value)} placeholder="C:\Users\you\source\project" spellCheck={false}/><button className="primary" type="submit" disabled={loading || !repositoryPath.trim()}><GitBranch/>{loading ? 'Opening…' : 'Open repository'}</button></div>
        </form>
        {error && <p className="workbench-error" role="alert">{error}</p>}
        {notice && <p className="workbench-notice" role="status">{notice}</p>}
        {repository && <>
          <div className="git-studio-summary">
            <article className="panel"><span>REPOSITORY</span><b title={repository.root}>{repository.root}</b></article>
            <article className="panel"><span>BRANCH</span><b><GitBranch/>{repository.branch}</b><small>{repository.ahead} ahead · {repository.behind} behind</small></article>
            <article className="panel"><span>WORKING TREE</span><b><Activity/>{repository.files.length ? `${repository.files.length} changed file${repository.files.length === 1 ? '' : 's'}` : 'Clean'}</b><small>{stagedFileCount} staged · {repository.files.length - stagedFileCount} unstaged</small></article>
          </div>
          <section className="panel git-studio-actions">
            <div className="git-studio-stage-controls">
              <label><input type="checkbox" checked={allFilesSelected} onChange={event => setSelectedFiles(event.target.checked ? repository.files.map(file => file.path) : [])}/><span>Select all changed files</span></label>
              <button className="secondary-button" type="button" disabled={actionBusy || selectedFiles.length === 0} onClick={stageSelectedFiles}>Stage selected ({selectedFiles.length})</button>
            </div>
            <label className="git-studio-commit-label" htmlFor="git-commit-message">Commit message</label>
            <div className="git-studio-commit-controls">
              <input id="git-commit-message" value={commitMessage} onChange={event => setCommitMessage(event.target.value)} maxLength={4096} placeholder="Describe the staged changes"/>
              <button className="secondary-button" type="button" disabled={actionBusy || !commitMessage.trim()} onClick={createCommit}>Commit staged ({stagedFileCount})</button>
              <button className="secondary-button git-studio-push" type="button" disabled={actionBusy || repository.commits.length === 0} onClick={pushBranch}>Push {repository.ahead > 0 ? `(${repository.ahead})` : ''}</button>
            </div>
            <small>Commits may run your repository’s configured Git hooks. Push uses the current branch’s configured upstream and refuses non-fast-forward updates.</small>
          </section>
          <div className="git-studio-columns">
            <article className="panel git-studio-changes">
              <header className="panel-title"><div><span>WORKING TREE</span><h2>Changes</h2></div></header>
              {repository.files.length
                ? <div className="git-studio-file-list">{repository.files.map(file =>
                  <div key={`${file.status}-${file.path}`} className={selectedFile === file.path ? 'selected' : ''}>
                    <input type="checkbox" aria-label={`Select ${file.path} for staging`} checked={selectedFiles.includes(file.path)} disabled={actionBusy} onChange={event => setSelectedFiles(current => event.target.checked ? [...new Set([...current, file.path])] : current.filter(path => path !== file.path))}/>
                    <button type="button" onClick={() => void selectFile(file.path, file.status)}><span className="git-change-status">{file.status}</span><code title={file.path}>{file.path}</code></button>
                  </div>)}</div>
                : <div className="git-studio-empty">No changed files in this repository.</div>}
              {selectedFile && <section className="git-studio-diff">
                <header><b>{selectedFile}</b></header>
                {repository.files.find(file => file.path === selectedFile)?.status === '??'
                  ? <p>Untracked files do not have a Git diff until they are added to the repository.</p>
                  : diffLoading ? <p>Loading diff…</p>
                    : <pre>{diff || 'No text diff is available for this change.'}</pre>}
              </section>}
            </article>
            <article className="panel git-studio-history">
              <header className="panel-title"><div><span>LOCAL HISTORY</span><h2>Recent commits</h2></div><History/></header>
              {repository.commits.length
                ? <div className="git-studio-commit-list">{repository.commits.map(commit =>
                  <div key={commit.hash}><code>{commit.shortHash}</code><b title={commit.subject}>{commit.subject}</b><span>{commit.author} · {new Date(commit.committedAt).toLocaleString()}</span></div>)}</div>
                : <div className="git-studio-empty">This repository has no commits yet.</div>}
            </article>
          </div>
        </>}
      </>}
  </>
}
