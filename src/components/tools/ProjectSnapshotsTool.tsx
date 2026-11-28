import { useState, type ChangeEvent } from 'react'
import { Download, Upload } from 'lucide-react'
import { Link } from 'react-router-dom'
import { downloadTextFile } from '../../lib/fileUtils'
import { createProjectSnapshot, prepareRestoredFiles, readProjectSnapshot } from '../../lib/projectSnapshot'
import { workerManager } from '../../lib/workerManager'
import { useAppStore } from '../../state/store'

export default function ProjectSnapshotsTool() {
  const files = useAppStore(state => state.files)
  const snapshotFiles = files.filter(file => !file.requiresPassword)
  const [isRestoring, setIsRestoring] = useState(false)
  const [message, setMessage] = useState('')
  const [error, setError] = useState('')

  const saveSnapshot = () => {
    setError('')
    setMessage('')
    try {
      const snapshot = createProjectSnapshot(snapshotFiles)
      downloadTextFile(JSON.stringify(snapshot), 'everything-pdf-project.json', 'application/json')
      setMessage('Project snapshot prepared for download.')
    } catch {
      setError('Could not create a snapshot. Try again with fewer PDFs in the session.')
    }
  }

  const restoreSnapshot = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0]
    event.target.value = ''
    if (!file) return

    setError('')
    setMessage('')
    setIsRestoring(true)
    try {
      const restored = await readProjectSnapshot(await file.text(), bytes => workerManager.getPageCount(bytes))
      useAppStore.setState(state => {
        const additions = prepareRestoredFiles(restored, state.files)
        return {
          files: [...state.files, ...additions],
          activeFileId: state.activeFileId ?? additions[0].id
        }
      })
      setMessage(`Restored ${restored.length} ${restored.length === 1 ? 'PDF' : 'PDFs'} to this session.`)
    } catch (error) {
      setError(error instanceof Error ? error.message : 'Could not restore this project snapshot.')
    } finally {
      setIsRestoring(false)
    }
  }

  return (
    <section className="space-y-5 p-5 sm:p-8">
      <header>
        <h1 className="text-3xl text-[color:var(--ink)]">Project Snapshots</h1>
        <p className="mt-2 text-[color:var(--ink-muted)]">Save the PDFs in your current session in one file and reopen them later.</p>
      </header>
      <div className="grid gap-4 md:grid-cols-2">
        <div className="card space-y-4 p-5">
          <h2 className="text-xl text-[color:var(--ink)]">Save snapshot</h2>
          <p className="text-sm text-[color:var(--ink-muted)]">
            {snapshotFiles.length ? `${snapshotFiles.length} ${snapshotFiles.length === 1 ? 'PDF' : 'PDFs'} ready to save.` : 'Add a readable PDF before saving a snapshot.'}
          </p>
          {snapshotFiles.length < files.length && (
            <p className="text-sm text-[color:var(--ink-muted)]">Download password-protected PDFs separately.</p>
          )}
          <button type="button" onClick={saveSnapshot} disabled={!snapshotFiles.length || isRestoring} className="btn btn-primary">
            <Download className="h-4 w-4" aria-hidden="true" /> Download snapshot
          </button>
        </div>
        <div className="card space-y-4 p-5">
          <h2 className="text-xl text-[color:var(--ink)]">Restore snapshot</h2>
          <p className="text-sm text-[color:var(--ink-muted)]">Restored PDFs are added to your open files. Files with matching names get a new name.</p>
          <label className="relative inline-flex w-fit rounded-xl focus-within:outline focus-within:outline-2 focus-within:outline-offset-2">
            <span className="btn btn-secondary pointer-events-none">
              <Upload className="h-4 w-4" aria-hidden="true" /> {isRestoring ? 'Validating snapshot...' : 'Choose snapshot'}
            </span>
            <input
              type="file"
              accept=".json,application/json"
              aria-label="Choose snapshot"
              onChange={restoreSnapshot}
              disabled={isRestoring}
              className="absolute inset-0 w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
            />
          </label>
        </div>
      </div>
      <p className="text-sm text-[color:var(--ink-muted)]">A snapshot contains copies of the PDF files. Keep it private if the PDFs are private.</p>
      <p role="status" className="text-sm text-[color:var(--ink)]">{message}</p>
      {error && <p role="alert" className="text-sm text-red-700 dark:text-red-300">{error}</p>}
      <Link to="/tools?tool=organize-pages" className="btn btn-secondary">Organize pages</Link>
    </section>
  )
}
