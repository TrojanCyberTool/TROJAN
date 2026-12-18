import { useEffect, useState } from 'react'
import { Clipboard, FolderGit2, RefreshCw } from 'lucide-react'
import { listSavedProjects, type SavedProject } from './core/desktopModules'
import { isNativeDesktop } from './core/monitoring'

export default function ProjectsPage() {
  const [projects, setProjects] = useState<SavedProject[]>([])
  const [loading, setLoading] = useState(isNativeDesktop())
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const refresh = async () => {
    if (!isNativeDesktop()) return
    setLoading(true)
    setError('')
    try {
      setProjects(await listSavedProjects())
    } catch (reason) {
      console.error('Could not load saved local projects.', reason)
      setError(reason instanceof Error ? reason.message : String(reason))
    }
    setLoading(false)
  }

  useEffect(() => {
    if (!isNativeDesktop()) return
    let active = true
    listSavedProjects()
      .then(result => { if (active) setProjects(result) })
      .catch(reason => {
        console.error('Could not load saved local projects.', reason)
        if (active) setError(reason instanceof Error ? reason.message : String(reason))
      })
      .finally(() => { if (active) setLoading(false) })
    return () => { active = false }
  }, [])

  const copyLocation = async (path: string) => {
    setNotice('')
    try {
      await navigator.clipboard.writeText(path)
      setNotice('Project location copied.')
    } catch (reason) {
      console.error('Could not copy the project location.', reason)
      setError('Could not copy the project location. Select and copy the path manually.')
    }
  }

  return <>
    <div className="page-heading">
      <div><p>LOCAL WORKSPACES</p><h1>Projects</h1></div>
      <button className="secondary-button" disabled={!isNativeDesktop() || loading} onClick={() => void refresh()}><RefreshCw/>{loading ? 'Refreshing…' : 'Refresh'}</button>
    </div>
    <p className="workbench-privacy-note">Projects are saved only after you approve a generated-file preview. They stay in TROJAN’s local application-data folder and are never run automatically.</p>
    {!isNativeDesktop() && <div className="module-notice" role="status"><FolderGit2/><div><b>Desktop app required</b><span>Saved project workspaces are stored by the TROJAN desktop app.</span></div></div>}
    {error && <p className="workbench-error" role="alert">{error}</p>}
    {notice && <p className="workbench-notice" role="status">{notice}</p>}
    {isNativeDesktop() && projects.length > 0
      ? <div className="saved-project-list">{projects.map(project =>
        <article className="panel saved-project-card" key={project.id}>
          <div className="library-icon"><FolderGit2/></div>
          <div><span>LOCAL PROJECT</span><h2>{project.name}</h2><p>{project.fileCount} file{project.fileCount === 1 ? '' : 's'} · Created {new Date(project.createdAtUnixMs).toLocaleString()}</p><code>{project.path}</code></div>
          <button className="secondary-button" onClick={() => void copyLocation(project.path)}><Clipboard/>Copy location</button>
        </article>)}</div>
      : isNativeDesktop() && !loading && !error
        ? <article className="panel workbench-empty"><FolderGit2/><h2>No projects yet</h2><p>Create a project from a local Ollama model in AI Workbench. Review each generated file before saving it here.</p></article>
        : null}
  </>
}
